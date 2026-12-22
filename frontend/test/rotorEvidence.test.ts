import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewRotors, parseTachometer } from '../src/planning/rotorEvidence.ts';
const plan = {
  revision: 'r',
  rows: [
    { motor: 1, channel: 3, direction: 'CCW' },
    { motor: 2, channel: 4, direction: 'CW' },
  ],
};
const pulses = Object.fromEntries(
  plan.rows.map(({ motor, channel }) => [
    motor,
    { motor, channel, revision: 'r', start: 3000 * motor, end: 3000 * motor + 1000, match: true },
  ]),
);
function log(one: number[], two: number[]) {
  const lines = ['unix_ms,rpm1,rpm2'];
  for (let t = 2500; t <= 8000; t += 100)
    lines.push([t, ...(t >= 3000 && t < 4000 ? one : t >= 6000 && t < 7000 ? two : [0, 0])].join(','));
  return lines.join('\n');
}
test('identifies swapped physical shafts and compares rotation to the physical slot', () => {
  const result = reviewRotors(plan, pulses, log([0, 900], [800, 0]));
  assert.deepEqual(
    result.map((r) => r.physical),
    [2, 1],
  );
  assert.deepEqual(
    result.map((r) => r.directionMatches),
    [true, false],
  );
  assert.ok(result.every((r) => !r.locationMatches));
  assert.ok(
    reviewRotors(plan, pulses, log([-500, 0], [0, 700])).every((r) => r.locationMatches && r.directionMatches),
  );
});
test('rejects ambiguous, stale, missing or unstable evidence', () => {
  for (const data of [
    log([0, 0], [0, 0]),
    log([200, 200], [0, 100]),
    log([200, 0], [300, 0]),
    log([200, 0], [0, 200]).replace('3400,200', '3400,-200'),
    log([200, 0], [0, 200]).replace('3100,200,0\n', ''),
  ])
    assert.throws(() => reviewRotors(plan, pulses, data));
  assert.throws(() => reviewRotors({ ...plan, revision: 'old' }, pulses, log([-100, 0], [0, 100])));
  assert.throws(() => parseTachometer('unix_ms,rpm1,rpm2\n100,0,\n', 2));
  assert.throws(() => parseTachometer('unix_ms,rpm2,rpm1\n100,0,0', 2));
});
