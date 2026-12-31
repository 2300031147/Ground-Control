// MAVLink mission command metadata. IDs/names/params follow MAV_CMD in
// common.xml (clean-room table built from the generated definitions in
// mavlink-master). Note two ids the task list had transposed:
// CONDITION_DISTANCE is 114 (113 is CONDITION_CHANGE_ALT) and
// DO_REPEAT_RELAY is 182 (185 is DO_FLIGHTTERMINATION).
import type { MissionItem } from './mission.ts';

export type FirmwareFamily = 'ardupilot' | 'px4' | 'unknown';
export type VehicleKind = 'copter' | 'plane' | 'vtol' | 'rover' | 'boat' | 'sub' | 'unknown';

export interface MissionCommandContext {
  firmwareFamily: FirmwareFamily;
  vehicleKind: VehicleKind;
  /** Synced parameter values, used for servo-output conflict checks when available. */
  params?: Readonly<Record<string, number>>;
}

function inRange(start: number, end: number): number[] {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

const ARDUPILOT_FLIGHT_CRITICAL = new Set([
  1, 4, 19, 21, 70, 73, 74, 75, 76, 77, 78, 79, 80,
  ...inRange(33, 40),
  ...inRange(82, 87),
]);
const PX4_FLIGHT_CRITICAL = new Set([...inRange(101, 112), ...inRange(201, 208)]);

export function servoOutputFunction(
  ctx: Pick<MissionCommandContext, 'firmwareFamily' | 'params'>,
  instance: number,
): number | undefined {
  if (!ctx.params) return undefined;
  const name =
    ctx.firmwareFamily === 'ardupilot'
      ? `SERVO${instance}_FUNCTION`
      : ctx.firmwareFamily === 'px4'
        ? instance <= 8
          ? `PWM_MAIN_FUNC${instance}`
          : `PWM_AUX_FUNC${instance - 8}`
        : null;
  if (!name) return undefined;
  const raw = ctx.params[name];
  return raw !== undefined && Number.isFinite(raw) ? raw : undefined;
}

export function isFlightCriticalServoFunction(family: FirmwareFamily, fn: number): boolean {
  if (family === 'ardupilot') return ARDUPILOT_FLIGHT_CRITICAL.has(fn);
  if (family === 'px4') return PX4_FLIGHT_CRITICAL.has(fn);
  return false;
}

export interface CommandParamSpec {
  index: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  name: string;
  unit?: string;
  min?: number;
  max?: number;
  integer?: boolean;
  /** param carries a meaning other than lat/lon/alt for location commands */
  required?: boolean;
}

export type CommandCategory = 'navigation' | 'condition' | 'do' | 'jump';

export interface CommandMeta {
  id: number;
  name: string;
  category: CommandCategory;
  hasLocation: boolean;
  description: string;
  params: CommandParamSpec[];
  families: FirmwareFamily[];
  vehicleKinds?: VehicleKind[];
  dangerous?: boolean;
}

export interface CommandIssue {
  code: string;
  message: string;
  paramIndex?: number;
}

export interface MissionCommandValidation {
  errors: CommandIssue[];
  warnings: CommandIssue[];
}

const BOTH: FirmwareFamily[] = ['ardupilot', 'px4'];
const AIR: VehicleKind[] = ['copter', 'plane', 'vtol'];

const locParams: CommandParamSpec[] = [
  { index: 5, name: 'Latitude/X' },
  { index: 6, name: 'Longitude/Y' },
  { index: 7, name: 'Altitude/Z', unit: 'm' },
];

export const MISSION_COMMANDS: readonly CommandMeta[] = [
  {
    id: 16, name: 'NAV_WAYPOINT', category: 'navigation', hasLocation: true,
    description: 'Fly to waypoint; hold/accep­tance/pass radii, yaw on arrival.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Hold time', unit: 's', min: 0, max: 3600 },
      { index: 2, name: 'Acceptance radius', unit: 'm', min: 0, max: 10000 },
      { index: 3, name: 'Pass radius', unit: 'm', min: 0, max: 10000 },
      { index: 4, name: 'Yaw', unit: 'deg', min: 0, max: 360 },
      ...locParams,
    ],
  },
  {
    id: 17, name: 'NAV_LOITER_UNLIM', category: 'navigation', hasLocation: true,
    description: 'Loiter unlimited around position; signed radius sets direction.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 3, name: 'Radius', unit: 'm', min: -10000, max: 10000 },
      { index: 4, name: 'Yaw', unit: 'deg', min: 0, max: 360 },
      ...locParams,
    ],
  },
  {
    id: 18, name: 'NAV_LOITER_TURNS', category: 'navigation', hasLocation: true,
    description: 'Loiter for a fixed number of turns.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Turns', min: 1, max: 1000, integer: true, required: true },
      { index: 2, name: 'Heading required (bool)', integer: true, min: 0, max: 1 },
      { index: 3, name: 'Radius', unit: 'm', min: -10000, max: 10000 },
      { index: 4, name: 'Exit tangential (bool)', integer: true, min: 0, max: 1 },
      ...locParams,
    ],
  },
  {
    id: 19, name: 'NAV_LOITER_TIME', category: 'navigation', hasLocation: true,
    description: 'Loiter for a fixed duration.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Time', unit: 's', min: 0, max: 86400, required: true },
      { index: 2, name: 'Heading required (bool)', integer: true, min: 0, max: 1 },
      { index: 3, name: 'Radius', unit: 'm', min: -10000, max: 10000 },
      { index: 4, name: 'Exit tangential (bool)', integer: true, min: 0, max: 1 },
      ...locParams,
    ],
  },
  {
    id: 20, name: 'NAV_RETURN_TO_LAUNCH', category: 'navigation', hasLocation: false,
    description: 'Return to launch/home.',
    families: BOTH, vehicleKinds: AIR,
    params: [],
  },
  {
    id: 21, name: 'NAV_LAND', category: 'navigation', hasLocation: true,
    description: 'Land at position (abort altitude = param1).',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Abort altitude', unit: 'm', min: 0 },
      { index: 2, name: 'Land mode', integer: true, min: 0, max: 4 },
      { index: 4, name: 'Yaw angle', unit: 'deg', min: 0, max: 360 },
      ...locParams,
    ],
  },
  {
    id: 22, name: 'NAV_TAKEOFF', category: 'navigation', hasLocation: true,
    description: 'Take off to altitude.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Pitch', unit: 'deg', min: 0, max: 90 },
      { index: 4, name: 'Yaw', unit: 'deg', min: 0, max: 360 },
      ...locParams,
    ],
  },
  {
    id: 31, name: 'NAV_LOITER_TO_ALT', category: 'navigation', hasLocation: true,
    description: 'Loiter while climbing/descending to altitude (PX4 fixed-wing/VTOL).',
    families: ['px4'], vehicleKinds: ['plane', 'vtol'],
    params: [
      { index: 1, name: 'Heading required (bool)', integer: true, min: 0, max: 1 },
      { index: 2, name: 'Radius', unit: 'm', min: 1, max: 10000, required: true },
      { index: 4, name: 'Exit tangential (bool)', integer: true, min: 0, max: 1 },
      ...locParams,
    ],
  },
  {
    id: 84, name: 'NAV_VTOL_TAKEOFF', category: 'navigation', hasLocation: true,
    description: 'VTOL takeoff and transition toward the transition heading.',
    families: BOTH, vehicleKinds: ['vtol'],
    params: [
      { index: 4, name: 'Yaw angle', unit: 'deg', min: 0, max: 360 },
      ...locParams,
    ],
  },
  {
    id: 85, name: 'NAV_VTOL_LAND', category: 'navigation', hasLocation: true,
    description: 'VTOL land (back-transition then descend).',
    families: BOTH, vehicleKinds: ['vtol'],
    params: [
      { index: 3, name: 'Approach altitude', unit: 'm', min: 0 },
      { index: 4, name: 'Yaw', unit: 'deg', min: 0, max: 360 },
      ...locParams,
    ],
  },
  {
    id: 93, name: 'NAV_DELAY', category: 'condition', hasLocation: false,
    description: 'Delay before a wall-clock time (param2-4 = hour/min/sec).',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Delay', unit: 's', min: 0, max: 86400 },
      { index: 2, name: 'Hour', integer: true, min: 0, max: 23 },
      { index: 3, name: 'Minute', integer: true, min: 0, max: 59 },
      { index: 4, name: 'Second', integer: true, min: 0, max: 59 },
    ],
  },
  {
    id: 94, name: 'NAV_PAYLOAD_PLACE', category: 'navigation', hasLocation: true,
    description: 'Descend to place a payload, then climb back.',
    families: BOTH, vehicleKinds: ['copter'],
    params: [{ index: 1, name: 'Max descent', unit: 'm', min: 0, max: 1000 }, ...locParams],
  },
  {
    id: 112, name: 'CONDITION_DELAY', category: 'condition', hasLocation: false,
    description: 'Block the mission for a duration.',
    families: BOTH, vehicleKinds: AIR,
    params: [{ index: 1, name: 'Delay', unit: 's', min: 0, max: 3600, required: true }],
  },
  {
    id: 113, name: 'CONDITION_CHANGE_ALT', category: 'condition', hasLocation: false,
    description: 'Change altitude at a rate (param7 = target altitude).',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Rate', unit: 'm/s', min: 0.1, max: 20, required: true },
      { index: 7, name: 'Altitude', unit: 'm' },
    ],
  },
  {
    id: 114, name: 'CONDITION_DISTANCE', category: 'condition', hasLocation: false,
    description: 'Block until the previous leg has covered the distance.',
    families: BOTH, vehicleKinds: AIR,
    params: [{ index: 1, name: 'Distance', unit: 'm', min: 0, max: 100000, required: true }],
  },
  {
    id: 115, name: 'CONDITION_YAW', category: 'condition', hasLocation: false,
    description: 'Rotate in place to an absolute/relative yaw.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Angle', unit: 'deg', min: 0, max: 360, required: true },
      { index: 2, name: 'Angular speed', unit: 'deg/s', min: 0, max: 360 },
      { index: 3, name: 'Direction', integer: true, min: 0, max: 2 },
      { index: 4, name: 'Relative (bool)', integer: true, min: 0, max: 1 },
    ],
  },
  {
    id: 177, name: 'DO_JUMP', category: 'jump', hasLocation: false,
    description: 'Jump to a sequence number (ArduPilot) or tag (PX4) param1 times param2; -1 = forever.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Target number', integer: true, min: 1, required: true },
      { index: 2, name: 'Repeat count', integer: true, min: -1, max: 100000, required: true },
    ],
  },
  {
    id: 178, name: 'DO_CHANGE_SPEED', category: 'condition', hasLocation: false,
    description: 'Change ground/air speed (type 0=ground,1=air,2=climb,3=descent).',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Speed type', integer: true, min: 0, max: 3 },
      { index: 2, name: 'Speed', unit: 'm/s', min: 0.1, max: 100, required: true },
      { index: 3, name: 'Throttle', unit: '%', min: -1, max: 100 },
    ],
  },
  {
    id: 181, name: 'DO_SET_RELAY', category: 'do', hasLocation: false,
    description: 'Set a relay output instance on/off.',
    families: ['ardupilot'], vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Instance', integer: true, min: 0, max: 15, required: true },
      { index: 2, name: 'Setting', integer: true, min: 0, max: 1, required: true },
    ],
  },
  {
    id: 182, name: 'DO_REPEAT_RELAY', category: 'do', hasLocation: false,
    description: 'Toggle a relay N times with a period.',
    families: ['ardupilot'], vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Instance', integer: true, min: 0, max: 15, required: true },
      { index: 2, name: 'Count', integer: true, min: 1, max: 1000, required: true },
      { index: 3, name: 'Time', unit: 's', min: 0.01, max: 3600, required: true },
    ],
  },
  {
    id: 183, name: 'DO_SET_SERVO', category: 'do', hasLocation: false,
    description: 'Set a servo output to a PWM value (microseconds).',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Instance', integer: true, min: 1, max: 16, required: true },
      { index: 2, name: 'PWM', unit: 'us', min: 500, max: 2500, required: true },
    ],
  },
  {
    id: 184, name: 'DO_REPEAT_SERVO', category: 'do', hasLocation: false,
    description: 'Cycle a servo output N times at a period.',
    families: ['ardupilot'], vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Instance', integer: true, min: 1, max: 16, required: true },
      { index: 2, name: 'PWM', unit: 'us', min: 500, max: 2500, required: true },
      { index: 3, name: 'Count', integer: true, min: 1, max: 1000, required: true },
      { index: 4, name: 'Time', unit: 's', min: 0.01, max: 3600, required: true },
    ],
  },
  {
    id: 185, name: 'DO_FLIGHTTERMINATION', category: 'do', hasLocation: false,
    description: 'Terminate flight. Dangerous: ends the mission immediately.',
    families: BOTH, vehicleKinds: AIR, dangerous: true,
    params: [{ index: 1, name: 'Terminate (bool)', integer: true, min: 0, max: 1, required: true }],
  },
  {
    id: 203, name: 'DO_DIGICAM_CONTROL', category: 'do', hasLocation: false,
    description: 'Legacy digital camera control (ArduPilot); PX4 uses IMAGE_START_CAPTURE.',
    families: ['ardupilot'], vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Session control', integer: true, min: 0, max: 1 },
      { index: 5, name: 'Shoot command', integer: true, min: 0, max: 1 },
    ],
  },
  {
    id: 205, name: 'DO_MOUNT_CONTROL', category: 'do', hasLocation: false,
    description: 'Point a fixed mount/gimbal (target-mode dependent).',
    families: ['ardupilot'], vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Pitch', unit: 'deg', min: -180, max: 180 },
      { index: 2, name: 'Roll', unit: 'deg', min: -180, max: 180 },
      { index: 3, name: 'Yaw', unit: 'deg', min: -180, max: 360 },
      { index: 7, name: 'Mount mode', integer: true, min: 0, max: 8 },
    ],
  },
  {
    id: 206, name: 'DO_SET_CAM_TRIGG_DIST', category: 'do', hasLocation: false,
    description: 'Trigger camera every N metres.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Distance', unit: 'm', min: 0, max: 100000, required: true },
      { index: 2, name: 'Shutter integration', unit: 'ms', min: 0, max: 10000 },
      { index: 3, name: 'Trigger immediately (bool)', integer: true, min: 0, max: 1 },
      { index: 4, name: 'Target camera id', integer: true, min: 0, max: 255 },
    ],
  },
  {
    id: 601, name: 'DO_JUMP_TAG', category: 'jump', hasLocation: false,
    description: 'Marks a tagged jump target; reached normally, jumped to by DO_JUMP with this tag.',
    families: BOTH, vehicleKinds: AIR,
    params: [
      { index: 1, name: 'Tag', integer: true, min: 1, required: true },
      { index: 2, name: 'Repeat count (ignored here)', integer: true, min: -1 },
    ],
  },
];

