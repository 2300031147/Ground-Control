import crypto from 'node:crypto';
import type { ManagedService, TypedEventBus } from '../../core/index.js';
import type { CalibrationStrategyInfo } from '../../firmware/index.js';
import type { CommandMicroservice } from '../../microservices/index.js';
import {
  GcsError,
  type AuthorizationContext,
  type CalibrationState,
  type CalibrationType,
  type ServiceHealth,
  type VehicleKey,
} from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';
import type { SecurityManager } from '../../security/index.js';
import type { StorageRepositories } from '../../storage/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export interface CalibrationOptions {
  timeoutMs?: number;
  compassMask?: number;
  reviewCompass?: boolean;
  headingDeg?: number;
  latitude?: number;
  longitude?: number;
  propellersRemoved?: boolean;
  batteryDisconnected?: boolean;
  /** Explicit operator authorization to run motors for CompassMot (task 027). */
  motorsAuthorized?: boolean;
}

export interface CalibrationSessionView {
  sessionId: string;
  vehicleKey: VehicleKey;
  type: CalibrationType;
  state: CalibrationState;
  progressPct: number;
  applicableSensors: string[];
  operatorPrompt: string | null;
  pendingOperatorAction: string | null;
  firmwareMessages: string[];
  acknowledgements: string[];
  timeoutMs: number;
  failureReason: string | null;
  cancellable: boolean;
  requiresControlledHardwareValidation: boolean;
  verificationResult: Record<string, unknown> | null;
  compassMask: number;
  reviewCompass: boolean;
  compassProgress: Record<number, number>;
  compassReports: Record<number, { fitness: number; offsets: number[]; saved: boolean }>;
  radioEndpoints: Record<number, { min: number; max: number; latest: number; samples: number }>;
  compassMotSamples: number;
  compassMotLatest: {
    current: number; compensationX: number; compensationY: number; compensationZ: number;
    throttle: number; interference: number; receivedAtMs: number;
  } | null;
  startedAtMs: number;
  endedAtMs: number | null;
}

interface InternalCalSession extends CalibrationSessionView {
  abortController: AbortController;
  timer: NodeJS.Timeout | null;
  accelPosRequested: number | null;
  family: string;
  compassMotThrottles: number[];
  compassMotInterferences: number[];
}

const ACCEL_POS_NAMES: Readonly<Record<number, string>> = {
  1: 'LEVEL',
  2: 'LEFT',
  3: 'RIGHT',
  4: 'NOSEDOWN',
  5: 'NOSEUP',
  6: 'BACK',
};

const ALL_CAL_TYPES: readonly CalibrationType[] = [
  'accelerometer',
  'simple_accelerometer',
  'fixed_yaw_compass',
  'esc',
  'gyroscope',
  'compass',
  'compassmot',
  'level_horizon',
  'radio',
  'barometer',
  'airspeed',
];

