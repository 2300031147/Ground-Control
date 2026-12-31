import type { Fields } from '../contracts.ts';
// SRTM elevations are orthometric metres. Never substitute zero for missing coverage.
export function tileKey(lat: number, lon: number) {
  const part = (v: number, p: string, n: string, d: number) =>
    (v < 0 ? n : p) + String(Math.abs(Math.floor(v))).padStart(d, '0');
  return part(lat, 'N', 'S', 2) + part(lon, 'E', 'W', 3);
}
export type Tiles = Map<string, { size: number; view: DataView }>;
export async function loadTiles(files: Iterable<File>, existing?: Tiles) {
  const tiles = new Map(existing);
  for (const file of files) {
    const key = file.name.toUpperCase().replace(/\.HGT$/, '');
    const size = Math.sqrt(file.size / 2);
    if (!/^[NS]\d{2}[EW]\d{3}$/.test(key) || ![1201, 3601].includes(size))
      throw Error('Expected a 1201 or 3601 square HGT tile. Check ' + file.name);
    if (!tiles.has(key) && tiles.size >= 8) throw Error('Clear tiles before loading more than eight.');
    tiles.set(key, { size, view: new DataView(await file.arrayBuffer()) });
  }
  return tiles;
}
export function elevation(tiles: Tiles, lat: number, lon: number) {
  const key = tileKey(lat, lon),
    tile = tiles.get(key);
  if (!tile) throw Error('Missing ' + key + '.hgt');
  const { size, view } = tile;
  const x = (lon - Math.floor(lon)) * (size - 1),
    y = (1 - (lat - Math.floor(lat))) * (size - 1);
  const i = Math.floor(x),
    j = Math.floor(y);
  function read(row: number, col: number) {
    const z = view.getInt16((row * size + col) * 2, false);
    if (z === -32768) throw Error('Elevation void in ' + key + '.hgt');
    return z;
  }
  const mix = (a: number, b: number, r: number) => a + (b - a) * r;
  const row = (r: number) => mix(read(r, i), read(r, Math.ceil(x)), x - i);
  return mix(row(j), row(Math.ceil(y)), y - j);
}
// Normalize one waypoint altitude into metres above planned home, retaining
// the original above-terrain offset for terrain-relative frames (10/11) so
// sampling can follow terrain along those legs. Frames 0/5 are AMSL and lose
// the home elevation; frames 3/6 are already above home. The caller's item
// is never mutated, and upload keeps the original item's frame semantics —
// normalization is local to clearance calculation.
function normalizeWaypointAltitude(p: Fields, tiles: Tiles, homeM: number): Fields {
  if ([3, 6].includes(p.frame)) return { ...p, terrainAltM: null };
  if ([10, 11].includes(p.frame))
    return { ...p, frame: 3, altM: elevation(tiles, p.latDeg, p.lonDeg) + p.altM - homeM, terrainAltM: p.altM };
  return { ...p, frame: 3, altM: p.altM - homeM, terrainAltM: null };
}

