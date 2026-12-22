import type { Fields } from '../contracts.ts';
import { waypoint, terrainProfile } from './terrain.ts';
const rad = Math.PI / 180;
type Pair = [number, number];
function projection(origin: Pair) {
  const north = 111195,
    east = north * Math.cos(origin[0] * rad);
  if (!(Math.abs(origin[0]) < 85)) throw Error('Outside local projection');
  return {
    local: ([lat, lon]: Pair) => {
      const p: [number, number] = [(lon - origin[1]) * east, (lat - origin[0]) * north];
      if (!(Math.hypot(...p) <= 10000)) throw Error('Use a local area within 10 km');
      return p;
    },
    world: ([x, y]: Pair, h: number) => {
      const lat = origin[0] + y / north,
        lon = origin[1] + x / east;
      if (Math.abs(lat) > 85 || Math.abs(lon) > 180 || !Number.isFinite(lat + lon + h))
        throw Error('Invalid projected point');
      return [lat, lon, h] as const;
    },
  };
}
const diff = ([a, b]: Pair, [c, d]: Pair) => [a - c, b - d] as [number, number];
const cross = ([a, b]: Pair, [c, d]: Pair) => a * d - b * c;
function simple(points: any) {
  if (points.length < 3 || points.length > 256) throw Error('Use 3 to 256 perimeter points');
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n],
      u = diff(b, a);
    if (Math.hypot(...u) < 0.1) throw Error('Duplicate vertex');
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j],
        d = points[(j + 1) % n],
        v = diff(d, c);
      if (
        cross(u, diff(c, a)) * cross(u, diff(d, a)) <= 0 &&
        cross(v, diff(a, c)) * cross(v, diff(b, c)) <= 0 &&
        [0, 1].every(
          (k) =>
            Math.max(Math.min(a[k], b[k]), Math.min(c[k], d[k])) <=
            Math.min(Math.max(a[k], b[k]), Math.max(c[k], d[k])),
        )
      )
        throw Error('Perimeter crosses itself');
    }
  }
}
// Scanline endpoints lie on polygon edges. Follow the shorter perimeter
// arc between consecutive endpoints to avoid crossing an exterior notch.
function boundaryArc(poly: any, from: any, to: any) {
  const edge = (point: any) =>
    poly.findIndex((p: any, i: number) => {
      const v = diff(poly[(i + 1) % poly.length], p),
        w = diff(point, p);
      const dot = v[0] * w[0] + v[1] * w[1];
      return Math.abs(cross(v, w)) < 1e-6 && dot >= -1e-6 && dot <= v[0] ** 2 + v[1] ** 2 + 1e-6;
    });
  const a = edge(from),
    b = edge(to);
  if (a < 0 || b < 0) throw Error('Could not locate a survey endpoint on its boundary.');
  if (a === b) return [];
  function arc(step: any) {
    let last = from,
      distance = 0;
    const via = [];
    for (let i = a; i !== b; i = (i + step + poly.length) % poly.length) {
      const p = poly[(i + (step === 1 ? 1 : 0)) % poly.length];
      if (Math.hypot(...diff(p, last)) < 1e-7 || Math.hypot(...diff(p, to)) < 1e-7) continue;
      distance += Math.hypot(...diff(p, last));
      last = p;
      via.push(p);
    }
    return { via, distance: distance + Math.hypot(...diff(to, last)) };
  }
  const forward = arc(1),
    back = arc(-1);
  return (forward.distance <= back.distance ? forward : back).via;
}
export interface SurveyOptions {
  polygon: Pair[];
  spacingM: number;
  headingDeg: number;
  altitudeM: number;
}

