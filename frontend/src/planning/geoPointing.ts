// Geographic pointing: gimbal yaw/pitch that aims an aircraft at a ground
// point, spherical-earth approximation reusing mission.ts haversine/bearing.
// Altitudes must be in the SAME frame for both points (caller converts).
import { bearingBetween, distance } from './mission.ts';

export interface GeoPoint {
  latDeg: number;
  lonDeg: number;
  /** metres, same frame as the aircraft altitude */
  altM: number;
}

export interface GeoPointingResult {
  supported: boolean;
  reasons: string[];
  bearingDeg: number | null;
  distanceM: number | null;
  /** gimbal pitch: negative looks down, positive up; -90 directly below */
  pitchDeg: number | null;
  yawDeg: number | null;
}

function validPoint(p: GeoPoint): boolean {
  return (
    Number.isFinite(p.latDeg) && Math.abs(p.latDeg) <= 85 &&
    Number.isFinite(p.lonDeg) && Math.abs(p.lonDeg) <= 180 &&
    Number.isFinite(p.altM)
  );
}

export function computeGeoPointing(args: {
  aircraft: GeoPoint;
  target: GeoPoint;
  /** false when the payload/gimbal model is unknown — pointing is then unsupported */
  payloadKnown: boolean;
  /** fixed yaw offset between aircraft heading reference and gimbal zero, degrees */
  gimbalYawOffsetDeg?: number;
}): GeoPointingResult {
  const reasons: string[] = [];
  if (!args.payloadKnown)
    reasons.push('Gimbal payload is unknown; geographic pointing cannot be commanded or verified.');
  if (!validPoint(args.aircraft)) reasons.push('Aircraft position/altitude is invalid.');
  if (!validPoint(args.target)) reasons.push('Target position/altitude is invalid.');
  if (reasons.length)
    return { supported: false, reasons, bearingDeg: null, distanceM: null, pitchDeg: null, yawDeg: null };

  const distanceM = distance(args.aircraft, args.target);
  const dAlt = args.target.altM - args.aircraft.altM;
  const offset = args.gimbalYawOffsetDeg ?? 0;
  if (!Number.isFinite(offset))
    return { supported: false, reasons: ['Gimbal yaw offset must be finite.'], bearingDeg: null, distanceM: null, pitchDeg: null, yawDeg: null };

  if (distanceM < 1e-6) {
    const pitchDeg = dAlt > 0 ? 90 : dAlt < 0 ? -90 : -90;
    return {
      supported: true,
      reasons: ['Target is directly above/below the aircraft; yaw is undefined.'],
      bearingDeg: null,
      distanceM,
      pitchDeg,
      yawDeg: null,
    };
  }
  const bearingDeg = bearingBetween(args.aircraft, args.target);
  const pitchDeg = (Math.atan2(dAlt, distanceM) * 180) / Math.PI;
  const yawDeg = ((bearingDeg + offset) % 360 + 360) % 360;
  return { supported: true, reasons: [], bearingDeg, distanceM, pitchDeg, yawDeg };
}

export function validateGeoTarget(target: GeoPoint): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(target.latDeg) || Math.abs(target.latDeg) > 85) errors.push('Target latitude must be within ±85°.');
  if (!Number.isFinite(target.lonDeg) || Math.abs(target.lonDeg) > 180) errors.push('Target longitude must be within ±180°.');
  if (!Number.isFinite(target.altM)) errors.push('Target altitude must be finite (same frame as the aircraft).');
  return errors;
}
