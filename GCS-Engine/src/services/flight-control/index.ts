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
import type { SecurityManager } from '../../security/index.js';
import type { StorageRepositories } from '../../storage/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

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

/**
 * Flight Control & Mission Execution Service.
 * Intentionally separated from MissionDataService (data management) and strictly gated
 * by both AuthorizationContext and SecurityPolicy.allowFlightControlCommands (false by default).
 */
export class FlightControlService implements ManagedService {
  public readonly name = 'svc-flight-control';

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly router: MavlinkRouter,
    private readonly msCommands: CommandMicroservice,
    private readonly security: SecurityManager,
    private readonly repos: StorageRepositories,
    private readonly eventBus: TypedEventBus,
  ) {}

  private assertFlightControlAllowed(vehicleKey: VehicleKey, action: string, auth: AuthorizationContext): void {
    this.security.assertAuthorized(auth, action, vehicleKey);
    if (!this.security.getPolicy().allowFlightControlCommands) {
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
  ): Promise<FlightControlResult> {
    this.assertFlightControlAllowed(vehicleKey, action, auth);
    const session = this.vehicles.getSession(vehicleKey);
    const res = await this.msCommands.execute({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      command,
      params,
      idempotent: false,
    });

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

  async testMotor(key: VehicleKey, request: {
    motor: number; percent: number; durationMs: number; propellersRemoved: true;
  }, auth: AuthorizationContext) {
    const test = z.strictObject({
      motor: z.number().int().min(1).max(12),
      percent: z.number().positive().max(10),
      durationMs: z.number().int().min(100).max(2000),
      propellersRemoved: z.literal(true),
    }).parse(request);
    this.assertFlightControlAllowed(key, 'bench:motor', auth);
    const session = this.vehicles.getSession(key);
    if (!this.security.getPolicy().allowBenchOutputs || !this.security.isVehicleTrusted(key)) {
      throw new GcsError('UNAUTHORIZED', 'Bench outputs require separate enablement and a trusted vehicle');
    }
    this.security.assertBenchIdle(key);
    if (session.state.armed !== false || Date.now() - session.lastHeartbeatAtMs > 2000) {
      throw new GcsError('PRECONDITION_FAILED', 'A fresh, disarmed, idle vehicle is required');
    }
    const family = session.adapter.family;
    if (family !== 'ardupilot' && family !== 'px4') throw new GcsError('UNSUPPORTED', 'Unknown motor test protocol');
    const seconds = test.durationMs / 1000;
    const action = 'bench:motor:' + test.motor;
    this.security.setBenchBusyUntil(key, Infinity);
    try {
      return family === 'ardupilot'
        ? await this.runFlightCommand(key, action, 209, [test.motor, 0, test.percent, seconds, 1, 0], auth)
        : await this.runFlightCommand(key, action, 310, [test.percent / 100, seconds, 0, 0, test.motor], auth);
    } finally {
      this.security.setBenchBusyUntil(key, Date.now() + test.durationMs);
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
    await this.router.sendMessage(session.identity.linkId, 'MISSION_SET_CURRENT', {
      target_system: session.identity.systemId,
      target_component: session.identity.componentId,
      seq,
    });
    this.repos.appendAudit({
      action: 'mission:set_current',
      vehicleKey,
      actor: auth.actor,
      authorized: true,
      outcome: 'sent',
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
    return this.runFlightCommand(
      vehicleKey,
      'flight:goto',
      192, // MAV_CMD_DO_REPOSITION
      [-1, 1, 0, Number.NaN, latDeg, lonDeg, altM],
      auth,
    );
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
