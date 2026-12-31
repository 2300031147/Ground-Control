import type { Waypoint } from './routeMetrics.ts';
export type MapPoint = [longitude: number, latitude: number];
interface Obstacle {
  ring: MapPoint[];
  height: number | null;
  radius?: number;
  linear?: boolean;
  estimated?: boolean;
}
export type ObstacleEvidence = 'validated' | 'estimated' | 'unknown-height';
export interface ObstacleHit {
  distance: number;
  height: number | null;
  clearance: number;
  evidence: ObstacleEvidence;
}
export interface ObstacleCheck {
  hits: ObstacleHit[];
  // Estimated-height features inside the checked corridor that passed only
  // because their estimated height left enough margin. Callers must not
  // present such a pass as fully validated obstacle clearance.
  estimatedNearPass: number;
}
export interface ObstacleLayer {
  skipped?: number;
  buildings: (Obstacle & { height: number; estimated?: boolean })[];
  unknown?: Obstacle[];
  obstacles?: Obstacle[];
  bounds?: ReturnType<typeof routeBounds>;
  // Provenance for coverage reporting. Fetched layers carry verified query
  // bounds; imported files have no geographic completeness guarantee.
  source?: 'overpass' | 'file' | 'unknown';
  loadedAtMs?: number;
}
export const OBSTACLE_DATA_STALE_MS = 7 * 24 * 60 * 60 * 1000;
export interface ObstacleCoverageReport {
  status: 'complete' | 'partial' | 'unavailable';
  problems: string[];
  counts: { buildings: number; estimated: number; unknown: number; obstacles: number; skipped: number };
  bounded: boolean;
  source: string;
  ageMs: number | null;
  stale: boolean;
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
export function checkBuildingsDetailed(
  samples: Sample[],
  layer: ObstacleLayer,
  margin: number,
  vertical = false,
  lateral = 0,
): ObstacleCheck {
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
  const hits: ObstacleHit[] = [];
  let estimatedNearPass = 0;
  for (const { ring, height, radius = 0, linear = false, estimated = false } of [
    ...layer.buildings,
    ...(layer.unknown ?? []),
    ...(layer.obstacles ?? []),
  ]) {
    const evidence: ObstacleEvidence = height === null ? 'unknown-height' : estimated ? 'estimated' : 'validated';
    let crossed = false,
      hit = false;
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
      if (crosses([a.lonDeg, a.latDeg], end, ring, width, linear)) {
        crossed = true;
        if (height === null || clearance < margin) {
          hits.push({ distance: a.d, height, clearance, evidence });
          hit = true;
          break;
        }
      }
    }
    if (crossed && !hit && evidence === 'estimated') estimatedNearPass++;
  }
  return { hits, estimatedNearPass };
}

export function checkBuildings(
  samples: Sample[],
  layer: ObstacleLayer,
  margin: number,
  vertical = false,
  lateral = 0,
): ObstacleHit[] {
  return checkBuildingsDetailed(samples, layer, margin, vertical, lateral).hits;
}

// Dataset completeness for display alongside any pass result. A pass is only
// ever 'complete' when the layer was fetched for verified bounds covering
// the whole route, nothing was skipped, and the data is fresh; everything
// else is partial or unavailable and must not be read as obstacle-free.
export function obstacleCoverage(
  layer: ObstacleLayer,
  points: { latDeg: number; lonDeg: number }[],
  lateral = 0,
  nowMs = Date.now(),
): ObstacleCoverageReport {
  const skipped = layer.skipped ?? 0;
  const counts = {
    buildings: layer.buildings.length,
    estimated: layer.buildings.filter((b) => b.estimated).length,
    unknown: layer.unknown?.length ?? 0,
    obstacles: layer.obstacles?.length ?? 0,
    skipped,
  };
  const problems: string[] = [];
  let status: ObstacleCoverageReport['status'] = 'complete';
  if (skipped > 0) {
    status = 'unavailable';
    problems.push(skipped + ' feature(s) were skipped during import; obstacle data is incomplete.');
  }
  const bounds = layer.bounds;
  if (!bounds) {
    if (status === 'complete') status = 'partial';
    problems.push('No verified geographic coverage bounds; unmapped areas are unchecked, not obstacle-free.');
  } else if (points.length) {
    const scale = 111195 * Math.cos((Math.max(0, ...points.map((p) => Math.abs(p.latDeg))) * Math.PI) / 180);
    const outside = points.some(
      (p) =>
        p.lonDeg - lateral / scale < bounds.west ||
        p.lonDeg + lateral / scale > bounds.east ||
        p.latDeg - lateral / 111195 < bounds.south ||
        p.latDeg + lateral / 111195 > bounds.north,
    );
    if (outside) {
      status = 'unavailable';
      problems.push('Route extends outside the fetched obstacle area; fetch the updated area.');
    }
  }
  const ageMs =
    typeof layer.loadedAtMs === 'number' && Number.isFinite(layer.loadedAtMs) ? Math.max(0, nowMs - layer.loadedAtMs) : null;
  const stale = ageMs !== null && ageMs > OBSTACLE_DATA_STALE_MS;
  if (stale) {
    if (status === 'complete') status = 'partial';
    problems.push('Obstacle data is over 7 days old; refetch or reimport before relying on it.');
  } else if (ageMs === null) {
    if (status === 'complete') status = 'partial';
    problems.push('Obstacle data has no recorded load time; its freshness is unverified.');
  }
  if (!layer.source || layer.source === 'unknown') {
    if (status === 'complete') status = 'partial';
    problems.push('Obstacle data provenance is unknown.');
  }
  return { status, problems, counts, bounded: !!bounds, source: layer.source ?? 'unknown', ageMs, stale };
}
