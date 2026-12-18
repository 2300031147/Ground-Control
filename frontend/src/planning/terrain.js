// SRTM elevations are orthometric metres. Never substitute zero for missing coverage.
export function tileKey(lat, lon) {
  const part = (v, p, n, d) => (v < 0 ? n : p) + String(Math.abs(Math.floor(v))).padStart(d, '0');
  return part(lat, 'N', 'S', 2) + part(lon, 'E', 'W', 3);
}
export async function loadTiles(files, existing) {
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
export function elevation(tiles, lat, lon) {
  const key = tileKey(lat, lon),
    tile = tiles.get(key);
  if (!tile) throw Error('Missing ' + key + '.hgt');
  const { size, view } = tile;
  const x = (lon - Math.floor(lon)) * (size - 1),
    y = (1 - (lat - Math.floor(lat))) * (size - 1);
  const i = Math.floor(x),
    j = Math.floor(y);
  function read(row, col) {
    const z = view.getInt16((row * size + col) * 2, false);
    if (z === -32768) throw Error('Elevation void in ' + key + '.hgt');
    return z;
  }
  const mix = (a, b, r) => a + (b - a) * r;
  const row = (r) => mix(read(r, i), read(r, Math.ceil(x)), x - i);
  return mix(row(j), row(Math.ceil(y)), y - j);
}
export function terrainProfile(items, tiles, config, speed) {
  const { homeM, clearanceM, intervalM, climbMS, descentMS } = config;
  if (items.length < 2) throw Error('Place at least two waypoints.');
  if (!Number.isFinite(homeM)) throw Error('Enter planned home elevation in metres AMSL.');
  if (
    ![speed, clearanceM, intervalM, climbMS, descentMS].every((x) => Number.isFinite(x) && x > 0) ||
    intervalM > 30
  )
    throw Error('Use positive speed, clearance and rates, and spacing up to 30 m.');
  if (
    items.some(
      (p) =>
        p.command !== 16 ||
        ![0, 3, 5, 6, 10, 11].includes(p.frame) ||
        ![p.altM, p.latDeg, p.lonDeg].every(Number.isFinite) ||
        Math.abs(p.latDeg) > 85 ||
        Math.abs(p.lonDeg) > 180,
    )
  )
    throw Error('Use global, relative-home or terrain waypoints only. Check coordinates and heights.');
  items=items.map(p=>{
    if([3,6].includes(p.frame))return p;
    const base=[10,11].includes(p.frame)?elevation(tiles,p.latDeg,p.lonDeg):0;
    return {...p,frame:3,altM:base+p.altM-homeM};
  });
  const samples = [];
  let distance = 0;
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1],
      b = items[i],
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
      const planned = homeM + a.altM + (b.altM - a.altM) * f;
      samples.push({
        latDeg,
        lonDeg,
        ground,
        planned,
        d: distance + length * f,
        target: ground + clearanceM,
        original: k === 0 ? a : k === count ? b : null,
      });
    }
    distance += length;
  }
  // Raise adjacent samples to accommodate both vertical-rate limits at constant horizontal speed.
  for (let i = samples.length - 2; i >= 0; i--) {
    const a = samples[i],
      b = samples[i + 1];
    a.target = Math.max(a.target, b.target - ((b.d - a.d) * climbMS) / speed);
  }
  let min = Infinity,
    excess = 0;
  for (const [i, b] of samples.entries()) {
    min = Math.min(min, b.planned - b.ground);
    if (i === 0) continue;
    const a = samples[i - 1],
      dt = (b.d - a.d) / speed;
    b.target = Math.max(b.target, a.target - dt * descentMS);
    const rate = (b.planned - a.planned) / dt;
    if (rate > climbMS + 1e-6 || rate < -descentMS - 1e-6) excess++;
  }
  return { samples, min, excess, distance, pass: min >= clearanceM - 1e-6 && !excess };
}
export function waypoint(latDeg, lonDeg, altM) {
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
export function followTerrain(profile, homeM) {
  return profile.samples.map(({ original, latDeg, lonDeg, target }, seq) => {
    const altM = target - homeM;
    if (altM <= 0 || altM > 50000)
      throw Error('Proposed relative altitude outside (0, 50000] m. Check home and clearance.');
    return { ...(original ?? waypoint(latDeg, lonDeg, altM)), seq, altM };
  });
}
export function patternRoute(preview) {
  if (!['survey', 'corridor'].includes(preview.kind))
    throw Error('Only survey and corridor legs can become waypoints.');
  return preview.legs.flat().map(([lat, lon, alt], seq) => ({ ...waypoint(lat, lon, alt), seq }));
}
