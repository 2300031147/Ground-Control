import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optionsFor, parseFirmwareVerificationResponse, rebootStatus, verificationAttemptKey, type Installed, type Release } from '../src/planning/firmwareUpdate.ts';
import { checkFirmwareUpdates, compareFirmwareVersions } from '../src/planning/firmwareUpdateCheck.ts';
import type { Vehicle } from '../src/contracts.ts';
test('matching requires a fresh controller on the same USB serial and firmware stack', () => {
  const installed: Installed = {
    started: 200,
    serial: 'N',
    image: {
      boardId: 1009,
      version: '4.7.3',
      stack: 'ardupilot',
      model: 'Nora',
      imageSize: 44,
      channel: 'Stable',
      family: 'Plane',
      integrity: 'checked',
      sha256: 'a'.repeat(64),
    },
  };
  const vehicle: Vehicle = {
    armed: false,
    firstSeenAtMs: 210,
    heartbeatAgeMs: 100,
    connectionStatus: 'connected',
    identity: {
      vehicleKey: 'test',
      mavType: 1,
      componentId: 1,
      autopilotCode: 3,
      firmwareFamily: 'ardupilot',
      linkId: 'new',
      firmwareVersion: { major: 4, minor: 7, patch: 3, formatted: '4.7.3-official', releaseType: 'official' },
    },
  };
  const status = (v: Vehicle, serial = 'N', radio = false) =>
    rebootStatus(
      installed,
      [{ path: 'COM8', serialNumber: serial, vendorId: 'fff0' }],
      [{ radio, linkId: 'new', path: 'COM8' }],
      [v],
    );
  assert.equal(status({ ...vehicle, firstSeenAtMs: 180 }), null);
  assert.equal(status(vehicle, 'other'), null);
  assert.equal(status(vehicle, 'N', true), null);
  assert.match(status(vehicle)!.message, /confirmed/);
  assert.match(status({...vehicle, identity:{...vehicle.identity, mavType:2}})!.message, /Vehicle mismatch/);
  // RadioLink legacy four-component package identity (Prompt 17): the
  // full version is preserved; build-less telemetry confirms series only.
  installed.image.version = '4.3.7.6';
  const legacyVehicle = {
    ...vehicle,
    identity: { ...vehicle.identity, firmwareVersion: { major: 4, minor: 3, patch: 7, formatted: '4.3.7', releaseType: 'official' } },
  };
  assert.match(status(legacyVehicle)!.message, /Release series matches.*Exact build unconfirmed/);
  installed.image.version = '4.7.3-beta1';
  assert.match(status({...vehicle, identity:{...vehicle.identity, mavType:0}})!.message, /unavailable/);
  assert.match(status({...vehicle, identity:{...vehicle.identity, hardware:{apjBoardId:56}}})!.message, /differs/);
  installed.image.version = '4.7.3-beta1';
  assert.match(status(vehicle)!.message, /mismatch/);
  // Numbered prereleases use the backend's shared normalization: exact
  // build (with or without dash / with separators) confirms; conflicting
  // prerelease numbers are mismatches; unnumbered series-only reports are series-only.
  const betaVehicle = (formatted: string) => ({
    ...vehicle,
    identity: { ...vehicle.identity, firmwareVersion: { major: 4, minor: 7, patch: 3, formatted, releaseType: 'beta' } },
  });
  assert.match(status(betaVehicle('4.7.3-beta1'))!.message, /Running version confirmed/);
  assert.match(status(betaVehicle('4.7.3beta1'))!.message, /Running version confirmed/);
  assert.match(status(betaVehicle('4.7.3-beta.1'))!.message, /Running version confirmed/);
  assert.match(status(betaVehicle('4.7.3-beta2'))!.message, /mismatch/);
  assert.match(status(betaVehicle('4.7.3-beta'))!.message, /Release series matches/);
  installed.image.version = '4.7.2';
  assert.match(status(vehicle)!.message, /mismatch/);
  const radioLink = { ...installed, image: { ...installed.image, boardId: 3, version: '4.7.3',
    model: 'CrossFlight', channel: 'RadioLink' } };
  const ports = [{ radio: false, linkId: 'new', path: 'COM8' }];
  const ce = { path: 'COM8', serialNumber:'N', vendorId: '8836', productId: '1717', friendlyName: 'CrossFlight-CE' };
  assert.match(rebootStatus(radioLink, [ce], ports, [vehicle])!.message, /model differs/);
  radioLink.image.model = 'CrossFlight-CE';
  assert.match(rebootStatus(radioLink, [ce], ports, [vehicle])!.message, /confirmed/);

  // DFU recoveries require board-ID evidence (structured recoveryKind and
  // generated 'DFU …' channels alike): a version match without a reported
  // board ID stays unconfirmed; with the recorded board ID it confirms.
  const dfuInstalled: Installed = {
    ...installed,
    image: { ...installed.image, version: '4.7.3', boardId: 1009, channel: 'DFU multi-region', recoveryKind: 'dfu-multi-region' },
  };
  assert.match(rebootStatus(dfuInstalled, [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }], ports, [vehicle])!.message,
    /Board ID unavailable, so recovery remains unconfirmed/);
  const withBoard = {
    ...vehicle,
    identity: { ...vehicle.identity, hardware: { apjBoardId: 1009 } },
  };
  assert.match(rebootStatus(dfuInstalled, [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }], ports, [withBoard])!.message,
    /Running version confirmed/);

  // PX4 DFU recovery needs the PX4 board ID (px4BoardId), not apjBoardId:
  // without it the recovery stays unconfirmed; with the recorded PX4
  // board it confirms, and a different PX4 board is an identity mismatch.
  const px4Installed: Installed = {
    ...installed,
    image: { ...installed.image, stack: 'px4', version: '1.16.0', boardId: 50, channel: 'DFU multi-region', recoveryKind: 'dfu-multi-region' },
  };
  const px4Vehicle = {
    ...vehicle,
    identity: {
      ...vehicle.identity,
      firmwareFamily: 'px4',
      firmwareVersion: { major: 1, minor: 16, patch: 0, formatted: '1.16.0-official', releaseType: 'official' },
      hardware: {},
    },
  };
  assert.match(rebootStatus(px4Installed, [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }], ports, [px4Vehicle] as any)!.message,
    /Board ID unavailable, so recovery remains unconfirmed/);
  const px4WithBoard = { ...px4Vehicle, identity: { ...px4Vehicle.identity, hardware: { px4BoardId: 50 } } };
  assert.match(rebootStatus(px4Installed, [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }], ports, [px4WithBoard] as any)!.message,
    /Running version confirmed/);
  const px4WrongBoard = { ...px4Vehicle, identity: { ...px4Vehicle.identity, hardware: { px4BoardId: 140 } } };
  assert.match(rebootStatus(px4Installed, [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }], ports, [px4WrongBoard] as any)!.message,
    /Controller identity differs after restart/);
});
test('a shared board ID does not preselect a variant or an unrelated family', () => {
  const entry = { model: 'NewBoard', channel: 'Stable' as const, family: 'Plane', version: '4.8.0', id: 'a' };
  const rows = [entry, { ...entry, id: 'b', model: 'NewBoard-bdshot' }, { ...entry, id: 'c', family: 'Rover' }];
  assert.equal(optionsFor(rows, 'Stable', 'Copter', '').vehicle, '');
  assert.equal(optionsFor([entry], 'Stable', 'Copter', '').vehicle, '');
  assert.equal(optionsFor([entry], 'Stable', 'Plane', 'Other').variant, '');
  assert.equal(optionsFor(rows, 'Stable', 'Plane', '').variant, '');
  assert.equal(optionsFor(rows, 'Stable', 'Plane', 'NewBoard-bdshot').versions[0]?.id, 'b');
  assert.deepEqual(optionsFor(rows, 'Beta', 'Plane', 'NewBoard').versions, []);
});
test('rebootStatus never silently picks one of two controllers sharing a serial number', () => {
  const installedAny: Installed = {
    started: 200,
    serial: 'N',
    image: {
      boardId: 1009, version: '4.7.3', stack: 'ardupilot', model: 'Nora',
      imageSize: 44, channel: 'Stable', family: 'Plane', integrity: 'checked', sha256: 'a'.repeat(64),
    },
  };
  const dupDevices = [
    { path: 'COM8', serialNumber: 'N', vendorId: 'fff0' },
    { path: 'COM9', serialNumber: 'N', vendorId: 'fff0' },
  ];
  const msg = rebootStatus(installedAny, dupDevices as any, [{ radio: false, linkId: 'new', path: 'COM8' }], [] as any);
  assert.match(msg!.message, /Multiple controllers report a recorded USB serial number/);
  assert.match(msg!.message, /exact USB port/);
});

