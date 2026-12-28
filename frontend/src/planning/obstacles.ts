import type { Waypoint } from './routeMetrics.ts';
export type MapPoint = [longitude: number, latitude: number];
interface Obstacle {
  ring: MapPoint[];
  height: number | null;
  radius?: number;
  linear?: boolean;
}
export interface ObstacleLayer {
  skipped?: number;
  buildings: (Obstacle & { height: number; estimated?: boolean })[];
  unknown?: Obstacle[];
  obstacles?: Obstacle[];
  bounds?: ReturnType<typeof routeBounds>;
}
interface Sample extends Waypoint {
  d: number;
  ground: number;
  planned: number;
}

export function routeBounds(points: Waypoint[]) {
  if (!points.length || points.some((p) => !Number.isFinite(p.latDeg) || !Number.isFinite(p.lonDeg)))
    throw Error('Check route coordinates.');
  const x = points.map((p) => p.lonDeg),
    y = points.map((p) => p.latDeg);
  return {
    west: Math.min(...x) - 0.001,
    east: Math.max(...x) + 0.001,
    south: Math.min(...y) - 0.001,
    north: Math.max(...y) + 0.001,
  };
}
function inside([x, y]: MapPoint, ring: MapPoint[]) {
  let hit = false;
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = ring[i - 1]!,
      [c, d] = ring[i]!;
    if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) hit = !hit;
  }
  return hit;
}
const side = ([x, y]: MapPoint, [u, v]: MapPoint, [a, b]: MapPoint) => (u - x) * (b - y) - (v - y) * (a - x);
function overlaps(a: MapPoint, b: MapPoint, c: MapPoint, d: MapPoint) {
  return ([0, 1] as const).every(
    (i) => Math.max(a[i], b[i]) >= Math.min(c[i], d[i]) && Math.min(a[i], b[i]) <= Math.max(c[i], d[i]),
  );
}
function nearPoint(p: MapPoint, a: MapPoint, b: MapPoint, xScale: number) {
  const dx = (b[0] - a[0]) * xScale,
    dy = (b[1] - a[1]) * 111195;
  const x = (p[0] - a[0]) * xScale,
    y = (p[1] - a[1]) * 111195;
  const t = Math.max(0, Math.min(1, (dx * x + dy * y) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - dx * t, y - dy * t);
}
function crosses(a: MapPoint, b: MapPoint, ring: MapPoint[], width: number, linear: boolean) {
  const scale = 111195 * Math.cos((Math.max(Math.abs(a[1]), Math.abs(b[1])) * Math.PI) / 180);

  if (!linear && (inside(a, ring) || inside(b, ring))) return true;
  return ring.some((d, i) => {
    if (!i) return false;
    const c = ring[i - 1]!;
    if (
      width > 0 &&
      Math.min(
        nearPoint(a, c, d, scale),
        nearPoint(b, c, d, scale),
        nearPoint(c, a, b, scale),
        nearPoint(d, a, b, scale),
      ) <= width
    )
      return true;
    return overlaps(a, b, c, d) && side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
  });
}
// Test every segment, including footprints narrower than the terrain sampling interval.
export function checkBuildings(
  samples: Sample[],
  layer: ObstacleLayer,
  margin: number,
  vertical = false,
  lateral = 0,
) {
  if (layer.skipped) throw Error('Incomplete obstacle coverage. Repair or replace the skipped features.');
  if (!Number.isFinite(lateral) || lateral < 0 || lateral > 1000)
    throw Error('Use a horizontal buffer from 0 to 1000 m.');
  const scale = 111195 * Math.cos((Math.max(0, ...samples.map((p) => Math.abs(p.latDeg))) * Math.PI) / 180);
  const bounds = layer.bounds;
  if (
    bounds &&
    samples.some(
      (p) =>
        p.lonDeg - lateral / scale < bounds.west ||
        p.lonDeg + lateral / scale > bounds.east ||
        p.latDeg - lateral / 111195 < bounds.south ||
        p.latDeg + lateral / 111195 > bounds.north,
    )
  )
    throw Error('Route outside building query. Fetch the updated area.');
  const hits = [];
  for (const { ring, height, radius = 0, linear = false } of [
    ...layer.buildings,
    ...(layer.unknown ?? []),
    ...(layer.obstacles ?? []),
  ]) {
    const width = radius + lateral;
    const x = ring.map((p) => p[0]),
      y = ring.map((p) => p[1]);
    const west = Math.min(...x) - width / scale,
      east = Math.max(...x) + width / scale,
      south = Math.min(...y) - width / 111195,
      north = Math.max(...y) + width / 111195;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1]!,
        b = samples[i]!;
      if (
        Math.max(a.lonDeg, b.lonDeg) < west ||
        Math.min(a.lonDeg, b.lonDeg) > east ||
        Math.max(a.latDeg, b.latDeg) < south ||
        Math.min(a.latDeg, b.latDeg) > north
      )
        continue;
      const end: MapPoint = [b.lonDeg, b.latDeg];
      const pad = vertical && i === samples.length - 1 && crosses(end, end, ring, width, linear);
      const clearance =
        (pad ? b.ground : Math.min(a.planned, b.planned)) - Math.max(a.ground, b.ground) - (height ?? 0);
      if ((height === null || clearance < margin) && crosses([a.lonDeg, a.latDeg], end, ring, width, linear)) {
        hits.push({ distance: a.d, height, clearance });
        break;
      }
    }
  }
  return hits;
}
