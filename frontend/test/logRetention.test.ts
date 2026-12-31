import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ONBOARD_LOG_DELETION_AVAILABLE,
  planLocalRetention,
  retainLocalPolicy,
} from '../src/planning/logRetention.ts';

test('retainLocal on retains the onboard copy', () => {
  const decision = retainLocalPolicy(true, true);
  assert.equal(decision.action, 'retain');
  assert.equal(decision.retainOnboard, true);
  assert.equal(decision.deleteOnboard, false);
});

test('retainLocal off with a verified save is blocked, never delete', () => {
  const decision = retainLocalPolicy(false, true);
  assert.equal(decision.action, 'blocked-no-deletion-path');
  assert.equal(decision.retainOnboard, true);
  assert.equal(decision.deleteOnboard, false);
  assert.equal(decision.verifiedSaved, true);
  assert.match(decision.message, /verified saved/i);
  assert.match(decision.message, /onboard copy retained/i);
  assert.match(decision.message, /no verified deletion path/i);
  assert.match(decision.reason, /no verified deletion path/i);
});

test('retainLocal off without a verified save is also blocked, never delete', () => {
  const decision = retainLocalPolicy(false, false);
  assert.equal(decision.action, 'blocked-no-deletion-path');
  assert.equal(decision.retainOnboard, true);
  assert.equal(decision.deleteOnboard, false);
  assert.match(decision.message, /not verified/i);
  assert.match(decision.message, /onboard copy retained/i);
});

test('unset retainLocal defaults to retain', () => {
  assert.equal(retainLocalPolicy(undefined, true).action, 'retain');
  assert.equal(retainLocalPolicy(null, false).action, 'retain');
});

test('no policy branch ever deletes and no deletion path is claimed available', () => {
  for (const retainLocal of [true, false, undefined] as const) {
    for (const verifiedSaved of [true, false]) {
      const decision = retainLocalPolicy(retainLocal, verifiedSaved);
      assert.notEqual(decision.action, 'delete');
      assert.equal(decision.deleteOnboard, false);
      assert.equal(decision.retainOnboard, true);
      assert.equal(decision.retainLocalCopy, true);
    }
  }
  assert.equal(ONBOARD_LOG_DELETION_AVAILABLE, false);
});

test('pinned and protected logs are always preserved even when retainLocal is off', () => {
  const pinned = retainLocalPolicy(false, true, { pinned: true });
  assert.equal(pinned.action, 'retain');
  assert.equal(pinned.protected, true);
  assert.equal(pinned.retainOnboard, true);
  assert.equal(pinned.retainLocalCopy, true);
  assert.equal(pinned.deleteOnboard, false);

  const logs = [
    { id: 'old-pinned', savedAtMs: 1000, sizeBytes: 100, pinned: true },
    { id: 'old-protected', savedAtMs: 2000, sizeBytes: 100, protected: true },
    { id: 'old-regular', savedAtMs: 3000, sizeBytes: 100 },
    { id: 'newest-regular', savedAtMs: 10_000, sizeBytes: 100 },
  ];
  const keepAll = planLocalRetention(logs, { retainLocal: true, maxCount: 1, nowMs: 20_000 });
  assert.equal(keepAll.autoDelete, false);
  assert.equal(keepAll.candidatesForReview.length, 0);
  assert.equal(keepAll.keep.length, 4);

  const review = planLocalRetention(logs, { retainLocal: false, maxCount: 1, nowMs: 20_000 });
  assert.equal(review.autoDelete, false);
  assert.deepEqual(review.protectedIds.sort(), ['old-pinned', 'old-protected']);
  assert.deepEqual(review.candidatesForReview.map((l) => l.id), ['old-regular']);
  assert.ok(review.keep.some((l) => l.id === 'old-pinned'));
  assert.ok(review.keep.some((l) => l.id === 'old-protected'));
  assert.ok(review.keep.some((l) => l.id === 'newest-regular'));
});
