import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ManagedService, TypedEventBus } from '../../core/index.js';
import type { CommandMicroservice } from '../../microservices/index.js';
import {
  GcsError,
  type AuthorizationContext,
  type ServiceHealth,
  type VehicleKey,
} from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import { CONDITION_YAW_COMMAND_SPEC, selectFirmwareAdapter } from '../../firmware/index.js';
import type { SecurityManager } from '../../security/index.js';
import type { StorageRepositories } from '../../storage/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

interface MotorPulse {
  id: string;
  motor: number;
  session: object;
  until: number;
  phase: 'pending' | 'active' | 'uncertain' | 'stopping';
  controller: AbortController;
}

interface MotorObservation {
  prepare(): Promise<void>;
  dispatch(time: number): void;
}

export interface FlightControlResult {
  txId: string;
  vehicleKey: VehicleKey;
  action: string;
  accepted: boolean;
  resultCode: number;
  resultName: string;
  message: string;
}

const GotoSchema = z.object({
  latDeg: z.number().min(-90).max(90),
  lonDeg: z.number().min(-180).max(180),
  altM: z.number().min(-500).max(20000),
});

const SetSpeedSchema = z.object({
  speedMs: z.number().min(0.1).max(100),
});

const HeadingSchema = z.object({
  angleDeg: z.number().min(0).max(360),
  speedDps: z.number().min(1).max(360),
  direction: z.union([z.literal(1), z.literal(-1)]),
  relative: z.boolean(),
});

const GimbalSchema = z.object({
  pitchDeg: z.number().min(-180).max(180),
  rollDeg: z.number().min(-180).max(180),
  yawDeg: z.number().min(-180).max(180),
});

const VtolSchema = z.object({
  state: z.enum(['mc', 'fw']),
});

/**
 * Flight Control & Mission Execution Service.
 * Intentionally separated from MissionDataService (data management) and strictly gated
 * by both AuthorizationContext and SecurityPolicy.allowFlightControlCommands (false by default).
 */
export interface RedundantGuard {
  /** Task 089 command de-duplication across redundant links. */
  claim(vehicleKey: VehicleKey, commandId: string): { claimed: boolean; id: string };
  /** Release a claim after a rejected or failed command so explicit retries succeed. */
  release?(vehicleKey: VehicleKey, commandId: string): void;
  /** Active redundant link for this vehicle, or null to use the session link. */
  activeLinkId(vehicleKey: VehicleKey): string | null;
}

