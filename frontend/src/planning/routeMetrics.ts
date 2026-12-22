import { distance, bearingBetween } from './mission.ts';
export interface Waypoint {
  latDeg: number;
  lonDeg: number;
  altM?: number;
}

export function routeMetrics(items: readonly Waypoint[], index: number, homePoint: Waypoint, speedMps: number) {
  const point = items[index];
  const length = items.reduce((d, p, i) => (i ? d + distance(items[i - 1]!, p) : 0), 0);
  const seconds = speedMps > 0 ? length / speedMps : null;

  const prevPoint = point ? (index > 0 ? items[index - 1] : homePoint) : null;
  const segDist = point && prevPoint ? distance(prevPoint, point) : 0;
  const altDiff = point && prevPoint ? (point.altM ?? 0) - (prevPoint.altM ?? 0) : 0;
  const azimuth = point && prevPoint && segDist > 0.1 ? bearingBetween(prevPoint, point) : 0;
  const gradient = segDist > 0.1 ? (altDiff / segDist) * 100 : 0;
  const maxTelemDist = items.reduce((m, p) => Math.max(m, distance(homePoint, p)), 0);

  return { point, altDiff, azimuth, segDist, gradient, length, seconds, maxTelemDist };
}
