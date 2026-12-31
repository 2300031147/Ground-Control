import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  FIRMWARE_STEPS,
  assertInstallResult,
  blockedReason,
  deviceKey,
  duplicatedSerialNumbers,
  errorMessage,
  needsFamilyChangeConfirm,
  restoreAliasSerials,
  serialConfirmCandidates,
  type Stage,
} from '../src/components/firmware/guidedFirmwareLogic.ts';
import { fmtBytes, groupLibraryPackages } from '../src/components/firmware/libraryPanelLogic.ts';
import type { Device, Installed, Probe } from '../src/planning/firmwareUpdate.ts';

const device = (patch: Partial<Device>): Device => ({
  path: '/dev/ttyUSB0', vendorId: '1209', productId: '5741', serialNumber: 'S1', ...patch,
});
const probe = (patch: Partial<Probe>): Probe => ({
  port: '/dev/ttyUSB0', serial: 'S1', boardId: 1009, blRev: 1, flashSize: 1024, boardRev: 0, ...patch,
});
const installed = (patch: Partial<Installed>): Installed => ({
  started: 1, serial: 'S1',
  image: {
    boardId: 1009, version: '4.7.3', stack: 'ardupilot', model: 'CubeOrangePlus',
    imageSize: 44, channel: 'Stable', family: 'Copter', integrity: 'checked', sha256: 'a'.repeat(64),
  },
  ...patch,
});
const stage = (patch: Partial<Stage['image']>, reviewPatch: Partial<Stage['review']> = {}): Stage => ({
  action: 'update',
  image: {
    base64: 'AA==', sha256: 'a'.repeat(64), integrity: 'checked', stack: 'ardupilot', version: '4.8.0',
    family: 'Plane', channel: 'Stable', model: 'CubeOrangePlus', boardId: 1009, imageSize: 100, ...patch,
  },
  review: { crcVerified: false, ticket: 't', expires: 1, imageSize: 100, sha256: 'a'.repeat(64), ...reviewPatch },
});

test('guided logic: steps, errors and device identity keys', () => {
  assert.deepEqual([...FIRMWARE_STEPS], ['Connect', 'Choose', 'Review', 'Install']);
  assert.equal(errorMessage(new Error('boom')), 'boom');
  assert.equal(errorMessage('nope'), 'Operation failed');
  assert.equal(deviceKey(device({})), deviceKey(device({})));
  assert.notEqual(deviceKey(device({})), deviceKey(device({ path: '/dev/ttyUSB1' })));
  assert.notEqual(deviceKey(device({})), deviceKey(device({ serialNumber: 'S2' })));
});

test('guided logic: duplicated serials flags only shared serial numbers', () => {
  const ports = [device({}), device({ path: '/dev/ttyUSB1' }), device({ path: '/dev/ttyUSB2', serialNumber: 'S2' })];
  assert.deepEqual([...duplicatedSerialNumbers(ports)], ['S1']);
  assert.deepEqual([...duplicatedSerialNumbers([])], []);
  assert.deepEqual([...duplicatedSerialNumbers([device({})])], []);
});

test('guided logic: family-change confirmation only for non-Custom ArduPilot changes', () => {
  assert.equal(needsFamilyChangeConfirm(stage({}), 'Copter'), true);
  assert.equal(needsFamilyChangeConfirm(stage({}), 'Plane'), false);
  assert.equal(needsFamilyChangeConfirm(stage({ family: 'Custom' }), 'Copter'), false);
  assert.equal(needsFamilyChangeConfirm(stage({ stack: 'px4' }), 'Copter'), false);
  assert.equal(needsFamilyChangeConfirm(stage({}), undefined), false);
  assert.equal(needsFamilyChangeConfirm(undefined, 'Copter'), false);
});

test('guided logic: blockedReason preserves RadioLink re-check and restrictions', () => {
  // Happy path: plain ArduPilot probe, no restriction.
  assert.equal(blockedReason({ probe: probe({}), current: device({}), sessionRadioLink: false }), null);
  // RadioLink probe with matching model passes; mismatches block.
  const rl = probe({ boardId: 3, radioLink: { usbModel: 'CrossFlight', model: 'CrossFlight' } });
  assert.equal(blockedReason({ probe: rl, current: device({ firmwareModel: 'CrossFlight' }), sessionRadioLink: true }), null);
  assert.match(blockedReason({ probe: rl, current: device({ firmwareModel: 'CrossRace' }), sessionRadioLink: true }) ?? '', /RadioLink identity changed/);
  assert.match(blockedReason({ probe: rl, current: device({ firmwareModel: 'mini-pix' }), sessionRadioLink: true }) ?? '', /RadioLink identity changed/);
  // No current device: radioLinkMatches has no hint to contradict (the wizard's
  // separate `connected` check gates installation in that state, as before).
  assert.equal(blockedReason({ probe: rl, current: undefined, sessionRadioLink: true }), null);
  // Session is RadioLink but probe carries no RadioLink identity.
  assert.match(blockedReason({ probe: probe({}), current: device({}), sessionRadioLink: true }) ?? '', /RadioLink verification unavailable/);
  // Generic restriction passes through (conflicting USB labels).
  assert.match(blockedReason({ probe: probe({}), current: device({ firmwareModel: 'conflict' }), sessionRadioLink: false }) ?? '', /Conflicting USB labels/);
  // No probe at all: no restriction.
  assert.equal(blockedReason({ probe: undefined, current: undefined, sessionRadioLink: false }), null);
});