test('rebootStatus skips unspecified family/board expectations instead of mismatching', () => {
  const base: Installed = {
    started: 200,
    serial: 'N',
    image: {
      boardId: 0, version: '', stack: 'ardupilot', model: '',
      imageSize: 44, channel: '', family: '', integrity: '', sha256: '',
    },
  };
  const vehicle: Vehicle = {
    armed: false,
    firstSeenAtMs: 210,
    heartbeatAgeMs: 100,
    connectionStatus: 'connected',
    identity: {
      vehicleKey: 'test',
      mavType: 1,
      componentId: 1,
      autopilotCode: 3,
      firmwareFamily: 'ardupilot',
      linkId: 'new',
      firmwareVersion: { major: 4, minor: 7, patch: 3, formatted: '4.7.3-official', releaseType: 'official' },
      hardware: { apjBoardId: 56 },
    },
  };
  const ports = [{ radio: false, linkId: 'new', path: 'COM8' }];
  const devices = [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }];
  const unknown = rebootStatus(base, devices, ports, [vehicle])!;
  assert.match(unknown.message, /no release number to compare/);
  assert.equal(unknown.kind, 'unconfirmed');
  // With a known version (family/board still unspecified), version+stack+serial confirm.
  const versioned = { ...base, image: { ...base.image, version: '4.7.3' } };
  const confirmed = rebootStatus(versioned, devices, ports, [vehicle])!;
  assert.match(confirmed.message, /Running version confirmed/);
  assert.equal(confirmed.kind, 'confirmed-exact');
});