// Replace sharp interior waypoint corners with tangent-arc points so terrain
// and obstacle sampling cover the path an aircraft actually flies when it
// turns with the configured radius. Landing approach/end vertices and
// non-waypoint commands are left untouched; legs shorter than the tangent
// distance clamp the effective radius instead of overlapping adjacent turns.
function expandWaypointTurns(items: Fields[], landing: boolean, radiusM: number, intervalM: number): Fields[] {
  if (items.length < 3) return items;
  const out: Fields[] = [items[0]!];
  const lerpTerrain = (a: number | null | undefined, b: number | null | undefined, f: number) =>
    a != null && b != null ? a + (b - a) * f : null;
  for (let i = 1; i < items.length - 1; i++) {
    const prev = items[i - 1]!,
      v = items[i]!,
      next = items[i + 1]!;
    if (
      (landing && i >= items.length - 2) ||
      ![prev, v, next].every((p) => p.command === 16) ||
      (prev.terrainAltM != null) !== (v.terrainAltM != null) ||
      (v.terrainAltM != null) !== (next.terrainAltM != null)
    ) {
      out.push(v);
      continue;
    }
    const scale = 111195 * Math.cos((v.latDeg * Math.PI) / 180);
    const ux = (v.lonDeg - prev.lonDeg) * scale,
      uy = (v.latDeg - prev.latDeg) * 111195,
      vx = (next.lonDeg - v.lonDeg) * scale,
      vy = (next.latDeg - v.latDeg) * 111195;
    const lenU = Math.hypot(ux, uy),
      lenV = Math.hypot(vx, vy);
    if (!(lenU > 1 && lenV > 1)) {
      out.push(v);
      continue;
    }
    const u: [number, number] = [ux / lenU, uy / lenU],
      w: [number, number] = [vx / lenV, vy / lenV];
    const cosA = Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1]));
    const alpha = Math.acos(cosA);
    if (!(alpha > 0.01 && alpha < 2.97)) {
      out.push(v);
      continue;
    }
    let d = radiusM * Math.tan(alpha / 2);
    d = Math.min(d, Math.min(lenU, lenV) * 0.49);
    if (!(d > 1)) {
      out.push(v);
      continue;
    }
    const r = d / Math.tan(alpha / 2);
    const t1: [number, number] = [-u[0] * d, -u[1] * d],
      t2: [number, number] = [w[0] * d, w[1] * d];
    let mx = w[0] - u[0] * cosA,
      my = w[1] - u[1] * cosA;
    const mLen = Math.hypot(mx, my);
    if (!(mLen > 1e-6)) {
      out.push(v);
      continue;
    }
    mx /= mLen;
    my /= mLen;
    const cx = t1[0] + r * mx,
      cy = t1[1] + r * my;
    const a1 = Math.atan2(t1[1] - cy, t1[0] - cx);
    let sweep = Math.atan2(t2[1] - cy, t2[0] - cx) - a1;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const cross = u[0] * w[1] - u[1] * w[0];
    if (!(Math.abs(sweep) > 1e-6) || Math.sign(sweep) !== Math.sign(cross)) {
      out.push(v);
      continue;
    }
    const altT1 = prev.altM + (v.altM - prev.altM) * (d / lenU);
    const altT2 = v.altM + (next.altM - v.altM) * (d / lenV);
    const terrT1 = lerpTerrain(prev.terrainAltM, v.terrainAltM, d / lenU);
    const terrT2 = lerpTerrain(v.terrainAltM, next.terrainAltM, d / lenV);
    const at = (x: number, y: number, altM: number, terrainAltM: number | null): Fields => ({
      ...v,
      latDeg: v.latDeg + y / 111195,
      lonDeg: v.lonDeg + x / scale,
      altM,
      terrainAltM,
    });
    const steps = Math.max(2, Math.ceil((Math.abs(sweep) * r) / intervalM));
    out.push(at(t1[0], t1[1], altT1, terrT1));
    for (let j = 1; j < steps; j++) {
      const a = a1 + sweep * (j / steps);
      out.push(
        at(
          cx + r * Math.cos(a),
          cy + r * Math.sin(a),
          altT1 + (altT2 - altT1) * (j / steps),
          lerpTerrain(terrT1, terrT2, j / steps),
        ),
      );
    }
    out.push(at(t2[0], t2[1], altT2, terrT2));
  }
  out.push(items.at(-1)!);
  return out;
}

