import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLogFormat,
  extensionForFormat,
  normalizeLogExtension,
  resolveLogExtension,
} from '../src/planning/logFormat.ts';
import { transferFileName } from '../src/api/logTransfer.ts';
import type { LogEntry } from '../src/contracts.ts';

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (s: string) =>
  Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

test('ULog magic is detected as ulog/.ulg', () => {
  const detected = detectLogFormat(
    Uint8Array.from([...ascii('ULog'), 0x01, 0x12, 0x35, 0x01, ...new Array(8).fill(0)]),
  );
  assert.deepEqual(detected, { format: 'ulog', extension: '.ulg' });
});

test('MAVLink v1 and v2 framing are detected as tlog/.tlog', () => {
  // v1: FE len seq sys comp msgid ... (6-byte header)
  assert.deepEqual(detectLogFormat(bytes(0xfe, 0, 1, 1, 1, 0, 9, 9)), {
    format: 'tlog',
    extension: '.tlog',
  });
  // v2: FD len incompat compat seq sys comp msgid(3) ... (10-byte header)
  assert.deepEqual(detectLogFormat(bytes(0xfd, 0, 0, 1, 1, 1, 0, 0, 0, 5, 5)), {
    format: 'tlog',
    extension: '.tlog',
  });
});

test('DataFlash names are detected as dataflash/.bin', () => {
  assert.deepEqual(detectLogFormat(Uint8Array.from([...ascii('FMT'), 0x00, 1, 2])), {
    format: 'dataflash',
    extension: '.bin',
  });
  assert.deepEqual(detectLogFormat(ascii('FMTU...')), {
    format: 'dataflash',
    extension: '.bin',
  });
  // Framed FMT record: A3 95 80, type, length, then the name field.
  const framed = Uint8Array.from([
    0xa3, 0x95, 0x80, 0x80, 89, ...ascii('FMT'), 0x00, ...new Array(80).fill(0),
  ]);
  assert.deepEqual(detectLogFormat(framed), { format: 'dataflash', extension: '.bin' });
});

test('unknown bytes are reported honestly as unknown with a .bin fallback', () => {
  assert.deepEqual(detectLogFormat(bytes(0x00, 0x11, 0x22, 0x33)), {
    format: 'unknown',
    extension: '.bin',
  });
  assert.deepEqual(detectLogFormat(new Uint8Array(0)), {
    format: 'unknown',
    extension: '.bin',
  });
  assert.deepEqual(detectLogFormat(ascii('NOPE')), { format: 'unknown', extension: '.bin' });
});

test('extensionForFormat maps backend formats and never invents one', () => {
  assert.equal(extensionForFormat('ulog'), '.ulg');
  assert.equal(extensionForFormat('tlog'), '.tlog');
  assert.equal(extensionForFormat('dataflash'), '.bin');
  assert.equal(extensionForFormat('unknown'), '.bin');
  assert.equal(extensionForFormat(undefined), '.bin');
  assert.equal(extensionForFormat(null, 'ulg'), '.ulg');
  assert.equal(extensionForFormat('ulog', '.tlog'), '.tlog');
  assert.equal(extensionForFormat('ulog', 'exe'), '.ulg');
});

test('normalizeLogExtension accepts only known log extensions', () => {
  assert.equal(normalizeLogExtension('.ulg'), '.ulg');
  assert.equal(normalizeLogExtension('TLOG'), '.tlog');
  assert.equal(normalizeLogExtension('bin'), '.bin');
  assert.equal(normalizeLogExtension('.exe'), null);
  assert.equal(normalizeLogExtension(undefined), null);
});

test('resolveLogExtension prefers sniffed bytes over backend claims', () => {
  const ulog = Uint8Array.from([...ascii('ULog'), ...new Array(8).fill(0)]);
  assert.equal(resolveLogExtension(ulog, { format: 'dataflash', extension: '.bin' }), '.ulg');
  const unknown = bytes(1, 2, 3, 4, 5, 6);
  assert.equal(resolveLogExtension(unknown, { format: 'tlog', extension: '.tlog' }), '.tlog');
  assert.equal(resolveLogExtension(unknown), '.bin');
});

test('transferFileName carries the detected extension', () => {
  const entry: LogEntry = { id: 7, timeUtc: 1_704_067_200, sizeBytes: 1234 };
  const binding = { vehicleKey: 'usb:1:1', firstSeenAtMs: 4242 };
  assert.match(transferFileName(binding, entry, '.ulg'), /^usb_1_1-4242-1704067200-7-1234\.ulg$/);
  assert.match(transferFileName(binding, entry, '.tlog'), /\.tlog$/);
  assert.match(transferFileName(binding, entry), /\.bin$/);
  assert.match(transferFileName(binding, entry, 'exe'), /\.bin$/);
});
