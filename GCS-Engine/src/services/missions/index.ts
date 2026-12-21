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
export interface MissionPlan {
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
  private readonly cache = new Map<string, MissionPlan>();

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
    return this.cache.get(`${vehicleKey}:${type}`) ?? null;
  }

  checkLanding(key: VehicleKey, plan: MissionPlan) {
    this.validatePlan(plan);
    return landingCheck(plan, this.vehicles.getSession(key));
  }

  async uploadMission(vehicleKey: VehicleKey, plan: MissionPlan, auth: AuthorizationContext): Promise<void> {
    this.security.assertAuthorized(auth, `mission_upload:${plan.type}`, vehicleKey);
    this.validatePlan(plan);
    const session = this.vehicles.getSession(vehicleKey);

    if (
      landingCheck(plan, session) &&
      (!session.identity.trusted ||
        session.state.armed !== false ||
        session.connectionStatus !== 'connected' ||
        Date.now() - session.lastHeartbeatAtMs > 3000)
    )
      throw new GcsError('PRECONDITION_FAILED', 'Landing upload requires a fresh trusted disarmed aircraft');
    const caps = session.identity.capabilities;
    if (plan.type === 'fence' && caps && !caps.missionFence && session.adapter.family !== 'ardupilot') {
      throw new GcsError('UNSUPPORTED', 'Vehicle does not advertise mission fence capability');
    }
    if (plan.type === 'rally' && caps && !caps.missionRally && session.adapter.family !== 'ardupilot') {
      throw new GcsError('UNSUPPORTED', 'Vehicle does not advertise rally point capability');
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
        (it.command === 189 || (session.identity.firmwareFamily === 'ardupilot' && [84, 85].includes(it.command))
          ? 0
          : Number.NaN),
      x: Math.round(it.latDeg * 1e7),
      y: Math.round(it.lonDeg * 1e7),
      z: it.altM,
      missionType: mType,
    }));

    // ArduPlane reserves wire index zero for home. Do not drop the approach
    // from a standalone pattern or the initial VTOL takeoff on transfer.
    if (
      plan.type === 'mission' &&
      session.identity.firmwareFamily === 'ardupilot' &&
      [1, 19, 20, 21, 22, 23, 24].includes(session.identity.mavType) &&
      [21, 85].includes(mavItems.at(-1)?.command ?? 0) &&
      (mavItems.length === 2 ||
        mavItems[0]?.command === 84 ||
        (mavItems.length === 3 && mavItems[0]?.command === 189))
    ) {
      if (mavItems.some((i) => i.command === 177))
        throw new GcsError('VALIDATION_ERROR', 'Include an explicit home row before using jump indices');
      mavItems.forEach((item) => item.seq++);
      mavItems.unshift({
        ...mavItems[0]!,
        seq: 0,
        command: 16,
        frame: 0,
        current: 0,
        x: 0,
        y: 0,
        z: 0,
        param4: 0,
      });
    }
    await this.msMissions.upload({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      missionType: mType,
      items: mavItems,
      preferInt: caps?.missionInt || session.identity.firmwareFamily === 'px4',
    });
    this.cache.set(`${vehicleKey}:${plan.type}`, plan);
  }

  async downloadMission(vehicleKey: VehicleKey, type: MissionPlanType = 'mission'): Promise<MissionPlan> {
    const session = this.vehicles.getSession(vehicleKey);
    const mavItems = await this.msMissions.download({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      missionType: planTypeToMav(type),
    });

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
    this.cache.set(`${vehicleKey}:${type}`, plan);
    return plan;
  }

  async clearMission(vehicleKey: VehicleKey, type: MissionPlanType, auth: AuthorizationContext): Promise<void> {
    this.security.assertAuthorized(auth, `mission_clear:${type}`, vehicleKey);
    const session = this.vehicles.getSession(vehicleKey);
    await this.msMissions.clear({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      missionType: planTypeToMav(type),
    });
    this.cache.set(`${vehicleKey}:${type}`, { type, items: [] });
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
    for (const it of plan.items) {
      lines.push(
        [
          it.seq,
          it.current ? 1 : 0,
          it.frame,
          it.command,
          it.param1,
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

  importWpl(wplText: string, type: MissionPlanType = 'mission'): MissionPlan {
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
      if (cols.length < 12) {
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
    const plan: MissionPlan = { type, items };
    this.validatePlan(plan);
    return plan;
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `${this.cache.size} cached plans`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