test('rebootStatus kinds distinguish confirmed-exact, series-only and unconfirmed', () => {
  const baseInstalled: Installed = {
    started: 200,
    serial: 'N',
    image: {
      boardId: 0, version: '4.7.3', stack: 'ardupilot', model: 'Nora',
      imageSize: 44, channel: 'Stable', family: '', integrity: 'checked', sha256: 'a'.repeat(64),
    },
  };
  const vehicle = {
    armed: false,
    heartbeatAgeMs: 100,
    connectionStatus: 'connected',
    firstSeenAtMs: 200,
    identity: {
      componentId: 1,
      linkId: 'new',
      firmwareFamily: 'ardupilot',
      firmwareVersion: { major: 4, minor: 7, patch: 3, formatted: '4.7.3-official', releaseType: 'official' },
    },
  } as any;
  const ports = [{ radio: false, linkId: 'new', path: 'COM8' }];
  const devices = [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }];
  const exact = rebootStatus(baseInstalled, devices, ports, [vehicle])!;
  assert.equal(exact.kind, 'confirmed-exact');
  assert.match(exact.message, /Running version confirmed/);
  const beta = { ...baseInstalled, image: { ...baseInstalled.image, version: '4.7.3-beta1' } };
  const betaConflictVehicle = {
    ...vehicle,
    identity: {
      ...vehicle.identity,
      firmwareVersion: { major: 4, minor: 7, patch: 3, formatted: '4.7.3-beta2', releaseType: 'beta' },
    },
  };
  assert.equal(rebootStatus(beta, devices, ports, [betaConflictVehicle])!.kind, 'unconfirmed');
  const betaSeriesOnlyVehicle = {
    ...vehicle,
    identity: {
      ...vehicle.identity,
      firmwareVersion: { major: 4, minor: 7, patch: 3, formatted: '4.7.3-beta', releaseType: 'beta' },
    },
  };
  assert.equal(rebootStatus(beta, devices, ports, [betaSeriesOnlyVehicle])!.kind, 'series-only');
  const mismatch = { ...baseInstalled, image: { ...baseInstalled.image, version: '4.7.4' } };
  assert.equal(rebootStatus(mismatch, devices, ports, [vehicle])!.kind, 'unconfirmed');
  // Explicit dfu marker (no recoveryKind, no channel prefix) still requires
  // board evidence, decided by the typed flag rather than display text.
  const dfuOnly = { ...baseInstalled, image: { ...baseInstalled.image, dfu: true } };
  const dfuStatus = rebootStatus(dfuOnly, devices, ports, [vehicle])!;
  assert.equal(dfuStatus.kind, 'unconfirmed');
  assert.match(dfuStatus.message, /Board ID unavailable, so recovery remains unconfirmed/);
});

