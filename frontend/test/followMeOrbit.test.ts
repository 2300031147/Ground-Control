import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFollowMe, selectFollowSource, isFixFresh, DEFAULT_FOLLOW_ME_LIMITS,
  startOperatorPositionWatch, type OperatorFix, type GeolocationLike,
} from '../src/planning/followMe.ts';
import {
  validateOrbitPlan, generateOrbitPreview, describeOrbitPreview, orbitCapability, circleRateForDirection, type OrbitLimits,
} from '../src/planning/orbitPlan.ts';
import { distance } from '../src/planning/mission.ts';

const NOW = 1_000_000;
const fix = (over: Partial<OperatorFix> = {}): OperatorFix => ({
  latDeg: 47.4, lonDeg: 8.5, accuracyM: 5, timestampMs: NOW - 1000, source: 'phone', ...over,
});

test('fresh accurate fix is ready', () => {
  const r = evaluateFollowMe({ fix: fix(), nowMs: NOW });
  assert.equal(r.state, 'ready');
  assert.equal(r.canStart, true);
  assert.equal(r.ageMs, 1000);
});

test('stale, inaccurate, missing and invalid fixes block with reasons', () => {
  const stale = evaluateFollowMe({ fix: fix({ timestampMs: NOW - 60_000 }), nowMs: NOW });
  assert.equal(stale.state, 'stale');
  assert.equal(stale.canStart, false);
  assert.ok(stale.reasons.some((s) => s.includes('old')));

  const inacc = evaluateFollowMe({ fix: fix({ accuracyM: 500 }), nowMs: NOW });
  assert.equal(inacc.state, 'inaccurate');
  const unknownAcc = evaluateFollowMe({ fix: fix({ accuracyM: null }), nowMs: NOW });
  assert.equal(unknownAcc.state, 'inaccurate');

  assert.equal(evaluateFollowMe({ fix: null, nowMs: NOW }).state, 'no-fix');
  assert.equal(evaluateFollowMe({ fix: fix({ timestampMs: null }), nowMs: NOW }).state, 'stale');
  assert.equal(evaluateFollowMe({ fix: fix({ latDeg: 999 }), nowMs: NOW }).state, 'invalid');
  assert.equal(evaluateFollowMe({ fix: fix({ timestampMs: NOW + 5000 }), nowMs: NOW }).state, 'invalid');
  assert.equal(evaluateFollowMe({ fix: fix(), nowMs: NOW, enabled: false }).canStart, false);
});

test('freshness boundary is inclusive of maxAgeMs', () => {
  const atLimit = fix({ timestampMs: NOW - DEFAULT_FOLLOW_ME_LIMITS.maxAgeMs });
  assert.equal(isFixFresh(atLimit, NOW, DEFAULT_FOLLOW_ME_LIMITS.maxAgeMs), true);
  assert.equal(evaluateFollowMe({ fix: atLimit, nowMs: NOW }).canStart, true);
  assert.equal(isFixFresh(fix({ timestampMs: NOW - 5001 }), NOW, 5000), false);
});

test('source selection picks freshest usable fix and reports rejects', () => {
  const fixes = [
    fix({ source: 'stale-gps', timestampMs: NOW - 90_000 }),
    fix({ source: 'worse', timestampMs: NOW - 2000, accuracyM: 20 }),
    fix({ source: 'best', timestampMs: NOW - 500, accuracyM: 3 }),
  ];
  const sel = selectFollowSource(fixes, NOW);
  assert.equal(sel.fix?.source, 'best');
  assert.equal(sel.evaluation.canStart, true);
  assert.deepEqual(sel.rejected.map((r) => r.fix.source), ['stale-gps']);

  const none = selectFollowSource([fix({ source: 'old', timestampMs: NOW - 90_000 })], NOW);
  assert.equal(none.fix, null);
  assert.equal(none.evaluation.canStart, false);
  assert.equal(none.evaluation.state, 'stale');
  assert.equal(selectFollowSource([], NOW).evaluation.state, 'no-fix');
});

// --- orbit ---

const limits: OrbitLimits = { minRadiusM: 10, maxRadiusM: 2000, minAltitudeM: 10, maxAltitudeM: 400 };
const orbit = { center: { latDeg: 47.4, lonDeg: 8.5 }, radiusM: 100, altitudeM: 80, direction: 'cw' as const };

test('orbit validation enforces caller limits', () => {
  assert.equal(validateOrbitPlan(orbit, limits).valid, true);
  assert.equal(validateOrbitPlan({ ...orbit, radiusM: 5 }, limits).valid, false);
  assert.equal(validateOrbitPlan({ ...orbit, radiusM: 5000 }, limits).valid, false);
  assert.equal(validateOrbitPlan({ ...orbit, altitudeM: 999 }, limits).valid, false);
  assert.ok(validateOrbitPlan({ ...orbit, center: { latDeg: 100, lonDeg: 0 } }, limits).errors.some((e) => e.includes('latitude')));
  assert.equal(validateOrbitPlan(orbit, { ...limits, maxRadiusM: 1 }).valid, false);
});

