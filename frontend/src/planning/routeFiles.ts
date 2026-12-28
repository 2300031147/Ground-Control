import { zipSync, strToU8 } from 'fflate';

type Coord = [number, number, number?];
import type { MissionItem as Waypoint } from './mission.ts';
function check([x, y, z]: Coord) {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    Math.abs(x) > 180 ||
    Math.abs(y) > 85 ||
    (z !== undefined && (!Number.isFinite(z) || z < -1000 || z > 50000))
  )
    throw Error('Check WGS84 coordinates and elevation.');
}
export function routeDraft(coords: Coord[], defaultM: number) {
  if (coords.length < 2 || coords.length > 5000) throw Error('Use a single route with 2–5000 points.');
  if (!Number.isFinite(defaultM) || defaultM <= 0 || defaultM > 50000)
    throw Error('Set the default flight altitude.');
  return {
    type: 'mission',
    items: coords.map(([lonDeg, latDeg, z], seq) => {
      check([lonDeg, latDeg, z]);
      return {
        seq,
        command: 16,
        frame: z === undefined ? 3 : 0,
        current: seq === 0,
        autocontinue: true,
        latDeg,
        lonDeg,
        altM: z ?? defaultM,
        param1: 0,
        param2: 0,
        param3: 0,
        param4: null,
      };
    }),
  };
}
export function readKml(text: string): Coord[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('External XML declarations are unsupported.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const elements = (tag: string) => Array.from(doc.getElementsByTagNameNS('*', tag));
  const paths = elements('LineString'),
    points = elements('Point');
  if (
    elements('parsererror').length ||
    elements('Polygon').length ||
    elements('Track').length ||
    paths.length > 1 ||
    (paths.length && points.length)
  )
    throw Error('Choose one KML LineString or ordered point placemarks.');
  return [...paths, ...points].flatMap((el) => {
    const mode = el.getElementsByTagNameNS('*', 'altitudeMode')[0]?.textContent?.trim() || 'clampToGround';
    if (!['absolute', 'clampToGround'].includes(mode))
      throw Error('Resolve terrain-relative KML heights before import.');
    const text = el.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent?.trim();
    if (!text) throw Error('Missing KML coordinates');
    return text.split(/\s+/).map((row): Coord => {
      const fields = row.split(',');
      if (
        fields.length < 2 ||
        fields.length > 3 ||
        fields.some((c) => !c.trim()) ||
        (mode === 'absolute' && fields.length !== 3)
      )
        throw Error('Invalid KML coordinate');
      return [Number(fields[0]), Number(fields[1]), mode === 'absolute' ? Number(fields[2]) : undefined];
    });
  });
}
// Shapefile index and record lengths are expressed in 16-bit words. Refuse
// multipart geometry rather than joining disconnected flight legs.
export function readShp(bytes: ArrayBuffer): Coord[] {
  const v = new DataView(bytes);
  const i = (offset: number) => v.getInt32(offset, true),
    f = (offset: number) => v.getFloat64(offset, true);
  if (v.byteLength < 100 || v.getInt32(0) !== 9994 || v.getInt32(24) * 2 !== v.byteLength || i(28) !== 1000)
    throw Error('Invalid SHP header.');
  const type = i(32),
    result: Coord[] = [];
  for (let pos = 100; pos < v.byteLength; ) {
    const length = v.getInt32(pos + 4) * 2;
    pos += 8;
    const end = pos + length;
    if (length < 4 || end > v.byteLength || i(pos) !== type) throw Error('Invalid SHP record.');
    if (type === 1 || type === 11) {
      if (length < (type === 11 ? 28 : 20)) throw Error('Short SHP point.');
      result.push([f(pos + 4), f(pos + 12), type === 11 ? f(pos + 20) : undefined]);
    } else if (type === 3 || type === 13) {
      const n = i(pos + 40);
      if (
        result.length ||
        i(pos + 36) !== 1 ||
        i(pos + 44) !== 0 ||
        n < 2 ||
        n > 5000 ||
        length < 48 + n * 16 + (type === 13 ? 16 + 8 * n : 0)
      )
        throw Error('Use one continuous SHP polyline.');
      for (let k = 0; k < n; k++)
        result.push([
          f(pos + 48 + 16 * k),
          f(pos + 56 + 16 * k),
          type === 13 ? f(pos + 64 + 16 * n + 8 * k) : undefined,
        ]);
    } else throw Error('Use a WGS84 Point, PointZ, PolyLine or PolyLineZ shapefile.');
    if (result.length > 5000) throw Error('Split the route before importing.');
    pos = end;
  }
  return result;
}
export function routeExport(items: Waypoint[], home: number, format: 'kml' | 'shp') {
  if (items.length < 2 || items.length > 5000) throw Error('Select a route of 2–5000 waypoints.');
  const xyz = items.map((p) => {
    if (p.command !== 16 || ![0, 3, 5, 6].includes(p.frame))
      throw Error('Export only global or home-relative waypoint geometry.');
    const z = (p.altM ?? NaN) + ([3, 6].includes(p.frame) ? home : 0);
    if (!Number.isFinite(z)) throw Error('Set the home elevation before absolute export.');
    check([p.lonDeg, p.latDeg, z]);
    return [p.lonDeg, p.latDeg, z] as const;
  });
  if (format === 'kml')
    return (
      '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><LineString><altitudeMode>absolute</altitudeMode><coordinates>' +
      xyz.map((p) => p.join(',')).join(' ') +
      '</coordinates></LineString></Placemark></kml>'
    );
  const n = xyz.length,
    size = 64 + 24 * n;
  const bounds = xyz[0]!.map((_, k) => xyz.map((p) => p[k]!)).map((a) => [Math.min(...a), Math.max(...a)]);
  const box = [bounds[0]![0]!, bounds[1]![0]!, bounds[0]![1]!, bounds[1]![1]!];
  const header = (bytes: number) => {
    const v = new DataView(new ArrayBuffer(bytes));
    v.setInt32(0, 9994);
    v.setInt32(24, bytes / 2);
    v.setInt32(28, 1000, true);
    v.setInt32(32, 13, true);
    [...box, ...bounds[2]!].forEach((x, j) => v.setFloat64(36 + 8 * j, x, true));
    return v;
  };
  const shp = header(108 + size),
    shx = header(108);
  shp.setInt32(100, 1);
  shx.setInt32(100, 50);
  for (const v of [shp, shx]) v.setInt32(104, size / 2);
  shp.setInt32(108, 13, true);
  box.forEach((x, j) => shp.setFloat64(112 + 8 * j, x, true));
  shp.setInt32(144, 1, true);
  shp.setInt32(148, n, true);
  bounds[2]!.forEach((z, j) => shp.setFloat64(156 + 16 * n + j * 8, z, true));
  xyz.forEach(([x, y, z], j) => {
    shp.setFloat64(156 + 16 * j, x, true);
    shp.setFloat64(164 + 16 * j, y, true);
    shp.setFloat64(172 + 16 * n + 8 * j, z, true);
  });
  const dbf = new Uint8Array(68);
  dbf.set([3, 100, 1, 1, 1, 0, 0, 0, 65, 0, 2, 0]);
  dbf.set(strToU8('ID'), 32);
  dbf[43] = 78;
  dbf[48] = 1;
  dbf.set([13, 32, 49, 26], 64);
  const prj =
    'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]';
  return zipSync({
    'route.shp': new Uint8Array(shp.buffer),
    'route.shx': new Uint8Array(shx.buffer),
    'route.dbf': dbf,
    'route.prj': strToU8(prj),
  });
}
