import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStartupConfirmedStatus, optionsFor, rebootStatus, type Installed } from '../src/planning/firmwareUpdate.ts';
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
  assert.match(status(vehicle)!, /confirmed/);
  assert.match(status({...vehicle, identity:{...vehicle.identity, mavType:2}})!, /Vehicle mismatch/);
  assert.match(status({...vehicle, identity:{...vehicle.identity, mavType:0}})!, /unavailable/);
  assert.match(status({...vehicle, identity:{...vehicle.identity, hardware:{apjBoardId:56}}})!, /differs/);
  installed.image.version = '4.7.3-beta1';
  assert.match(status(vehicle)!, /mismatch/);
  // Numbered prereleases use the backend's shared normalization: exact
  // build (with or without dash / with separators) confirms; a different
  // build number is series-only.
  const betaVehicle = (formatted: string) => ({
    ...vehicle,
    identity: { ...vehicle.identity, firmwareVersion: { major: 4, minor: 7, patch: 3, formatted, releaseType: 'beta' } },
  });
  assert.match(status(betaVehicle('4.7.3-beta1'))!, /Running version confirmed/);
  assert.match(status(betaVehicle('4.7.3beta1'))!, /Running version confirmed/);
  assert.match(status(betaVehicle('4.7.3-beta.1'))!, /Running version confirmed/);
  assert.match(status(betaVehicle('4.7.3-beta2'))!, /Release series matches/);
  installed.image.version = '4.7.2';
  assert.match(status(vehicle)!, /mismatch/);
  const radioLink = { ...installed, image: { ...installed.image, boardId: 3, version: '4.7.3',
    model: 'CrossFlight', channel: 'RadioLink' } };
  const ports = [{ radio: false, linkId: 'new', path: 'COM8' }];
  const ce = { path: 'COM8', serialNumber:'N', vendorId: '8836', productId: '1717', friendlyName: 'CrossFlight-CE' };
  assert.match(rebootStatus(radioLink, [ce], ports, [vehicle])!, /model differs/);
  radioLink.image.model = 'CrossFlight-CE';
  assert.match(rebootStatus(radioLink, [ce], ports, [vehicle])!, /confirmed/);

  // DFU recoveries require board-ID evidence (structured recoveryKind and
  // generated 'DFU …' channels alike): a version match without a reported
  // board ID stays unconfirmed; with the recorded board ID it confirms.
  const dfuInstalled: Installed = {
    ...installed,
    image: { ...installed.image, version: '4.7.3', boardId: 1009, channel: 'DFU multi-region', recoveryKind: 'dfu-multi-region' },
  };
  assert.match(rebootStatus(dfuInstalled, [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }], ports, [vehicle])!,
    /Board ID unavailable, so recovery remains unconfirmed/);
  const withBoard = {
    ...vehicle,
    identity: { ...vehicle.identity, hardware: { apjBoardId: 1009 } },
  };
  assert.match(rebootStatus(dfuInstalled, [{ path: 'COM8', serialNumber: 'N', vendorId: 'fff0' }], ports, [withBoard])!,
    /Running version confirmed/);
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
  assert.match(msg!, /Multiple controllers report a recorded USB serial number/);
  assert.match(msg!, /exact USB port/);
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
  assert.match(unknown, /no release number to compare/);
  assert.equal(isStartupConfirmedStatus(unknown), false);
  // With a known version (family/board still unspecified), version+stack+serial confirm.
  const versioned = { ...base, image: { ...base.image, version: '4.7.3' } };
  const confirmed = rebootStatus(versioned, devices, ports, [vehicle])!;
  assert.match(confirmed, /Running version confirmed/);
  assert.equal(isStartupConfirmedStatus(confirmed), true);
});

test('isStartupConfirmedStatus accepts only the fully-confirmed reboot outcome', () => {
  assert.equal(isStartupConfirmedStatus('Running version confirmed · 4.7.3-official'), true);
  assert.equal(isStartupConfirmedStatus('Running version confirmed · 4.7.3-official. Board ID unavailable after restart.'), true);
  assert.equal(isStartupConfirmedStatus('Release series matches · 4.7.3-official. Exact build unconfirmed.'), false);
  assert.equal(isStartupConfirmedStatus('Telemetry received. Board ID unavailable, so recovery remains unconfirmed.'), false);
  assert.equal(isStartupConfirmedStatus('Version mismatch. Controller reports 4.6.0 instead of 4.7.3.'), false);
  assert.equal(isStartupConfirmedStatus('Reconnected · 4.7.3-official. This package has no release number to compare.'), false);
  assert.equal(isStartupConfirmedStatus(null), false);
  assert.equal(isStartupConfirmedStatus(undefined), false);
});
