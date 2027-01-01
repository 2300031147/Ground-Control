// Antenna tracker aiming math: great-circle bearing, slant range and pan/tilt
// servo mapping for pointing a directional antenna at a flying vehicle.
// Pure math only - no network, no components - so it is unit-testable.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const EARTH_RADIUS_M = 6371008.8;

export interface LatLonAlt {
  lat: number;
  lon: number;
  alt?: number;
}

export function toRad(deg: number): number {
  return deg * RAD;
}

// Wrap any angle into [0, 360).
export function normalizeBearing(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

// Shortest signed rotation from heading `a` to bearing `b`, in (-180, 180].
export function angleDelta(a: number, b: number): number {
  let d = normalizeBearing(b) - normalizeBearing(a);
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

// Initial great-circle bearing from `from` to `to`, degrees clockwise from north.
export function bearingDeg(from: LatLonAlt, to: LatLonAlt): number {
  const φ1 = toRad(from.lat),
    φ2 = toRad(to.lat),
    Δλ = toRad(to.lon - from.lon);
  const x = Math.sin(φ2) * Math.cos(φ1) - Math.cos(φ2) * Math.sin(φ1) * Math.cos(Δλ);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  if (Math.abs(x) < 1e-15 && Math.abs(y) < 1e-15) return 0; // coincident points
  return normalizeBearing(Math.atan2(y, x) * DEG);
}

// Great-circle ground distance in meters.
export function groundDistanceM(from: LatLonAlt, to: LatLonAlt): number {
  const φ1 = toRad(from.lat),
    φ2 = toRad(to.lat),
    Δφ = φ2 - φ1,
    Δλ = toRad(to.lon - from.lon);
  const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Straight-line slant range including altitude difference.
export function slantRangeM(from: LatLonAlt, to: LatLonAlt): number {
  const ground = groundDistanceM(from, to);
  const dAlt = (to.alt ?? 0) - (from.alt ?? 0);
  return Math.hypot(ground, dAlt);
}

// Antenna elevation above horizon, positive up. 0 when only a ground track exists.
export function elevationDeg(from: LatLonAlt, to: LatLonAlt): number {
  if (!validLatLon(from) || !validLatLon(to)) return 0;
  const ground = groundDistanceM(from, to),
    dAlt = (to.alt ?? 0) - (from.alt ?? 0);
  if (ground < 0.5) return dAlt > 0 ? 90 : dAlt < 0 ? -90 : 0;
  return Math.atan2(dAlt, ground) * DEG;
}

// Full aim solution for the tracker UI.
export interface TrackerAim {
  azimuthDeg: number;
  elevationDeg: number;
  groundDistanceM: number;
  slantRangeM: number;
  cardinal: string;
}

export function trackerAim(from: LatLonAlt, to: LatLonAlt): TrackerAim {
  const ground = groundDistanceM(from, to);
  return {
    azimuthDeg: bearingDeg(from, to),
    elevationDeg: elevationDeg(from, to),
    groundDistanceM: ground,
    slantRangeM: slantRangeM(from, to),
    cardinal: cardinalPoint(bearingDeg(from, to)),
  };
}

const COMPASS_16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export function cardinalPoint(bearing: number): string {
  return COMPASS_16[Math.round(normalizeBearing(bearing) / 22.5) % 16] ?? 'N';
}

// Map a ±180° pan angle onto a 1000–2000 µs servo pulse (Mission Planner-style
// linear tracking servo). clamp: true saturates instead of reporting out of range.
export function panServoUs(azimuthDeg: number, opts: { heading?: number; clamp?: boolean } = {}): { us: number; clamped: boolean } {
  return angleToUs(angleDelta(opts.heading ?? 0, azimuthDeg), opts);
}

// Map a −90°(down)…+90°(up) tilt onto the same servo span. Values beyond the
// −90…+90 domain saturate at the endpoints; clamp:true reports that saturation.
export function tiltServoUs(elevationDeg: number, opts: { clamp?: boolean } = {}): { us: number; clamped: boolean } {
  return angleToUs(elevationDeg, { span: 90, ...opts });
}

function angleToUs(angle: number, opts: { span?: number; clamp?: boolean }): { us: number; clamped: boolean } {
  if (!Number.isFinite(angle)) return { us: 1500, clamped: false };
  const span = opts.span ?? 180;
  const limited = Math.max(-span, Math.min(span, angle));
  const clamped = Boolean(opts.clamp) && limited !== angle;
  const us = Math.round(1500 + (limited / span) * 500);
  return { us: Math.max(1000, Math.min(2000, us)), clamped };
}

// The aiming loop needs positions, not hardware: everything comes from live
// telemetry. Validate before trusting a computed aim.
export function validLatLon(p: LatLonAlt | null | undefined): boolean {
  return Boolean(
    p &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon) &&
      Math.abs(p.lat) <= 90 &&
      Math.abs(p.lon) <= 180,
  );
}
