// Circular survey: waypoints around a centre. Points are plain NAV_WAYPOINT
// (16) items via terrain.ts waypoint(), so they drop into the existing
// mission/terrain pipeline unchanged. Bearing convention: 0 = north of the
// centre, increasing clockwise; 'cw' increases the bearing, 'ccw' decreases it.
import { waypoint } from './terrain.ts';
import type { MissionItem } from './mission.ts';

export type SurveyDirection = 'cw' | 'ccw';

export interface CircularSurveyParams {
  center: { latDeg: number; lonDeg: number };
  radiusM: number;
  /** Desired along-track spacing; the achieved spacing is circumference/count. */
  spacingM?: number;
  altitudeM: number;
  direction?: SurveyDirection;
  startHeadingDeg?: number;
  maxPoints?: number;
}

export interface CircularSurveyPoint {
  latDeg: number;
  lonDeg: number;
  altM: number;
  bearingDeg: number;
}

export interface SurveyBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface CircularSurveyResult {
  items: MissionItem[];
  points: CircularSurveyPoint[];
  count: number;
  circumferenceM: number;
  actualSpacingM: number;
  bounds: SurveyBounds;
  direction: SurveyDirection;
}

export const DEFAULT_MAX_CIRCULAR_POINTS = 1000;
const METERS_PER_DEG = 111195;
const rad = (d: number) => (d * Math.PI) / 180;

export function validateCircularSurveyParams(p: CircularSurveyParams): string[] {
  const errors: string[] = [];
  const { latDeg, lonDeg } = p.center;
  if (!Number.isFinite(latDeg) || Math.abs(latDeg) > 85) errors.push('Centre latitude must be within ±85°.');
  if (!Number.isFinite(lonDeg) || Math.abs(lonDeg) > 180) errors.push('Centre longitude must be within ±180°.');
  if (!Number.isFinite(p.radiusM) || p.radiusM <= 0) errors.push('Radius must be > 0 m.');
  if (p.spacingM !== undefined && (!Number.isFinite(p.spacingM) || p.spacingM <= 0))
    errors.push('Spacing must be > 0 m when given.');
  if (!Number.isFinite(p.altitudeM) || p.altitudeM <= 0) errors.push('Altitude must be > 0 m.');
  if (p.direction !== undefined && p.direction !== 'cw' && p.direction !== 'ccw')
    errors.push("Direction must be 'cw' or 'ccw'.");
  if (p.startHeadingDeg !== undefined && !Number.isFinite(p.startHeadingDeg))
    errors.push('Start heading must be finite.');
  if (p.maxPoints !== undefined && (!Number.isInteger(p.maxPoints) || p.maxPoints < 1))
    errors.push('maxPoints must be a positive integer.');
  return errors;
}

function pointCountFor(radiusM: number, spacingM: number | undefined, maxPoints: number): number {
  const circumference = 2 * Math.PI * radiusM;
  const desired = spacingM !== undefined ? Math.floor(circumference / spacingM) : 36;
  const count = Math.max(8, desired);
  if (count > maxPoints)
    throw new Error(
      `Circular survey needs ${count} points at this radius/spacing, over the ${maxPoints}-point cap. Increase spacing or raise maxPoints.`,
    );
  return count;
}

export function previewCircularSurvey(p: CircularSurveyParams): {
  count: number;
  circumferenceM: number;
  actualSpacingM: number;
  bounds: SurveyBounds;
  direction: SurveyDirection;
} {
  const errors = validateCircularSurveyParams(p);
  if (errors.length) throw new Error(errors.join(' '));
  const direction = p.direction ?? 'cw';
  const circumferenceM = 2 * Math.PI * p.radiusM;
  const count = pointCountFor(p.radiusM, p.spacingM, p.maxPoints ?? DEFAULT_MAX_CIRCULAR_POINTS);
  const dLat = p.radiusM / METERS_PER_DEG;
  const dLon = p.radiusM / (METERS_PER_DEG * Math.cos(rad(p.center.latDeg)));
  // The circle always reaches the full radius in every direction from the
  // centre regardless of start heading/direction, so bounds are exact.
  return {
    count,
    circumferenceM,
    actualSpacingM: circumferenceM / count,
    bounds: {
      north: p.center.latDeg + dLat,
      south: p.center.latDeg - dLat,
      east: p.center.lonDeg + dLon,
      west: p.center.lonDeg - dLon,
    },
    direction,
  };
}

export function generateCircularSurvey(p: CircularSurveyParams): CircularSurveyResult {
  const errors = validateCircularSurveyParams(p);
  if (errors.length) throw new Error(errors.join(' '));
  const direction = p.direction ?? 'cw';
  const sign = direction === 'cw' ? 1 : -1;
  const start = p.startHeadingDeg ?? 0;
  const { count, circumferenceM, actualSpacingM, bounds } = previewCircularSurvey(p);
  const dLonScale = METERS_PER_DEG * Math.cos(rad(p.center.latDeg));
  const points: CircularSurveyPoint[] = [];
  for (let i = 0; i < count; i++) {
    const bearingDeg = ((start + sign * ((360 * i) / count)) % 360 + 360) % 360;
    const a = rad(bearingDeg);
    points.push({
      latDeg: p.center.latDeg + (p.radiusM * Math.cos(a)) / METERS_PER_DEG,
      lonDeg: p.center.lonDeg + (p.radiusM * Math.sin(a)) / dLonScale,
      altM: p.altitudeM,
      bearingDeg,
    });
  }
  const items: MissionItem[] = points.map((pt, i) => ({
    ...waypoint(pt.latDeg, pt.lonDeg, pt.altM),
    seq: i,
  }));
  return { items, points, count, circumferenceM, actualSpacingM, bounds, direction };
}
