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
export interface RouteFileMeta {
  name?: string;
  attributes: Record<string, string>;
  /** Information that cannot be represented in the destination format (Task 071). */
  losses: string[];
}

function decodeXmlEntities(v: string): string {
  return v
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function readKmlRoute(text: string): { coords: Coord[]; meta: RouteFileMeta } {
  const meta: RouteFileMeta = { attributes: {}, losses: [] };
  // Placemark name + ExtendedData attributes are preserved when present.
  const nameMatch = /<name>([^<]*)<\/name>/.exec(text);
  if (nameMatch?.[1]?.trim()) meta.name = decodeXmlEntities(nameMatch[1].trim());
  for (const m of text.matchAll(/<Data\s+name="([^"]+)"\s*>\s*<value>([^<]*)<\/value>\s*<\/Data>/g))
    meta.attributes[decodeXmlEntities(m[1]!)] = decodeXmlEntities(m[2]!);
  for (const m of text.matchAll(/<SimpleData\s+name="([^"]+)"\s*>([^<]*)<\/SimpleData>/g))
    meta.attributes[decodeXmlEntities(m[1]!)] = decodeXmlEntities(m[2]!);
  const placemarkCount = (text.match(/<Placemark[\s>]/g) ?? []).length;
  if (placemarkCount > 1)
    meta.losses.push('Multiple placemarks were present; only the first geometry is imported as one route.');
  return { coords: readKml(text), meta };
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
export function readDbfAttributes(bytes: ArrayBuffer): { name?: string; attributes: Record<string, string> } {
  const v = new DataView(bytes);
  if (v.byteLength < 33) throw Error('Invalid DBF header.');
  const recordCount = v.getUint32(4, true);
  const headerLen = v.getUint16(8, true);
  const recordLen = v.getUint16(10, true);
  if (headerLen < 33 || headerLen > v.byteLength || recordLen < 1) throw Error('Invalid DBF header.');
  const fields: { name: string; len: number }[] = [];
  let pos = 32;
  while (pos + 32 <= headerLen && v.getUint8(pos) !== 0x0d) {
    const rawName = new Uint8Array(bytes, pos, 11);
    let nameEnd = rawName.indexOf(0);
    if (nameEnd < 0) nameEnd = 11;
    const name = new TextDecoder().decode(rawName.subarray(0, nameEnd)).trim();
    const len = v.getUint8(pos + 16);
    if (!name || len < 1) throw Error('Invalid DBF field definition.');
    fields.push({ name, len });
    pos += 32;
  }
  if (!fields.length) throw Error('DBF has no attribute fields.');
  if (fields.reduce((sum, f) => sum + f.len, 0) + 1 > recordLen || headerLen + recordCount * recordLen > v.byteLength)
    throw Error('Invalid DBF record layout.');
  for (let record = 0; record < recordCount; record++) {
    const start = headerLen + record * recordLen;
    if (v.getUint8(start) !== 0x20) continue;
    let off = start + 1;
    let name: string | undefined;
    const attributes: Record<string, string> = {};
    for (const field of fields) {
      const value = new TextDecoder().decode(new Uint8Array(bytes, off, field.len)).replace(/\0/g, '').trim();
      off += field.len;
      if (field.name.toUpperCase() === 'NAME') {
        if (value) name = value;
      } else if (field.name.toUpperCase() !== 'ID' && value !== '') attributes[field.name] = value;
    }
    return name !== undefined ? { name, attributes } : { attributes };
  }
  return { attributes: {} };
}

export function readShpRoute(
  shp: ArrayBuffer,
  dbf?: ArrayBuffer | null,
): { coords: Coord[]; meta: RouteFileMeta } {
  const coords = readShp(shp);
  const meta: RouteFileMeta = { attributes: {}, losses: [] };
  if (!dbf) {
    meta.losses.push('No .dbf file was supplied; SHP attributes were not imported.');
    return { coords, meta };
  }
  const parsed = readDbfAttributes(dbf);
  if (parsed.name) meta.name = parsed.name;
  meta.attributes = parsed.attributes;
  const recordCount = new DataView(dbf).getUint32(4, true);
  if (recordCount > 1)
    meta.losses.push('Multiple DBF records were present; only the first record is imported as one route.');
  return { coords, meta };
}

export function routeExportLosses(meta: RouteFileMeta | undefined, format: 'kml' | 'shp'): string[] {
  if (!meta) return [];
  const losses: string[] = [];
  if (format === 'shp') {
    if (meta.name && meta.name.length > 32)
      losses.push('Route name exceeds the 32-character DBF field and will be truncated.');
    for (const [rawKey, rawVal] of Object.entries(meta.attributes)) {
      if (rawKey.toUpperCase() === 'ID' || rawKey.toUpperCase() === 'NAME') {
        losses.push(`SHP/DBF reserves the field name ${rawKey}; use KML to preserve it.`);
        continue;
      }
      const safe = rawKey.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 10) || 'ATTR';
      if (safe !== rawKey)
        losses.push(`SHP/DBF stores "${rawKey}" as "${safe}"; the original attribute name is not preserved.`);
      if (String(rawVal).length > 254)
        losses.push(`Attribute "${rawKey}" exceeds 254 characters and will be truncated.`);
    }
    if (Object.keys(meta.attributes).length > 250)
      losses.push('SHP/DBF supports limited attribute columns; extra attributes will be dropped.');
  }
  return losses;
}

export function routeExport(
  items: Waypoint[],
  home: number,
  format: 'kml' | 'shp',
  meta?: RouteFileMeta,
) {
  if (items.length < 2 || items.length > 5000) throw Error('Select a route of 2–5000 waypoints.');
  const xyz = items.map((p) => {
    if (p.command !== 16 || ![0, 3, 5, 6].includes(p.frame))
      throw Error('Export only global or home-relative waypoint geometry.');
    const z = (p.altM ?? NaN) + ([3, 6].includes(p.frame) ? home : 0);
    if (!Number.isFinite(z)) throw Error('Set the home elevation before absolute export.');
    check([p.lonDeg, p.latDeg, z]);
    return [p.lonDeg, p.latDeg, z] as const;
  });
  if (format === 'kml') {
    const esc = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const nameXml = meta?.name ? '<name>' + esc(meta.name) + '</name>' : '';
    const attrs = meta ? Object.entries(meta.attributes) : [];
    const extXml = attrs.length
      ? '<ExtendedData>' +
        attrs.map(([k, v]) => '<Data name="' + esc(k) + '"><value>' + esc(v) + '</value></Data>').join('') +
        '</ExtendedData>'
      : '';
    return (
      '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark>' +
      nameXml +
      extXml +
      '<LineString><altitudeMode>absolute</altitudeMode><coordinates>' +
      xyz.map((p) => p.join(',')).join(' ') +
      '</coordinates></LineString></Placemark></kml>'
    );
  }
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
  // DBF III with ID (N), NAME (C,32), and sanitized custom attribute columns (C, up to 254).
  const extraAttrs = Object.entries(meta?.attributes ?? {}).filter(
    ([k, v]) => k.toUpperCase() !== 'ID' && k.toUpperCase() !== 'NAME' && v !== undefined && v !== null,
  );
  const usedNames = new Set(['ID', 'NAME']);
  const attrFields = extraAttrs.map(([rawKey, rawVal]) => {
    const base = rawKey.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 10) || 'ATTR';
    let name = base;
    let suffix = 1;
    while (usedNames.has(name)) {
      const tail = String(suffix++);
      name = base.slice(0, 10 - tail.length) + tail;
    }
    usedNames.add(name);
    const value = String(rawVal).slice(0, 254);
    const len = Math.max(1, Math.min(254, value.length));
    return { name, type: 67, len, value };
  });
  const dbfFields = [
    { name: 'ID', type: 78, len: 1, value: '1' },
    { name: 'NAME', type: 67, len: 32, value: meta?.name ? meta.name.slice(0, 32) : '' },
    ...attrFields,
  ];
  const dbfHeaderLen = 32 + 32 * dbfFields.length + 1;
  const dbfRecordLen = 1 + dbfFields.reduce((sum, f) => sum + f.len, 0);
  const dbf = new Uint8Array(dbfHeaderLen + dbfRecordLen + 1);
  dbf[0] = 3;
  dbf[1] = 100;
  dbf[2] = 1;
  dbf[3] = 1;
  dbf[4] = 1;
  const dbfView = new DataView(dbf.buffer);
  dbfView.setUint16(8, dbfHeaderLen, true);
  dbfView.setUint16(10, dbfRecordLen, true);
  dbfFields.forEach((f, fi) => {
    const off = 32 + 32 * fi;
    dbf.set(strToU8(f.name), off);
    dbf[off + 11] = f.type;
    dbf[off + 16] = f.len;
  });
  dbf[32 + 32 * dbfFields.length] = 13;
  let recPos = dbfHeaderLen;
  dbf[recPos++] = 32; // not deleted
  for (const f of dbfFields) {
    const bytes = strToU8(f.value.slice(0, f.len));
    dbf.set(bytes, recPos);
    recPos += f.len;
  }
  dbf[dbf.length - 1] = 26;
  const prj =
    'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]';
  return zipSync({
    'route.shp': new Uint8Array(shp.buffer),
    'route.shx': new Uint8Array(shx.buffer),
    'route.dbf': dbf,
    'route.prj': strToU8(prj),
  });
}
