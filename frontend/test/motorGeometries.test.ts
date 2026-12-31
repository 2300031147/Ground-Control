import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveMotorGeometry } from '../src/planning/motorGeometries.ts';

test('ArduPilot quad X, plus, and H derive expected positions/directions matching backend', () => {
  const x = deriveMotorGeometry({ FRAME_CLASS: 1, FRAME_TYPE: 1 });
  assert.equal(x.outcome, 'derived');
  assert.equal(x.geometry?.id, 'quad-x');
  assert.deepEqual(x.geometry?.rotors.map((r) => [r.positionLabel, r.direction]), [
    ['front-right', 'CCW'],
    ['rear-left', 'CCW'],
    ['front-left', 'CW'],
    ['rear-right', 'CW'],
  ]);
  const plus = deriveMotorGeometry({ FRAME_CLASS: 1, FRAME_TYPE: 0 });
  assert.equal(plus.geometry?.id, 'quad-plus');
  assert.deepEqual(plus.geometry?.rotors.map((r) => [r.positionLabel, r.direction]), [
    ['right', 'CCW'],
    ['left', 'CCW'],
    ['front', 'CW'],
    ['rear', 'CW'],
  ]);
  const quadH = deriveMotorGeometry({ FRAME_CLASS: 1, FRAME_TYPE: 3 });
  assert.equal(quadH.geometry?.id, 'quad-h');
  assert.deepEqual(quadH.geometry?.rotors.map((r) => r.direction), ['CW', 'CW', 'CCW', 'CCW']);
});

test('hexa, coax, Y6, tri derive; unknown class is manual review', () => {
  const hexaX = deriveMotorGeometry({ FRAME_CLASS: 2, FRAME_TYPE: 1 });
  assert.equal(hexaX.geometry?.rotorCount, 6);
  assert.deepEqual(hexaX.geometry?.rotors.map((r) => r.direction), ['CW', 'CCW', 'CW', 'CCW', 'CCW', 'CW']);
  const hexaPlus = deriveMotorGeometry({ FRAME_CLASS: 2, FRAME_TYPE: 0 });
  assert.deepEqual(hexaPlus.geometry?.rotors.map((r) => r.direction), ['CW', 'CCW', 'CW', 'CCW', 'CCW', 'CW']);
  assert.equal(deriveMotorGeometry({ FRAME_CLASS: 9 }).geometry?.id, 'coaxcopter-x');
  assert.equal(deriveMotorGeometry({ FRAME_CLASS: 5 }).geometry?.id, 'y6');
  assert.equal(deriveMotorGeometry({ FRAME_CLASS: 7 }).geometry?.id, 'tricopter');
  assert.equal(deriveMotorGeometry({ FRAME_CLASS: 3 }).outcome, 'manual-review-required');
  assert.equal(deriveMotorGeometry({ FRAME_CLASS: 0 }).outcome, 'unsupported');
  assert.equal(deriveMotorGeometry({}).outcome, 'unknown');
});

test('CA_ROTOR_COUNT conflict with frame layout requires manual review', () => {
  const r = deriveMotorGeometry({ FRAME_CLASS: 1, FRAME_TYPE: 1, CA_ROTOR_COUNT: 6 });
  assert.equal(r.outcome, 'manual-review-required');
});

test('PX4 CA geometry uses read positions; missing positions block derivation', () => {
  const px4 = deriveMotorGeometry({
    CA_ROTOR_COUNT: 2,
    CA_ROTOR0_PX: 0.1, CA_ROTOR0_PY: 0.1, CA_ROTOR0_KM: -0.05,
    CA_ROTOR1_PX: -0.1, CA_ROTOR1_PY: -0.1, CA_ROTOR1_KM: 0.05,
  }, { kmDirectionConvention: 'km-positive-ccw' });
  assert.equal(px4.outcome, 'derived');
  assert.deepEqual(px4.geometry?.rotors.map((r) => r.direction), ['CW', 'CCW']);
  const partial = deriveMotorGeometry({ CA_ROTOR_COUNT: 4, CA_ROTOR0_PX: 0.1 });
  assert.equal(partial.outcome, 'manual-review-required');
});
