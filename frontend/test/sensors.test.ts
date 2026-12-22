import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sensorReport } from '../src/planning/sensors.ts';
import { rotations } from '../src/planning/rotations.ts';
const frame = (t: number, rate = 0) => ({
  systemHealth: {
    validity: 'valid',
    freshness: 'current',
    value: { sensorsPresent: 7, sensorsEnabled: 7, sensorsHealth: 3 },
  },
  imu: {
    0: {
      sourceMessage: 'SCALED_IMU',
      receivedAtMs: t,
      units: 'm/s^2,rad/s,gauss',
      freshness: 'current',
      validity: 'valid',
      value: { accelMS2: [0, 0, -9.8], gyroRadS: [0, rate, 0], magGauss: [0, 0, 0] },
    },
  },
});
test('stationary checks distinguish hardware faults, missing data and actual samples', () => {
  const samples = [1, 2, 3, 4, 5].map((t) => frame(t));
  const r = sensorReport(samples);
  assert.equal(r.imus[0]!.state, 'Stationary range');
  assert.ok(r.imus[0] && 'field' in r.imus[0]);
  assert.equal(r.imus[0].field, null);
  assert.equal(r.checks[2]!.state, 'Firmware fault');
  assert.equal(r.checks[3]!.state, 'Not reported');
  assert.match(sensorReport([...samples, frame(6, 0.4)]).imus[0]!.state, /motion/);
  assert.match(sensorReport(Array(6).fill(frame(1))).imus[0]!.state, /distinct/);
  assert.match(sensorReport([...samples, frame(10000)]).imus[0]!.state, /distinct/);
  samples.at(-1)!.imu[0].freshness = 'stale';
  assert.match(sensorReport(samples).imus[0]!.state, /fresh/);
  assert.equal(sensorReport([]).checks[0]!.state, 'Unknown');
  assert.equal(Object.keys(rotations).length, 41);
});
