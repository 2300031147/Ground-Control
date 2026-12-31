// Orbit/loiter plan shaping: parameter validation against caller-supplied
// limits (firmware-specific bounds stay with the caller), a preview circle,
// and a capability gate. No mission is created here.
import { CMD, commandAvailability, type FirmwareFamily, type VehicleKind } from './missionCommands.ts';

export type OrbitDirection = 'cw' | 'ccw';
export type OrbitCenterSource = 'aircraft' | 'map' | 'manual';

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

/** Distance to the selected centre at which the aircraft counts as arrived. */
export function orbitArrivalToleranceM(radiusM: number): number {
  const base = Number.isFinite(radiusM) && radiusM > 0 ? radiusM * 0.1 : 5;
  return Math.min(Math.max(base, 5), 25);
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
