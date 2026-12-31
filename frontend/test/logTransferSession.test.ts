import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transferFileName, assertTransferSession, type LogTransferBinding } from '../src/api/logTransfer.ts';
import type { LogEntry } from '../src/contracts.ts';

const entry: LogEntry = { id: 7, timeUtc: 1_704_067_200, sizeBytes: 1234 };
const binding: LogTransferBinding = { vehicleKey: 'usb:1:1', firstSeenAtMs: 4242 };

test('file names are scoped to the controller session', () => {
  const a = transferFileName(binding, entry);
  const b = transferFileName({ ...binding, firstSeenAtMs: 9999 }, entry);
  assert.match(a, /^usb_1_1-4242-1704067200-7-1234\.bin$/);
  assert.notEqual(a, b);
  assert.ok(b.startsWith('usb_1_1-9999-'));
});

test('matching session passes the transfer guard', () => {
  assert.doesNotThrow(() => assertTransferSession({ firstSeenAtMs: 4242 }, binding));
});

test('session change during transfer stops the job', () => {
  assert.throws(() => assertTransferSession({ firstSeenAtMs: 9999 }, binding), /session changed/);
  assert.throws(() => assertTransferSession({}, binding), /session changed/);
});
