// Orbit/loiter plan shaping: parameter validation against caller-supplied
// limits (firmware-specific bounds stay with the caller), a preview circle,
// and a capability gate. No mission is created here.
import { CMD, commandAvailability, type FirmwareFamily, type VehicleKind } from './missionCommands.ts';
import { ardupilotModeClass } from './flightModeOptions.ts';

export type OrbitDirection = 'cw' | 'ccw';
export type OrbitCenterSource = 'aircraft' | 'map' | 'manual';

/**
 * ArduCopter 4.7.3 AC_Circle.cpp: AC_CIRCLE_RADIUS_MAX_M = 2000 m, and the
 * legacy CIRCLE_RADIUS parameter is capped at the same radius in centimetres.
 * Limits are keyed by firmware radius parameter instead of a UI constant.
 */
export const CIRCLE_RADIUS_PARAM_LIMITS: Record<
  CircleRadiusParamName,
  { unit: 'm' | 'cm'; maxRaw: number; maxRadiusM: number }
> = {
  CIRCLE_RADIUS_M: { unit: 'm', maxRaw: 2000, maxRadiusM: 2000 },
  CIRCLE_RADIUS: { unit: 'cm', maxRaw: 200000, maxRadiusM: 2000 },
};

export function orbitLimitsFor(radiusParam: CircleRadiusParamName | null): OrbitLimits {
  const maxRadiusM = radiusParam
    ? CIRCLE_RADIUS_PARAM_LIMITS[radiusParam].maxRadiusM
    : CIRCLE_RADIUS_PARAM_LIMITS.CIRCLE_RADIUS_M.maxRadiusM;
  return {
    minRadiusM: 1,
    maxRadiusM,
    minAltitudeM: 0,
    maxAltitudeM: 10000,
  };
}

export interface OrbitLimits {
  minRadiusM: number;
  maxRadiusM: number;
  minAltitudeM: number;
  maxAltitudeM: number;
  /** point budget for generated previews */
  maxPoints?: number;
}

export interface OrbitPreviewSummary {
  valid: boolean;
  errors: string[];
  warnings: string[];
  radiusM: number;
  altitudeM: number;
  direction: OrbitDirection;
  circumferenceM: number | null;
  pointCount: number | null;
  points: OrbitPreviewPoint[];
}

export interface OrbitPlanParams {
  center: { latDeg: number; lonDeg: number };
  radiusM: number;
  altitudeM: number;
  direction: OrbitDirection;
}

export interface OrbitValidation {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface OrbitPreviewPoint {
  latDeg: number;
  lonDeg: number;
  altM: number;
  bearingDeg: number;
}

const METERS_PER_DEG = 111195;
const rad = (d: number) => (d * Math.PI) / 180;
export const DEFAULT_MAX_ORBIT_POINTS = 720;

export function validateOrbitLimits(limits: OrbitLimits): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(limits.minRadiusM) || limits.minRadiusM <= 0) errors.push('minRadiusM must be > 0.');
  if (!Number.isFinite(limits.maxRadiusM) || limits.maxRadiusM < limits.minRadiusM) errors.push('maxRadiusM must be >= minRadiusM.');
  if (!Number.isFinite(limits.minAltitudeM) || limits.minAltitudeM < 0) errors.push('minAltitudeM must be >= 0.');
  if (!Number.isFinite(limits.maxAltitudeM) || limits.maxAltitudeM < limits.minAltitudeM) errors.push('maxAltitudeM must be >= minAltitudeM.');
  if (limits.maxPoints !== undefined && (!Number.isInteger(limits.maxPoints) || limits.maxPoints < 1))
    errors.push('maxPoints must be a positive integer.');
  return errors;
}