test('parseFirmwareVerificationResponse preserves structured backend outcomes', () => {
  assert.deepEqual(
    parseFirmwareVerificationResponse({ verified: true, outcome: 'exact', reasonCode: 'confirmed-exact', detail: 'ok', matchLevel: 'exact' }),
    { verified: true, outcome: 'exact', reasonCode: 'confirmed-exact', detail: 'ok', matchLevel: 'exact' },
  );
  const series = parseFirmwareVerificationResponse({ verified: true, outcome: 'series-only', reasonCode: 'confirmed-series-only', detail: 'ok' });
  assert.equal(series.outcome, 'series-only');
  const timeout = parseFirmwareVerificationResponse({ verified: false, outcome: 'timeout', reasonCode: 'probe-timeout', detail: 'no response' });
  assert.equal(timeout.outcome, 'timeout');
  assert.equal(timeout.reasonCode, 'probe-timeout');
});

test('parseFirmwareVerificationResponse derives legacy responses and enforces the contract invariant', () => {
  // Legacy verified+matchLevel derivation mirrors the backend.
  assert.equal(parseFirmwareVerificationResponse({ verified: true, matchLevel: 'exact' }).outcome, 'exact');
  assert.equal(parseFirmwareVerificationResponse({ verified: true, matchLevel: 'series' }).outcome, 'series-only');
  assert.equal(parseFirmwareVerificationResponse({ verified: false, matchLevel: 'mismatch' }).outcome, 'mismatch');
  assert.equal(parseFirmwareVerificationResponse({ verified: false, matchLevel: 'insufficient' }).outcome, 'unavailable');
  assert.equal(parseFirmwareVerificationResponse({ verified: false }).reasonCode, 'insufficient-evidence');
  // A confirming outcome can never accompany verified=false (and vice versa).
  assert.equal(parseFirmwareVerificationResponse({ verified: false, outcome: 'exact' }).outcome, 'unavailable');
  assert.equal(parseFirmwareVerificationResponse({ verified: true, outcome: 'mismatch', matchLevel: 'series' }).outcome, 'series-only');
  // Garbage input parses to a safe unconfirmed result, never a throw.
  assert.deepEqual(parseFirmwareVerificationResponse(null), {
    verified: false, outcome: 'unavailable', reasonCode: 'insufficient-evidence', detail: '',
  });
  assert.equal(parseFirmwareVerificationResponse('junk').verified, false);
  assert.equal(parseFirmwareVerificationResponse(undefined).outcome, 'unavailable');
});

test('parseFirmwareVerificationResponse keeps bootloader-verified distinct from exact (Prompt 8)', () => {
  const bl = parseFirmwareVerificationResponse({
    verified: true, outcome: 'bootloader-verified', reasonCode: 'bootloader-verified',
    detail: 'answered', matchLevel: 'insufficient',
  });
  assert.equal(bl.outcome, 'bootloader-verified');
  assert.equal(bl.reasonCode, 'bootloader-verified');
  // A bootloader outcome on an unverified response derives back safely.
  assert.equal(parseFirmwareVerificationResponse({ verified: false, outcome: 'bootloader-verified' }).outcome, 'unavailable');
});

