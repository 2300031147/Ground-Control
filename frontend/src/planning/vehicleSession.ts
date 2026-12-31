// Complete vehicle-session identity for frontend history state. A vehicleKey
// alone is not a session: another controller (or the same controller after
// reconnecting) can reuse the same MAVLink system ID / connection path with
// a new firstSeenAtMs. History, charts and trails must never merge across
// that boundary.

export function vehicleSessionKey(
  vehicleKey: string | null | undefined,
  firstSeenAtMs: number | null | undefined,
): string | null {
  if (!vehicleKey || typeof firstSeenAtMs !== 'number' || !Number.isFinite(firstSeenAtMs)) return null;
  return vehicleKey + '|' + firstSeenAtMs;
}

export function sameVehicleSession(
  aKey: string | null | undefined,
  aFirstSeenAtMs: number | null | undefined,
  bKey: string | null | undefined,
  bFirstSeenAtMs: number | null | undefined,
): boolean {
  const a = vehicleSessionKey(aKey, aFirstSeenAtMs);
  return a !== null && a === vehicleSessionKey(bKey, bFirstSeenAtMs);
}

export interface HistoryPoint {
  key: string;
  time: number;
  [field: string]: unknown;
}

/** Append only within the same session; a new session starts a fresh series. */
export function appendHistoryPoint<T extends HistoryPoint>(history: T[], sessionKey: string, point: T): T[] {
  return [...(history.at(-1)?.key === sessionKey ? history.slice(-99) : []), point];
}

export interface TrailPoint {
  id: string;
  time: number;
  coords: [number, number];
}

/** Append only within the same session and retention window. */
export function appendTrailPoint(trail: TrailPoint[], sessionKey: string, point: TrailPoint, windowMs: number): TrailPoint[] {
  return [
    ...trail.filter((p) => p.id === sessionKey && p.time > point.time - windowMs).slice(-4999),
    point,
  ];
}