export function validateOrbitPlan(plan: OrbitPlanParams, limits: OrbitLimits): OrbitValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  errors.push(...validateOrbitLimits(limits));
  const { latDeg, lonDeg } = plan.center;
  if (!Number.isFinite(latDeg) || Math.abs(latDeg) > 85) errors.push('Orbit centre latitude must be within ±85°.');
  if (!Number.isFinite(lonDeg) || Math.abs(lonDeg) > 180) errors.push('Orbit centre longitude must be within ±180°.');
  if (!Number.isFinite(plan.radiusM) || plan.radiusM <= 0) errors.push('Orbit radius must be > 0 m.');
  else {
    if (plan.radiusM < limits.minRadiusM) errors.push(`Orbit radius ${plan.radiusM} m is below the ${limits.minRadiusM} m minimum.`);
    if (plan.radiusM > limits.maxRadiusM) errors.push(`Orbit radius ${plan.radiusM} m exceeds the ${limits.maxRadiusM} m maximum.`);
    if (plan.radiusM < 5) warnings.push('Orbit radius under 5 m is likely unflyable; check the turn-rate limit.');
  }
  if (!Number.isFinite(plan.altitudeM)) errors.push('Orbit altitude must be finite.');
  else {
    if (plan.altitudeM < limits.minAltitudeM) errors.push(`Orbit altitude ${plan.altitudeM} m is below the ${limits.minAltitudeM} m minimum.`);
    if (plan.altitudeM > limits.maxAltitudeM) errors.push(`Orbit altitude ${plan.altitudeM} m exceeds the ${limits.maxAltitudeM} m maximum.`);
  }
  if (plan.direction !== 'cw' && plan.direction !== 'ccw') errors.push("Orbit direction must be 'cw' or 'ccw'.");
  return { valid: errors.length === 0, errors, warnings };
}

export function orbitPreviewCount(plan: OrbitPlanParams, limits: OrbitLimits, spacingM?: number): number {
  const max = limits.maxPoints ?? DEFAULT_MAX_ORBIT_POINTS;
  const circumference = 2 * Math.PI * plan.radiusM;
  const bySpacing = spacingM !== undefined ? Math.ceil(circumference / spacingM) : 72;
  const count = Math.max(12, bySpacing);
  if (count > max) throw new Error(`Orbit preview needs ${count} points, over the ${max}-point cap.`);
  return count;
}

/**
 * CIRCLE_RATE value for the selected direction (task 052). Official ArduPilot
 * Copter documentation (circle-mode): "A positive value means rotate
 * clockwise, a negative means counter clockwise." The magnitude is preserved
 * from the synced parameter; an absent/non-finite/zero synced rate yields
 * null so callers never invent a rate.
 */
export function circleRateForDirection(
  syncedRate: number | null | undefined,
  direction: OrbitDirection,
): number | null {
  if (typeof syncedRate !== 'number' || !Number.isFinite(syncedRate) || syncedRate === 0) return null;
  const magnitude = Math.abs(syncedRate);
  return direction === 'cw' ? magnitude : -magnitude;
}

/**
 * ArduPilot CIRCLE_RADIUS is stored in centimetres (official ArduCopter
 * Circle Mode docs), while orbit plans use metres.
 */
export const CIRCLE_RADIUS_CM_PER_M = 100;

export function circleRadiusMetersFromParam(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value / CIRCLE_RADIUS_CM_PER_M;
}

export function circleRadiusParamFromMeters(radiusM: number): number {
  if (!Number.isFinite(radiusM) || radiusM <= 0) throw new Error('Orbit radius must be > 0 m.');
  return Math.round(radiusM * CIRCLE_RADIUS_CM_PER_M);
}

/**
 * ArduPilot 4.7 replaced CIRCLE_RADIUS (centimetres) with CIRCLE_RADIUS_M
 * (metres). A synced parameter set carries whichever the firmware exposes;
 * prefer the metre parameter when both are present.
 */
export type CircleRadiusParamName = 'CIRCLE_RADIUS_M' | 'CIRCLE_RADIUS';

export interface SyncedCircleRadius {
  meters: number | null;
  param: CircleRadiusParamName | null;
  raw: number | null;
}

export function syncedCircleRadius(params: Record<string, unknown> | null | undefined): SyncedCircleRadius {
  const p = params ?? {};
  const metres = p.CIRCLE_RADIUS_M;
  if (typeof metres === 'number' && Number.isFinite(metres) && metres >= 0) {
    return { meters: metres, param: 'CIRCLE_RADIUS_M', raw: metres };
  }
  const cm = p.CIRCLE_RADIUS;
  if (typeof cm === 'number' && Number.isFinite(cm) && cm >= 0) {
    return { meters: cm / CIRCLE_RADIUS_CM_PER_M, param: 'CIRCLE_RADIUS', raw: cm };
  }
  return { meters: null, param: null, raw: null };
}

export function circleRadiusRawFromMeters(param: CircleRadiusParamName, radiusM: number): number {
  if (!Number.isFinite(radiusM) || radiusM <= 0) throw new Error('Orbit radius must be > 0 m.');
  return param === 'CIRCLE_RADIUS_M'
    ? Math.round(radiusM * 10) / 10
    : Math.round(radiusM * CIRCLE_RADIUS_CM_PER_M);
}

