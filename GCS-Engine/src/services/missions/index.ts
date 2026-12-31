import { validateWaypointFields } from './waypoints.js';
import { addHome, removeHome, verifyItems } from './transfer.js';
import {landingCheck} from './landing.js';
import { z } from 'zod';
import type { ManagedService } from '../../core/index.js';
import type { MavMissionItem, MissionMicroservice } from '../../microservices/index.js';
import {
  GcsError,
  type AuthorizationContext,
  type ServiceHealth,
  type VehicleKey,
} from '../../models/index.js';
import type { SecurityManager } from '../../security/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

// PX4 can emit MISSION_CURRENT with the new count in the upload ACK burst,
// before navigator accepts selection. Require a later matching status report.
const PX4_MISSION_SETTLE_MS = 250;

export type MissionPlanType = 'mission' | 'fence' | 'rally';

export interface MissionPlanItem {
  seq: number;
  frame: number;
  command: number;
  current: boolean;
  autocontinue: boolean;
  param1: number;
  param2: number;
  param3: number;
  param4: number | null;
  latDeg: number;
  lonDeg: number;
  altM: number;
}

const landingEnvelope=z.strictObject({
 tailwindMps:z.number().min(0).max(100),
 crosswindMps:z.number().min(0).max(100),
 maxTailwindMps:z.number().min(0).max(100),
 maxCrosswindMps:z.number().min(0).max(100),
 reserveM:z.number().min(0).max(10000),
});
const plannedHome = z.tuple([z.number().min(-90).max(90),z.number().min(-180).max(180),z.number().min(-1000).max(50000)]);

export interface MissionPlan {
  plannedHomePosition?: z.infer<typeof plannedHome>;
  landingEnvelope?:z.infer<typeof landingEnvelope>;
  type: MissionPlanType;
  items: MissionPlanItem[];
}

const MissionItemSchema = z.object({
  seq: z.number().int().min(0),
  frame: z.number().int().min(0).max(255),
  command: z.number().int().min(1).max(65535),
  current: z.boolean(),
  autocontinue: z.boolean(),
  param1: z.number().finite(),
  param2: z.number().finite(),
  param3: z.number().finite(),
  param4: z.number().finite().nullable(),
  latDeg: z.number().min(-90).max(90),
  lonDeg: z.number().min(-180).max(180),
  altM: z.number().min(-1000).max(50000),
});

const MissionPlanSchema = z.object({
  plannedHomePosition: plannedHome.optional(),
  landingEnvelope:landingEnvelope.optional(),
  type: z.enum(['mission', 'fence', 'rally']),
  items: z.array(MissionItemSchema).max(65535),
});

function planTypeToMav(type: MissionPlanType): number {
  return type === 'fence' ? 1 : type === 'rally' ? 2 : 0;
}

/**
 * Mission, Geofence, and Rally data engine.
 * Intentionally separated from mission execution / autonomous flight commands.
 */
export class MissionDataService implements ManagedService {
  public readonly name = 'svc-missions';
  private readonly cache = new WeakMap<object, Map<MissionPlanType, MissionPlan>>();

  private plans(key: VehicleKey) {
    const session = this.vehicles.getSession(key);
    let plans = this.cache.get(session);
    if (!plans) {
      plans = new Map();
      this.cache.set(session, plans);
    }
    return plans;
  }

