import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateCircularSurvey, previewCircularSurvey, validateCircularSurveyParams,
} from '../src/planning/circularSurvey.ts';
import { distance } from '../src/planning/mission.ts';

const base = { center: { latDeg: 47.4, lonDeg: 8.5 }, radiusM: 100, spacingM: 20, altitudeM: 60 };

test('generates the expected count of waypoint items on the circle', () => {
  const r = generateCircularSurvey(base);
  assert.equal(r.count, 31); // floor(2*pi*100/20)
  assert.equal(r.items.length, 31);
  assert.ok(r.items.every((i) => i.command === 16 && i.altM === 60 && i.frame === 3));
  assert.ok(Math.abs(r.circumferenceM - 628.3185) < 0.01);
  assert.ok(Math.abs(r.actualSpacingM - r.circumferenceM / 31) < 1e-9);
  for (const p of r.points) {
    const d = distance(base.center, p);
    assert.ok(Math.abs(d - 100) < 1.5, `point radius ${d}`);
  }
});

test('bounds span exactly one radius from the centre', () => {
  const r = generateCircularSurvey(base);
  const dLat = 100 / 111195;
  assert.ok(Math.abs(r.bounds.north - (47.4 + dLat)) < 1e-12);
  assert.ok(Math.abs(r.bounds.south - (47.4 - dLat)) < 1e-12);
  const preview = previewCircularSurvey(base);
  assert.deepEqual(preview.bounds, r.bounds);
  assert.equal(preview.count, r.count);
});

test('direction and start heading shape the point order', () => {
  const cw = generateCircularSurvey({ ...base, direction: 'cw', startHeadingDeg: 0 });
  // first point due north of centre
  assert.ok(cw.points[0]!.latDeg > base.center.latDeg);
  assert.ok(Math.abs(cw.points[0]!.lonDeg - base.center.lonDeg) < 1e-12);
  const ccw = generateCircularSurvey({ ...base, direction: 'ccw', startHeadingDeg: 0 });
  // second ccw point is west of centre, second cw point is east
  assert.ok(ccw.points[1]!.lonDeg < base.center.lonDeg);
  assert.ok(cw.points[1]!.lonDeg > base.center.lonDeg);
  const east = generateCircularSurvey({ ...base, startHeadingDeg: 90 });
  assert.ok(east.points[0]!.lonDeg > base.center.lonDeg);
  assert.ok(Math.abs(east.points[0]!.latDeg - base.center.latDeg) < 1e-9);
});

test('default spacing yields 36 points minimum-size guard holds', () => {
  const r = generateCircularSurvey({ center: base.center, radiusM: 10, altitudeM: 30 });
  assert.equal(r.count, 36);
  const tiny = generateCircularSurvey({ ...base, radiusM: 2, spacingM: 50 });
  assert.equal(tiny.count, 8);
});

test('validation rejects bad radius, spacing, altitude, centre', () => {
  assert.ok(validateCircularSurveyParams({ ...base, radiusM: 0 }).length);
  assert.ok(validateCircularSurveyParams({ ...base, radiusM: -5 }).length);
  assert.ok(validateCircularSurveyParams({ ...base, spacingM: 0 }).length);
  assert.ok(validateCircularSurveyParams({ ...base, altitudeM: 0 }).length);
  assert.ok(validateCircularSurveyParams({ ...base, center: { latDeg: 91, lonDeg: 0 } }).length);
  assert.throws(() => generateCircularSurvey({ ...base, radiusM: NaN }), /Radius/);
});

test('max points cap is an error, not a silent truncation', () => {
  assert.throws(() => generateCircularSurvey({ ...base, spacingM: 0.5 }), /cap/);
  assert.throws(() => generateCircularSurvey({ ...base, spacingM: 1, maxPoints: 10 }), /cap/);
  const ok = generateCircularSurvey({ ...base, spacingM: 1, maxPoints: 700 });
  assert.equal(ok.count, 628);
});
