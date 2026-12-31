import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMissionJumps, unreachableIndices, resolveJumpTarget, remapJumpReferences,
  remapOnInsert, remapOnRemove, remapOnReorder, simulateExecutionOrder,
} from '../src/planning/missionJumps.ts';
import type { MissionItem } from '../src/planning/mission.ts';

const wp = (): MissionItem => ({ command: 16, latDeg: 47.4, lonDeg: 8.5, altM: 50 });
const jump = (target: number, repeats: number): MissionItem => ({ command: 177, latDeg: 0, lonDeg: 0, param1: target, param2: repeats });
const tag = (t: number): MissionItem => ({ command: 601, latDeg: 0, lonDeg: 0, param1: t });

test('sequence-mode jump target resolution and validation', () => {
  const items = [wp(), wp(), jump(1, 2), wp()];
  assert.equal(resolveJumpTarget(items, 2), 0);
  const issues = validateMissionJumps(items);
  assert.equal(issues.filter((i) => i.severity === 'error').length, 0);
});

test('invalid targets are errors', () => {
  assert.ok(validateMissionJumps([wp(), jump(9, 1)]).some((i) => i.code === 'target-out-of-range'));
  assert.ok(validateMissionJumps([wp(), jump(0, 1)]).some((i) => i.code === 'invalid-target'));
  assert.ok(validateMissionJumps([wp(), jump(1.5, 1)]).some((i) => i.code === 'invalid-target'));
  assert.ok(validateMissionJumps([wp(), jump(1, -2)]).some((i) => i.code === 'invalid-repeats'));
  assert.ok(validateMissionJumps([wp(), jump(1, undefined as never)]).some((i) => i.code === 'invalid-repeats'));
});

test('self-loop is an error; infinite repeats warn', () => {
  const self = validateMissionJumps([wp(), jump(2, 3)]);
  assert.ok(self.some((i) => i.code === 'self-loop' && i.severity === 'error'));
  const inf = validateMissionJumps([wp(), jump(1, -1), wp()]);
  assert.ok(inf.some((i) => i.code === 'infinite-jump' && i.severity === 'warning'));
  assert.ok(!validateMissionJumps([wp(), jump(1, -1)]).some((i) => i.code === 'self-loop'));
});

test('tag mode: missing and duplicate tags flagged', () => {
  const ok = [tag(7), wp(), jump(7, 1)];
  assert.equal(resolveJumpTarget(ok, 2), 0);
  assert.equal(validateMissionJumps(ok).filter((i) => i.severity === 'error').length, 0);
  assert.ok(validateMissionJumps([wp(), jump(7, 1)]).some((i) => i.code === 'missing-tag' || i.code === 'target-out-of-range'));
  const dup = validateMissionJumps([tag(7), wp(), tag(7), jump(7, 1)]);
  assert.ok(dup.some((i) => i.code === 'duplicate-tag'));
});

test('unreachable items after an infinite jump-back are reported', () => {
  const items = [wp(), jump(1, -1), wp(), wp()];
  assert.deepEqual(unreachableIndices(items), [2, 3]);
  assert.ok(validateMissionJumps(items).some((i) => i.code === 'unreachable'));
  // finite jump falls through after repeats are exhausted -> reachable
  assert.deepEqual(unreachableIndices([wp(), jump(1, 2), wp()]), []);
  // forward jump skips the middle on the jump path but fallthrough still reaches it
  assert.deepEqual(unreachableIndices([wp(), jump(4, 1), wp(), wp()]), []);
});

test('remap on insert/remove/reorder keeps targets pointing at the same item', () => {
  const base = [wp(), wp(), jump(1, 1), wp()];
  assert.equal(remapOnInsert(base, 0, 2)[2]?.param1, 3);
  assert.equal(remapOnInsert(base, 3, 1)[2]?.param1, 1);
  const removed = remapOnRemove(base, 0);
  assert.equal(removed[2]?.param1, 0); // targeted item removed -> 0, validator flags it
  assert.ok(validateMissionJumps([wp(), ...removed]).some((i) => i.code === 'invalid-target'));
  const shifted = remapOnRemove([wp(), wp(), jump(2, 1)], 0);
  assert.equal(shifted[2]?.param1, 1); // remap rewrites refs only; caller removes the item
  const reordered = remapOnReorder(base, [3, 0, 1, 2]);
  assert.equal(reordered[2]?.param1, 2); // old seq1 is now at index1 -> param1 2
  assert.throws(() => remapOnReorder(base, [0, 0, 1, 2]), /permutation/);
  assert.throws(() => remapOnInsert(base, 99, 1), /out of range/);
});

test('tag-mode remap leaves tag ids untouched', () => {
  const tagged = [tag(7), wp(), jump(7, 1)];
  const out = remapJumpReferences(tagged, () => 0, 'tag');
  assert.equal(out[2]?.param1, 7);
});

test('bounded execution trace simulates repeats and infinite loops', () => {
  const loop = [wp(), wp(), jump(1, 2), wp()];
  const trace = simulateExecutionOrder(loop);
  assert.equal(trace.terminated, true);
  assert.deepEqual(trace.sequence, [0, 1, 2, 0, 1, 2, 0, 1, 2, 3]);
  assert.equal(trace.jumpExecutions[2], 2);
  const inf = simulateExecutionOrder([wp(), jump(1, -1)], { maxSteps: 10 });
  assert.equal(inf.terminated, false);
  assert.equal(inf.reason, 'bounded');
  assert.equal(inf.sequence.length, 10);
  const bad = simulateExecutionOrder([wp(), jump(9, 1)]);
  assert.equal(bad.reason, 'invalid-target');
  const straight = simulateExecutionOrder([wp(), wp()]);
  assert.deepEqual(straight.sequence, [0, 1]);
  assert.equal(straight.reason, 'completed');
});
