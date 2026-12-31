// KML/KMZ export from trajectory points. Missing positions are reported as
// intervals; no points are ever invented.
import { zipSync } from 'fflate';

export type AltRef = 'msl' | 'relative' | 'unknown';

export interface TrajectoryPoint {
  tMs: number;
  lat: number | null;
  lon: number | null;
  altM: number | null;
  altRef: AltRef;
}

export interface MissingInterval {
  startIndex: number;
  endIndex: number;
  startTms: number;
  endTms: number;
  count: number;
}

export function isValidPosition(p: TrajectoryPoint): boolean {
  return (
    Number.isFinite(p.tMs) &&
    p.lat != null && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 &&
    p.lon != null && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180
  );
}

export function missingPositionIntervals(points: readonly TrajectoryPoint[]): MissingInterval[] {
  const out: MissingInterval[] = [];
  let start = -1;
  for (let i = 0; i <= points.length; i++) {
    const missing = i < points.length && !isValidPosition(points[i]!);
    if (missing && start < 0) start = i;
    if (!missing && start >= 0) {
      out.push({
        startIndex: start,
        endIndex: i - 1,
        startTms: points[start]!.tMs,
        endTms: points[i - 1]!.tMs,
        count: i - start,
      });
      start = -1;
    }
  }
  return out;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function wrapLon(lon: number): number {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

export function kmlAltitudeMode(altRef: AltRef): 'absolute' | 'relativeToGround' | 'clampToGround' {
  if (altRef === 'msl') return 'absolute';
  if (altRef === 'relative') return 'relativeToGround';
  return 'clampToGround';
}

// Earliest plausible Unix epoch timestamp for real flight logs (2000-01-01 UTC).
// Boot-relative timestamps (e.g. DataFlash TimeUS / ULog timestamp) fall near 1970 and must not be emitted as UTC.
const MIN_REAL_EPOCH_MS = Date.UTC(2000, 0, 1);

function safeIso(tMs: number): string | null {
  if (!Number.isFinite(tMs) || tMs < MIN_REAL_EPOCH_MS) return null;
  const d = new Date(tMs);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface KmlOptions {
  name?: string;
  includePoints?: boolean;
}

export function buildKml(points: readonly TrajectoryPoint[], opts: KmlOptions = {}): string {
  const valid = points.filter(isValidPosition);
  if (!valid.length) throw new Error('No valid positions to export; KMZ/KML requires at least one positioned point.');
  const name = escapeXml(opts.name?.trim() || 'Flight trajectory');
  const altitudeRefs = new Set<AltRef>(
    valid
      .filter((p) => p.altM != null && Number.isFinite(p.altM) && p.altRef !== 'unknown')
      .map((p) => p.altRef),
  );
  const singleAltRef: AltRef = altitudeRefs.size === 1 ? [...altitudeRefs][0]! : 'unknown';
  const mixedAltRefs = altitudeRefs.size > 1;
  const lineAltMode = kmlAltitudeMode(singleAltRef);
  const coords = valid
    .map((p) => {
      const includeAlt =
        !mixedAltRefs && p.altM != null && Number.isFinite(p.altM) && p.altRef !== 'unknown';
      const alt = includeAlt ? `,${p.altM}` : '';
      return `${wrapLon(p.lon!)},${p.lat}${alt}`;
    })
    .join(' ');
  let minT = Infinity;
  let maxT = -Infinity;
  for (const p of valid) {
    if (p.tMs < minT) minT = p.tMs;
    if (p.tMs > maxT) maxT = p.tMs;
  }
  const beginIso = safeIso(minT);
  const endIso = safeIso(maxT);
  const timeSpanXml =
    beginIso && endIso
      ? `      <TimeSpan><begin>${beginIso}</begin><end>${endIso}</end></TimeSpan>`
      : null;
  const descXml = mixedAltRefs
    ? '      <description>Track omits altitudes because source points mix relative and MSL references; per-point placemarks preserve explicit altitudeMode.</description>'
    : null;
  const placemarks: string[] = [];
  if (opts.includePoints) {
    for (const p of valid) {
      const hasAlt = p.altM != null && Number.isFinite(p.altM) && p.altRef !== 'unknown';
      const alt = hasAlt ? `,${p.altM}` : '';
      const mode = kmlAltitudeMode(hasAlt ? p.altRef : 'unknown');
      const iso = safeIso(p.tMs);
      const tsXml = iso ? `<TimeStamp><when>${iso}</when></TimeStamp>` : '';
      placemarks.push(
        `    <Placemark><name>${iso ?? ''}</name>${tsXml}<Point><altitudeMode>${mode}</altitudeMode><coordinates>${wrapLon(p.lon!)},${p.lat}${alt}</coordinates></Point></Placemark>`,
      );
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${name}</name>`,
    '    <Placemark>',
    `      <name>${name} track</name>`,
    ...(descXml ? [descXml] : []),
    ...(timeSpanXml ? [timeSpanXml] : []),
    '      <LineString>',
    `        <altitudeMode>${lineAltMode}</altitudeMode>`,
    '        <tessellate>1</tessellate>',
    `        <coordinates>${coords}</coordinates>`,
    '      </LineString>',
    '    </Placemark>',
    ...placemarks,
    '  </Document>',
    '</kml>',
    '',
  ].join('\n');
}

export interface LogPositionMessage {
  name: string;
  fields: Readonly<Record<string, unknown>>;
  tMs: number;
}

function finiteField(f: Readonly<Record<string, unknown>>, keys: readonly string[]): number | null {
  for (const k of keys) {
    const v = f[k];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Convert decoded log messages into TrajectoryPoints preserving real timestamps,
 * degE7-to-degree coordinate scaling, and explicit altitude references/units.
 */
export function extractTrajectoryPoints(messages: readonly LogPositionMessage[]): TrajectoryPoint[] {
  const out: TrajectoryPoint[] = [];
  for (const m of messages) {
    const f = m.fields;
    const latRaw = finiteField(f, ['latitude_deg', 'Lat', 'lat', 'latitude']);
    const lonRaw = finiteField(f, ['longitude_deg', 'Lng', 'lon', 'longitude']);
    if (latRaw === null || lonRaw === null || (latRaw === 0 && lonRaw === 0)) continue;
    const lat = Math.abs(latRaw) > 90 ? latRaw / 1e7 : latRaw;
    const lon = Math.abs(lonRaw) > 180 ? lonRaw / 1e7 : lonRaw;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    let altM: number | null = null;
    let altRef: AltRef = 'unknown';

    const mslDirect = finiteField(f, ['altitude_msl_m', 'altitudeMslM', 'alt_msl', 'AltMSL']);
    const relDirect = finiteField(f, ['relative_alt_m', 'alt_rel', 'AltRel']);
    const relMm = finiteField(f, ['relative_alt']);
    const genericAlt = finiteField(f, ['Alt', 'alt', 'altitude']);

    if (mslDirect !== null) {
      altM = mslDirect;
      altRef = 'msl';
    } else if (relDirect !== null) {
      altM = relDirect;
      altRef = 'relative';
    } else if (m.name === 'GLOBAL_POSITION_INT') {
      if (genericAlt !== null) {
        altM = genericAlt / 1000;
        altRef = 'msl';
      } else if (relMm !== null) {
        altM = relMm / 1000;
        altRef = 'relative';
      }
    } else if (m.name === 'GPS_RAW_INT') {
      if (genericAlt !== null) {
        altM = genericAlt / 1000;
        altRef = 'msl';
      }
    } else if (m.name === 'vehicle_global_position' || m.name === 'GPS') {
      if (genericAlt !== null) {
        altM = genericAlt;
        altRef = 'msl';
      }
    } else if (genericAlt !== null) {
      altM = genericAlt;
      altRef = 'unknown';
    }

    out.push({
      tMs: Number.isFinite(m.tMs) ? m.tMs : NaN,
      lat,
      lon,
      altM,
      altRef,
    });
  }
  return out;
}

export interface KmzEntryPlan {
  path: string;
  description: string;
  estimatedBytes: number;
}

/** Packaging plan: a KMZ is a zip whose root entry must be doc.kml. */
export function kmzEntries(points: readonly TrajectoryPoint[], opts: KmlOptions = {}): KmzEntryPlan[] {
  const kml = buildKml(points, opts);
  return [{ path: 'doc.kml', description: 'KML document (track line)', estimatedBytes: new TextEncoder().encode(kml).length }];
}

export function buildKmz(points: readonly TrajectoryPoint[], opts: KmlOptions = {}): Uint8Array {
  const kml = buildKml(points, opts);
  return zipSync({ 'doc.kml': new TextEncoder().encode(kml) }, { level: 6 });
}

export interface KmzExportResult {
  kmz: Uint8Array;
  entries: KmzEntryPlan[];
  missingIntervals: MissingInterval[];
  validPoints: number;
  totalPoints: number;
}

export function exportKmz(points: readonly TrajectoryPoint[], opts: KmlOptions = {}): KmzExportResult {
  return {
    kmz: buildKmz(points, opts),
    entries: kmzEntries(points, opts),
    missingIntervals: missingPositionIntervals(points),
    validPoints: points.filter(isValidPosition).length,
    totalPoints: points.length,
  };
}
