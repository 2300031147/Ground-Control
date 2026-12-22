import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSwitch, auxChoices, rcHealth, scaleReading } from '../src/planning/bench.ts';
import { compareSensors } from '../src/planning/sensors.ts';
const m = <T>(receivedAtMs: number, value: T) => ({
  receivedAtMs,
  value,
  validity: 'valid',
  freshness: 'current',
});
test('switch detection requires distinct frames, stable endpoints and no mixed movement', () => {
  const rows = [1000, 1000, 1000, 1500, 2000, 2000].map((x, i) =>
    m(i, { channels: [1500, 1500, 1000, 1500, x], chancount: 5 }),
  );
  assert.equal(detectSwitch(rows)!.channel, 5);
  assert.throws(() => detectSwitch(rows.map((x) => ({ ...x, receivedAtMs: 0 }))));
  rows[0]!.value.channels[3] = 1800;
  assert.throws(() => detectSwitch(rows));
});
test('blocks conflicting assignments and offers unassigned functions only', () => {
  const p = {
    RC5_OPTION: { value: 0, metadata: { enumValues: { 0: 'None', 1: 'A', 2: 'B' } } },
    RC6_OPTION: { value: 2 },
  };
  assert.deepEqual(auxChoices(p, 5, false), [{ label: 'A', values: { RC5_OPTION: 1 } }]);
  assert.throws(() => auxChoices({ ...p, FLTMODE_CH: { value: 5 } }, 5, false));
  assert.deepEqual(auxChoices({ RC_MAP_AUX1: { value: 0 }, RC_MAP_YAW: { value: 4 } }, 5, true)[0]!.values, {
    RC_MAP_AUX1: 5,
  });
});
test('receiver health handles stale and disabled reports', () => {
  const v = m(0, { sensorsPresent: 65536, sensorsEnabled: 65536, sensorsHealth: 0 });
  assert.equal(rcHealth(v, 50), 'Fault');
  v.value.sensorsHealth = 65536;
  assert.equal(rcHealth(v, 100), 'Healthy');
  assert.equal(rcHealth(v, 3000), 'Unknown');
  v.value.sensorsEnabled = 0;
  assert.equal(rcHealth(v, 100), 'Unknown');
});
test('meter correction rejects unstable, stale, faulted and implausible readings', () => {
  const f = [1, 2, 3].map((i) => ({
    batteries: { 0: m(i, { id: 0, voltageV: 12, currentA: 2, faultBitmask: 0 }) },
  }));
  assert.equal(scaleReading(f, 0, 'voltageV', 10, 12.6, 3).value, 10.5);
  assert.equal(scaleReading(f, 0, 'currentA', 20, 1.9, 3).value, 19);
  for (const args of [
    [0, 15.1, 3],
    [0, 12, 5000],
    [1, 12, 3],
  ])
    assert.throws(() => scaleReading(f, args[0]!, 'voltageV', 10, args[1]!, args[2]));
  f[0]!.batteries[0].value.voltageV = 11;
  assert.throws(() => scaleReading(f, 0, 'voltageV', 10, 12, 3));
  f[1]!.batteries[0].value.faultBitmask = 1;
  assert.throws(() => scaleReading(f, 0, 'currentA', 10, 2, 3));
});
test('paired sensors compare vectors and refuse unsynchronized or missing compass data', () => {
  const imu = (t: number) => ({
    ...m(t, { accelMS2: [0, 0, 9.8], gyroRadS: [0, 0, 0], magGauss: [0.35, 0, 0] }),
    units: 'm/s^2,rad/s,gauss',
  });
  const frames = [1, 2, 3, 4, 5].map((t) => ({ imu: [imu(t), imu(t)] }));
  assert.equal(compareSensors(frames)[0]!.state, 'Within screening limits');
  const b = frames[0]!.imu[1];
  b!.value.magGauss = [-0.35, 0, 0];
  assert.equal(compareSensors(frames)[0]!.state, 'Review disagreement');
  b!.value.magGauss = [0, 0, 0];
  assert.equal(compareSensors(frames)[0]!.field, null);
  b!.receivedAtMs = -300;
  assert.equal(compareSensors(frames)[0]!.acceleration, null);
});
import { fixedWingFinal } from '../src/planning/vtol.ts';
test('checks fixed wing wind triangle, sink and flare near touchdown', () => {
  const leg = [
    { latDeg: 0, lonDeg: 0, command: 16, altM: 20 },
    { latDeg: 0.002, lonDeg: 0, command: 21, altM: 0 },
  ];
  const limits = { AIRSPEED_CRUISE: 15, TECS_SINK_MAX: 2, LAND_FLARE_SEC: 2 };
  const run = (windMS: number, windFromDeg: number) =>
    fixedWingFinal(leg, 'ardupilot', limits, { windMS, windFromDeg });
  assert.equal(run(5, 0).ground, 10);
  assert.throws(() => run(10, 180), /sink/);
  assert.throws(() => run(17, 90), /track/);
  limits.LAND_FLARE_SEC = 30;
  assert.throws(() => run(0, 0), /flare/);
});
import { onboardFrames } from '../src/planning/firmware.ts';
test('PX4 airframe picker ignores helper scripts and ambiguous IDs', () => {
  const files = [
    '4001_quad_x',
    '4002_quad_plus',
    '4003_quad',
    '4003_duplicate',
    '4004_hil.hil',
    '4005_test.post',
    'etc',
  ];
  assert.deepEqual(onboardFrames(files.map((name) => ({ kind: 'file', name }))), [
    [4001, 'quad x'],
    [4002, 'quad plus'],
  ]);
});
import { receiverEvidence } from '../src/planning/bench.ts';
test('unknown receiver state cannot verify fault and recovery', () => {
  const assess = (...states: string[]) => receiverEvidence(states.map((health) => ({ health })));
  assert.match(assess('Healthy', 'Fault', 'Healthy'), /recovery observed/);
  assert.doesNotMatch(assess('Healthy', 'Unknown', 'Healthy'), /recovery observed/);
  assert.match(assess('Healthy', 'Fault'), /fault/);
});
