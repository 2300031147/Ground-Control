import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DFU_VEHICLE_TYPES,
  effectiveDfuVehicleType,
  normalizeDfuVehicleType,
} from '../src/planning/dfuVehicleType.ts';
import { vehicleFamily } from '../src/planning/firmwareTargets.ts';

// Prompt 13: the DFU aircraft type recorded on the install session must
// use exactly the vocabulary live MAV_TYPE reports (vehicleFamily), so
// startup verification engages instead of passing vacuously.
test('every DFU vehicle type is a MAV_TYPE-reportable family', () => {
  const mavTypeByFamily: Record<string, number> = {
    Copter: 2, Plane: 1, Rover: 10, Sub: 12, Helicopter: 4, Blimp: 7, AntennaTracker: 5,
  };
  for (const t of DFU_VEHICLE_TYPES) {
    assert.equal(vehicleFamily(mavTypeByFamily[t]!), t);
  }
});

test('normalizes free-form spellings to canonical known types only', () => {
  assert.equal(normalizeDfuVehicleType('copter'), 'Copter');
  assert.equal(normalizeDfuVehicleType(' Antenna-Tracker '), 'AntennaTracker');
  assert.equal(normalizeDfuVehicleType('ANTENNATRACKER'), 'AntennaTracker');
  assert.equal(normalizeDfuVehicleType('PX4'), undefined);
  assert.equal(normalizeDfuVehicleType(''), undefined);
  assert.equal(normalizeDfuVehicleType(undefined), undefined);
  assert.equal(normalizeDfuVehicleType('QuadPlane'), undefined);
});

test('library claim (digest-bound) wins over operator selection', () => {
  assert.equal(effectiveDfuVehicleType('Plane', 'Plane'), 'Plane');
  assert.equal(effectiveDfuVehicleType('plane', ''), 'Plane');
  assert.equal(effectiveDfuVehicleType('Rover', undefined), 'Rover');
});

test('operator selection is used when no claim exists', () => {
  assert.equal(effectiveDfuVehicleType(undefined, 'Sub'), 'Sub');
  assert.equal(effectiveDfuVehicleType('not-a-type', 'Helicopter'), 'Helicopter');
  assert.equal(effectiveDfuVehicleType(undefined, ''), undefined);
});

test('conflicting claim and selection refuse instead of guessing', () => {
  assert.throws(
    () => effectiveDfuVehicleType('Copter', 'Plane'),
    /conflicts with the offline library package type/,
  );
});
