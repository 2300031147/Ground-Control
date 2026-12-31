import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { gamepadSample } from '../src/planning/gamepad.ts';
import { routeDraft, readShp, readShpRoute, routeExport } from '../src/planning/routeFiles.ts';
import { trackFromTlog } from '../src/planning/photoTrack.ts';
import exif from 'piexifjs';
import { photoTime, taggedCopy } from '../src/planning/photoTrack.ts';
import { applyRegionalFormat, regionalFormat } from '../src/api/locale.ts';

test('validates independent axes and stops gamepad input on release or disconnection', () => {
  const axis = (axis: number) => ({ axis, reverse: false, deadband: 0.1 });
  const config = { roll: axis(0), pitch: axis(1), yaw: axis(2), throttle: axis(3), deadmanButton: 0 };
  const pad = {
    axes: [0, 0.03, -1, -1],
    buttons: [{ pressed: true, touched: true, value: 1 }],
    connected: true,
  };
  const ranges = pad.axes.map(() => ({ min: -1, max: 1, center: 0 }));
  assert.deepEqual(gamepadSample(pad, config, ranges), { pitch: 0, roll: 0, yaw: -1, throttle: 0 });
  assert.throws(() => gamepadSample({ ...pad, connected: false }, config, ranges));
  assert.throws(() => gamepadSample({ ...pad, buttons: [] }, config, ranges));
  assert.throws(() => gamepadSample(pad, { ...config, yaw: axis(0) }, ranges));
});
test('round trips a Z polyline with mixed home and absolute heights', () => {
  const points = routeDraft(
    [
      [72, 21],
      [72.1, 21.2, 155],
    ],
    40,
  ).items;
  const files = routeExport(points, 100, 'shp');
  assert.ok(typeof files !== 'string');
  const shp = unzipSync(files)['route.shp']!;
  assert.deepEqual(readShp(Uint8Array.from(shp).buffer), [
    [72, 21, 140],
    [72.1, 21.2, 155],
  ]);
  assert.throws(() => readShp(new ArrayBuffer(100)));
  assert.match(String(routeExport(points, 100, 'kml')), /72,21,140/);
  assert.throws(() => routeExport(points, NaN, 'kml'));

  const withMeta = routeExport(points, 100, 'shp', {
    name: 'Field route',
    attributes: { CROP: 'wheat', NOTE: 'north gate' },
    losses: [],
  });
  assert.ok(typeof withMeta !== 'string');
  const zipped = unzipSync(withMeta);
  const parsed = readShpRoute(
    Uint8Array.from(zipped['route.shp']!).buffer,
    Uint8Array.from(zipped['route.dbf']!).buffer,
  );
  assert.equal(parsed.meta.name, 'Field route');
  assert.deepEqual(parsed.meta.attributes, { CROP: 'wheat', NOTE: 'north gate' });
  assert.equal(parsed.coords.length, 2);
});
test('rejects truncated or corrupt photo telemetry', () => {
  assert.throws(() => trackFromTlog(new ArrayBuffer(7)));
  const b = new Uint8Array(48);
  b.set([254, 30, 0, 1, 1, 24], 8);
  b[42] = 3;
  assert.throws(() => trackFromTlog(b.buffer), /Corrupt/);
});

test('tags a separate JPEG buffer and keeps capture time and hemisphere signs', () => {
  // Minimal JPEG marker stream for exercising metadata without a user photo.
  const markerStream = '\xff\xd8\xff\xe0\x00\x07JFIF\x00\xff\xda\x00\x02\xff\xd9';
  const original = exif.insert(exif.dump({ Exif: { 36867: '2026:03:12 12:34:56' } }), markerStream);
  const utcMs = photoTime(original);
  assert.equal(utcMs, Date.UTC(2026, 2, 12, 12, 34, 56));
  const copy = Buffer.from(
    taggedCopy(original, { utcMs, latitude: -25.5, longitude: -100, altitudeMslM: -1.2 }),
  ).toString('latin1');
  assert.equal(photoTime(copy), utcMs);
  assert.equal(exif.load(original).GPS?.[1], undefined);
  const gps = exif.load(copy).GPS!;
  assert.equal(gps[1], 'S');
  assert.equal(gps[3], 'W');
  assert.equal(gps[5], 1);
  assert.deepEqual(gps[6], [1200, 1000]);
});

test('invalid saved locale falls back to the system format', () => {
  applyRegionalFormat('en-in');
  assert.equal(regionalFormat, 'en-IN');
  applyRegionalFormat('invalid!!');
  assert.equal(regionalFormat, undefined);
});