export function terrainProfile(items: Fields[], tiles: Tiles, config: Fields, speed: number) {
  const { homeM, clearanceM, intervalM, climbMS, descentMS } = config;
  if (items.length < 2) throw Error('Place at least two waypoints.');
  // Preserve camera trigger boundaries on the original waypoint when resampling.
  const actions = new Map(),
    nav = [];
  for (const item of items) {
    if (item.command !== 206) {
      nav.push(item);
      continue;
    }
    const i = nav.length - 1;
    if (nav[i]?.command !== 16) throw Error('Attach camera triggers to a waypoint.');
    if (!actions.has(i)) actions.set(i, []);
    actions.get(i).push(item);
  }
  items = nav;
  if (items.length < 2) throw Error('Place at least two navigation points.');
  if (!Number.isFinite(homeM)) throw Error('Enter planned home elevation in metres AMSL.');
  if (
    ![speed, clearanceM, intervalM, climbMS, descentMS].every((x) => Number.isFinite(x) && x > 0) ||
    intervalM > 30
  )
    throw Error('Use positive speed, clearance and rates, and spacing up to 30 m.');
  if (
    items.some(
      (p: Fields) =>
        ![0, 3, 5, 6, 10, 11].includes(p.frame) ||
        ![p.altM, p.latDeg, p.lonDeg].every(Number.isFinite) ||
        Math.abs(p.latDeg) > 85 ||
        Math.abs(p.lonDeg) > 180,
    )
  )
    throw Error('Use global, relative-home or terrain waypoints only. Check coordinates and heights.');
  // Landing geometry below compares and copies altitudes, so it must run in
  // normalized space; capture the original above-home eligibility first.
  const endAboveHome = [3, 6].includes(items.at(-1)!.frame);
  items = items.map((p: Fields) => normalizeWaypointAltitude(p, tiles, homeM));
  const vertical = items.at(-1)?.command === 85;
  const landingForTurns = vertical || items.at(-1)?.command === 21;
  if (Number.isFinite(config.turnRadiusM) && config.turnRadiusM > 0)
    items = expandWaypointTurns(items, landingForTurns, config.turnRadiusM, intervalM);
  const landing = vertical || items.at(-1)?.command === 21;
  if (landing) {
    const approach = items.at(-2)!,
      end = items.at(-1)!;
    const prefix = items.slice(0, -2);
    if (prefix.at(-1)?.command === 189) prefix.pop();
    if (vertical && prefix[0]?.command === 84) prefix[0] = { ...prefix[0], command: 16 };
    const path = [];
    if (vertical && config.orbitRadiusM) {
      const r = config.orbitRadiusM;
      const count = Math.max(48, Math.ceil((2 * Math.PI * r) / intervalM));
      if (!(r > 0 && count < 4000 && approach.altM > end.altM && end.altM > 0 && endAboveHome))
        throw Error('Check QuadPlane loiter height, radius and sample interval.');
      const lat = 111195,
        lon = lat * Math.cos((end.latDeg * Math.PI) / 180);
      const bearing = Math.atan2((approach.latDeg - end.latDeg) * lat, (approach.lonDeg - end.lonDeg) * lon);
      // Screen the complete commanded orbit and inbound leg at the lower altitude.
      path.push({ ...approach, altM: end.altM, terrainAltM: end.terrainAltM });
      for (let j = 0; j <= count; j++) {
        const angle = bearing + (2 * Math.PI * j) / count;
        path.push({
          ...approach,
          latDeg: end.latDeg + (r * Math.sin(angle)) / lat,
          lonDeg: end.lonDeg + (r * Math.cos(angle)) / lon,
          altM: end.altM,
          terrainAltM: end.terrainAltM,
        });
      }
    } else if (approach.command === 31) {
      const r = Math.abs(approach.param2),
        sign = Math.sign(approach.param2);
      const north = 111195,
        east = north * Math.cos((approach.latDeg * Math.PI) / 180);
      const x = (end.lonDeg - approach.lonDeg) * east,
        y = (end.latDeg - approach.latDeg) * north;
      const exit = Math.atan2(y, x) + sign * Math.acos(r / Math.hypot(x, y));
      const count = Math.max(36, Math.ceil((2 * Math.PI * r) / intervalM));
      if (!(r > 0 && count < 4500 && Number.isFinite(exit))) throw Error('Check landing orbit and spacing');
      for (let i = 0; i <= count; i++) {
        const angle = exit - (sign * 2 * Math.PI * i) / count;
        path.push({
          ...approach,
          command: 16,
          latDeg: approach.latDeg + (r * Math.sin(angle)) / north,
          lonDeg: approach.lonDeg + (r * Math.cos(angle)) / east,
        });
      }
    } else path.push(approach);
    items = [
      ...prefix,
      ...path,
      {
        ...end,
        command: 16,
        altM: vertical && !config.orbitRadiusM ? approach.altM : end.altM,
        terrainAltM: vertical && !config.orbitRadiusM ? approach.terrainAltM : end.terrainAltM,
      },
    ];
  }
  if (
    items.some(
      (p: Fields) =>
        p.command !== 16 ||
        ![0, 3, 5, 6, 10, 11].includes(p.frame) ||
        ![p.altM, p.latDeg, p.lonDeg].every(Number.isFinite) ||
        Math.abs(p.latDeg) > 85 ||
        Math.abs(p.lonDeg) > 180,
    )
  )
    throw Error('Use global, relative-home or terrain waypoints only. Check coordinates and heights.');
  const samples = [];
  let distance = 0;
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1]!,
      b = items[i]!,
      dy = b.latDeg - a.latDeg,
      dx = b.lonDeg - a.lonDeg;
    const length = 111195 * Math.hypot(dy, dx * Math.cos(((a.latDeg + b.latDeg) * Math.PI) / 360));
    if (length < 0.1 || length > 50000 || Math.abs(dx) > 180)
      throw Error('Leg ' + i + ' must be 0.1 m to 50 km without crossing the dateline.');
    const count = Math.ceil(length / intervalM);
    if (samples.length + count + Number(i === 1) > 5000) throw Error('More than 5000 samples. Split the route.');
    for (let k = i === 1 ? 0 : 1; k <= count; k++) {
      const f = k / count,
        latDeg = a.latDeg + dy * f,
        lonDeg = a.lonDeg + dx * f;
      const ground = elevation(tiles, latDeg, lonDeg);
      // Terrain-relative endpoints follow the terrain along the leg; other
      // endpoints hold their AMSL altitude. Blending the endpoint-side
      // altitudes keeps endpoints exact and never credits a terrain sag
      // below the endpoint chord as extra clearance.
      const aSide = a.terrainAltM != null ? ground + a.terrainAltM : homeM + a.altM;
      const bSide = b.terrainAltM != null ? ground + b.terrainAltM : homeM + b.altM;
      const planned = aSide + (bSide - aSide) * f;
      samples.push({
        latDeg,
        lonDeg,
        ground,
        planned,
        d: distance + length * f,
        target: ground + clearanceM * (landing && !vertical && i === items.length - 1 ? 1 - f : 1),
        actions: !landing && (k === 0 || k === count) ? actions.get(k === 0 ? i - 1 : i) : undefined,
        original: k === 0 ? a : k === count ? b : null,
      });
    }
    distance += length;
  }
  // Raise adjacent samples to accommodate both vertical-rate limits at constant horizontal speed.
  for (let i = samples.length - 2; i >= 0; i--) {
    const a = samples[i]!,
      b = samples[i + 1]!;
    a.target = Math.max(a.target, b.target - ((b.d - a.d) * climbMS) / speed);
  }
  let min = Infinity,
    excess = 0;
  for (const [i, b] of samples.entries()) {
    min = Math.min(min, b.planned - b.ground);
    if (i === 0) continue;
    const a = samples[i - 1]!,
      dt = (b.d - a.d) / speed;
    b.target = Math.max(b.target, a.target - dt * descentMS);
    const rate = (b.planned - a.planned) / dt;
    if (rate > climbMS + 1e-6 || rate < -descentMS - 1e-6) excess++;
  }
  const padHeight = vertical ? (config.padHeightM ?? 0) : null;
  if (vertical && !Number.isFinite(padHeight))
    throw Error('Enter the surveyed landing elevation relative to home.');
  return {
    samples,
    min,
    excess,
    distance,
    landing,
    pass:
      !excess &&
      (landing
        ? samples.every((s) => s.planned >= s.target - 1e-6) &&
          Math.abs((vertical ? homeM + padHeight : samples.at(-1)!.planned) - samples.at(-1)!.ground) <= 0.5
        : min >= clearanceM - 1e-6),
  };
}
export function waypoint(latDeg: number, lonDeg: number, altM: number) {
  return {
    command: 16,
    frame: 3,
    latDeg,
    lonDeg,
    altM,
    autocontinue: true,
    current: false,
    param1: 0,
    param2: 0,
    param3: 0,
    param4: null,
  };
}
export function followTerrain(profile: any, homeM: number) {
  if (profile.landing) throw Error('Landing geometry cannot be resampled.');
  return profile.samples
    .flatMap(
      (
        {
          original,
          latDeg,
          lonDeg,
          target,
          actions,
        }: { original: any; latDeg: number; lonDeg: number; target: any; actions: any },
        seq: number,
      ) => {
        const altM = target - homeM;
        if (altM <= 0 || altM > 50000)
          throw Error('Proposed relative altitude outside (0, 50000] m. Check home and clearance.');
        const base = { ...(original ?? waypoint(latDeg, lonDeg, altM)) };
        delete base.terrainAltM;
        return [{ ...base, seq, altM }, ...(actions ?? [])];
      },
    )
    .map((item: any, seq: number) => ({ ...item, seq }));
}
export function patternRoute(preview: any) {
  if (!['survey', 'corridor'].includes(preview.kind))
    throw Error('Only survey and corridor legs can become waypoints.');
  return preview.legs
    .flatMap((leg: any, i: number) => [...(preview.connectors?.[i] ?? []), ...leg])
    .map(([lat, lon, alt]: any[], seq: number) => ({ ...waypoint(lat, lon, alt), seq }));
}

