import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLogFormat,
  extensionForFormat,
  normalizeLogExtension,
  resolveLogExtension,
} from '../src/planning/logFormat.ts';
import { reviewLog } from '../src/planning/logReview.ts';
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

const reviewRow = (name: string, fields: Record<string, unknown>) => ({ name, fields });

test('dataflash log review flags error records, vibration clipping and weak GPS', () => {
  const review = reviewLog('dataflash', [
    reviewRow('ERR', { Subsys: 5, ECode: 1 }),
    reviewRow('ERR', { Subsys: 5, ECode: 1 }),
    reviewRow('ERR', { Subsys: 2, ECode: 4 }),
    reviewRow('VIBE', { IMU: 0, Clip0: 0, Clip1: 3, Clip2: 0 }),
    reviewRow('VIBE', { IMU: 0, Clip0: 0, Clip1: 1, Clip2: 0 }),
    reviewRow('BAT', { Volt: 15.2 }),
    reviewRow('BAT', { Volt: 14.1 }),
    reviewRow('GPS', { NSats: 5, HDop: 2.4 }),
    reviewRow('MODE', { Mode: 4 }),
    reviewRow('EV', { Id: 15 }),
    reviewRow('POWR', { Vcc: 5.0 }),
  ]);
  assert.equal(review.format, 'dataflash');
  assert.equal(review.recordCount, 11);
  const titles = review.findings.map((f) => f.title);
  assert.ok(titles.includes('Controller error records: 3'));
  assert.ok(titles.includes('Vibration clipping detected: peak 3'));
  assert.ok(titles.includes('Battery voltage: 14.10–15.20 V'));
  assert.ok(titles.includes('GPS fix below 6 satellites or above HDOP 2.0'));
  assert.ok(titles.includes('Mode changes: 1'));
  assert.ok(titles.includes('Event records: 1'));
  assert.ok(titles.includes('Lowest board voltage: 5.00 V'));
  const err = review.findings.find((f) => f.title === 'Controller error records: 3');
  assert.equal(err?.severity, 'warning');
  assert.match(err?.detail ?? '', /Subsys 5 \/ ECode 1 ×2/);
  const gps = review.findings.find((f) => f.title.startsWith('GPS fix'));
  assert.match(gps?.detail ?? '', /min satellites 5, max HDOP 2\.40/);
});

test('dataflash log review reports zero clipping and good GPS as info', () => {
  const review = reviewLog('dataflash', [
    reviewRow('VIBE', { Clip0: 0, Clip1: 0, Clip2: 0 }),
    reviewRow('GPS', { NSats: 12, HDop: 0.9 }),
  ]);
  assert.equal(review.findings.length, 2);
  assert.ok(review.findings.every((f) => f.severity === 'info'));
  assert.ok(review.findings.some((f) => f.title === 'Vibration clipping: none recorded'));
});

test('ulog log review covers battery, CPU load and arming state', () => {
  const review = reviewLog('ulog', [
    { messageName: 'battery_status', fields: { voltage_v: 16.8, current_a: 12.5 } },
    { messageName: 'battery_status', fields: { voltage_v: 15.1, current_a: 30.2 } },
    { messageName: 'cpuload', fields: { load: 0.95 } },
    { messageName: 'vehicle_status', fields: { arming_state: 1 } },
    { messageName: 'vehicle_status', fields: { arming_state: 2 } },
    { messageName: 'vehicle_status', fields: { arming_state: 2 } },
    { messageName: 'vehicle_status', fields: { arming_state: 1 } },
  ]);
  assert.equal(review.format, 'ulog');
  const battery = review.findings.find((f) => f.title.startsWith('Battery voltage'));
  assert.match(battery?.title ?? '', /15\.10–16\.80 V/);
  assert.match(battery?.detail ?? '', /peak current 30\.20 A/);
  const cpu = review.findings.find((f) => f.title.startsWith('Peak CPU load'));
  assert.equal(cpu?.severity, 'warning');
  assert.equal(cpu?.title, 'Peak CPU load: 95%');
  const arming = review.findings.find((f) => f.title.startsWith('Arming state'));
  assert.equal(arming?.title, 'Arming state: 2 change(s)');
  assert.match(arming?.detail ?? '', /2 of 4 vehicle_status samples report armed/);
});

test('unsupported log format is reported as not reviewed', () => {
  const review = reviewLog('tlog', [{ name: 'HEARTBEAT', fields: {} }]);
  assert.equal(review.recordCount, 1);
  assert.equal(review.findings.length, 1);
  assert.equal(review.findings[0]?.severity, 'info');
  assert.match(review.findings[0]?.title ?? '', /Not reviewed: tlog format/);
});