test('orbit preview points lie on the circle in the requested direction', () => {
  const pts = generateOrbitPreview(orbit, limits);
  assert.equal(pts.length, 72);
  for (const p of pts) assert.ok(Math.abs(distance(orbit.center, p) - 100) < 1.5);
  assert.ok(pts[1]!.lonDeg > orbit.center.lonDeg); // cw from north goes east
  const ccw = generateOrbitPreview({ ...orbit, direction: 'ccw' }, limits);
  assert.ok(ccw[1]!.lonDeg < orbit.center.lonDeg);
  assert.throws(() => generateOrbitPreview({ ...orbit, radiusM: 1 }, limits), /minimum/);
  assert.throws(() => generateOrbitPreview(orbit, limits, 0.1), /cap/);
});

test('orbit capability gate follows LOITER_UNLIM availability', () => {
  assert.equal(orbitCapability({ firmwareFamily: 'px4', vehicleKind: 'plane' }).supported, true);
  assert.equal(orbitCapability({ firmwareFamily: 'ardupilot', vehicleKind: 'rover' }).supported, false);
  assert.equal(orbitCapability({ firmwareFamily: 'ardupilot', vehicleKind: 'copter' }).supported, true);
});

test('circleRateForDirection applies official sign semantics, preserving magnitude (task 052)', () => {
  assert.equal(circleRateForDirection(25, 'cw'), 25);
  assert.equal(circleRateForDirection(25, 'ccw'), -25);
  assert.equal(circleRateForDirection(-25, 'cw'), 25);
  assert.equal(circleRateForDirection(-25, 'ccw'), -25);
  assert.equal(circleRateForDirection(0, 'cw'), null);
  assert.equal(circleRateForDirection(null, 'ccw'), null);
  assert.equal(circleRateForDirection(undefined, 'cw'), null);
  assert.equal(circleRateForDirection(NaN, 'cw'), null);
});

test('describeOrbitPreview returns geometry without throwing on invalid input (task 052)', () => {
  const ok = describeOrbitPreview(orbit, limits);
  assert.equal(ok.valid, true);
  assert.equal(ok.pointCount, 72);
  assert.equal(ok.points.length, 72);
  assert.ok(Math.abs(ok.circumferenceM! - 2 * Math.PI * 100) < 0.01);
  assert.equal(ok.direction, 'cw');

  const bad = describeOrbitPreview({ ...orbit, radiusM: -5 }, limits);
  assert.equal(bad.valid, false);
  assert.equal(bad.pointCount, null);
  assert.equal(bad.points.length, 0);
  assert.ok(bad.errors.length > 0);
});

test('startOperatorPositionWatch continuously updates fixes and cleans up on stop/error (task 053)', () => {
  let cleared: number | null = null;
  let onSuccess!: (pos: GeolocationPosition) => void;
  let onError!: (err: { message?: string }) => void;
  const geo: GeolocationLike = {
    watchPosition(s, e) {
      onSuccess = s;
      onError = e;
      return 42;
    },
    clearWatch(id) {
      cleared = id;
    },
  };
  const fixes: OperatorFix[] = [];
  const errors: string[] = [];
  const handle = startOperatorPositionWatch(geo, {
    onFix: (f) => fixes.push(f),
    onError: (m) => errors.push(m),
  });
  assert.equal(handle.isActive(), true);
  const mkPos = (latitude: number, longitude: number, accuracy: number, timestamp: number) =>
    ({ coords: { latitude, longitude, accuracy } as GeolocationCoordinates, timestamp }) as GeolocationPosition;
  onSuccess(mkPos(47.4, 8.5, 3, NOW));
  onSuccess(mkPos(47.401, 8.501, 4, NOW + 1000));
  assert.equal(fixes.length, 2);
  assert.equal(fixes[1]!.latDeg, 47.401);
  handle.stop();
  assert.equal(cleared, 42);
  assert.equal(handle.isActive(), false);
  // Callbacks after stop are ignored.
  onSuccess(mkPos(48, 9, 1, NOW + 2000));
  assert.equal(fixes.length, 2);

  // Error automatically clears the watcher.
  cleared = null;
  const handle2 = startOperatorPositionWatch(geo, {
    onFix: (f) => fixes.push(f),
    onError: (m) => errors.push(m),
  });
  onError({ message: 'permission denied' });
  assert.equal(cleared, 42);
  assert.equal(handle2.isActive(), false);
  assert.deepEqual(errors, ['permission denied']);
});