export type HomeElevationGateReason =
  | 'missing-controller-home'
  | 'home-elevation-mismatch'
  | 'clearance-not-met';
export type HomeElevationGate =
  | { ok: true }
  | { ok: false; reason: HomeElevationGateReason; message: string };

/**
 * Upload gate for missions whose clearance was sampled against the planned
 * home elevation. `controllerHomeAltM` must be the freshness-filtered live
 * value (the caller passes null when home position evidence is missing or
 * stale), so missing evidence and stale evidence both fail closed here:
 * a clearance result computed against planned home must never be presented
 * as verified against the controller's actual home elevation.
 */
export function homeElevationUploadGate(args: {
  terrainEnabled: boolean;
  buildingsPresent: boolean;
  controllerHomeAltM: number | null | undefined;
  plannedHomeM: number;
  landing: boolean;
  minClearanceM: number;
  clearanceM: number;
  /** True when any item uses AMSL (0/5) or terrain-relative (10/11) frames. */
  hasNonRelativeHomeItems?: boolean;
  /** True when mission combines relative-home (3/6) with AMSL (0/5) or terrain (10/11). */
  hasMixedFrames?: boolean;
}): HomeElevationGate {
  const {
    terrainEnabled,
    buildingsPresent,
    plannedHomeM,
    landing,
    minClearanceM,
    clearanceM,
    hasNonRelativeHomeItems = false,
    hasMixedFrames = false,
  } = args;
  if (!terrainEnabled && !buildingsPresent) return { ok: true };
  const home = args.controllerHomeAltM;
  if (typeof home !== 'number' || !Number.isFinite(home)) {
    return {
      ok: false,
      reason: 'missing-controller-home',
      message:
        'No fresh controller home elevation is available, so terrain clearance cannot be verified for upload. ' +
        'Connect the controller, wait for a current home position, then recheck. ' +
        'Planning screens may use the planned home elevation, but upload requires fresh controller evidence.',
    };
  }
  if (buildingsPresent && Math.abs(home - plannedHomeM) > 0.01) {
    return {
      ok: false,
      reason: 'home-elevation-mismatch',
      message: 'Match planned home to the current controller elevation and recheck buildings.',
    };
  }
  if (terrainEnabled) {
    if (landing) {
      if (Math.abs(home - plannedHomeM) > 0.5) {
        return {
          ok: false,
          reason: 'home-elevation-mismatch',
          message: 'Controller home elevation does not match the planned landing home elevation. Reconcile the elevations and recheck.',
        };
      }
    } else if (hasMixedFrames && Math.abs(home - plannedHomeM) > 0.5) {
      return {
        ok: false,
        reason: 'home-elevation-mismatch',
        message: 'Mixed altitude frames require controller home elevation to match planned home (within 0.5 m) before upload. Reconcile home elevation and recheck.',
      };
    } else {
      // Only pure relative-home (3/6) missions gain clearance when actual home is
      // higher than planned home; AMSL (0/5) and terrain (10/11) items do not.
      const effectiveMinClearance = hasNonRelativeHomeItems
        ? Math.min(minClearanceM, minClearanceM + home - plannedHomeM)
        : minClearanceM + home - plannedHomeM;
      if (effectiveMinClearance < clearanceM - 1e-6) {
        return {
          ok: false,
          reason: 'clearance-not-met',
          message: 'Controller home elevation does not support the requested clearance. Reconcile the elevations and recheck.',
        };
      }
    }
  }
  return { ok: true };
}
