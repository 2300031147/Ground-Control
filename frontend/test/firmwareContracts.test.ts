import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseBootloaderUpdateResult,
  parseCompatiblePackages,
  parseDfuSeReport,
  parseDiscoveryPorts,
  parseFirmwareImageDownload,
  parseInspectionReview,
  parseInstallSessionAssessment,
  parseInstallSessions,
  parseLibraryPackageRecord,
  parseLinkStates,
  parseParameterBackups,
  parsePx4Catalog,
  parseRecoveryDevice,
  parseRecoveryDevices,
  parseRestorationReport,
  parseRestorePlan,
  parseSdcardFirmwareResult,
  parseVehicleConnections,
} from '../src/planning/firmwareContracts.ts';
import { applicationPlan } from '../src/planning/dfuse.ts';
import { checkChanges, onboardFrames } from '../src/planning/firmware.ts';
import { px4Target } from '../src/planning/firmwareTargets.ts';
import { directUsb } from '../src/planning/firmwareReview.ts';

const SHA = 'a'.repeat(64);
const SHA2 = 'b'.repeat(64);

const dfuReport = {
  format: 'DfuSe',
  dfuVersion: '011a',
  vendorId: '0483',
  productId: 'df11',
  deviceVersion: '2200',
  crcChecked: true,
  digestChecked: true,
  flashAllowed: false,
  sha256: SHA,
  targets: [{ alternate: 0, address: 0x08020000, size: 4096 }],
};

test('parseDfuSeReport accepts the backend inspect shape', () => {
  const parsed = parseDfuSeReport(dfuReport);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.format, 'DfuSe');
  assert.equal(parsed.value.sha256, SHA);
  assert.deepEqual(parsed.value.targets, [{ alternate: 0, address: 0x08020000, size: 4096 }]);
  // The parsed report drives the existing sector plan unchanged.
  const plan = applicationPlan('@Internal Flash /0x08000000/33*004Kg', parsed.value);
  assert.equal(plan.address, 0x08020000);
  assert.equal(plan.size, 4096);
});

test('parseDfuSeReport rejects malformed evidence instead of coercing it', () => {
  for (const bad of [
    null,
    'DfuSe',
    { ...dfuReport, digestChecked: 'yes' },
    { ...dfuReport, digestChecked: undefined },
    { ...dfuReport, sha256: 'xyz' },
    { ...dfuReport, format: 'apj' },
    { ...dfuReport, targets: [{ alternate: 0, address: 1.5, size: 4096 }] },
    { ...dfuReport, targets: [{ alternate: 0, address: 0x08020000, size: 0 }] },
    { ...dfuReport, targets: 'none' },
  ]) {
    const parsed = parseDfuSeReport(bad);
    assert.equal(parsed.ok, false, JSON.stringify(bad));
    if (!parsed.ok) assert.ok(parsed.errors.length > 0);
  }
});