  private requireSafeChange(key: VehicleKey) {
    const session = this.vehicles.getSession(key);
    const age = Date.now() - session.lastHeartbeatAtMs;
    if (!session.identity.trusted || session.state.armed !== false ||
        session.connectionStatus !== 'connected' || !(age >= 0 && age <= 3000))
      throw new GcsError('PRECONDITION_FAILED', 'Mission change requires a fresh trusted disarmed vehicle');
    return session;
  }

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly msMissions: MissionMicroservice,
    private readonly security: SecurityManager,
  ) {}

  validatePlan(plan: MissionPlan): void {
    const parsed = MissionPlanSchema.safeParse(plan);
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid mission plan: ${parsed.error.message}`);
    }
    for (let i = 0; i < plan.items.length; i++) {
      if (plan.items[i]!.seq !== i) {
        throw new GcsError(
          'VALIDATION_ERROR',
          `Mission item sequence mismatch at index ${i}: got ${plan.items[i]!.seq}`,
        );
      }
    }
  }

  getCachedMission(vehicleKey: VehicleKey, type: MissionPlanType = 'mission'): MissionPlan | null {
    const session = this.vehicles.findSession(vehicleKey);
    if (!session || session.connectionStatus === 'disconnected') return null;
    return structuredClone(this.cache.get(session)?.get(type) ?? null);
  }

  checkLanding(key: VehicleKey, plan: MissionPlan) {
    this.validatePlan(plan);
    return landingCheck(plan, this.vehicles.getSession(key));
  }

  async uploadMission(vehicleKey: VehicleKey, plan: MissionPlan, auth: AuthorizationContext): Promise<void> {
    this.security.assertAuthorized(auth, `mission_upload:${plan.type}`, vehicleKey);
    this.validatePlan(plan);
    const session = this.requireSafeChange(vehicleKey);
    landingCheck(plan, session);
    if (session.identity.firmwareFamily === 'ardupilot') validateWaypointFields(plan, session.identity.mavType);
    const caps = session.identity.capabilities;
    if (plan.type === 'fence' && caps && !caps.missionFence && session.adapter.family !== 'ardupilot') {
      throw new GcsError('UNSUPPORTED', 'Vehicle does not advertise mission fence capability');
    }
    if (plan.type === 'rally' && caps && !caps.missionRally && session.adapter.family !== 'ardupilot') {
      throw new GcsError('UNSUPPORTED', 'Vehicle does not advertise rally point capability');
    }
    const usesTerrainFrame = plan.items.some((it) => it.frame === 10 || it.frame === 11);
    if (usesTerrainFrame && caps && !caps.terrain) {
      throw new GcsError('UNSUPPORTED', 'Vehicle does not advertise terrain-relative mission frame capability');
    }

    const mType = planTypeToMav(plan.type);
    const mavItems: MavMissionItem[] = plan.items.map((it) => ({
      seq: it.seq,
      frame: it.command === 189 && session.identity.firmwareFamily === 'px4' ? 2 : it.frame,
      command: it.command,
      current: it.current ? 1 : 0,
      autocontinue: it.autocontinue ? 1 : 0,
      param1: it.param1,
      param2: it.param2,
      param3: it.param3,
      param4:
        it.param4 ??
        (it.command === 189 || (session.identity.firmwareFamily === 'ardupilot' && ![16, 17, 21, 22].includes(it.command))
          ? 0
          : Number.NaN),
      x: Math.round(it.latDeg * 1e7),
      y: Math.round(it.lonDeg * 1e7),
      z: it.altM,
      missionType: mType,
    }));

    const reserveHome = plan.type === 'mission' && session.identity.firmwareFamily === 'ardupilot';
    const preferInt = session.adapter.family === 'px4' || (caps?.missionInt ?? session.adapter.family === 'ardupilot');
    const target = {
      vehicleKey, linkId: session.identity.linkId, targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId, missionType: mType,
    };
    const items = reserveHome ? addHome(mavItems) : mavItems;
    this.plans(vehicleKey).delete(plan.type);
    await this.msMissions.upload({ ...target, items, preferInt });
    const checkSession = () => {
      if (session.connectionStatus === 'disconnected' || this.vehicles.getSession(vehicleKey) !== session)
        throw new GcsError('CONFLICT', 'Controller changed during mission transfer');
    };
    checkSession();
    let readback: MavMissionItem[];
    try {
      readback = await this.msMissions.download(target);
    } catch (error) {
      throw new GcsError('PROTOCOL_ERROR', 'Upload acknowledged but readback failed. Inspect before use. ' +
        (error instanceof Error ? error.message : ''));
    }
    checkSession();
    verifyItems(mavItems, reserveHome ? removeHome(readback) : readback, !preferInt, reserveHome);
    if (plan.type === 'mission' && session.identity.firmwareFamily === 'px4') {
      session.px4MissionLoad = {
        count: plan.items.length,
        earliestReportAtMs: Date.now() + PX4_MISSION_SETTLE_MS,
        ready: false,
      };
    }
    this.plans(vehicleKey).set(plan.type, structuredClone(plan));
  }

  async downloadMission(vehicleKey: VehicleKey, type: MissionPlanType = 'mission'): Promise<MissionPlan> {
    const session = this.vehicles.getSession(vehicleKey);
    const wire = await this.msMissions.download({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      missionType: planTypeToMav(type),
    });
    if (session.connectionStatus === 'disconnected' || this.vehicles.getSession(vehicleKey) !== session)
      throw new GcsError('CONFLICT', 'Controller changed during mission download');
    const mavItems = type === 'mission' && session.identity.firmwareFamily === 'ardupilot' ? removeHome(wire) : wire;

    const plan: MissionPlan = {
      type,
      items: mavItems.map((it) => ({
        seq: it.seq,
        frame: it.frame,
        command: it.command,
        current: it.current !== 0,
        autocontinue: it.autocontinue !== 0,
        param1: it.param1,
        param2: it.param2,
        param3: it.param3,
        param4: Number.isNaN(it.param4) ? null : it.param4,
        latDeg: it.x * 1e-7,
        lonDeg: it.y * 1e-7,
        altM: it.z,
      })),
    };
    this.validatePlan(plan);
    this.plans(vehicleKey).set(type, structuredClone(plan));
    return plan;
  }

  async clearMission(vehicleKey: VehicleKey, type: MissionPlanType, auth: AuthorizationContext): Promise<void> {
    this.security.assertAuthorized(auth, `mission_clear:${type}`, vehicleKey);
    const session = this.requireSafeChange(vehicleKey);
    this.plans(vehicleKey).delete(type);
    await this.msMissions.clear({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      missionType: planTypeToMav(type),
    });
    if (this.requireSafeChange(vehicleKey) !== session)
      throw new GcsError('CONFLICT', 'Controller changed during mission clear');
    const remaining = await this.downloadMission(vehicleKey, type);
    if (type === 'mission' && !remaining.items.length) session.px4MissionLoad = null;
    if (remaining.items.length) throw new GcsError('PROTOCOL_ERROR', 'Clear acknowledged but items remain');
  }

  exportJson(plan: MissionPlan): string {
    this.validatePlan(plan);
    return JSON.stringify(plan, null, 2);
  }

  importJson(jsonText: string): MissionPlan {
    const parsed = JSON.parse(jsonText) as MissionPlan;
    this.validatePlan(parsed);
    return parsed;
  }

  exportWpl(plan: MissionPlan): string {
    this.validatePlan(plan);
    const lines = ['QGC WPL 110'];
    const home = plan.type === 'mission' ? plan.plannedHomePosition : undefined;
    const offset = home ? 1 : 0;
    if (home) lines.push([0,1,0,16,0,0,0,0,...home,1].join('\t'));
    for (const it of plan.items) {
      lines.push(
        [
          it.seq + offset,
          it.current ? 1 : 0,
          it.frame,
          it.command,
          it.command === 177 ? it.param1 + offset : it.param1,
          it.param2,
          it.param3,
          it.param4 ?? 'NaN',
          it.latDeg,
          it.lonDeg,
          it.altM,
          it.autocontinue ? 1 : 0,
        ].join('\t'),
      );
    }
    return lines.join('\n') + '\n';
  }

  importWpl(wplText: string, type: MissionPlanType = 'mission', firstRow?: 'home' | 'action'): MissionPlan {
    const lines = wplText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
    if (lines.length === 0 || !lines[0]!.startsWith('QGC WPL')) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid WPL header (expected QGC WPL 110)');
    }
    const items: MissionPlanItem[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i]!.split(/\s+/);
      if (cols.length !== 12 || !['0','1'].includes(cols[1]!) || !['0','1'].includes(cols[11]!)) {
        throw new GcsError('VALIDATION_ERROR', `Malformed WPL row at line ${i + 1}`);
      }
      items.push({
        seq: Number(cols[0]),
        current: Number(cols[1]) !== 0,
        frame: Number(cols[2]),
        command: Number(cols[3]),
        param1: Number(cols[4]),
        param2: Number(cols[5]),
        param3: Number(cols[6]),
        param4: cols[7]?.toLowerCase() === 'nan' ? null : Number(cols[7]),
        latDeg: Number(cols[8]),
        lonDeg: Number(cols[9]),
        altM: Number(cols[10]),
        autocontinue: Number(cols[11]) !== 0,
      });
    }
    this.validatePlan({ type, items });
    const first = items[0];
    const ambiguous = type === 'mission' && first?.command === 16 && [0, 5].includes(first.frame);
    if (ambiguous && !firstRow)
      throw new GcsError('VALIDATION_ERROR', 'Choose whether the first global waypoint is home or an action');
    if (firstRow !== 'home') return { type, items };
    if (!ambiguous || items.length < 2)
      throw new GcsError('VALIDATION_ERROR', 'Expected a global home followed by at least one action');
    const actions = items.slice(1).map((item, seq) => {
      if (item.command !== 177) return { ...item, seq };
      if (!Number.isInteger(item.param1) || item.param1 < 1 || item.param1 >= items.length)
        throw new GcsError('VALIDATION_ERROR', 'Jump must reference an action after home');
      return { ...item, seq, param1: item.param1 - 1 };
    });
    return { type, items: actions, plannedHomePosition: [first.latDeg, first.lonDeg, first.altM] };
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: 'Session-scoped mission cache',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