export class CalibrationService implements ManagedService {
  public readonly name = 'svc-calibration';
  private readonly sessions = new Map<string, InternalCalSession>();
  private unsubPacket: (() => void) | null = null;
  private unsubDisconnect: (() => void) | null = null;

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly router: MavlinkRouter,
    private readonly msCommands: CommandMicroservice,
    private readonly security: SecurityManager,
    private readonly repos: StorageRepositories,
    private readonly eventBus: TypedEventBus,
  ) {}

  start(): void {
    if (!this.unsubPacket) {
      this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
        const key: VehicleKey = `${linkId}:${packet.sysId}:${packet.compId}`;
        this.handleInboundPacket(key, packet);
      });
    }
    if (!this.unsubDisconnect) {
      this.unsubDisconnect = this.eventBus.on('VehicleDisconnected', ({ vehicleKey, reason }) => {
        for (const s of this.sessions.values()) {
          if (s.vehicleKey === vehicleKey && this.isActiveState(s.state)) {
            this.failSession(s, `Vehicle disconnected: ${reason}`);
          }
        }
      });
    }
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    this.unsubDisconnect?.();
    this.unsubDisconnect = null;
    for (const s of this.sessions.values()) {
      if (s.timer) clearTimeout(s.timer);
      if (this.isActiveState(s.state)) {
        s.state = 'Cancelled';
        s.cancellable = false;
        s.endedAtMs = Date.now();
      }
    }
  }

  getSupportedCalibrations(vehicleKey: VehicleKey): CalibrationStrategyInfo[] {
    const vehicle = this.vehicles.getSession(vehicleKey);
    return ALL_CAL_TYPES.map((t) => vehicle.adapter.getCalibrationStrategy(t));
  }

  listSessions(vehicleKey: VehicleKey) {
    this.vehicles.getSession(vehicleKey);
    return [...this.sessions.values()].filter(s => s.vehicleKey === vehicleKey).map(s => this.toView(s));
  }

  getCalibrationSession(sessionId: string): CalibrationSessionView {
    const s = this.sessions.get(sessionId);
    if (!s) {
      throw new GcsError('VALIDATION_ERROR', `Calibration session '${sessionId}' not found`);
    }
    return this.toView(s);
  }

  async startCalibration(
    vehicleKey: VehicleKey,
    type: CalibrationType,
    auth: AuthorizationContext,
    options: CalibrationOptions = {},
  ): Promise<CalibrationSessionView> {
    this.security.assertBenchIdle(vehicleKey);
    this.security.assertAuthorized(auth, `calibration:${type}`, vehicleKey);
    const vehicle = this.vehicles.getSession(vehicleKey);

    for (const existing of this.sessions.values()) {
      if (existing.vehicleKey === vehicleKey && this.isActiveState(existing.state)) {
        throw new GcsError('CONFLICT', `Calibration '${existing.type}' is already active for ${vehicleKey}`);
      }
    }

    const mask = options?.compassMask ?? 0;
    if (!ALL_CAL_TYPES.includes(type) || !Number.isInteger(mask) || mask < 0 || mask > 255 ||
        (mask && type !== 'fixed_yaw_compass' && (type !== 'compass' || vehicle.adapter.family !== 'ardupilot')) ||
        (options.reviewCompass && (type !== 'compass' || vehicle.adapter.family !== 'ardupilot'))) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid calibration type or compass settings');
    }
    if (type === 'fixed_yaw_compass') {
      const { headingDeg, latitude, longitude } = options;
      if (headingDeg === undefined || !Number.isFinite(headingDeg) || headingDeg < 0 || headingDeg >= 360 ||
          (latitude === undefined) !== (longitude === undefined) ||
          (latitude !== undefined && (!Number.isFinite(latitude) || Math.abs(latitude) > 90)) ||
          (longitude !== undefined && (!Number.isFinite(longitude) || Math.abs(longitude) > 180))) {
        throw new GcsError('VALIDATION_ERROR', 'A known heading and valid coordinate pair or vehicle location are required');
      }
    }
    if (type === 'compassmot' && vehicle.adapter.family === 'ardupilot' &&
        (options.motorsAuthorized !== true || options.propellersRemoved !== true ||
         !this.security.isVehicleTrusted(vehicleKey))) {
      throw new GcsError('UNAUTHORIZED', 'CompassMot requires a trusted bench session with explicit motor authorization and confirmed propeller removal');
    }
    if (type === 'esc' && vehicle.adapter.family === 'px4' &&
        (!this.security.getPolicy().allowBenchOutputs || !this.security.isVehicleTrusted(vehicleKey) ||
         options.propellersRemoved !== true || options.batteryDisconnected !== true)) {
      throw new GcsError('UNAUTHORIZED', 'ESC calibration requires a trusted bench session and physical confirmations');
    }
    const strategy = vehicle.adapter.getCalibrationStrategy(type);
    const sessionId = crypto.randomUUID();
    const timeoutMs = options?.timeoutMs ?? 120000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 900000) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid calibration timeout');
    }

    const session: InternalCalSession = {
      sessionId,
      vehicleKey,
      type,
      state: 'PreconditionChecking',
      progressPct: 0,
      applicableSensors: [type],
      operatorPrompt: null,
      pendingOperatorAction: null,
      firmwareMessages: [],
      acknowledgements: [],
      timeoutMs,
      failureReason: null,
      cancellable: true,
      requiresControlledHardwareValidation: strategy.requiresControlledHardwareValidation,
      verificationResult: null,
      startedAtMs: Date.now(),
      endedAtMs: null,
      abortController: new AbortController(),
      timer: null,
      family: vehicle.adapter.family,
      accelPosRequested: null,
      compassMask: mask,
      reviewCompass: options?.reviewCompass ?? false,
      compassProgress: {},
      compassReports: {},
      compassMotSamples: 0,
      compassMotLatest: null,
      compassMotThrottles: [],
      compassMotInterferences: [],
      radioEndpoints: {},
    };
    this.sessions.set(sessionId, session);

    if (!strategy.supported) {
      session.state = 'Unsupported';
      session.cancellable = false;
      session.failureReason = strategy.reason ?? `Calibration '${type}' unsupported by ${vehicle.adapter.displayName}`;
      session.endedAtMs = Date.now();
      this.persistSession(session);
      this.emitProgress(session, session.failureReason);
      this.eventBus.emit('CalibrationFailed', {
        sessionId,
        vehicleKey,
        type,
        reason: session.failureReason,
        timestampMs: Date.now(),
      });
      return this.toView(session);
    }

    // Physical safety preconditions
    if (vehicle.connectionStatus !== 'connected' || Date.now() - vehicle.lastHeartbeatAtMs > 5000) {
      return this.failSession(session, 'Vehicle must be connected before calibration');
    }
    if (vehicle.state.armed !== false) {
      return this.failSession(session, 'Vehicle must be disarmed before calibration (safety precondition)');
    }

    session.state = 'Starting';
    this.emitProgress(session, `Starting ${type} calibration`);
    this.armSessionTimeout(session);

    try {
      await this.dispatchStartCommand(vehicleKey, session, options);
    } catch (err) {
      if (this.isActiveState(session.state)) {
        this.failSession(session, err instanceof Error ? err.message : String(err));
      }
    }

    return this.toView(session);
  }

  private async dispatchStartCommand(vehicleKey: VehicleKey, session: InternalCalSession, options: CalibrationOptions): Promise<void> {
    const vehicle = this.vehicles.getSession(vehicleKey);

    if (session.type === 'fixed_yaw_compass') {
      session.state = 'WaitingForFirmwareResponse';
      const result = await this.msCommands.execute({
        vehicleKey, linkId: vehicle.identity.linkId, targetSystem: vehicle.identity.systemId,
        targetComponent: vehicle.identity.componentId, command: 42006,
        params: [options.headingDeg, session.compassMask, options.latitude ?? 0, options.longitude ?? 0],
        signal: session.abortController.signal, timeoutMs: session.timeoutMs,
      });
      if (!this.isActiveState(session.state)) return;
      session.acknowledgements.push('FIXED_MAG_CAL_YAW: ' + result.resultName);
      if (result.accepted) this.completeSession(session, { firmwareAck: result.resultName });
      else this.failSession(session, result.resultName);
      return;
    }

    if (session.type === 'compassmot') {
      // No start command is sent: this repo has no locally verified
      // CompassMot start-command encoding, and guessing one could spin
      // motors under different semantics. The operator starts CompassMot
      // vehicle-side (propellers removed, vehicle secured); this session
      // records COMPASSMOT_STATUS and confirms completion explicitly.
      session.state = 'WaitingForOperatorConfirmation';
      session.operatorPrompt =
        'Start CompassMot on the vehicle now (propellers removed, vehicle secured). Confirm once COMPASSMOT_STATUS shows live motor current.';
      session.pendingOperatorAction = 'confirm_compassmot_running';
      this.emitProgress(session, session.operatorPrompt);
      return;
    }

    if (session.type === 'radio') {
      const rc = vehicle.state.rcChannels;
      if (!rc.value || rc.value.chancount === 0 || Date.now() - rc.receivedAtMs > 3000) {
        this.failSession(session, 'No RC_CHANNELS telemetry available for radio calibration');
        return;
      }
      session.state = 'WaitingForOperatorConfirmation';
      session.operatorPrompt = 'Move all RC sticks/switches to extremes, then confirm to complete radio capture';
      session.pendingOperatorAction = 'confirm_rc_endpoints';
      this.emitProgress(session, session.operatorPrompt);
      return;
    }

    if (session.type === 'compass' && vehicle.adapter.family === 'ardupilot') {
      session.state = 'WaitingForFirmwareResponse';
      const res = await this.msCommands.execute({
        vehicleKey,
        linkId: vehicle.identity.linkId,
        targetSystem: vehicle.identity.systemId,
        targetComponent: vehicle.identity.componentId,
        command: 42424, // MAV_CMD_DO_START_MAG_CAL
        params: [session.compassMask, 0, session.reviewCompass ? 0 : 1, 0, 0, 0, 0],
        timeoutMs: 3000,
        signal: session.abortController.signal,
      });
      session.acknowledgements.push(`MAV_CMD_DO_START_MAG_CAL:${res.resultName}`);
      if (!res.accepted) {
        this.failSession(session, `Compass calibration start rejected: ${res.resultName}`);
        return;
      }
      if (session.state === 'WaitingForFirmwareResponse') {
        session.state = 'InProgress';
        this.emitProgress(session, 'Rotate vehicle around all axes for compass calibration');
      }
      return;
    }

    // Standard MAV_CMD_PREFLIGHT_CALIBRATION (241)
    const p: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0];
    if (session.type === 'gyroscope') p[0] = 1;
    else if (session.type === 'compass') p[1] = 1;
    else if (session.type === 'barometer') p[2] = 1;
    else if (session.type === 'accelerometer') p[4] = 1;
    else if (session.type === 'simple_accelerometer') p[4] = 4;
    else if (session.type === 'level_horizon') p[4] = 2;
    else if (session.type === 'airspeed') p[5] = 2;
    else if (session.type === 'esc') p[6] = 1;
    else throw new GcsError('UNSUPPORTED', 'Calibration dispatch unavailable');

    session.state = 'WaitingForFirmwareResponse';
    this.emitProgress(session, `Sent preflight calibration command for ${session.type}`);

    // Execute without blocking startCalibration forever when firmware sends IN_PROGRESS or orientation prompts
    void this.msCommands
      .execute({
        vehicleKey,
        linkId: vehicle.identity.linkId,
        targetSystem: vehicle.identity.systemId,
        targetComponent: vehicle.identity.componentId,
        command: 241,
        params: p,
        timeoutMs: session.timeoutMs,
        signal: session.abortController.signal,
        onProgress: (pct) => {
          if (this.isActiveState(session.state) && session.state !== 'WaitingForOperatorConfirmation' && pct <= 100) {
            this.armSessionTimeout(session);
            session.state = 'InProgress';
            session.progressPct = Math.max(session.progressPct, pct);
            this.emitProgress(session, `Firmware calibration progress ${session.progressPct}%`);
          }
        },
      })
      .then((res) => {
        if (!this.isActiveState(session.state)) return;
        session.acknowledgements.push(`PREFLIGHT_CALIBRATION:${res.resultName}`);
        if (res.accepted) {
          // Acceptance can precede orientation requests or PX4's terminal status.
          if (vehicle.adapter.family === 'px4' || session.type === 'accelerometer') {
            this.emitProgress(session, 'Command accepted, waiting for firmware result');
            return;
          }
          this.completeSession(session, { ack: res.resultName });
        } else {
          this.failSession(session, `Calibration rejected by firmware: ${res.resultName}`);
        }
      })
      .catch((err) => {
        if (!this.isActiveState(session.state)) return;
        this.failSession(session, err instanceof Error ? err.message : String(err));
      });
  }

  async confirmOperatorAction(sessionId: string, action = 'confirm'): Promise<CalibrationSessionView> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new GcsError('VALIDATION_ERROR', `Calibration session '${sessionId}' not found`);
    if (session.state !== 'WaitingForOperatorConfirmation') {
      throw new GcsError('PRECONDITION_FAILED', `Session '${sessionId}' is in state '${session.state}', not waiting for operator confirmation`);
    }

    const vehicle = this.vehicles.getSession(session.vehicleKey);
    if (vehicle.state.armed !== false || vehicle.connectionStatus !== 'connected' ||
        Date.now() - vehicle.lastHeartbeatAtMs > 5000) {
      return this.failSession(session, 'Lost disarmed vehicle precondition');
    }
    if (action !== 'confirm' && action !== session.pendingOperatorAction) {
      throw new GcsError('CONFLICT', 'Operator response does not match the current step');
    }
    if (session.type === 'compassmot') {
      if (action === 'confirm_compassmot_running') {
        session.state = 'WaitingForOperatorConfirmation';
        session.pendingOperatorAction = 'confirm_compassmot_complete';
        session.operatorPrompt =
          'CompassMot is running on the vehicle. Confirm completion only after the motor sweep finishes on the vehicle.';
        this.armSessionTimeout(session);
        this.emitProgress(session, session.operatorPrompt);
        return this.toView(session);
      }
      if (action === 'confirm_compassmot_complete') {
        if (session.compassMotSamples < 5 || !session.compassMotLatest)
          throw new GcsError(
            'PRECONDITION_FAILED',
            `Insufficient COMPASSMOT_STATUS samples (${session.compassMotSamples}/5 minimum) recorded; completion cannot be confirmed`,
          );
        if (Date.now() - session.compassMotLatest.receivedAtMs > 3000)
          throw new GcsError(
            'PRECONDITION_FAILED',
            'Latest COMPASSMOT_STATUS is stale; wait for live status from the controller before confirming completion',
          );
        const throttleRange: [number, number] = [
          Math.min(...session.compassMotThrottles),
          Math.max(...session.compassMotThrottles),
        ];
        const distinctThrottles = new Set(session.compassMotThrottles.map((v) => v.toFixed(3))).size;
        if (distinctThrottles < 2)
          throw new GcsError(
            'PRECONDITION_FAILED',
            'COMPASSMOT_STATUS showed no throttle sweep; keep CompassMot running through its sweep before confirming',
          );
        const distinctInterference = new Set(session.compassMotInterferences.map((v) => v.toFixed(3))).size;
        if (distinctInterference < 2)
          throw new GcsError(
            'PRECONDITION_FAILED',
            'COMPASSMOT_STATUS interference never changed during the sweep; completion has no controller evidence',
          );
        this.completeSession(session, {
          samples: session.compassMotSamples,
          latest: { ...session.compassMotLatest },
          throttleRange,
          distinctThrottles,
          distinctInterference,
        });
        return this.toView(session);
      }
      throw new GcsError('PRECONDITION_FAILED', 'Unexpected CompassMot operator action');
    }
    if (session.type === 'radio') {
      const moved = Object.values(session.radioEndpoints).filter(r => r.samples > 1 && r.max > r.min);
      if (!moved.length || Date.now() - vehicle.state.rcChannels.receivedAtMs > 3000) {
        throw new GcsError('PRECONDITION_FAILED', 'Capture fresh RC movement before confirming');
      }
      this.completeSession(session, { captureOnly: true, endpoints: structuredClone(session.radioEndpoints) });
      return this.toView(session);
    }
    if (session.type === 'compass' && session.reviewCompass) {
      if (action !== 'accept_compass') throw new GcsError('PRECONDITION_FAILED', 'Explicit compass acceptance required');
      session.state = 'AwaitingVerification';
      try {
        const result = await this.msCommands.execute({
          vehicleKey: session.vehicleKey, linkId: vehicle.identity.linkId,
          targetSystem: vehicle.identity.systemId, targetComponent: vehicle.identity.componentId,
          command: 42425, params: [session.compassMask], signal: session.abortController.signal,
        });
        if (session.state === 'AwaitingVerification') {
          if (result.accepted) this.completeSession(session, { acceptedMask: session.compassMask, reports: session.compassReports });
          else this.failSession(session, result.resultName);
        }
      } catch (err) {
        if (this.isActiveState(session.state)) this.failSession(session, (err as Error).message);
      }
      return this.toView(session);
    }

    if (session.type === 'accelerometer' && session.accelPosRequested !== null) {
      const pos = session.accelPosRequested;
      session.accelPosRequested = null;
      session.state = 'WaitingForFirmwareResponse';
      session.operatorPrompt = null;
      session.pendingOperatorAction = null;
      this.armSessionTimeout(session);
      try {
        const response = await this.msCommands.execute({
          vehicleKey: session.vehicleKey,
          linkId: vehicle.identity.linkId,
          targetSystem: vehicle.identity.systemId,
          targetComponent: vehicle.identity.componentId,
          command: 42429, // MAV_CMD_ACCELCAL_VEHICLE_POS
          params: [pos],
          timeoutMs: 3000,
          signal: session.abortController.signal,
        });
        if (!response.accepted && this.isActiveState(session.state)) this.failSession(session, response.resultName);
      } catch (error) {
        if (this.isActiveState(session.state)) this.failSession(session, (error as Error).message);
      }
    }

    return this.toView(session);
  }

  async cancelCalibration(sessionId: string): Promise<CalibrationSessionView> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new GcsError('VALIDATION_ERROR', `Calibration session '${sessionId}' not found`);
    if (!this.isActiveState(session.state)) {
      return this.toView(session);
    }

    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = null;
    }
    session.state = 'Cancelled';
    session.operatorPrompt = null;
    session.pendingOperatorAction = null;
    session.cancellable = false;
    session.endedAtMs = Date.now();
    session.abortController.abort();

    const vehicle = this.vehicles.findSession(session.vehicleKey);
    if (vehicle && session.type !== 'radio' && (session.family === 'px4' ||
        (session.type === 'compass' && session.family === 'ardupilot'))) {
      await this.msCommands
        .execute({
          vehicleKey: session.vehicleKey,
          linkId: vehicle.identity.linkId,
          targetSystem: vehicle.identity.systemId,
          targetComponent: vehicle.identity.componentId,
          command: session.family === 'px4' ? 241 : 42426,
          params: session.family === 'px4' ? [0,0,0,0,0,0,0] : [session.compassMask],
          timeoutMs: 1500,
        })
        .then(result => session.acknowledgements.push('Cancel: ' + result.resultName))
        .catch(() => session.acknowledgements.push('Firmware cancellation unconfirmed'));
    } else if (session.type !== 'radio') {
      session.acknowledgements.push('Local cancellation only, check firmware state');
    }

    this.persistSession(session);
    this.emitProgress(session, 'Calibration cancelled by operator');
    return this.toView(session);
  }

  private handleInboundPacket(vehicleKey: VehicleKey, pkt: ParsedMavlinkPacket): void {
    const active = [...this.sessions.values()].find(
      (s) => s.vehicleKey === vehicleKey && this.isActiveState(s.state),
    );
    if (!active) return;

    if (pkt.msgName === 'HEARTBEAT' && (Number(pkt.fields.base_mode) & 128)) {
      this.failSession(active, 'Vehicle armed during calibration');
      return;
    }
    if (active.type === 'radio' && pkt.msgName === 'RC_CHANNELS') {
      const count = Math.min(18, Number(pkt.fields.chancount));
      for (let channel = 1; channel <= count; channel++) {
        const value = Number(pkt.fields['chan' + channel + '_raw']);
        if (!Number.isFinite(value) || value <= 0 || value >= 65535) continue;
        const r = active.radioEndpoints[channel] ??= { min: value, max: value, latest: value, samples: 0 };
        r.min = Math.min(value, r.min);
        r.max = Math.max(value, r.max);
        r.latest = value;
        r.samples++;
      }
      return;
    }
    if (pkt.msgName === 'STATUSTEXT') {
      if (active.type === 'radio') return;
      const text = String(pkt.fields.text ?? '');
      const px4Result = /^\[cal\] calibration done:\s*(\w+)/i.exec(text);
      const expected: Partial<Record<CalibrationType, string[]>> = {
        accelerometer: ['accel'], gyroscope: ['gyro'], level_horizon: ['level'],
        compass: ['mag'], esc: ['esc'], barometer: ['baro', 'pressure'], airspeed: ['airspeed'],
      };
      if (px4Result && !expected[active.type]?.includes(px4Result[1]!.toLowerCase())) return;
      active.firmwareMessages.push(text);
      if (active.firmwareMessages.length > 100) active.firmwareMessages.shift();
      if (px4Result && active.family === 'px4') {
        this.completeSession(active, { firmwareResult: text });
      } else if (active.family === 'px4' && /^\[cal\] /i.test(text)) {
        if (/calibration (failed|cancelled)/i.test(text)) return void this.failSession(active, text);
        const progress = /progress.*?(\d+)%?/i.exec(text);
        if (progress) active.progressPct = Math.min(99, Number(progress[1]));
        active.operatorPrompt = text.slice(6);
        this.armSessionTimeout(active);
        this.emitProgress(active, active.operatorPrompt);
      } else if (/calibration failed/i.test(text)) {
        this.failSession(active, text);
      }
      return;
    }

    if (active.family === 'ardupilot' && pkt.msgName === 'COMMAND_LONG' && Number(pkt.fields.command) === 42429 && active.type === 'accelerometer') {
      const pos = Number(pkt.fields.param1 ?? 0);
      if (pos === 16777215) {
        active.state = 'AwaitingVerification';
        this.completeSession(active, { accelCalResult: 'SUCCESS' });
      } else if (pos === 16777216) {
        this.failSession(active, 'Firmware reported ACCELCAL_VEHICLE_POS_FAILED');
      } else if (ACCEL_POS_NAMES[pos]) {
        active.accelPosRequested = pos;
        active.state = 'WaitingForOperatorConfirmation';
        active.progressPct = Math.min(95, Math.round((pos / 6) * 90));
        active.operatorPrompt = `Place vehicle in orientation: ${ACCEL_POS_NAMES[pos]} and confirm`;
        active.pendingOperatorAction = `confirm_accel_pos_${ACCEL_POS_NAMES[pos]}`;
        this.armSessionTimeout(active);
        this.emitProgress(active, active.operatorPrompt);
      }
      return;
    }

    if (active.type === 'compassmot' && active.family === 'ardupilot' && pkt.msgName === 'COMPASSMOT_STATUS') {
      const f = pkt.fields;
      const latest = {
        current: Number(f.current),
        compensationX: Number(f.CompensationX),
        compensationY: Number(f.CompensationY),
        compensationZ: Number(f.CompensationZ),
        throttle: Number(f.throttle),
        interference: Number(f.interference),
        receivedAtMs: Date.now(),
      };
      if (![latest.current, latest.compensationX, latest.compensationY, latest.compensationZ, latest.throttle, latest.interference]
        .every(Number.isFinite)) return;
      active.compassMotLatest = latest;
      active.compassMotThrottles.push(latest.throttle);
      active.compassMotInterferences.push(latest.interference);
      if (active.compassMotThrottles.length > 64) active.compassMotThrottles.shift();
      if (active.compassMotInterferences.length > 64) active.compassMotInterferences.shift();
      active.compassMotSamples += 1;
      this.armSessionTimeout(active);
      this.emitProgress(
        active,
        `COMPASSMOT_STATUS #${active.compassMotSamples}: current ${active.compassMotLatest.current} A, ` +
          `throttle ${active.compassMotLatest.throttle}, interference ${active.compassMotLatest.interference}`,
      );
      return;
    }

    if (active.family !== 'ardupilot' || active.type !== 'compass' || !['MAG_CAL_PROGRESS','MAG_CAL_REPORT'].includes(pkt.msgName) ||
        active.state === 'WaitingForOperatorConfirmation' || active.state === 'AwaitingVerification') return;
    const id = Number(pkt.fields.compass_id);
    if (!Number.isInteger(id) || id < 0 || id > 7) return;
    const bit = 1 << id;
    if (!active.compassMask) active.compassMask = Number(pkt.fields.cal_mask) || bit;
    if (!(active.compassMask & bit)) return;
    this.armSessionTimeout(active);
    if (pkt.msgName === 'MAG_CAL_PROGRESS') {
      active.state = 'InProgress';
      active.progressPct = Math.min(99, Number(pkt.fields.completion_pct));
      active.compassProgress[id] = Math.min(100, Number(pkt.fields.completion_pct));
      this.emitProgress(active, 'Compass ' + id + ' progress ' + active.progressPct + '%');
      return;
    }
    const status = Number(pkt.fields.cal_status);
    if (status !== 4) return void this.failSession(active, 'Compass ' + id + ' failed with status ' + status);
    const f = pkt.fields;
    active.compassProgress[id] = 100;
    active.compassReports[id] = {
      fitness: Number(f.fitness), offsets: [Number(f.ofs_x), Number(f.ofs_y), Number(f.ofs_z)],
      saved: Number(f.autosaved) === 1,
    };
    const reported = Object.keys(active.compassReports).reduce((bits, n) => bits | (1 << Number(n)), 0);
    if (reported !== active.compassMask) return;
    if (active.reviewCompass) {
      active.state = 'WaitingForOperatorConfirmation';
      active.pendingOperatorAction = 'accept_compass';
      active.operatorPrompt = 'Review each compass report before accepting offsets';
      this.emitProgress(active, active.operatorPrompt);
    } else if (Object.values(active.compassReports).every(r => r.saved)) {
      this.completeSession(active, { reports: active.compassReports });
    } else {
      this.failSession(active, 'Firmware did not confirm saving every compass');
    }
  }

  private armSessionTimeout(session: InternalCalSession): void {
    if (session.timer) clearTimeout(session.timer);
    session.timer = setTimeout(() => {
      if (this.isActiveState(session.state)) {
        this.failSession(session, `Calibration timed out after ${session.timeoutMs}ms`);
      }
    }, session.timeoutMs);
    session.timer.unref?.();
  }

  private completeSession(session: InternalCalSession, verificationResult: Record<string, unknown>): void {
    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = null;
    }
    session.state = 'Completed';
    session.progressPct = 100;
    session.cancellable = false;
    session.operatorPrompt = null;
    session.pendingOperatorAction = null;
    session.verificationResult = verificationResult;
    session.endedAtMs = Date.now();
    this.persistSession(session);
    this.emitProgress(session, 'Calibration completed and verified');
    this.eventBus.emit('CalibrationCompleted', {
      sessionId: session.sessionId,
      vehicleKey: session.vehicleKey,
      type: session.type,
      timestampMs: session.endedAtMs,
    });
  }

  private failSession(session: InternalCalSession, reason: string): CalibrationSessionView {
    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = null;
    }
    session.state = 'Failed';
    session.abortController.abort();
    session.operatorPrompt = null;
    session.pendingOperatorAction = null;
    session.cancellable = false;
    session.failureReason = reason;
    session.endedAtMs = Date.now();
    this.persistSession(session);
    this.emitProgress(session, reason);
    this.eventBus.emit('CalibrationFailed', {
      sessionId: session.sessionId,
      vehicleKey: session.vehicleKey,
      type: session.type,
      reason,
      timestampMs: session.endedAtMs,
    });
    return this.toView(session);
  }

  private persistSession(s: InternalCalSession): void {
    this.repos.saveCalibrationRecord({
      sessionId: s.sessionId,
      vehicleKey: s.vehicleKey,
      calType: s.type,
      state: s.state,
      startedAtMs: s.startedAtMs,
      endedAtMs: s.endedAtMs,
      result: {
        progressPct: s.progressPct,
        failureReason: s.failureReason,
        verificationResult: structuredClone(s.verificationResult),
        acknowledgements: s.acknowledgements,
      },
    });
  }

  private emitProgress(s: InternalCalSession, message: string): void {
    this.eventBus.emit('CalibrationProgress', {
      sessionId: s.sessionId,
      vehicleKey: s.vehicleKey,
      type: s.type,
      state: s.state,
      progressPct: s.progressPct,
      message,
      timestampMs: Date.now(),
    });
  }

  private isActiveState(state: CalibrationState): boolean {
    return (
      state === 'PreconditionChecking' ||
      state === 'Starting' ||
      state === 'WaitingForFirmwareResponse' ||
      state === 'WaitingForOperatorConfirmation' ||
      state === 'InProgress' ||
      state === 'AwaitingVerification'
    );
  }

  private toView(s: InternalCalSession): CalibrationSessionView {
    return {
      sessionId: s.sessionId,
      vehicleKey: s.vehicleKey,
      type: s.type,
      state: s.state,
      progressPct: s.progressPct,
      applicableSensors: [...s.applicableSensors],
      operatorPrompt: s.operatorPrompt,
      pendingOperatorAction: s.pendingOperatorAction,
      firmwareMessages: [...s.firmwareMessages],
      acknowledgements: [...s.acknowledgements],
      timeoutMs: s.timeoutMs,
      failureReason: s.failureReason,
      cancellable: s.cancellable,
      requiresControlledHardwareValidation: s.requiresControlledHardwareValidation,
      verificationResult: structuredClone(s.verificationResult),
      compassMask: s.compassMask,
      reviewCompass: s.reviewCompass,
      compassProgress: { ...s.compassProgress },
      compassReports: structuredClone(s.compassReports),
      radioEndpoints: structuredClone(s.radioEndpoints),
      compassMotSamples: s.compassMotSamples,
      compassMotLatest: s.compassMotLatest ? { ...s.compassMotLatest } : null,
      startedAtMs: s.startedAtMs,
      endedAtMs: s.endedAtMs,
    };
  }

  getHealth(): ServiceHealth {
    const activeCount = [...this.sessions.values()].filter((s) => this.isActiveState(s.state)).length;
    return {
      name: this.name,
      healthy: true,
      status: `${activeCount} active calibrations`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
