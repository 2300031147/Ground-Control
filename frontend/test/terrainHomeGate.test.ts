import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeElevationUploadGate } from '../src/planning/terrain.ts';

const base = {
  terrainEnabled: true,
  buildingsPresent: false,
  controllerHomeAltM: 100 as number | null | undefined,
  plannedHomeM: 100,
  landing: false,
  minClearanceM: 12,
  clearanceM: 10,
};

test('passes with fresh matching home evidence', () => {
  assert.deepEqual(homeElevationUploadGate(base), { ok: true });
});

test('blocks when controller home evidence is missing (null)', () => {
  const r = homeElevationUploadGate({ ...base, controllerHomeAltM: null });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.reason, 'missing-controller-home');
    assert.match(r.message, /fresh controller home elevation/i);
  }
});

test('blocks on undefined and non-finite home evidence', () => {
  assert.equal(homeElevationUploadGate({ ...base, controllerHomeAltM: undefined }).ok, false);
  assert.equal(homeElevationUploadGate({ ...base, controllerHomeAltM: Number.NaN }).ok, false);
  assert.equal(homeElevationUploadGate({ ...base, controllerHomeAltM: Number.POSITIVE_INFINITY }).ok, false);
});

test('does not depend on home evidence when terrain checks are off', () => {
  assert.deepEqual(
    homeElevationUploadGate({ ...base, terrainEnabled: false, buildingsPresent: false, controllerHomeAltM: null }),
    { ok: true },
  );
});

test('buildings require planned home to match controller elevation within 0.01 m', () => {
  const off = homeElevationUploadGate({ ...base, buildingsPresent: true, controllerHomeAltM: 100.02 });
  assert.equal(off.ok, false);
  if (!off.ok) assert.equal(off.reason, 'home-elevation-mismatch');
  assert.deepEqual(homeElevationUploadGate({ ...base, buildingsPresent: true, controllerHomeAltM: 100.005 }), { ok: true });
  assert.equal(
    homeElevationUploadGate({ ...base, terrainEnabled: false, buildingsPresent: true, controllerHomeAltM: null }).ok,
    false,
  );
});

test('recomputes clearance against the actual controller home elevation', () => {
  const r = homeElevationUploadGate({ ...base, controllerHomeAltM: 95 });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, 'clearance-not-met');
  assert.deepEqual(homeElevationUploadGate({ ...base, controllerHomeAltM: 105 }), { ok: true });
});

test('landing missions require home agreement within 0.5 m', () => {
  const r = homeElevationUploadGate({ ...base, landing: true, controllerHomeAltM: 100.6 });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, 'home-elevation-mismatch');
  assert.deepEqual(homeElevationUploadGate({ ...base, landing: true, controllerHomeAltM: 100.4 }), { ok: true });
  assert.equal(homeElevationUploadGate({ ...base, landing: true, controllerHomeAltM: null }).ok, false);
});

test('non-relative-home and mixed-frame items never credit higher home as extra clearance', () => {
  const lowClearance = {
    ...base,
    minClearanceM: 8,
    clearanceM: 10,
    controllerHomeAltM: 110,
    hasNonRelativeHomeItems: true,
  };
  const r = homeElevationUploadGate(lowClearance);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, 'clearance-not-met');

  const mixedMismatch = homeElevationUploadGate({
    ...base,
    controllerHomeAltM: 101,
    hasNonRelativeHomeItems: true,
    hasMixedFrames: true,
  });
  assert.equal(mixedMismatch.ok, false);
  if (!mixedMismatch.ok) assert.equal(mixedMismatch.reason, 'home-elevation-mismatch');

  assert.deepEqual(
    homeElevationUploadGate({
      ...base,
      controllerHomeAltM: 100.2,
      hasNonRelativeHomeItems: true,
      hasMixedFrames: true,
    }),
    { ok: true },
  );
});