test('guided logic: serial candidates and restore aliases', () => {
  const ports = [
    device({}),
    device({ path: '/dev/ttyUSB1', serialNumber: 's1' }),
    device({ path: '/dev/ttyUSB2', serialNumber: 'ALIAS' }),
    device({ path: '/dev/ttyUSB3', serialNumber: 'NEW1' }),
  ];
  const inst = installed({ serialAliases: ['alias'] });
  assert.deepEqual(serialConfirmCandidates(ports, inst).map((d) => d.serialNumber), ['NEW1']);
  assert.deepEqual(
    restoreAliasSerials({ appSerial: 'APP', sessionSerial: 'BOOT', installed: inst }),
    ['APP', 'BOOT', 'S1', 'alias'],
  );
  assert.deepEqual(
    restoreAliasSerials({ appSerial: undefined, sessionSerial: 'BOOT', installed: installed({}) }),
    ['BOOT', 'S1'],
  );
  assert.deepEqual(
    restoreAliasSerials({ appSerial: 'BOOT', sessionSerial: 'BOOT', installed: installed({ serial: 'BOOT' }) }),
    ['BOOT'],
  );
});

test('guided logic: install result verification gate', () => {
  assert.doesNotThrow(() => assertInstallResult({ crcVerified: true, boardId: 1009 }, stage({}), 1009));
  assert.doesNotThrow(() => assertInstallResult({ crcVerified: true, externalVerified: true, boardId: 1009 }, stage({}, { externalSize: 10 }), 1009));
  assert.throws(() => assertInstallResult({ crcVerified: false, boardId: 1009 }, stage({}), 1009), /verification was not confirmed/);
  assert.throws(() => assertInstallResult({ crcVerified: true, boardId: 999 }, stage({}), 1009), /verification was not confirmed/);
  assert.throws(() => assertInstallResult({ crcVerified: true, boardId: 1009 }, stage({}, { externalSize: 10 }), 1009), /verification was not confirmed/);
  assert.throws(() => assertInstallResult({ crcVerified: true, externalVerified: false, boardId: 1009 }, stage({}, { externalSize: 10 }), 1009), /verification was not confirmed/);
});

test('library panel logic: byte formatting and consecutive grouping', () => {
  assert.equal(fmtBytes(512), '512 B');
  assert.equal(fmtBytes(2048), '2.0 KiB');
  assert.equal(fmtBytes(3 * 1024 * 1024), '3.0 MiB');
  const pkg = (stack: string, target: string, version: string) => ({
    packageId: `${stack}-${target}-${version}`, stack, target, version, fileName: 'f', sha256: 'a'.repeat(64), byteCount: 1,
  }) as Parameters<typeof groupLibraryPackages>[0][number];
  const groups = groupLibraryPackages([
    pkg('ardupilot', 'Cube', '4.7'), pkg('ardupilot', 'Cube', '4.8'),
    pkg('px4', 'FMU', '1.16'), pkg('ardupilot', 'Cube', '4.9'),
  ]);
  assert.deepEqual(groups.map((g) => g.items.map((p) => p.version)), [['4.7', '4.8'], ['1.16'], ['4.9']]);
  assert.match(groups[0]?.heading ?? '', /ardupilot/);
  assert.deepEqual(groupLibraryPackages([]), []);
});

test('dfu device session: hex formatting and module surface', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const mod = await server.ssrLoadModule('/src/components/firmware/dfuDeviceSession.ts');
  assert.equal(mod.fmtHex(0x0800a000), '0x0800A000');
  assert.equal(mod.fmtHex(0), '0x00000000');
  for (const name of ['connect', 'connectMultiRegion', 'effectiveReserved', 'isolated', 'libraryVersionForSha', 'fmtHex']) {
    assert.equal(typeof mod[name], 'function', name);
  }
  // Error path without a device: a serial-less device rejects before opening USB.
  await assert.rejects(mod.connect({ open: async () => {}, close: async () => {} }, async () => undefined), /stable USB serial/);
  await assert.rejects(mod.connectMultiRegion({ open: async () => {}, close: async () => {} }, async () => undefined), /stable USB serial/);
});

test('extracted FPV/library modules keep their public surfaces and render', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const checks = await server.ssrLoadModule('/src/components/firmware/FpvStartupChecks.tsx');
  assert.equal(typeof checks.MspStartupCheck, 'function');
  assert.equal(typeof checks.CheckStartup, 'function');
  const selection = await server.ssrLoadModule('/src/components/firmware/FpvImageSelection.tsx');
  assert.equal(typeof selection.SelectImage, 'function');
  assert.equal(typeof selection.ConfirmImage, 'function');
  const recovery = await server.ssrLoadModule('/src/components/firmware/InterruptedSessionRecovery.tsx');
  assert.equal(typeof recovery.InterruptedSessionRecovery, 'function');
  // Backward compatibility: MspStartupCheck is still exported from FpvFirmware.
  const fpv = await server.ssrLoadModule('/src/components/FpvFirmware.tsx');
  assert.equal(fpv.MspStartupCheck, checks.MspStartupCheck);
  assert.equal(typeof fpv.default, 'function');
  const html = renderToStaticMarkup(React.createElement(checks.MspStartupCheck, {}));
  assert.match(html, /startup verification/);
});
