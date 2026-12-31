import { test } from 'node:test';
import assert from 'node:assert/strict';
import exif from 'piexifjs';
import {
  matchPhotos,
  interpolatePosition,
  resultFix,
  summarizeGeotag,
  type LogPosition,
} from '../src/planning/cameraGeotag.ts';
import { photoTime, taggedCopy, xmpSidecar } from '../src/planning/photoTrack.ts';

const positions: LogPosition[] = [
  { tMs: 1000, lat: 47.0, lon: 8.0, altM: 500 },
  { tMs: 3000, lat: 47.002, lon: 8.002, altM: 520 },
];
const triggers = [{ tMs: 2000, source: 'dataflash' as const, name: 'CAM' }];

test('interpolation is linear and refuses extrapolation', () => {
  const mid = interpolatePosition(positions, 2000)!;
  assert.ok(Math.abs(mid.lat - 47.001) < 1e-9 && Math.abs(mid.lon - 8.001) < 1e-9 && mid.altM === 510 && mid.interpolated);
  assert.equal(interpolatePosition(positions, 1000)?.interpolated, false);
  assert.equal(interpolatePosition(positions, 500), null);
  assert.equal(interpolatePosition(positions, 9000), null);
});

test('photos align to triggers with offset; originals preserved via new names', () => {
  const results = matchPhotos(
    [
      { fileName: 'IMG 0001.jpg', capturedAtMs: 1500 },
      { fileName: 'IMG2.jpg', capturedAtMs: 9000 },
      { fileName: 'nodate.jpg', capturedAtMs: null },
    ],
    triggers,
    positions,
    { offsetMs: 500, maxDeltaMs: 1000, strategy: 'nearest-trigger' },
  );
  assert.equal(results[0]!.status, 'matched');
  assert.equal(results[0]!.triggerTms, 2000);
  assert.equal(results[0]!.deltaMs, 0);
  assert.ok(Math.abs(results[0]!.position!.lat - 47.001) < 1e-9);
  assert.notEqual(results[0]!.outputFileName, results[0]!.fileName);
  assert.match(results[0]!.outputFileName, /^1-/);
  assert.equal(results[1]!.status, 'unmatched');
  assert.equal(results[1]!.reason, 'no-trigger-in-window');
  assert.equal(results[2]!.reason, 'missing-timestamp');
  const summary = summarizeGeotag(results);
  assert.equal(summary.matched, 1);
  assert.equal(summary.byReason['no-trigger-in-window'], 1);
});

test('tight window rejects, nearest-track matches without triggers', () => {
  const tight = matchPhotos([{ fileName: 'a.jpg', capturedAtMs: 1500 }], triggers, positions, {
    offsetMs: 0,
    maxDeltaMs: 100,
    strategy: 'nearest-trigger',
  });
  assert.equal(tight[0]!.status, 'unmatched');

  const track = matchPhotos([{ fileName: 'a.jpg', capturedAtMs: 2000 }], [], positions, {
    offsetMs: 0,
    maxDeltaMs: 1000,
    strategy: 'nearest-track',
  });
  assert.equal(track[0]!.status, 'matched');
  assert.ok(Math.abs(track[0]!.position!.lon - 8.001) < 1e-9);
});

test('corrupt positions/triggers are ignored and taggedCopy returns independent validated bytes', () => {
  const dirtyPositions: LogPosition[] = [
    { tMs: NaN, lat: 47, lon: 8, altM: 500 },
    { tMs: 1000, lat: 95, lon: 8, altM: 500 },
    ...positions,
  ];
  const res = matchPhotos(
    [{ fileName: 'p.jpg', capturedAtMs: 2000 }],
    [{ tMs: NaN, source: 'ulog' }, ...triggers],
    dirtyPositions,
    { offsetMs: 0, maxDeltaMs: 100, strategy: 'nearest-trigger' },
  );
  assert.equal(res[0]!.status, 'matched');
  assert.ok(Math.abs(res[0]!.position!.lat - 47.001) < 1e-9);

  const markerStream = '\xff\xd8\xff\xe0\x00\x07JFIF\x00\xff\xda\x00\x02\xff\xd9';
  const blankOffset = exif.insert(
    exif.dump({ Exif: { 36867: '2026:03:12 12:34:56' } }),
    markerStream,
  );
  const utcMs = photoTime(blankOffset);
  assert.equal(utcMs, Date.UTC(2026, 2, 12, 12, 34, 56));

  const outA = taggedCopy(blankOffset, { utcMs, latitude: 47.1, longitude: 8.2, altitudeMslM: 500 });
  const outB = taggedCopy(blankOffset, { utcMs, latitude: 47.1, longitude: 8.2, altitudeMslM: 500 });
  assert.notEqual(outA.buffer, outB.buffer);
  outA[0] = 0x00;
  assert.equal(outB[0], 0xff);
  assert.throws(() => taggedCopy(blankOffset, { utcMs, latitude: 91, longitude: 8, altitudeMslM: 500 }), /latitude/);
  assert.throws(() => taggedCopy(blankOffset, { utcMs, latitude: 47, longitude: -181, altitudeMslM: 500 }), /longitude/);
  assert.throws(() => taggedCopy(blankOffset, { utcMs, latitude: 47, longitude: 8, altitudeMslM: NaN }), /altitude/);

  const xmp = xmpSidecar('p&<1>.jpg', { utcMs, latitude: -25.5, longitude: 8.2, altitudeMslM: 500 });
  assert.match(xmp, /exif:GPSLatitude="25\.5000000,S"/);
  assert.match(xmp, /exif:GPSLongitude="8\.2000000,E"/);
  assert.match(xmp, /exif:GPSAltitude="500\.00"/);
  assert.match(xmp, /dc:title="p&amp;&lt;1&gt;\.jpg"/);
});

test('resultFix converts matched results and rejects unmatched ones', () => {
  const results = matchPhotos(
    [
      { fileName: 'IMG_0001.JPG', capturedAtMs: 1500 },
      { fileName: 'far.jpg', capturedAtMs: 9000 },
    ],
    triggers,
    positions,
    { offsetMs: 500, maxDeltaMs: 1000, strategy: 'nearest-trigger' },
  );
  const fix = resultFix(results[0]!);
  assert.deepEqual(fix, {
    utcMs: 2000,
    latitude: results[0]!.position!.lat,
    longitude: results[0]!.position!.lon,
    altitudeMslM: results[0]!.position!.altM,
  });
  const tagged = taggedCopy(
    exif.insert(exif.dump({ Exif: { 36867: '2026:03:12 12:34:56' } }), '\xff\xd8\xff\xe0\x00\x07JFIF\x00\xff\xda\x00\x02\xff\xd9'),
    fix!,
  );
  assert.equal(tagged[0], 0xff);
  assert.equal(resultFix(results[1]!), null);
});