export class FlightControlService implements ManagedService {
  public readonly name = 'svc-flight-control';
  private redundantGuard: RedundantGuard | null = null;

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly router: MavlinkRouter,
    private readonly msCommands: CommandMicroservice,
    private readonly security: SecurityManager,
    private readonly repos: StorageRepositories,
    private readonly eventBus: TypedEventBus,
    private readonly approveMotor?: (key: VehicleKey, motor: number, percent: number, durationMs: number) => Promise<boolean>,
  ) {}

  /** Wired by the API layer, which owns the RedundantLinkManager (task 089). */
  setRedundantGuard(guard: RedundantGuard | null): void {
    this.redundantGuard = guard;
  }

  private assertFlightControlAllowed(vehicleKey: VehicleKey, action: string, auth: AuthorizationContext, motorApproved = false): void {
    this.security.assertAuthorized(auth, action, vehicleKey);
    if (!motorApproved && !this.security.getPolicy().allowFlightControlCommands) {
      this.security.recordEvent('unauthorized_action', vehicleKey, `Flight control action '${action}' blocked by safety policy`);
      this.repos.appendAudit({
        action,
        vehicleKey,
        actor: auth.actor,
        authorized: false,
        outcome: 'blocked_by_safety_policy',
        details: { allowFlightControlCommands: false },
        createdAtMs: Date.now(),
      });
      throw new GcsError('UNAUTHORIZED', `Flight control action '${action}' is disabled by safety policy (allowFlightControlCommands=false)`);
    }
    const session = this.vehicles.getSession(vehicleKey);
    if (!action.startsWith('bench:') && action !== 'flight:disarm') this.security.assertBenchIdle(vehicleKey);
    if (session.connectionStatus !== 'connected') {
      throw new GcsError('PRECONDITION_FAILED', `Vehicle '${vehicleKey}' is not connected (${session.connectionStatus})`);
    }
  }

  private async runFlightCommand(
    vehicleKey: VehicleKey,
    action: string,
    command: number,
    params: [number?, number?, number?, number?, number?, number?, number?],
    auth: AuthorizationContext,
    motorApproved = false,
    signal?: AbortSignal,
    operationId?: string,
    commandOptions?: { useInt?: boolean; frame?: number },
  ): Promise<FlightControlResult> {
    this.assertFlightControlAllowed(vehicleKey, action, auth, motorApproved && (command === 209 || command === 310));
    const session = this.vehicles.getSession(vehicleKey);
    // Task 089: de-duplicate retransmissions across redundant links/failover
    // replay without suppressing safety-critical stop/disarm actions or
    // deliberate retries after unsuccessful commands. When an operationId is
    // supplied it uniquely identifies a single operation; otherwise the
    // action+params signature is claimed only while in-flight/accepted and
    // released immediately on rejection or failure.
    const safetyCriticalStop = action === 'bench:motor:stop' || action === 'flight:disarm';
    let claimedId: string | null = null;
    if (this.redundantGuard && (!safetyCriticalStop || operationId !== undefined)) {
      const commandId = operationId !== undefined ? `op:${operationId}` : `${action}#${JSON.stringify(params)}`;
      const claim = this.redundantGuard.claim(vehicleKey, commandId);
      if (!claim.claimed) {
        const suppressed: FlightControlResult = {
          txId: claim.id,
          vehicleKey,
          action,
          accepted: false,
          resultCode: -1,
          resultName: 'DUPLICATE_SUPPRESSED',
          message: `${action} already sent within the de-duplication window; not resent on another link`,
        };
        this.repos.appendAudit({
          action,
          vehicleKey,
          actor: auth.actor,
          authorized: true,
          outcome: 'duplicate_suppressed',
          details: { command, commandId },
          createdAtMs: Date.now(),
        });
        return suppressed;
      }
      claimedId = commandId;
    }
    const activeLinkId = this.redundantGuard?.activeLinkId(vehicleKey) ?? null;
    let res: Awaited<ReturnType<CommandMicroservice['execute']>>;
    try {
      res = await this.msCommands.execute({
        vehicleKey,
        linkId: activeLinkId ?? session.identity.linkId,
        targetSystem: session.identity.systemId,
        targetComponent: session.identity.componentId,
        command,
        params,
        ...(commandOptions?.useInt ? { useInt: true } : {}),
        ...(commandOptions?.frame !== undefined ? { frame: commandOptions.frame } : {}),
        idempotent: false,
        signal,
      });
    } catch (err) {
      if (claimedId && operationId === undefined) this.redundantGuard?.release?.(vehicleKey, claimedId);
      throw err;
    }
    if (!res.accepted && claimedId && operationId === undefined) {
      this.redundantGuard?.release?.(vehicleKey, claimedId);
    }

    const outcome: FlightControlResult = {
      txId: res.txId,
      vehicleKey,
      action,
      accepted: res.accepted,
      resultCode: res.resultCode,
      resultName: res.resultName,
      message: res.accepted ? `${action} accepted` : `${action} rejected (${res.resultName})`,
    };

    this.repos.appendAudit({
      action,
      vehicleKey,
      actor: auth.actor,
      authorized: true,
      outcome: res.accepted ? 'accepted' : res.resultName,
      details: { command, resultCode: res.resultCode },
      createdAtMs: Date.now(),
    });

    this.eventBus.emit('CommandResult', {
      txId: res.txId,
      vehicleKey,
      command,
      resultCode: res.resultCode,
      success: res.accepted,
      message: outcome.message,
      timestampMs: Date.now(),
    });

    return outcome;
  }

  // Issue a single pilot-authorized request. Never resend a start command after
  // losing telemetry or after an RC override.
  async startAutoTune(key:VehicleKey,firstSeen:number,auth:AuthorizationContext){
    this.assertFlightControlAllowed(key,'flight:autotune',auth);
    const session=this.vehicles.getSession(key);
    const {state,identity}=session;
    const now=Date.now();
    const px=identity.firmwareFamily==='px4';
    if(!this.security.isVehicleTrusted(key)||this.vehicles.getActiveVehicleKey()!==key||session.firstSeenAtMs!==firstSeen)
      throw new GcsError('UNAUTHORIZED','Select and trust this exact aircraft session');
    if(![2,3,13,14,15,29,35].includes(identity.mavType)||(!px&&identity.firmwareFamily!=='ardupilot'))
      throw new GcsError('UNSUPPORTED','In-flight start is limited to supported multicopters');
    const ready=state.armed===true&&state.landedState===2&&now-state.landedReceivedAtMs<2500&&now-session.lastHeartbeatAtMs<2000;
    const rc=state.snapshot(now).rcChannels;
    if(!ready||rc.freshness!=='current'||rc.validity!=='valid'||!(rc.value&&rc.value.chancount>=4))
      throw new GcsError('PRECONDITION_FAILED','Fresh airborne, armed and RC telemetry required');
    if(!(px?['POSCTL','ALTCTL']:['ALT_HOLD','LOITER']).includes(state.modeName))
      throw new GcsError('PRECONDITION_FAILED','Use a supported pilot-controlled hover mode');
    if(!px){
      const axes=session.parameterCache.get('AUTOTUNE_AXES')?.value;
      if(!axes||!Number.isInteger(axes))throw new GcsError('PRECONDITION_FAILED','Sync and review AUTOTUNE_AXES');
      return this.setFlightMode(key,'AUTOTUNE',auth);
    }
    const policy=session.parameterCache.get('MC_AT_APPLY')?.value;
    if(policy!==0&&policy!==1)throw new GcsError('PRECONDITION_FAILED','Sync MC_AT_APPLY and select testing or application after disarm');
    const result=await this.msCommands.execute({vehicleKey:key,linkId:identity.linkId,targetSystem:identity.systemId,
      targetComponent:identity.componentId,command:212,params:[1,0],idempotent:false,returnOnProgress:true});
    this.repos.appendAudit({action:'flight:autotune',vehicleKey:key,actor:auth.actor,authorized:true,outcome:result.resultName,details:{progress:result.progress},createdAtMs:Date.now()});
    return {accepted:result.accepted||result.resultCode===5,message:result.resultCode===5?'Firmware reports tuning in progress':result.resultName,
      progress:result.progress<=100?result.progress:null};
  }

  private readonly motorPulses = new Map<VehicleKey, MotorPulse>();

  controlStatus() {
    const now = Date.now();
    const motorTests = Array.from(this.motorPulses, ([vehicleKey, pulse]) => ({
      vehicleKey, id: pulse.id, motor: pulse.motor, phase: pulse.phase,
      remainingMs: Math.max(0, pulse.until - now),
    })).filter(test => test.remainingMs > 0);
    return { flightCommands: this.security.getPolicy().allowFlightControlCommands, motorTests };
  }

  async stopMotorTest(key: VehicleKey, auth: AuthorizationContext, id?: string) {
    const pulse = this.motorPulses.get(key);
    const session = this.vehicles.getSession(key);
    if (!pulse || (id !== undefined && id !== pulse.id) || pulse.session !== session ||
        Date.now() >= pulse.until || session.adapter.family !== 'ardupilot')
      throw new GcsError('PRECONDITION_FAILED', 'No active motor test for this controller session');
    this.assertFlightControlAllowed(key, 'bench:motor:stop', auth, true);
    if (pulse.phase === 'stopping') throw new GcsError('CONFLICT', 'Stop already requested');
    // Start and stop share command 209. Interrupt a pending wait immediately.
    // A late start ACK cannot establish that the motor stopped.
    const ambiguous = pulse.phase !== 'active';
    pulse.phase = 'stopping';
    pulse.controller.abort();
    try {
      const result = await this.runFlightCommand(key, 'bench:motor:stop', 209, [pulse.motor,0,0,0,1,0], auth, true);
      if (result.accepted && !ambiguous && this.motorPulses.get(key) === pulse) {
        this.motorPulses.delete(key);
        return result;
      }
      pulse.phase = 'uncertain';
      return { ...result, accepted: false, message: 'Stop unconfirmed. Keep clear until motion has stopped.' };
    } catch (error) {
      pulse.phase = 'uncertain';
      throw error;
    }
  }

  async testMotor(key: VehicleKey, request: {
    motor: number; percent: number; durationMs: number; propellersRemoved: true;
  }, auth: AuthorizationContext, observation?: MotorObservation) {
    const test = z.strictObject({
      motor: z.number().int().min(1).max(12),
      percent: z.number().positive().max(10),
      durationMs: z.number().int().min(100).max(10000),
      propellersRemoved: z.literal(true),
    }).parse(request);
    const original = this.vehicles.getSession(key);
    let approved = false;
    if (this.approveMotor) {
      this.security.assertAuthorized(auth, 'bench:motor', key);
      this.security.assertBenchIdle(key);
      const before = this.vehicles.getSession(key);
      if (before.state.armed !== false || before.connectionStatus !== 'connected' ||
          Date.now() - before.lastHeartbeatAtMs > 2000 || !this.security.isVehicleTrusted(key))
        throw new GcsError('PRECONDITION_FAILED', 'A trusted, fresh, disarmed controller is required');
      approved = await this.approveMotor(key, test.motor, test.percent, test.durationMs);
      if (!approved || before !== this.vehicles.getSession(key))
        throw new GcsError('PRECONDITION_FAILED', 'Motor test cancelled or controller changed');
    }
    this.assertFlightControlAllowed(key, 'bench:motor', auth, approved);
    if (observation) {
      await observation.prepare();
      this.assertFlightControlAllowed(key, 'bench:motor', auth, approved);
    }
    if (this.vehicles.getSession(key) !== original)
      throw new GcsError('PRECONDITION_FAILED', 'Controller changed before motor test');
    const session = this.vehicles.getSession(key);
    if ((!approved && !this.security.getPolicy().allowBenchOutputs) || !this.security.isVehicleTrusted(key)) {
      throw new GcsError('UNAUTHORIZED', 'Bench outputs require separate enablement and a trusted vehicle');
    }
    this.security.assertBenchIdle(key);
    if (session.state.armed !== false || Date.now() - session.lastHeartbeatAtMs > 2000) {
      throw new GcsError('PRECONDITION_FAILED', 'A fresh, disarmed, idle vehicle is required');
    }
    const family = session.adapter.family;
    if (family !== 'ardupilot' && family !== 'px4') throw new GcsError('UNSUPPORTED', 'Unknown motor test protocol');
    if (family !== 'ardupilot' && test.durationMs > 2000)
      throw new GcsError('VALIDATION_ERROR','This protocol supports short tests only');
    const seconds = test.durationMs / 1000;
    const action = 'bench:motor:' + test.motor;
    const start = Date.now();
    const until = start + test.durationMs;
    const pulse: MotorPulse = {
      id: randomUUID(), motor: test.motor, session, until, phase: 'pending', controller: new AbortController(),
    };
    this.security.setBenchBusyUntil(key, Infinity);
    try {
      observation?.dispatch(start);
      if (family === 'ardupilot') {
        this.motorPulses.set(key, pulse);
        setTimeout(() => {
          if (this.motorPulses.get(key) === pulse) this.motorPulses.delete(key);
        }, test.durationMs).unref();
      }
      const result = family === 'ardupilot'
        ? await this.runFlightCommand(key, action, 209, [test.motor, 0, test.percent, seconds, 1, 0], auth, approved, pulse.controller.signal)
        : await this.runFlightCommand(key, action, 310, [test.percent / 100, seconds, 0, 0, test.motor], auth, approved);
      if (pulse.phase === 'pending' && this.motorPulses.get(key) === pulse) {
        if (result.accepted) pulse.phase = 'active';
        else this.motorPulses.delete(key);
      }
      return result;
    } catch (error) {
      if (pulse.phase === 'pending') pulse.phase = 'uncertain';
      throw error;
    } finally {
      this.security.setBenchBusyUntil(key, until);
    }
  }

  async armDisarm(
    vehicleKey: VehicleKey,
    arm: boolean,
    auth: AuthorizationContext,
    force = false,
  ): Promise<FlightControlResult> {
    return this.runFlightCommand(
      vehicleKey,
      arm ? 'flight:arm' : 'flight:disarm',
      400, // MAV_CMD_COMPONENT_ARM_DISARM
      [arm ? 1 : 0, force ? 21196 : 0],
      auth,
    );
  }

  async setFlightMode(
    vehicleKey: VehicleKey,
    modeNameOrCode: string | number,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    this.assertFlightControlAllowed(vehicleKey, 'flight:set_mode', auth);
    const session = this.vehicles.getSession(vehicleKey);
    const encoded = session.adapter.encodeSetModeParams(session.identity.mavType, modeNameOrCode);
    if (!encoded) {
      throw new GcsError('VALIDATION_ERROR', `Unsupported mode '${String(modeNameOrCode)}' for ${session.adapter.displayName}`);
    }
    return this.runFlightCommand(
      vehicleKey,
      'flight:set_mode',
      176, // MAV_CMD_DO_SET_MODE
      [encoded.baseMode, encoded.customMode, encoded.customSubmode],
      auth,
    );
  }

  async takeoff(
    vehicleKey: VehicleKey,
    altitudeM: number,
    auth: AuthorizationContext,
    reference: "firmware" | "above-launch" = "firmware",
  ): Promise<FlightControlResult> {
    if (!Number.isFinite(altitudeM) || altitudeM <= 0 || altitudeM > 5000) {
      throw new GcsError('VALIDATION_ERROR', `Invalid takeoff altitude: ${altitudeM}`);
    }
    let target = altitudeM;
    if (reference === 'above-launch') {
      this.assertFlightControlAllowed(vehicleKey, 'flight:takeoff', auth);
      const s = this.vehicles.getSession(vehicleKey);
      const now = Date.now();
      if (s.identity.firmwareFamily !== 'px4' || s.identity.mavType !== 2 ||
          s.state.landedState !== 1 || now - s.state.landedReceivedAtMs > 2500 ||
          s.connectionStatus !== 'connected' || now - s.lastHeartbeatAtMs > 2000 ||
          this.vehicles.getActiveVehicleKey() !== vehicleKey) {
        throw new GcsError('PRECONDITION_FAILED', 'Select a landed PX4 quad with current telemetry');
      }
      const pos = s.state.snapshot(now).flight.globalPosition;
      if (pos.freshness !== 'current' || pos.validity !== 'valid' || !Number.isFinite(pos.value?.altMslM))
        throw new GcsError('PRECONDITION_FAILED', 'Current launch altitude required');
      target += pos.value!.altMslM;
    }
    return this.runFlightCommand(
      vehicleKey,
      'flight:takeoff',
      22, // MAV_CMD_NAV_TAKEOFF
      [0, 0, 0, Number.NaN, Number.NaN, Number.NaN, target],
      auth,
    );
  }

  async land(vehicleKey: VehicleKey, auth: AuthorizationContext): Promise<FlightControlResult> {
    return this.runFlightCommand(
      vehicleKey,
      'flight:land',
      21, // MAV_CMD_NAV_LAND
      [0, 0, 0, Number.NaN, Number.NaN, Number.NaN, 0],
      auth,
    );
  }

  async returnToLaunch(vehicleKey: VehicleKey, auth: AuthorizationContext): Promise<FlightControlResult> {
    return this.runFlightCommand(
      vehicleKey,
      'flight:rtl',
      20, // MAV_CMD_NAV_RETURN_TO_LAUNCH
      [],
      auth,
    );
  }

  async setCurrentMissionItem(vehicleKey: VehicleKey, seq: number, auth: AuthorizationContext): Promise<void> {
    if (!Number.isInteger(seq) || seq < 0) {
      throw new GcsError('VALIDATION_ERROR', `Invalid mission sequence: ${seq}`);
    }
    this.assertFlightControlAllowed(vehicleKey, 'mission:set_current', auth);
    const session = this.vehicles.getSession(vehicleKey);
    if (seq > 65535) throw new GcsError('VALIDATION_ERROR', 'Mission sequence out of range');
    const age = Date.now() - session.lastHeartbeatAtMs;
    if (!session.identity.trusted || !(age >= 0 && age <= 3000))
      throw new GcsError('PRECONDITION_FAILED', 'Select an item on a trusted controller with a fresh heartbeat');
    const load = session.px4MissionLoad;
    await new Promise<void>((resolve, reject) => {
      let sent = false;
      const finish = (error?: unknown) => {
        clearTimeout(timer);
        off();
        session.lifetime.signal.removeEventListener('abort', cancel);
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => finish(new GcsError('CANCELLED', 'Controller changed during selection'));
      const timer = setTimeout(() => finish(new GcsError('TIMEOUT', sent ?
        'Current mission item unconfirmed' : 'Waiting for PX4 to load the uploaded mission. No selection sent.')), 4500);
      const send = () => {
        if (session.lifetime.signal.aborted || !session.identity.trusted ||
            session.connectionStatus !== 'connected' || Date.now() - session.lastHeartbeatAtMs > 3000)
          return cancel();
        sent = true;
        void this.router.sendMessage(session.identity.linkId, 'MISSION_SET_CURRENT', {
          target_system: session.identity.systemId,
          target_component: session.identity.componentId,
          seq,
        }).catch(finish);
      };
      const off = this.router.onPacket(({ linkId, packet }) => {
        if (linkId !== session.identity.linkId || packet.sysId !== session.identity.systemId ||
            packet.compId !== session.identity.componentId || packet.msgName !== 'MISSION_CURRENT') return;
        if (session.px4MissionLoad !== load)
          return finish(new GcsError('CANCELLED', 'Mission changed during selection'));
        if (!sent) {
          if (load?.ready) send();
          return;
        }
        if (Number(packet.fields.seq) === seq) finish();
      });
      session.lifetime.signal.addEventListener('abort', cancel, { once: true });
      if (!load || load.ready) send();
    });
    this.repos.appendAudit({
      action: 'mission:set_current',
      vehicleKey,
      actor: auth.actor,
      authorized: true,
      outcome: 'confirmed',
      details: { seq },
      createdAtMs: Date.now(),
    });
  }

  async startMission(
    vehicleKey: VehicleKey,
    auth: AuthorizationContext,
    firstSeq = 0,
    lastSeq = 0,
  ): Promise<FlightControlResult> {
    return this.runFlightCommand(
      vehicleKey,
      'mission:start',
      300, // MAV_CMD_MISSION_START
      [firstSeq, lastSeq],
      auth,
    );
  }

  async pauseOrContinue(
    vehicleKey: VehicleKey,
    continueFlight: boolean,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    return this.runFlightCommand(
      vehicleKey,
      continueFlight ? 'flight:continue' : 'flight:pause',
      193, // MAV_CMD_DO_PAUSE_CONTINUE
      [continueFlight ? 1 : 0],
      auth,
    );
  }

  async gotoLocation(
    vehicleKey: VehicleKey,
    latDeg: number,
    lonDeg: number,
    altM: number,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    const parsed = GotoSchema.safeParse({ latDeg, lonDeg, altM });
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid goto coordinates: ${parsed.error.message}`);
    }
    // Send DO_REPOSITION as COMMAND_INT with an explicit coordinate frame:
    // MAV_FRAME_GLOBAL_RELATIVE_ALT_INT (6) means x/y are lat/lon * 1e7 and
    // z is metres above home, matching the relativeAltM telemetry used to
    // confirm arrival at the orbit centre.
    const MAV_FRAME_GLOBAL_RELATIVE_ALT_INT = 6;
    return this.runFlightCommand(
      vehicleKey,
      'flight:goto',
      192, // MAV_CMD_DO_REPOSITION
      [-1, 1, 0, Number.NaN, Math.round(latDeg * 1e7), Math.round(lonDeg * 1e7), altM],
      auth,
      false,
      undefined,
      undefined,
      { useInt: true, frame: MAV_FRAME_GLOBAL_RELATIVE_ALT_INT },
    );
  }

  async setRoiLocation(
    vehicleKey: VehicleKey,
    latDeg: number,
    lonDeg: number,
    altM: number,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    const parsed = GotoSchema.safeParse({ latDeg, lonDeg, altM });
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid ROI coordinates: ${parsed.error.message}`);
    }
    // DO_SET_ROI_LOCATION as COMMAND_INT with MAV_FRAME_GLOBAL_RELATIVE_ALT_INT (6):
    // param1 = 0 lets the firmware steer the vehicle yaw (ArduPilot Copter) or the
    // default gimbal, x/y are lat/lon * 1e7 in param5/6, z is metres above home.
    const MAV_FRAME_GLOBAL_RELATIVE_ALT_INT = 6;
    return this.runFlightCommand(
      vehicleKey,
      'flight:roi',
      195, // MAV_CMD_DO_SET_ROI_LOCATION
      [0, 0, 0, 0, Math.round(latDeg * 1e7), Math.round(lonDeg * 1e7), altM],
      auth,
      false,
      undefined,
      undefined,
      { useInt: true, frame: MAV_FRAME_GLOBAL_RELATIVE_ALT_INT },
    );
  }

  async clearRoi(vehicleKey: VehicleKey, auth: AuthorizationContext): Promise<FlightControlResult> {
    return this.runFlightCommand(
      vehicleKey,
      'flight:roi:clear',
      197, // MAV_CMD_DO_SET_ROI_NONE
      [0, 0, 0, 0, 0, 0, 0],
      auth,
    );
  }

  async changeSpeed(
    vehicleKey: VehicleKey,
    speedMs: number,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    const parsed = SetSpeedSchema.safeParse({ speedMs });
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid speed: ${parsed.error.message}`);
    }
    // MAV_CMD_DO_CHANGE_SPEED: param1 = 1 (ground speed; PX4 ignores the type),
    // param2 = target m/s, param3 = -1 (leave throttle unchanged), param4-7 unused.
    return this.runFlightCommand(vehicleKey, 'flight:speed', 178, [1, speedMs, -1, 0, 0, 0, 0], auth);
  }

  async setHeading(
    vehicleKey: VehicleKey,
    angleDeg: number,
    speedDps: number,
    direction: 1 | -1,
    relative: boolean,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    const parsed = HeadingSchema.safeParse({ angleDeg, speedDps, direction, relative });
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid heading: ${parsed.error.message}`);
    }
    const spec = CONDITION_YAW_COMMAND_SPEC;
    const adapter = selectFirmwareAdapter(this.vehicles.getSession(vehicleKey).identity.autopilotCode);
    if (!adapter.getCommandSpecs().some((declared) => declared.command === spec.command)) {
      throw new GcsError('UNSUPPORTED', `${spec.name} is not supported by this firmware adapter.`);
    }
    // MAV_CMD_CONDITION_YAW: param1 angle °, param2 rate °/s, param3 direction (-1 ccw, 1 cw), param4 relative (0 absolute, 1 relative).
    return this.runFlightCommand(vehicleKey, 'flight:heading', spec.command, [angleDeg, speedDps, direction, relative ? 1 : 0, 0, 0, 0], auth);
  }

  async setHome(
    vehicleKey: VehicleKey,
    useCurrent: boolean,
    latDeg: number | undefined,
    lonDeg: number | undefined,
    altM: number | undefined,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    if (!useCurrent && (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg))) {
      throw new GcsError('VALIDATION_ERROR', 'Home latitude and longitude are required when not using the current position');
    }
    if (!useCurrent && (Math.abs(latDeg as number) > 90 || Math.abs(lonDeg as number) > 180)) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid home coordinates');
    }
    const homeAltM = useCurrent ? 0 : (altM ?? 0);
    if (!Number.isFinite(homeAltM) || homeAltM < -500 || homeAltM > 20000) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid home altitude');
    }
    // MAV_CMD_DO_SET_HOME: param1 = 1 use current position / 0 use param5-7 (lat °E7, lon °E7, alt in the frame).
    const MAV_FRAME_GLOBAL_RELATIVE_ALT_INT = 6;
    return this.runFlightCommand(
      vehicleKey,
      'flight:home',
      179,
      [
        useCurrent ? 1 : 0,
        0,
        0,
        0,
        useCurrent ? 0 : Math.round((latDeg as number) * 1e7),
        useCurrent ? 0 : Math.round((lonDeg as number) * 1e7),
        homeAltM,
      ],
      auth,
      false,
      undefined,
      undefined,
      { useInt: true, frame: MAV_FRAME_GLOBAL_RELATIVE_ALT_INT },
    );
  }

  async setFenceEnabled(
    vehicleKey: VehicleKey,
    enabled: boolean,
    blockMandatory: boolean,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    if (typeof blockMandatory !== 'boolean') {
      throw new GcsError('VALIDATION_ERROR', 'Invalid fence options');
    }
    // MAV_CMD_DO_FENCE_ENABLE: param1 = 0 disable / 1 enable, param2 = 1 requires mandatory fences
    // to be loaded before arming (PX4 ignores param2).
    return this.runFlightCommand(
      vehicleKey,
      enabled ? 'flight:fence:enable' : 'flight:fence:disable',
      207,
      [enabled ? 1 : 0, blockMandatory ? 1 : 0, 0, 0, 0, 0, 0],
      auth,
    );
  }

  async setGimbal(
    vehicleKey: VehicleKey,
    pitchDeg: number,
    rollDeg: number,
    yawDeg: number,
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    const parsed = GimbalSchema.safeParse({ pitchDeg, rollDeg, yawDeg });
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid gimbal angles: ${parsed.error.message}`);
    }
    // MAV_CMD_DO_MOUNT_CONTROL: param1 pitch °, param2 roll °, param3 yaw °, param7 mount mode 2 (MAVLINK_TARGETING).
    return this.runFlightCommand(vehicleKey, 'flight:gimbal', 205, [pitchDeg, rollDeg, yawDeg, 0, 0, 0, 2], auth);
  }

  async setVtolTransition(
    vehicleKey: VehicleKey,
    state: 'mc' | 'fw',
    auth: AuthorizationContext,
  ): Promise<FlightControlResult> {
    const parsed = VtolSchema.safeParse({ state });
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', 'VTOL state must be mc or fw');
    }
    // MAV_CMD_DO_VTOL_TRANSITION (3000): param1 MAV_VTOL_STATE, 3 = MC, 4 = FW; param2 0 = normal transition (never force/quadchute).
    return this.runFlightCommand(vehicleKey, `flight:vtol:${state}`, 3000, [state === 'fw' ? 4 : 3, 0, 0, 0, 0, 0, 0], auth);
  }

  /**
   * PX4 Follow Me target stream point (task 053): sends one FOLLOW_TARGET
   * message (fields per the repo's generated MAVLink definitions) carrying
   * only position. The caller streams this at ~1 Hz with fresh operator
   * fixes; stale or future timestamps are rejected here as well as in the UI.
   */
  async followTarget(
    vehicleKey: VehicleKey,
    latDeg: number,
    lonDeg: number,
    altM: number,
    timestampMs: number,
    auth: AuthorizationContext,
  ): Promise<{ sent: true }> {
    if (
      !Number.isFinite(latDeg) || Math.abs(latDeg) > 90 ||
      !Number.isFinite(lonDeg) || Math.abs(lonDeg) > 180 ||
      !Number.isFinite(altM) || altM < -500 || altM > 20000
    ) throw new GcsError('VALIDATION_ERROR', 'Invalid follow-target coordinates');
    const now = Date.now();
    if (!Number.isFinite(timestampMs) || timestampMs > now + 1000 || now - timestampMs > 5000)
      throw new GcsError('VALIDATION_ERROR', 'Follow target requires a fresh operator fix timestamp (within 5 s)');
    this.assertFlightControlAllowed(vehicleKey, 'flight:follow-target', auth);
    const session = this.vehicles.getSession(vehicleKey);
    // PX4 streams FOLLOW_TARGET in AUTO.FOLLOW_TARGET; ArduPilot's FOLLOW mode
    // steers from FOLLOW_TARGET updates streamed by the GCS.
    if (session.identity.firmwareFamily !== 'px4' && session.identity.firmwareFamily !== 'ardupilot')
      throw new GcsError('PRECONDITION_FAILED', 'FOLLOW_TARGET streaming is only supported for ArduPilot or PX4 vehicles');
    await this.router.sendMessage(session.identity.linkId, 'FOLLOW_TARGET', {
      timestamp: Math.floor(timestampMs),
      custom_state: 0,
      lat: Math.round(latDeg * 1e7),
      lon: Math.round(lonDeg * 1e7),
      alt: altM,
      vel: [0, 0, 0],
      acc: [0, 0, 0],
      attitude_q: [0, 0, 0, 0],
      rates: [0, 0, 0],
      position_cov: [0, 0, 0],
      est_capabilities: 1, // FOLLOW_TARGET_CAP_FLAGS_POS only
    });
    this.repos.appendAudit({
      action: 'flight:follow-target',
      vehicleKey,
      actor: auth.actor,
      authorized: true,
      outcome: 'sent',
      details: { latDeg, lonDeg, altM, timestampMs },
      createdAtMs: now,
    });
    return { sent: true };
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: this.security.getPolicy().allowFlightControlCommands ? 'enabled (policy)' : 'gated (safe default)',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
