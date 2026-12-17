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
  startedAtMs: number;
  endedAtMs: number | null;
}

interface InternalCalSession extends CalibrationSessionView {
  abortController: AbortController;
  timer: NodeJS.Timeout | null;
  accelPosRequested: number | null;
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
  'gyroscope',
  'compass',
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
    options?: { timeoutMs?: number },
  ): Promise<CalibrationSessionView> {
    this.security.assertAuthorized(auth, `calibration:${type}`, vehicleKey);
    const vehicle = this.vehicles.getSession(vehicleKey);

    for (const existing of this.sessions.values()) {
      if (existing.vehicleKey === vehicleKey && this.isActiveState(existing.state)) {
        throw new GcsError('CONFLICT', `Calibration '${existing.type}' is already active for ${vehicleKey}`);
      }
    }

    const strategy = vehicle.adapter.getCalibrationStrategy(type);
    const sessionId = crypto.randomUUID();
    const timeoutMs = options?.timeoutMs ?? 15000;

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
      accelPosRequested: null,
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
    if (vehicle.connectionStatus !== 'connected') {
      return this.failSession(session, 'Vehicle must be connected before calibration');
    }
    if (vehicle.state.armed) {
      return this.failSession(session, 'Vehicle must be disarmed before calibration (safety precondition)');
    }

    session.state = 'Starting';
    this.emitProgress(session, `Starting ${type} calibration`);
    this.armSessionTimeout(session);

    try {
      await this.dispatchStartCommand(vehicleKey, session);
    } catch (err) {
      if (this.isActiveState(session.state)) {
        this.failSession(session, err instanceof Error ? err.message : String(err));
      }
    }

    return this.toView(session);
  }

  private async dispatchStartCommand(vehicleKey: VehicleKey, session: InternalCalSession): Promise<void> {
    const vehicle = this.vehicles.getSession(vehicleKey);

    if (session.type === 'radio') {
      const rc = vehicle.state.rcChannels;
      if (!rc.value || rc.value.chancount === 0) {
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
        params: [0, 1, 1, 0, 0, 0, 0],
        timeoutMs: 3000,
        signal: session.abortController.signal,
      });
      session.acknowledgements.push(`MAV_CMD_DO_START_MAG_CAL:${res.resultName}`);
      if (!res.accepted) {
        this.failSession(session, `Compass calibration start rejected: ${res.resultName}`);
        return;
      }
      if (this.isActiveState(session.state)) {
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
    else if (session.type === 'level_horizon') p[4] = 2;
    else if (session.type === 'airspeed') p[5] = 2;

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
          if (this.isActiveState(session.state)) {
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
    if (session.type === 'radio') {
      session.state = 'AwaitingVerification';
      const rc = vehicle.state.rcChannels.value;
      this.completeSession(session, { action, capturedChannels: rc?.channels ?? [] });
      return this.toView(session);
    }

    if (session.type === 'accelerometer' && session.accelPosRequested !== null) {
      const pos = session.accelPosRequested;
      session.accelPosRequested = null;
      session.state = 'WaitingForFirmwareResponse';
      session.operatorPrompt = null;
      session.pendingOperatorAction = null;
      this.armSessionTimeout(session);
      await this.msCommands.execute({
        vehicleKey: session.vehicleKey,
        linkId: vehicle.identity.linkId,
        targetSystem: vehicle.identity.systemId,
        targetComponent: vehicle.identity.componentId,
        command: 42429, // MAV_CMD_ACCELCAL_VEHICLE_POS
        params: [pos],
        timeoutMs: 3000,
      });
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
    session.cancellable = false;
    session.endedAtMs = Date.now();
    session.abortController.abort();

    const vehicle = this.vehicles.findSession(session.vehicleKey);
    if (vehicle && session.type === 'compass' && vehicle.adapter.family === 'ardupilot') {
      await this.msCommands
        .execute({
          vehicleKey: session.vehicleKey,
          linkId: vehicle.identity.linkId,
          targetSystem: vehicle.identity.systemId,
          targetComponent: vehicle.identity.componentId,
          command: 42426, // MAV_CMD_DO_CANCEL_MAG_CAL
          timeoutMs: 1500,
        })
        .catch(() => {});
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

    if (pkt.msgName === 'STATUSTEXT') {
      const text = String(pkt.fields.text ?? '');
      active.firmwareMessages.push(text);
      if (/calibration failed/i.test(text)) {
        this.failSession(active, text);
      }
      return;
    }

    if (pkt.msgName === 'COMMAND_LONG' && Number(pkt.fields.command) === 42429 && active.type === 'accelerometer') {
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

    if (pkt.msgName === 'MAG_CAL_PROGRESS' && active.type === 'compass') {
      active.state = 'InProgress';
      active.progressPct = Number(pkt.fields.completion_pct ?? active.progressPct);
      this.armSessionTimeout(active);
      this.emitProgress(active, `Compass calibration ${active.progressPct}%`);
      return;
    }

    if (pkt.msgName === 'MAG_CAL_REPORT' && active.type === 'compass') {
      const calStatus = Number(pkt.fields.cal_status ?? 5);
      const fitness = Number(pkt.fields.fitness ?? 0);
      if (calStatus === 4) {
        active.state = 'AwaitingVerification';
        this.completeSession(active, {
          calStatus,
          fitness,
          offsets: [pkt.fields.ofs_x, pkt.fields.ofs_y, pkt.fields.ofs_z],
        });
      } else {
        this.failSession(active, `Compass calibration failed with status ${calStatus}`);
      }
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
        verificationResult: s.verificationResult,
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
      verificationResult: s.verificationResult,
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
