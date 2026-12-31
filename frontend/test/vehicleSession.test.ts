import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  vehicleSessionKey,
  sameVehicleSession,
  appendHistoryPoint,
  appendTrailPoint,
} from '../src/planning/vehicleSession.ts';

test('session key combines vehicleKey and firstSeenAtMs', () => {
  assert.equal(vehicleSessionKey('usb-1:1:1', 4242), 'usb-1:1:1|4242');
  assert.equal(vehicleSessionKey(null, 4242), null);
  assert.equal(vehicleSessionKey('usb-1:1:1', undefined), null);
  assert.equal(vehicleSessionKey('usb-1:1:1', Number.NaN), null);
});

test('same vehicleKey with a new firstSeenAtMs is a different session', () => {
  assert.equal(sameVehicleSession('k', 1000, 'k', 1000), true);
  assert.equal(sameVehicleSession('k', 1000, 'k', 2000), false);
  assert.equal(sameVehicleSession('k', 1000, 'other', 1000), false);
  assert.equal(sameVehicleSession('k', undefined, 'k', undefined), false);
});

test('history appends continue only within the same session', () => {
  const s1 = vehicleSessionKey('k', 1000)!;
  const s2 = vehicleSessionKey('k', 2000)!;
  let h = appendHistoryPoint([], s1, { key: s1, time: 1, alt: 10 });
  h = appendHistoryPoint(h, s1, { key: s1, time: 2, alt: 20 });
  assert.equal(h.length, 2);
  // A different controller reusing the same vehicleKey starts fresh.
  h = appendHistoryPoint(h, s2, { key: s2, time: 3, alt: 5 });
  assert.deepEqual(h, [{ key: s2, time: 3, alt: 5 }]);
});

test('history series is capped within a session', () => {
  const s = vehicleSessionKey('k', 1)!;
  let h: { key: string; time: number }[] = [];
  for (let i = 0; i < 105; i++) h = appendHistoryPoint(h, s, { key: s, time: i });
  assert.equal(h.length, 100);
  assert.equal(h[0]!.time, 5);
});

test('trail appends drop other sessions and expired points', () => {
  const s1 = vehicleSessionKey('k', 1000)!;
  const s2 = vehicleSessionKey('k', 2000)!;
  let trail = appendTrailPoint([], s1, { id: s1, time: 10_000, coords: [0, 0] }, 60_000);
  trail = appendTrailPoint(trail, s1, { id: s1, time: 20_000, coords: [1, 1] }, 60_000);
  assert.equal(trail.length, 2);
  // New session reusing the vehicleKey: old points never carry over.
  trail = appendTrailPoint(trail, s2, { id: s2, time: 21_000, coords: [2, 2] }, 60_000);
  assert.deepEqual(trail, [{ id: s2, time: 21_000, coords: [2, 2] }]);
  // Points outside the retention window expire.
  trail = appendTrailPoint(trail, s2, { id: s2, time: 21_000 + 61_000, coords: [3, 3] }, 60_000);
  assert.deepEqual(trail, [{ id: s2, time: 82_000, coords: [3, 3] }]);
});
