import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, bearingBetween, formatTime, empty } from '../src/planning/mission.ts';
import { MODE_SLOTS, FLIGHT_MODE_OPTIONS } from '../src/planning/setupOptions.ts';

test('planner keeps separate mission lists and handles the antimeridian', () => {
  const plan = empty();
  plan.mission.items.push({ command: 16, latDeg: 0, lonDeg: 0 });
  assert.deepEqual(plan.fence.items, []);
  assert.deepEqual(empty().mission.items, []);
  const a = { latDeg: 0, lonDeg: 179.9 },
    b = { latDeg: 0, lonDeg: -179.9 };
  assert.equal(Math.round(distance(a, b)), 22239);
  assert.equal(bearingBetween(a, b), 90);
  assert.equal(formatTime(3661), '01:01:01');
});

test('each switch slot maps to its matching parameter and an available default', () => {
  assert.equal(MODE_SLOTS.length, 6);
  MODE_SLOTS.forEach(({ param, defaultMode }, i) => {
    assert.equal(param, 'FLTMODE' + (i + 1));
    assert.ok(FLIGHT_MODE_OPTIONS.some((mode) => mode.code === defaultMode));
  });
});