test('parseFirmwareVerificationResponse carries backend-confirmed session serials (Prompt 4)', () => {
  const res = parseFirmwareVerificationResponse({
    verified: true, outcome: 'series-only', reasonCode: 'confirmed-series-only', detail: 'ok',
    confirmedSerials: ['BL-SER', 'APP-OLD', 'APP-NEW'],
  });
  assert.deepEqual(res.confirmedSerials, ['BL-SER', 'APP-OLD', 'APP-NEW']);
  // Deduped case-insensitively, blanks and non-strings dropped.
  const messy = parseFirmwareVerificationResponse({
    verified: false, confirmedSerials: ['APP-NEW', 'app-new', ' ', 42, null],
  });
  assert.deepEqual(messy.confirmedSerials, ['APP-NEW']);
  // Absent or empty -> field omitted entirely.
  assert.equal(parseFirmwareVerificationResponse({ verified: true }).confirmedSerials, undefined);
  assert.equal(parseFirmwareVerificationResponse({ verified: true, confirmedSerials: [] }).confirmedSerials, undefined);
  assert.equal(parseFirmwareVerificationResponse({ verified: true, confirmedSerials: 'APP-NEW' }).confirmedSerials, undefined);
});

test('verificationAttemptKey distinguishes session, controller, firmware and method (Prompt 5)', () => {
  const base = { sessionId: 's1', serial: 'SER-1', firmware: 'ardupilot@4.7.3#50@1000', method: 'telemetry' };
  assert.equal(verificationAttemptKey(base), verificationAttemptKey({ ...base }));
  assert.notEqual(verificationAttemptKey(base), verificationAttemptKey({ ...base, sessionId: 's2' }));
  assert.notEqual(verificationAttemptKey(base), verificationAttemptKey({ ...base, serial: 'SER-2' }));
  assert.notEqual(verificationAttemptKey(base), verificationAttemptKey({ ...base, firmware: 'ardupilot@4.7.0#50@1000' }));
  assert.notEqual(verificationAttemptKey(base), verificationAttemptKey({ ...base, firmware: 'ardupilot@4.7.3#50@2000' }));
  assert.notEqual(verificationAttemptKey(base), verificationAttemptKey({ ...base, method: 'msp:inav' }));
  // Missing components are stable empty segments, never collisions with present ones.
  assert.equal(verificationAttemptKey({}), '|||');
  assert.notEqual(verificationAttemptKey({}), verificationAttemptKey(base));
});

const release = (id: string, version: string, channel: Release['channel'], model = 'Nora'): Release => ({
  id,
  model,
  family: 'Copter',
  version,
  channel,
});

test('firmware update check compares the running version with the latest catalog releases', () => {
  const releases = [
    release('s1', '4.7.3', 'Stable'),
    release('s2', '4.7.2', 'Stable'),
    release('b1', '4.8.0-beta1', 'Beta'),
    release('b2', '4.8.0-beta2', 'Beta'),
    release('d1', '4.9.0-dev', 'Development'),
  ];
  const available = checkFirmwareUpdates(releases, '4.7.2');
  assert.equal(available.status, 'update-available');
  assert.equal(available.recommended?.version, '4.7.3');
  assert.equal(available.latestStable?.version, '4.7.3');
  assert.equal(available.latestBeta?.version, '4.8.0-beta2');

  assert.equal(checkFirmwareUpdates(releases, '4.7.3').status, 'up-to-date');
  const fromBeta = checkFirmwareUpdates(releases, '4.7.3-beta1');
  assert.equal(fromBeta.status, 'update-available');
  assert.equal(fromBeta.recommended?.version, '4.7.3');
  assert.equal(checkFirmwareUpdates(releases, '4.8.0-beta2').status, 'ahead');
  const unknown = checkFirmwareUpdates(releases, null);
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.recommended, null);
  assert.equal(unknown.latestStable?.version, '4.7.3');
  assert.equal(checkFirmwareUpdates([], '4.7.3').status, 'unknown');

  assert.equal(compareFirmwareVersions('4.7.3', '4.7.3-beta1'), 1);
  assert.equal(compareFirmwareVersions('4.8.0-beta2', '4.8.0-beta1'), 1);
  assert.equal(compareFirmwareVersions('not-a-version', '4.7.3'), null);
});
