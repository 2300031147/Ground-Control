import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partitionWarnings, acknowledgeWarnings, warningKey } from '../src/planning/alertState.ts';
import { FRESH_STATUS_TEXT_MS } from '../src/planning/flightReadiness.ts';
import type { StatusText } from '../src/contracts.ts';

const NOW = 1_700_000_000_000;
const fresh: StatusText = { text: 'PreArm: Compass not calibrated', severity: 3, receivedAtMs: NOW - 1000 };
const stale: StatusText = { text: 'PreArm: Barometer not calibrated', severity: 3, receivedAtMs: NOW - 60_000 };

test('acknowledgement hides the notification but not the active fault', () => {
  const acked = acknowledgeWarnings([fresh]);
  const p = partitionWarnings([fresh, stale], acked, NOW);
  assert.deepEqual(p.notifications, [stale]);
  assert.deepEqual(p.activeFaults, [fresh]);
  assert.deepEqual(p.history, [stale]);
});

test('unacknowledged fresh warning is both a notification and an active fault', () => {
  const p = partitionWarnings([fresh], new Set(), NOW);
  assert.deepEqual(p.notifications, [fresh]);
  assert.deepEqual(p.activeFaults, [fresh]);
  assert.deepEqual(p.history, []);
});

test('resolved condition leaves active faults once its evidence is stale', () => {
  const aged = { ...fresh, receivedAtMs: NOW - FRESH_STATUS_TEXT_MS - 1 };
  const p = partitionWarnings([aged], new Set(), NOW);
  assert.deepEqual(p.activeFaults, []);
  assert.deepEqual(p.history, [aged]);
  // History entry stays reviewable as an unacknowledged notification.
  assert.deepEqual(p.notifications, [aged]);
});

test('acknowledgement keys are per-instance, not per-text or per-timestamp cutoff', () => {
  const later = { text: fresh.text, severity: 3, receivedAtMs: NOW + 5000 };
  const acked = acknowledgeWarnings([fresh]);
  assert.ok(acked.has(warningKey(fresh)));
  assert.ok(!acked.has(warningKey(later)));
  const p = partitionWarnings([fresh, later], acked, NOW + 5000);
  assert.deepEqual(p.notifications, [later]);
});