export function survey({ polygon, spacingM, headingDeg, altitudeM }: SurveyOptions, extension = 0) {
  if (
    !polygon.length ||
    !(
      spacingM >= 0.1 &&
      spacingM <= 10000 &&
      altitudeM > 0 &&
      altitudeM <= 10000 &&
      extension >= 0 &&
      extension <= 1000 &&
      headingDeg >= 0 &&
      headingDeg < 360
    )
  )
    throw Error('Check perimeter, heading, spacing, turnaround and altitude');
  const { local, world } = projection(polygon[0]!);
  const co = Math.cos(headingDeg * rad),
    si = Math.sin(headingDeg * rad);
  const pts = polygon.map(local).map(([x, y]): Pair => [x * co - y * si, x * si + y * co]);
  simple(pts);
  const xs = pts.map((p) => p[0]),
    start = Math.min(...xs),
    width = Math.max(...xs) - start,
    rows = Math.ceil(width / spacingM);
  if (!rows || rows > 2500) throw Error('Check survey width and line count');
  const legs = [],
    connectors = [];
  let horizontalLegDistanceM = 0,
    previous,
    extra = 0;
  const geo = ([x, y]: any[]) => world([x * co + y * si, -x * si + y * co], altitudeM);
  for (let i = 0; i < rows; i++) {
    const x = start + ((i + 0.5) * width) / rows,
      ys: number[] = [];
    pts.forEach(([u, v]: any[], j: number) => {
      const [s, t] = pts[(j + 1) % pts.length]!;
      if ((u <= x && s > x) || (s <= x && u > x)) ys.push(v + ((x - u) * (t - v)) / (s - u));
    });
    ys.sort((a, b) => (i % 2 ? b - a : a - b));
    if (ys.length % 2) throw Error('Unclosed survey cross section');
    for (let k = 0; k < ys.length; k += 2) {
      const sign = i % 2 ? -1 : 1,
        a = ys[k]! - extension * sign,
        b = ys[k + 1]! + extension * sign;
      if (Math.abs(a - b) < 0.1) continue;
      if (legs.length >= 2500) throw Error('Split this survey into smaller areas');
      const via = previous && !extension ? boundaryArc(pts, previous, [x, a]).map(geo) : [];
      extra += via.length;
      if (extra + 2 * legs.length > 9998) throw Error('Split the survey to reduce boundary waypoints');
      connectors.push(via);
      legs.push(
        [
          [x, a],
          [x, b],
        ].map(geo),
      );
      previous = [x, b];
      horizontalLegDistanceM += Math.abs(b - a);
    }
  }
  if (!legs.length) throw Error('No survey passes');
  return {
    kind: 'survey',
    legs,
    connectors,
    extended: extension > 0,
    horizontalLegDistanceM,
    vertices: legs.length * 2 + extra,
  };
}
export function offsetPolygon(vertices: [number, number][], offset: number) {
  if (!vertices.length || !(offset > 0 && offset <= 1000))
    throw Error('Set structure offset between 0 and 1000 m');
  const { local, world } = projection(vertices[0]!),
    p = vertices.map(local);
  simple(p);
  const side = Math.sign(p.reduce((s: number, a: Pair, i: number) => s + cross(a, p[(i + 1) % p.length]!), 0));
  const normals = p.map((a: Pair, i: number) => {
    const [x, y] = diff(p[(i + 1) % p.length]!, a),
      s = side / Math.hypot(x, y);
    return [y * s, -x * s] as [number, number];
  });
  return p.map(([x, y], i): [number, number] => {
    const a = normals[(i + p.length - 1) % p.length]!,
      b = normals[i]!,
      d = 1 + a[0] * b[0] + a[1] * b[1];
    if (cross(a, b) * side < 0 || d < 0.05) throw Error('Use a convex structure without sharp corners');
    const [lat, lon] = world([x + (offset * (a[0] + b[0])) / d, y + (offset * (a[1] + b[1])) / d], 0);
    return [lat, lon];
  });
}
export function patternCommands(preview: any, settings: Fields) {
  const out = [],
    trigger = settings.triggerM;
  if (!(trigger >= 0 && trigger <= 10000)) throw Error('Check photo trigger distance');
  for (const [index, leg] of preview.legs.entries()) {
    for (const p of preview.connectors?.[index] ?? []) out.push(waypoint(p[0], p[1], p[2]));
    const points = leg.map(([lat, lon, alt]: any[]) => waypoint(lat, lon, alt));
    if (preview.kind === 'structure') {
      const center = points
        .slice(1)
        .reduce(
          (s: any, p: any) => [s[0] + p.latDeg / (points.length - 1), s[1] + p.lonDeg / (points.length - 1)],
          [0, 0],
        );
      for (const p of points)
        p.param4 =
          (360 + Math.atan2((center[1] - p.lonDeg) * Math.cos(p.latDeg * rad), center[0] - p.latDeg) / rad) % 360;
    }
    if (preview.kind === 'landing') {
      const [a, b] = points,
        r = settings.radiusM;
      const { local, world } = projection(leg[0]),
        [x, y] = local(leg[1]),
        d = Math.hypot(x, y);
      if (settings.vtol) {
        if (!['px4', 'ardupilot'].includes(settings.family) || !(d > 0 && a.altM > b.altM && b.altM === 0))
          throw Error('Choose firmware and a positive VTOL approach distance and height');
        const entry = settings.entryM ?? 0;
        if (!Number.isFinite(entry) || entry < 0 || entry + d > 10000)
          throw Error('Check VTOL staging distance. Total approach must fit within 10 km.');
        if (entry > 0) {
          if (entry < 1) throw Error('Use at least one metre or zero for staging.');
          out.push(waypoint(...world([(-x * entry) / d, (-y * entry) / d], a.altM)));
        }
        if (settings.family === 'px4' || settings.landMarker) out.push({ ...a, command: 189 });
        const loiter = settings.loiterM ?? 0;
        if (
          !Number.isFinite(loiter) ||
          loiter < 0 ||
          loiter >= a.altM ||
          (settings.family !== 'ardupilot' && loiter !== 0)
        )
          throw Error('Invalid QuadPlane loiter height.');
        out.push(a, { ...b, altM: loiter, command: 85 });
        continue;
      }
      if (
        !(
          r > 0 &&
          (settings.family === 'ardupilot' || d >= 2 * r) &&
          a.altM > 0 &&
          settings.glideDeg > 0 &&
          settings.glideDeg < 90 &&
          Math.atan2(a.altM, d) / rad <= settings.glideDeg
        )
      )
        throw Error('Approach must span two radii and stay within the glide angle limit');
      const [lat, lon] = world([(y * r) / d, (-x * r) / d], a.altM);
      if (!['ardupilot', 'px4'].includes(settings.family)) throw Error('Choose a landing firmware');
      if (settings.family === 'px4' || settings.landMarker !== false) out.push({ ...a, command: 189 });
      out.push(
        settings.family === 'px4' ? { ...a, latDeg: lat, lonDeg: lon, command: 31, param2: r, param4: 1 } : a,
        { ...b, command: 21 },
      );
      continue;
    }
    out.push(points[0]);
    if (trigger) out.push({ ...points[0], command: 206, param1: trigger, param3: 1, param4: 0 });
    out.push(...points.slice(1));
    if (trigger) out.push({ ...points.at(-1), command: 206, param4: 0 });
  }
  if (out.length > 10000) throw Error('Too many mission items');
  return out.map((p, seq) => ({ ...p, seq }));
}
export function performance(items: Fields[], speed: number, settings: Fields) {
  const nav = items.filter((p) => p.command === 16);
  if (nav.length < 2) return null;
  const { windMS, windFromDeg, bankDeg } = settings;
  if (!(windMS >= 0 && speed > 0 && bankDeg > 0 && bankDeg < 90 && Number.isFinite(windFromDeg))) return null;
  let seconds = 0,
    minLeg = Infinity;
  for (let i = 1; i < nav.length; i++) {
    const a = nav[i - 1]!,
      b = nav[i]!,
      dx = (b.lonDeg - a.lonDeg) * Math.cos(a.latDeg * rad),
      dy = b.latDeg - a.latDeg;
    const angle = Math.atan2(dx, dy) - windFromDeg * rad;
    const ground = Math.sqrt(speed ** 2 - (windMS * Math.sin(angle)) ** 2) - windMS * Math.cos(angle);
    if (!(ground > 0)) return { blocked: true };
    const length = 111195 * Math.hypot(dx, dy);
    seconds += length / ground;
    minLeg = Math.min(minLeg, length);
  }
  return { seconds, minLeg, radius: speed ** 2 / (9.80665 * Math.tan(bankDeg * rad)) };
}
export function transitProfile(
  items: Fields[],
  origin: [number, number, number?],
  tiles: import('./terrain.ts').Tiles,
  config: Fields,
  speed: number,
) {
  const home = waypoint(origin[0], origin[1], config.transitM);
  if (!(config.transitM > 0)) throw Error('Set relative transit height');
  const legs = [
    [home, items[0]!],
    [items.at(-1)!, home],
  ] as const;
  return [
    terrainProfile(legs[0].slice(), tiles, config, speed),
    terrainProfile(legs[1].slice(), tiles, config, speed),
  ] as const;
}
export function simplify(samples: any, tolerance: number) {
  if (!(tolerance >= 0)) throw Error('Invalid tolerance');
  const result = [samples[0]];
  let from = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[from],
      b = samples[i];
    for (let k = from + 1; k < i; k++) {
      const s = samples[k],
        err = a.target + ((b.target - a.target) * (s.d - a.d)) / (b.d - a.d) - s.target;
      if (err < -1e-7 || err > tolerance) {
        result.push(samples[i - 1]);
        from = i - 1;
        break;
      }
    }
    if (b.original || i === samples.length - 1) {
      result.push(b);
      from = i;
    }
  }
  return result;
}