test('parseCompatiblePackages drops records that cannot claim an identity', () => {
  const good = {
    packageId: 'pkg-1', stack: 'ardupilot', target: 'CubeOrange', version: '4.7.3',
    fileName: 'cube.apj', sha256: SHA, boardId: 50, vehicleType: 'Copter',
  };
  const parsed = parseCompatiblePackages({
    packages: [
      good,
      { ...good, packageId: 'pkg-2', sha256: 'not-hex' },
      { ...good, packageId: 'pkg-3', stack: undefined },
      { ...good, packageId: 'pkg-4', version: 42 },
      'junk',
      null,
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.packageId, 'pkg-1');
  assert.equal(parsed[0]?.boardId, 50);
  assert.deepEqual(parseCompatiblePackages(null), []);
  assert.deepEqual(parseCompatiblePackages({ packages: 'nope' }), []);
  assert.deepEqual(parseCompatiblePackages([good]), []);
});

test('parseLibraryPackageRecord validates a single import/download result', () => {
  const ok = parseLibraryPackageRecord({
    packageId: 'p', stack: 'px4', target: 'px4_fmu-v6c_default.px4', version: 'v1.17.0',
    fileName: 'f.px4', sha256: SHA2, byteCount: 123,
  });
  assert.equal(ok.ok, true);
  assert.equal(parseLibraryPackageRecord({ packageId: 'p' }).ok, false);
  assert.equal(parseLibraryPackageRecord(null).ok, false);
});

test('parsePx4Catalog keeps only named images and hex digests', () => {
  const parsed = parsePx4Catalog({
    release: 'v1.17.0',
    images: [
      { file: 'px4_fmu-v6c_default.px4', sha256: SHA },
      { file: 'px4_fmu-v6x_default.px4', sha256: 'bad' },
      { sha256: SHA },
      'junk',
    ],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.images.length, 2);
  assert.equal(parsed.value.images[0]?.sha256, SHA);
  assert.equal(parsed.value.images[1]?.sha256, undefined);
  assert.equal(parsePx4Catalog({ release: 'v1' }).ok, false);
  assert.equal(parsePx4Catalog(null).ok, false);
});

test('parseFirmwareImageDownload requires base64 bytes and a sha256', () => {
  const ok = parseFirmwareImageDownload({ base64: 'AAAA', sha256: SHA, boardId: 50, url: 'https://x/y.px4' });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.boardId, 50);
  assert.equal(parseFirmwareImageDownload({ base64: 'AAAA' }).ok, false);
  assert.equal(parseFirmwareImageDownload({ sha256: SHA }).ok, false);
  assert.equal(parseFirmwareImageDownload({ base64: 'AAAA', sha256: SHA, boardId: '50' }).ok, false);
  assert.equal(parseFirmwareImageDownload('bytes').ok, false);
});

test('parseInstallSessions drops sessions without a usable identity', () => {
  const parsed = parseInstallSessions({
    sessions: [
      {
        sessionId: 's1', kind: 'manual', stack: 'ardupilot', phase: 'interrupted',
        firmwareSha256: SHA, controllerSerial: 'ABC', serialAliases: ['DEF', 7, null],
        target: null, boardId: '50',
      },
      { stack: 'px4', phase: 'prepared' },
      'junk',
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.sessionId, 's1');
  assert.equal(parsed[0]?.controllerSerial, 'ABC');
  assert.deepEqual(parsed[0]?.serialAliases, ['DEF']);
  assert.equal(parsed[0]?.target, null);
  assert.deepEqual(parseInstallSessions(undefined), []);
});

test('parseInstallSessionAssessment enforces the discriminated contract', () => {
  const base = {
    sessionId: 's1', phase: 'restart-requested', identityStatus: 'matched',
    action: 'verify-startup', guidance: 'verify', steps: ['step one'],
    canCompleteOnStartupVerification: true, neverResumeErase: true,
  };
  const ok = parseInstallSessionAssessment(base);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.action, 'verify-startup');
    assert.equal(ok.value.neverResumeErase, true);
  }
  for (const bad of [
    { ...base, identityStatus: 'maybe' },
    { ...base, action: 'auto-resume-erase' },
    { ...base, neverResumeErase: false },
    { ...base, canCompleteOnStartupVerification: 'yes' },
    { ...base, steps: 'do it' },
    null,
  ]) {
    assert.equal(parseInstallSessionAssessment(bad).ok, false, JSON.stringify(bad));
  }
});

test('parseParameterBackups drops backups without an id', () => {
  const parsed = parseParameterBackups({
    backups: [
      { backupId: 'b1', label: 'before-update', deviceSerial: 'ABC', installSessionId: null },
      { label: 'no-id' },
      { backupId: 42 },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.backupId, 'b1');
  assert.equal(parsed[0]?.installSessionId, null);
  assert.deepEqual(parseParameterBackups({}), []);
});

const restorePlan = {
  backupId: 'b1',
  revision: SHA,
  compatible: true,
  note: 'compatible',
  backupFirmwareVersion: '4.7.3',
  currentFirmwareVersion: null,
  backupFamily: 'ardupilot',
  currentFamily: 'ardupilot',
  backupDeviceSerial: 'ABC',
  counts: { restorable: 1, unchanged: 0, excluded: 1, 'missing-in-current': 0, 'not-selected': 0, total: 2 },
  entries: [
    { name: 'ATC_RAT_RLL_P', status: 'restorable', category: 'general', backupValue: 0.15, currentValue: 0.1 },
    { name: 'INS_ACCEL_ID', status: 'excluded', category: 'calibration', reason: 'hard excluded' },
    { name: 'BAD_STATUS', status: 'exploded', category: 'general' },
    { name: 'BAD_CATEGORY', status: 'restorable', category: 'spaceship' },
  ],
  excluded: [
    { name: 'INS_ACCEL_ID', status: 'excluded', category: 'calibration', reason: 'hard excluded' },
    { name: 'ATC_RAT_RLL_P', status: 'restorable', category: 'general' },
  ],
};

test('parseRestorePlan validates revision and drops malformed entries', () => {
  const parsed = parseRestorePlan(restorePlan);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.entries.length, 2);
  assert.equal(parsed.value.excluded.length, 1);
  assert.equal(parsed.value.counts.restorable, 1);
  assert.equal(parsed.value.backupDeviceSerial, 'ABC');
  assert.equal(parseRestorePlan({ ...restorePlan, revision: 'not-hex' }).ok, false);
  assert.equal(parseRestorePlan({ ...restorePlan, compatible: 'yes' }).ok, false);
  assert.equal(parseRestorePlan({ ...restorePlan, entries: null }).ok, false);
  assert.equal(parseRestorePlan(undefined).ok, false);
});

test('parseRestorationReport validates counts and entry statuses', () => {
  const parsed = parseRestorationReport({
    backupId: 'b1', safetyBackupId: 'b2', complete: false,
    counts: { restored: 1, failed: 1, skippedExcluded: 0, skippedUnchanged: 0, skippedMissing: 0, skippedNotSelected: 0, total: 2 },
    entries: [
      { name: 'A', status: 'restored', verified: true },
      { name: 'B', status: 'failed', verified: false, error: 'boom' },
      { name: 'C', status: 'mystery', verified: false },
    ],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.entries.length, 2);
  assert.equal(parsed.value.counts.failed, 1);
  assert.equal(parsed.value.complete, false);
  assert.equal(parseRestorationReport({ backupId: 'b1' }).ok, false);
  assert.equal(parseRestorationReport({
    backupId: 'b1', safetyBackupId: 'b2', complete: true, entries: [],
    counts: { restored: -1, failed: 0, skippedExcluded: 0, skippedUnchanged: 0, skippedMissing: 0, skippedNotSelected: 0, total: 0 },
  }).ok, false);
});

test('discovery/link/vehicle parsers keep only usable summaries', () => {
  const ports = parseDiscoveryPorts({
    ports: [
      { path: '/dev/ttyACM0', linkId: 'l1', radio: false, state: 'connected' },
      { linkId: 'l2' },
      'junk',
    ],
  });
  assert.equal(ports.length, 1);
  assert.equal(ports[0]?.path, '/dev/ttyACM0');
  assert.deepEqual(parseLinkStates({ links: [{ state: 'connected' }, { state: 3 }, null] }), [
    { state: 'connected' },
    { state: undefined },
  ]);
  assert.deepEqual(parseVehicleConnections({ vehicles: [{ connectionStatus: 'connected' }] }), [
    { connectionStatus: 'connected' },
  ]);
  assert.deepEqual(parseDiscoveryPorts(null), []);
});

test('parseRecoveryDevices requires path, serial and vendor id', () => {
  const parsed = parseRecoveryDevices({
    devices: [
      { path: '/dev/ttyACM0', serialNumber: 'ABC', vendorId: '1209', productId: '5741', firmwareModel: 'CrossFlight' },
      { path: '/dev/ttyACM1', vendorId: '1209' },
      { path: '/dev/ttyACM2', serialNumber: 'DEF', vendorId: '1209', firmwareModel: 'InventedModel' },
    ],
  });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0]?.firmwareModel, 'CrossFlight');
  // An unrecognized model label is dropped, never promoted to a known model.
  assert.equal(parsed[1]?.firmwareModel, undefined);
  assert.equal(parseRecoveryDevice({ path: '/dev/x' }), null);
  assert.deepEqual(parseRecoveryDevices({}), []);
});

test('parseRecoveryDevices keeps USB classification for the direct-USB filter', () => {
  const [parsed, adapter, legacy, ineligible] = parseRecoveryDevices({
    devices: [
      { path: '/dev/ttyACM0', serialNumber: 'ABC', vendorId: '1209', productId: '5741', radioAdapter: false, recoveryEligible: true },
      { path: '/dev/ttyACM1', serialNumber: 'RAD', vendorId: '10c4', productId: 'ea60', radioAdapter: true, recoveryEligible: true },
      { path: '/dev/ttyACM2', serialNumber: 'OLD', vendorId: '1209', productId: '5741' },
      { path: '/dev/ttyACM3', serialNumber: 'BAD', vendorId: '1209', productId: '5741', radioAdapter: false, recoveryEligible: false },
    ],
  });
  assert.ok(parsed && adapter && legacy && ineligible);
  assert.equal(parsed.radioAdapter, false);
  assert.equal(parsed.recoveryEligible, true);
  assert.equal(directUsb(parsed), true);
  assert.equal(adapter.radioAdapter, true);
  assert.equal(directUsb(adapter), false);
  assert.equal(legacy.radioAdapter, undefined);
  assert.equal(directUsb(legacy), false);
  assert.equal(ineligible.recoveryEligible, false);
  assert.equal(directUsb(ineligible), false);
});

test('parseInspectionReview binds ticket geometry to the confirmed device', () => {
  const ok = parseInspectionReview(
    {
      ticket: 't1', expires: 1234, boardId: 50, boardRev: 3, flashSize: 2048,
      imageSize: 1000, sha256: SHA, format: 'apj',
    },
    { port: '/dev/ttyACM0', serial: 'ABC', vendorId: '1209', productId: '5741' },
  );
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.value.port, '/dev/ttyACM0');
  assert.equal(ok.value.serial, 'ABC');
  assert.equal(ok.value.format, 'apj');
  const binding = { port: '/dev/ttyACM0', serial: 'ABC' };
  assert.equal(parseInspectionReview({ ticket: 't1' }, binding).ok, false);
  assert.equal(parseInspectionReview({ ...dfuReport }, binding).ok, false);
});

test('checkChanges / onboardFrames / px4Target accept typed inputs', () => {
  const parameters = {
    FOO: { value: 1, metadata: { min: 0, max: 10 } },
    LOCKED: { value: 1, metadata: { readOnly: true } },
  };
  checkChanges(parameters, { FOO: 5 });
  assert.throws(() => checkChanges(parameters, { FOO: 11 }), /Invalid value for FOO/);
  assert.throws(() => checkChanges(parameters, { LOCKED: 2 }), /Invalid value for LOCKED/);
  assert.throws(() => checkChanges(parameters, { MISSING: 1 }), /Invalid value for MISSING/);

  assert.deepEqual(
    onboardFrames([
      { kind: 'file', name: '12000_FOO_BAR' },
      { kind: 'dir', name: '1000_SKIP_ME' },
      { kind: 'file', name: 'not-a-frame' },
    ]),
    [[12000, 'FOO BAR']],
  );

  assert.equal(
    px4Target('Pixhawk6X', [{ file: 'px4_fmu-v6x_default.px4' }, { file: 'other_default.px4' }]),
    'px4_fmu-v6x_default.px4',
  );
  assert.equal(px4Target('Pixhawk6X', [{ file: 'other_default.px4' }]), '');
});

test('parseBootloaderUpdateResult requires acknowledgement flags and keeps reason/note', () => {
  assert.throws(() => parseBootloaderUpdateResult(null), /no result/);
  assert.throws(() => parseBootloaderUpdateResult({ acknowledged: true }), /acknowledgement/);
  assert.throws(() => parseBootloaderUpdateResult({ fallbackRequired: false }), /acknowledgement/);

  const rejected = parseBootloaderUpdateResult({
    acknowledged: false,
    fallbackRequired: true,
    methodLabel: 'ArduPilot MAV_CMD_FLASH_BOOTLOADER (param5=290876)',
    reason: 'Controller declined the bootloader update (FAILED).',
    note: 'Keep the vehicle powered and disarmed.',
  });
  assert.equal(rejected.acknowledged, false);
  assert.equal(rejected.fallbackRequired, true);
  assert.equal(rejected.reason, 'Controller declined the bootloader update (FAILED).');
  assert.equal(rejected.note, 'Keep the vehicle powered and disarmed.');

  const minimal = parseBootloaderUpdateResult({ acknowledged: true, fallbackRequired: false });
  assert.equal(minimal.methodLabel, 'MAV_CMD_FLASH_BOOTLOADER');
  assert.equal(minimal.reason, undefined);
  assert.equal(minimal.note, undefined);
});

test('SD-card firmware install requires upload, readback and digest confirmation', () => {
  const valid = {
    path: '/ardupilot.abin',
    uploaded: true,
    readbackVerified: true,
    bytes: 2048,
    md5: 'a'.repeat(32),
    gitVersion: 'abc1234',
    previousFlashMarker: false,
  };
  assert.deepEqual(parseSdcardFirmwareResult(valid), {
    path: '/ardupilot.abin',
    bytes: 2048,
    md5: 'a'.repeat(32),
    gitVersion: 'abc1234',
    previousFlashMarker: false,
  });
  assert.deepEqual(
    { ...parseSdcardFirmwareResult({ ...valid, gitVersion: '', previousFlashMarker: true }) },
    { path: '/ardupilot.abin', bytes: 2048, md5: 'a'.repeat(32), previousFlashMarker: true },
  );
  assert.throws(() => parseSdcardFirmwareResult({ ...valid, uploaded: false }), /verified upload/);
  assert.throws(() => parseSdcardFirmwareResult({ ...valid, readbackVerified: false }), /verified upload/);
  assert.throws(() => parseSdcardFirmwareResult({ ...valid, path: 'firmware.abin' }), /verified upload/);
  assert.throws(() => parseSdcardFirmwareResult({ ...valid, path: '' }), /verified upload/);
  assert.throws(() => parseSdcardFirmwareResult({ ...valid, bytes: 0 }), /image size/);
  assert.throws(() => parseSdcardFirmwareResult({ ...valid, md5: 'xyz' }), /MD5 digest/);
  assert.throws(() => parseSdcardFirmwareResult(null), /no result/);
});
