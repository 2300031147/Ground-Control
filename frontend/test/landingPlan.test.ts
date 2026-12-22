import test from 'node:test';
import assert from 'node:assert/strict';
import { landingPlan } from '../src/planning/vtol.ts';

const limits = { maxTailwindMps: 4, maxCrosswindMps: 5, reserveM: 25 };
const north = {
  type: 'mission',
  items: [
    { command: 16, latDeg: 0, lonDeg: 0 },
    { command: 85, latDeg: 0.01, lonDeg: 0 },
  ],
};
const wind = { windMS: 3, windFromDeg: 180 };
test('includes signed final wind components in local landing checks without modifying the mission', () => {
  const make = (windFromDeg: number) =>
    landingPlan(north, 'px4', { ...wind, windFromDeg }, limits).landingEnvelope;
  assert.deepEqual(make(180), { ...limits, tailwindMps: 3, crosswindMps: 0 });
  assert.equal(make(0).tailwindMps, 0);
  assert.equal(make(90).crosswindMps, 3);
  assert.equal(Reflect.get(north, 'landingEnvelope'), undefined);
  assert.deepEqual(landingPlan({ ...north, landingEnvelope: make(180) }, 'px4', wind, null), north);
});
test('accounts for tangent approach on signed PX4 loiter radii', () => {
  const final = (param2: number) =>
    landingPlan(
      {
        ...north,
        items: [
          { ...north.items[0], command: 31, param2 },
          { ...north.items[1], command: 21 },
        ],
      },
      'px4',
      { windMS: 6, windFromDeg: 90 },
      limits,
    ).landingEnvelope;
  assert.equal(final(555.975).tailwindMps, 0);
  assert.ok(Math.abs(final(-555.975).tailwindMps - 3) < 1e-6);
  assert.throws(() => final(1800));
});
test('rejects missing aircraft limits, invalid winds and incomplete approaches', () => {
  for (const field of Object.keys(limits))
    assert.throws(() => landingPlan(north, 'px4', wind, { ...limits, [field]: NaN }));
  assert.throws(() => landingPlan(north, 'px4', { ...wind, windMS: -1 }, limits));
  assert.throws(() => landingPlan({ items: [] }, 'px4', wind, limits));
});