let byId: Map<number, CommandMeta> | undefined;
export function getCommandMeta(id: number): CommandMeta | undefined {
  byId ??= new Map(MISSION_COMMANDS.map((c) => [c.id, c]));
  return byId.get(id);
}

export function isSupportedCommand(id: number): boolean {
  return getCommandMeta(id) !== undefined;
}

/** Unsupported commands are kept opaque: preserved verbatim, never dropped. */
export function isOpaqueCommand(id: number): boolean {
  return !isSupportedCommand(id);
}

export function commandAvailability(
  id: number,
  ctx: MissionCommandContext,
): { available: boolean; reasons: string[] } {
  const meta = getCommandMeta(id);
  if (!meta) return { available: false, reasons: [`Command ${id} is not in the supported table; it is preserved as opaque.`] };
  const reasons: string[] = [];
  if (ctx.firmwareFamily !== 'unknown' && !meta.families.includes(ctx.firmwareFamily))
    reasons.push(`${meta.name} is not available for ${ctx.firmwareFamily} firmware`);
  if (ctx.vehicleKind !== 'unknown' && meta.vehicleKinds && !meta.vehicleKinds.includes(ctx.vehicleKind))
    reasons.push(`${meta.name} is not available for ${ctx.vehicleKind} vehicles`);
  return { available: reasons.length === 0, reasons };
}