/**
 * CIRCLE_OPTIONS bit 2 (value 4): "Start at center rather than on perimeter"
 * (ArduCopter circle-mode documentation). With the bit set, entering CIRCLE
 * orbits the vehicle's current position; with it clear, the centre is
 * projected CIRCLE_RADIUS ahead of the vehicle, so arriving at the selected
 * centre first would orbit the wrong point.
 */
export const CIRCLE_OPTIONS_INIT_AT_CENTER = 1 << 2;

export function circleStartsAtCenter(options: number | null | undefined): boolean | null {
  if (typeof options !== 'number' || !Number.isFinite(options)) return null;
  return (Math.trunc(options) & CIRCLE_OPTIONS_INIT_AT_CENTER) !== 0;
}

/** Distance to the selected centre at which the aircraft counts as arrived. */
export function orbitArrivalToleranceM(radiusM: number): number {
  const base = Number.isFinite(radiusM) && radiusM > 0 ? radiusM * 0.1 : 5;
  return Math.min(Math.max(base, 5), 25);
}

export function orbitArrivalAltitudeToleranceM(altitudeM: number): number {
  const base = Number.isFinite(altitudeM) && altitudeM > 0 ? altitudeM * 0.1 : 5;
  return Math.min(Math.max(base, 5), 25);
}

export interface OrbitParamConditions {
  radiusM: number | null;
  radiusParam: CircleRadiusParamName | null;
  rate: number | null;
  startsAtCenter: boolean | null;
}

export function readOrbitParamConditions(params: Record<string, unknown> | null | undefined): OrbitParamConditions {
  const p = params ?? {};
  const radius = syncedCircleRadius(p);
  const rate = typeof p.CIRCLE_RATE === 'number' && Number.isFinite(p.CIRCLE_RATE) ? p.CIRCLE_RATE : null;
  const options = typeof p.CIRCLE_OPTIONS === 'number' && Number.isFinite(p.CIRCLE_OPTIONS) ? p.CIRCLE_OPTIONS : null;
  return { radiusM: radius.meters, radiusParam: radius.param, rate, startsAtCenter: circleStartsAtCenter(options) };
}

/**
 * Reasons the controller's synced orbit parameters cannot fly the plan.
 * Any entry blocks execution until parameters are applied while disarmed.
 */
export function orbitParamBlockers(
  conditions: OrbitParamConditions,
  plan: { radiusM: number; direction: OrbitDirection },
): string[] {
  const blockers: string[] = [];
  if (conditions.radiusM === null || conditions.radiusParam === null) {
    blockers.push('CIRCLE radius parameter is not synced; sync parameters so the controller radius matches the plan.');
  } else if (Math.abs(conditions.radiusM - plan.radiusM) > 0.5) {
    blockers.push(
      `Controller ${conditions.radiusParam} is ${conditions.radiusM.toFixed(1)} m but the plan is ${plan.radiusM} m; apply orbit parameters while disarmed first.`,
    );
  }
  if (conditions.rate === null || conditions.rate === 0) {
    blockers.push('CIRCLE_RATE is not synced or zero; the orbit direction cannot be confirmed.');
  } else if ((conditions.rate > 0) !== (plan.direction === 'cw')) {
    blockers.push(
      `Controller CIRCLE_RATE sign is ${conditions.rate > 0 ? 'clockwise' : 'counter-clockwise'} but the plan is ${plan.direction.toUpperCase()}; apply orbit parameters while disarmed first.`,
    );
  }
  if (conditions.startsAtCenter === null) {
    blockers.push('CIRCLE_OPTIONS is not synced; cannot confirm Circle starts at the current position (bit 2). Sync parameters first.');
  } else if (!conditions.startsAtCenter) {
    blockers.push(
      'CIRCLE_OPTIONS bit 2 (start at centre) is clear: Circle projects its centre one radius ahead, so it would not orbit the selected centre. Apply orbit parameters while disarmed to set the bit.',
    );
  }
  return blockers;
}

export interface OrbitArrivalPosition {
  latDeg: number;
  lonDeg: number;
  /** Altitude above home (DO_REPOSITION uses the relative-altitude frame). */
  relativeAltM: number | null;
}

export interface OrbitArrivalCheck {
  reached: boolean;
  horizontalM: number;
  verticalM: number | null;
}

