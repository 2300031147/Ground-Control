import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldCommitTelemetry,
  telemetryCommitDecision,
  type TelemetryDisplaySnapshotLike,
} from '../src/planning/telemetryDisplay.ts';

const snap = (
  overrides: Partial<TelemetryDisplaySnapshotLike> = {},
): TelemetryDisplaySnapshotLike => ({
  vehicleKey: 'usb:1:1',
  capturedAtMs: 1_000,
  recentStatusTexts: [],
  flight: { armed: false },
  ...overrides,
});

test('first snapshot always commits immediately', () => {
  assert.equal(shouldCommitTelemetry(null, snap(), 3), true);
  assert.equal(shouldCommitTelemetry(undefined, snap(), 3), true);
  assert.deepEqual(telemetryCommitDecision(null, snap(), 3), { commit: true, reason: 'first' });
});

test('undefined or zero displayHz commits every poll', () => {
  const prev = snap();
  const next = snap({ capturedAtMs: 1_100 });
  assert.equal(shouldCommitTelemetry(prev, next, undefined), true);
  assert.equal(shouldCommitTelemetry(prev, next, 0), true);
  assert.equal(shouldCommitTelemetry(prev, next, null), true);
  assert.deepEqual(telemetryCommitDecision(prev, next, 0), {
    commit: true,
    reason: 'unthrottled',
  });
});

test('within the display interval an unchanged snapshot is deferred', () => {
  const prev = snap({ capturedAtMs: 1_000 });
  // 3 Hz => ~333 ms interval; 100 ms later defers.
  assert.equal(shouldCommitTelemetry(prev, snap({ capturedAtMs: 1_100 }), 3), false);
  assert.deepEqual(telemetryCommitDecision(prev, snap({ capturedAtMs: 1_100 }), 3), {
    commit: false,
    reason: 'defer',
  });
});

test('at or after the display interval the snapshot commits', () => {
  const prev = snap({ capturedAtMs: 1_000 });
  assert.equal(shouldCommitTelemetry(prev, snap({ capturedAtMs: 1_334 }), 3), true);
  assert.equal(shouldCommitTelemetry(prev, snap({ capturedAtMs: 2_000 }), 3), true);
  assert.deepEqual(telemetryCommitDecision(prev, snap({ capturedAtMs: 1_334 }), 3), {
    commit: true,
    reason: 'interval',
  });
  // Explicit nowMs wins over capturedAtMs for the interval check.
  assert.equal(shouldCommitTelemetry(prev, snap({ capturedAtMs: 1_100 }), 3, 2_000), true);
});

test('new or changed recentStatusTexts commit immediately within the interval', () => {
  const prev = snap({ capturedAtMs: 1_000, recentStatusTexts: [] });
  const withText = snap({
    capturedAtMs: 1_100,
    recentStatusTexts: [{ text: 'PreArm: Compass not calibrated', severity: 3, receivedAtMs: 1_050 }],
  });
  assert.equal(shouldCommitTelemetry(prev, withText, 3), true);
  assert.deepEqual(telemetryCommitDecision(prev, withText, 3), {
    commit: true,
    reason: 'status-text',
  });

  // A changed existing entry (same text, new severity) also commits.
  const changed = snap({
    capturedAtMs: 1_150,
    recentStatusTexts: [{ text: 'PreArm: Compass not calibrated', severity: 4, receivedAtMs: 1_050 }],
  });
  assert.equal(shouldCommitTelemetry(withText, changed, 3), true);

  // Identical texts do not bypass the interval.
  const same = snap({
    capturedAtMs: 1_200,
    recentStatusTexts: [{ text: 'PreArm: Compass not calibrated', severity: 3, receivedAtMs: 1_050 }],
  });
  assert.equal(shouldCommitTelemetry(withText, same, 3), false);
});

test('armed changes commit immediately within the interval', () => {
  const prev = snap({ capturedAtMs: 1_000, flight: { armed: false } });
  const armed = snap({ capturedAtMs: 1_100, flight: { armed: true } });
  assert.equal(shouldCommitTelemetry(prev, armed, 3), true);
  assert.deepEqual(telemetryCommitDecision(prev, armed, 3), {
    commit: true,
    reason: 'armed',
  });
});

test('connection changes commit immediately within the interval', () => {
  const prev = snap({ capturedAtMs: 1_000, connectionStatus: 'connected' });
  const dropped = snap({ capturedAtMs: 1_100, connectionStatus: 'disconnected' });
  assert.equal(shouldCommitTelemetry(prev, dropped, 3), true);
  assert.deepEqual(telemetryCommitDecision(prev, dropped, 3), {
    commit: true,
    reason: 'connection',
  });

  const otherVehicle = snap({ capturedAtMs: 1_100, vehicleKey: 'udp:2:1' });
  assert.equal(shouldCommitTelemetry(snap({ capturedAtMs: 1_000 }), otherVehicle, 3), true);
});

test('missing status texts on both sides do not trigger an immediate commit', () => {
  const prev: TelemetryDisplaySnapshotLike = { capturedAtMs: 1_000, flight: { armed: false } };
  const next: TelemetryDisplaySnapshotLike = { capturedAtMs: 1_100, flight: { armed: false } };
  assert.equal(shouldCommitTelemetry(prev, next, 3), false);
});
