import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import {
  buildKml,
  buildKmz,
  exportKmz,
  extractTrajectoryPoints,
  kmlAltitudeMode,
  missingPositionIntervals,
  type TrajectoryPoint,
} from '../src/planning/kmzExport.ts';

const points: TrajectoryPoint[] = [
  { tMs: 1000, lat: 47.0, lon: 8.0, altM: 510, altRef: 'msl' },
  { tMs: 2000, lat: null, lon: null, altM: null, altRef: 'unknown' },
  { tMs: 3000, lat: null, lon: 8.001, altM: 520, altRef: 'msl' },
  { tMs: 4000, lat: 47.002, lon: 8.002, altM: null, altRef: 'unknown' },
];

test('KML contains only valid points, in lon,lat,alt order', () => {
  const kml = buildKml(points, { name: 'Flight <1>' });
  assert.match(kml, /Flight &lt;1&gt;/);
  assert.match(kml, /8,47,510/);
  assert.match(kml, /8\.002,47\.002<\/coordinates>/); // unknown alt omitted, not invented
  assert.equal((kml.match(/<coordinates>/g) ?? []).length, 1);
  assert.throws(() => buildKml([{ tMs: 1, lat: null, lon: null, altM: null, altRef: 'unknown' }]), /No valid positions/);
});

test('missing intervals are reported without inventing points', () => {
  const intervals = missingPositionIntervals(points);
  assert.deepEqual(intervals, [{ startIndex: 1, endIndex: 2, startTms: 2000, endTms: 3000, count: 2 }]);
});

test('KMZ is a zip with doc.kml at the root', () => {
  const kmz = buildKmz(points);
  const files = unzipSync(kmz);
  assert.deepEqual(Object.keys(files), ['doc.kml']);
  assert.match(new TextDecoder().decode(files['doc.kml']), /<kml/);
  const result = exportKmz(points);
  assert.equal(result.validPoints, 2);
  assert.equal(result.totalPoints, 4);
  assert.equal(result.entries[0]!.path, 'doc.kml');
  assert.equal(result.missingIntervals.length, 1);
});

test('KML emits explicit altitudeMode, real TimeSpan/TimeStamp, and handles mixed references honestly', () => {
  assert.equal(kmlAltitudeMode('msl'), 'absolute');
  assert.equal(kmlAltitudeMode('relative'), 'relativeToGround');
  assert.equal(kmlAltitudeMode('unknown'), 'clampToGround');

  // Boot-relative timestamps (1970-01-01) must be omitted rather than emitted as fake UTC.
  const bootRelativeKml = buildKml(points, { includePoints: true });
  assert.match(bootRelativeKml, /<altitudeMode>absolute<\/altitudeMode>/);
  assert.doesNotMatch(bootRelativeKml, /1970-01-01/);
  assert.doesNotMatch(bootRelativeKml, /<TimeSpan>|<TimeStamp>/);

  // Real UTC epoch timestamps emit valid TimeSpan/TimeStamp.
  const t0 = Date.UTC(2026, 5, 1, 12, 0, 1);
  const t1 = Date.UTC(2026, 5, 1, 12, 0, 4);
  const realPoints: TrajectoryPoint[] = [
    { tMs: t0, lat: 47.0, lon: 8.0, altM: 510, altRef: 'msl' },
    { tMs: t1, lat: 47.002, lon: 8.002, altM: 520, altRef: 'msl' },
  ];
  const mslKml = buildKml(realPoints, { includePoints: true });
  assert.match(mslKml, /<altitudeMode>absolute<\/altitudeMode>/);
  assert.match(mslKml, /<TimeSpan><begin>2026-06-01T12:00:01\.000Z<\/begin><end>2026-06-01T12:00:04\.000Z<\/end><\/TimeSpan>/);
  assert.match(mslKml, /<TimeStamp><when>2026-06-01T12:00:01\.000Z<\/when><\/TimeStamp>/);

  const mixed: TrajectoryPoint[] = [
    { tMs: 10_000, lat: 47.0, lon: 8.0, altM: 500, altRef: 'msl' },
    { tMs: 11_000, lat: 47.001, lon: 8.001, altM: 20, altRef: 'relative' },
  ];
  const mixedKml = buildKml(mixed, { includePoints: true });
  assert.match(mixedKml, /<LineString>\n\s*<altitudeMode>clampToGround<\/altitudeMode>/);
  assert.match(mixedKml, /mix relative and MSL/);
  assert.match(mixedKml, /<Point><altitudeMode>absolute<\/altitudeMode><coordinates>8,47,500<\/coordinates><\/Point>/);
  assert.match(mixedKml, /<Point><altitudeMode>relativeToGround<\/altitudeMode><coordinates>8\.001,47\.001,20<\/coordinates><\/Point>/);
});

test('extractTrajectoryPoints preserves timestamps, degE7 scaling, and explicit altitude references', () => {
  const extracted = extractTrajectoryPoints([
    { name: 'GLOBAL_POSITION_INT', tMs: 1_700_000_000_000, fields: { lat: 470_000_000, lon: 80_000_000, alt: 512_500 } },
    { name: 'GLOBAL_POSITION_INT', tMs: 1_700_000_001_000, fields: { lat: 470_001_000, lon: 80_001_000, relative_alt: 25_000 } },
    { name: 'GPS', tMs: 1_700_000_002_000, fields: { Lat: 47.002, Lng: 8.002, Alt: 520 } },
    { name: 'GPS', tMs: 1_700_000_003_000, fields: { Lat: 0, Lng: 0, Alt: 0 } },
  ]);
  assert.equal(extracted.length, 3);
  assert.deepEqual(extracted[0], { tMs: 1_700_000_000_000, lat: 47, lon: 8, altM: 512.5, altRef: 'msl' });
  assert.deepEqual(extracted[1], { tMs: 1_700_000_001_000, lat: 47.0001, lon: 8.0001, altM: 25, altRef: 'relative' });
  assert.deepEqual(extracted[2], { tMs: 1_700_000_002_000, lat: 47.002, lon: 8.002, altM: 520, altRef: 'msl' });
});