export function evaluateOrbitArrival(
  position: OrbitArrivalPosition,
  center: { latDeg: number; lonDeg: number },
  altitudeM: number,
  radiusM: number,
  horizontalDistance: (a: { latDeg: number; lonDeg: number }, b: { latDeg: number; lonDeg: number }) => number,
): OrbitArrivalCheck {
  const horizontalM = horizontalDistance(position, center);
  const verticalM =
    position.relativeAltM === null || !Number.isFinite(position.relativeAltM)
      ? null
      : Math.abs(position.relativeAltM - altitudeM);
  const reached =
    Number.isFinite(horizontalM) &&
    horizontalM <= orbitArrivalToleranceM(radiusM) &&
    verticalM !== null &&
    verticalM <= orbitArrivalAltitudeToleranceM(altitudeM);
  return { reached, horizontalM, verticalM };
}

/** ArduCopter CIRCLE orbits the selected centre; ArduPlane CIRCLE does not. */
export function orbitExecutionEligible(firmwareFamily: string | undefined, mavType: number | undefined): {
  eligible: boolean;
  reason: string | null;
} {
  if (firmwareFamily !== 'ardupilot')
    return { eligible: false, reason: 'Orbit execution here is ArduCopter-only; PX4 uses mission loiter items.' };
  const modeClass = ardupilotModeClass(mavType);
  if (modeClass === 'copter') return { eligible: true, reason: null };
  if (modeClass === 'plane')
    return {
      eligible: false,
      reason:
        'ArduPlane CIRCLE is a failsafe loiter with no selectable centre or radius; it does not fly the planned orbit.',
    };
  return { eligible: false, reason: 'Orbit execution requires an ArduCopter multirotor.' };
}

/** Preview circle points (not mission items): the closed orbit path. */
export function generateOrbitPreview(plan: OrbitPlanParams, limits: OrbitLimits, spacingM?: number): OrbitPreviewPoint[] {
  const { valid, errors } = validateOrbitPlan(plan, limits);
  if (!valid) throw new Error(errors.join(' '));
  if (spacingM !== undefined && (!Number.isFinite(spacingM) || spacingM <= 0)) throw new Error('Preview spacing must be > 0 m.');
  const count = orbitPreviewCount(plan, limits, spacingM);
  const sign = plan.direction === 'cw' ? 1 : -1;
  const dLonScale = METERS_PER_DEG * Math.cos(rad(plan.center.latDeg));
  return Array.from({ length: count }, (_, i) => {
    const bearingDeg = ((sign * ((360 * i) / count)) % 360 + 360) % 360;
    const a = rad(bearingDeg);
    return {
      latDeg: plan.center.latDeg + (plan.radiusM * Math.cos(a)) / METERS_PER_DEG,
      lonDeg: plan.center.lonDeg + (plan.radiusM * Math.sin(a)) / dLonScale,
      altM: plan.altitudeM,
      bearingDeg,
    };
  });
}

/** Non-throwing summary of orbit preview geometry for UI display. */
export function describeOrbitPreview(
  plan: OrbitPlanParams,
  limits: OrbitLimits,
  spacingM?: number,
): OrbitPreviewSummary {
  const { valid, errors, warnings } = validateOrbitPlan(plan, limits);
  if (!valid) {
    return {
      valid: false,
      errors,
      warnings,
      radiusM: plan.radiusM,
      altitudeM: plan.altitudeM,
      direction: plan.direction,
      circumferenceM: Number.isFinite(plan.radiusM) && plan.radiusM > 0 ? 2 * Math.PI * plan.radiusM : null,
      pointCount: null,
      points: [],
    };
  }
  try {
    const points = generateOrbitPreview(plan, limits, spacingM);
    return {
      valid: true,
      errors: [],
      warnings,
      radiusM: plan.radiusM,
      altitudeM: plan.altitudeM,
      direction: plan.direction,
      circumferenceM: 2 * Math.PI * plan.radiusM,
      pointCount: points.length,
      points,
    };
  } catch (err) {
    return {
      valid: false,
      errors: [err instanceof Error ? err.message : 'Unable to generate orbit preview.'],
      warnings,
      radiusM: plan.radiusM,
      altitudeM: plan.altitudeM,
      direction: plan.direction,
      circumferenceM: 2 * Math.PI * plan.radiusM,
      pointCount: null,
      points: [],
    };
  }
}

export interface OrbitCapability {
  supported: boolean;
  reasons: string[];
}

/** Orbit = NAV_LOITER_UNLIM (17) availability for this firmware/vehicle. */
export function orbitCapability(args: {
  firmwareFamily: FirmwareFamily;
  vehicleKind: VehicleKind;
}): OrbitCapability {
  const { available, reasons } = commandAvailability(CMD.NAV_LOITER_UNLIM, args);
  return { supported: available, reasons: available ? [] : reasons };
}