function paramValue(item: MissionItem, index: number): unknown {
  return item[`param${index}` as 'param1'];
}

/** Deep-preserving clone: every field of an (opaque) item survives a round trip. */
export function preserveMissionItem(item: MissionItem): MissionItem {
  return structuredClone(item);
}

export function validateMissionCommand(
  item: MissionItem,
  ctx: MissionCommandContext,
): MissionCommandValidation {
  const errors: CommandIssue[] = [];
  const warnings: CommandIssue[] = [];
  if (!Number.isFinite(item.command)) {
    errors.push({ code: 'missing-command', message: 'Mission item has no finite command id.' });
    return { errors, warnings };
  }
  const meta = getCommandMeta(item.command);
  if (!meta) {
    warnings.push({
      code: 'unsupported-opaque',
      message: `Command ${item.command} is not understood by this planner; it will be preserved verbatim and not interpreted.`,
    });
    return { errors, warnings };
  }
  for (const reason of commandAvailability(item.command, ctx).reasons)
    errors.push({ code: 'unavailable', message: reason });
  if (meta.dangerous)
    warnings.push({ code: 'dangerous', message: `${meta.name} terminates flight when executed.` });

  if (meta.hasLocation) {
    const { latDeg, lonDeg, altM } = item;
    if (!Number.isFinite(latDeg) || Math.abs(latDeg!) > 85)
      errors.push({ code: 'invalid-latitude', message: `${meta.name} needs a latitude within ±85°.` });
    if (!Number.isFinite(lonDeg) || Math.abs(lonDeg!) > 180)
      errors.push({ code: 'invalid-longitude', message: `${meta.name} needs a longitude within ±180°.` });
    if (!Number.isFinite(altM))
      errors.push({ code: 'invalid-altitude', message: `${meta.name} needs a finite altitude.` });
  }

  for (const spec of meta.params) {
    if (spec.index >= 5) continue; // location params checked above (or param7 target alt)
    const raw = paramValue(item, spec.index);
    const value = raw == null ? undefined : Number(raw);
    if (raw != null && !Number.isFinite(value)) {
      errors.push({ code: 'param-not-finite', message: `${meta.name} param${spec.index} (${spec.name}) is not a finite number.`, paramIndex: spec.index });
      continue;
    }
    if (value === undefined) {
      if (spec.required)
        errors.push({ code: 'param-required', message: `${meta.name} param${spec.index} (${spec.name}) is required.`, paramIndex: spec.index });
      continue;
    }
    if (spec.integer && !Number.isInteger(value))
      errors.push({ code: 'param-not-integer', message: `${meta.name} param${spec.index} (${spec.name}) must be an integer.`, paramIndex: spec.index });
    if (spec.min !== undefined && value < spec.min)
      errors.push({ code: 'param-below-min', message: `${meta.name} param${spec.index} (${spec.name}) must be >= ${spec.min}${spec.unit ? ' ' + spec.unit : ''}.`, paramIndex: spec.index });
    if (spec.max !== undefined && value > spec.max)
      errors.push({ code: 'param-above-max', message: `${meta.name} param${spec.index} (${spec.name}) must be <= ${spec.max}${spec.unit ? ' ' + spec.unit : ''}.`, paramIndex: spec.index });
  }

  if (item.command === 17 || item.command === 18 || item.command === 19 || item.command === 31) {
    const r = Number(paramValue(item, item.command === 31 ? 2 : 3));
    if (Number.isFinite(r) && r === 0) {
      const code = item.command === 31 ? 'param-required' : 'radius-zero';
      errors.push({ code, message: `${meta.name} loiter radius must be non-zero (sign sets direction).` });
    }
  }
  if (item.command === 177) {
    const repeats = Number(paramValue(item, 2));
    if (repeats === -1)
      warnings.push({ code: 'infinite-jump', message: 'DO_JUMP repeats forever (-1); the mission will loop until changed by the operator.' });
  }
  if ((item.command === 183 || item.command === 184) && ctx.params) {
    const instance = Number(paramValue(item, 1));
    if (Number.isInteger(instance) && instance >= 1 && instance <= 16) {
      const fn = servoOutputFunction(ctx, instance);
      if (fn === undefined)
        warnings.push({
          code: 'servo-assignment-unknown',
          message: `${meta.name} targets servo ${instance}, whose output function is not in the synced parameters; confirm it is not a flight-control output.`,
          paramIndex: 1,
        });
      else if (isFlightCriticalServoFunction(ctx.firmwareFamily, fn))
        errors.push({
          code: 'servo-flight-critical',
          message: `${meta.name} targets servo ${instance}, assigned to flight-critical function ${fn}; use a non-critical output.`,
          paramIndex: 1,
        });
      else
        warnings.push({
          code: 'servo-override',
          message: `${meta.name} overrides servo ${instance} (function ${fn}) during the mission.`,
          paramIndex: 1,
        });
    }
  }
  return { errors, warnings };
}

export const CMD = {
  NAV_WAYPOINT: 16, NAV_LOITER_UNLIM: 17, NAV_LOITER_TURNS: 18, NAV_LOITER_TIME: 19,
  NAV_RETURN_TO_LAUNCH: 20, NAV_LAND: 21, NAV_TAKEOFF: 22, NAV_LOITER_TO_ALT: 31,
  NAV_VTOL_TAKEOFF: 84, NAV_VTOL_LAND: 85, NAV_DELAY: 93, NAV_PAYLOAD_PLACE: 94,
  CONDITION_DELAY: 112, CONDITION_CHANGE_ALT: 113, CONDITION_DISTANCE: 114, CONDITION_YAW: 115,
  DO_JUMP: 177, DO_CHANGE_SPEED: 178, DO_SET_RELAY: 181, DO_REPEAT_RELAY: 182,
  DO_SET_SERVO: 183, DO_REPEAT_SERVO: 184, DO_FLIGHTTERMINATION: 185,
  DO_DIGICAM_CONTROL: 203, DO_MOUNT_CONTROL: 205, DO_SET_CAM_TRIGG_DIST: 206, DO_JUMP_TAG: 601,
} as const;
