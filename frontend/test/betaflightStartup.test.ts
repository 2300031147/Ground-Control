import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  evaluateMspStartupOutcome,
  locatePostDfuSerialCandidates,
} from '../src/planning/betaflightStartup.ts';

test('locatePostDfuSerialCandidates handles changed COM port numbers, serial changes, DFU filtering, and ambiguity', () => {
  const ctx = { dfuSerial: '3756335A3236', baselinePaths: ['COM3'], previousPort: 'COM3' };

  // Ignores DFU mode device (0483:df11) and radio adapters
  const stillDfu = locatePostDfuSerialCandidates(
    [
      { path: 'COM3', vendorId: '0483', productId: 'df11', serialNumber: '3756335A3236' },
      { path: 'COM8', vendorId: '10c4', productId: 'ea60', serialNumber: 'RADIO1', radioAdapter: true },
    ],
    ctx,
  );
  assert.equal(stillDfu.state, 'waiting');

  // Exact USB serial match on a changed COM port number
  const changedPort = locatePostDfuSerialCandidates(
    [{ path: 'COM14', vendorId: '0483', productId: '5740', serialNumber: '3756335A3236' }],
    ctx,
  );
  assert.equal(changedPort.state, 'found');
  if (changedPort.state === 'found') {
    assert.equal(changedPort.device.path, 'COM14');
    assert.equal(changedPort.matchMethod, 'serial-match');
    assert.equal(changedPort.portChanged, true);
  }

  // Single newly appeared VCP with a different serial and no topology
  // evidence: never auto-accepted on appearance alone — operator must pick
  // the exact port (manual selection below the automatic probe).
  const newSerial = locatePostDfuSerialCandidates(
    [
      { path: 'COM3', vendorId: '0483', productId: '5740', serialNumber: 'OTHER001' },
      { path: 'COM15', vendorId: '0483', productId: '5740', serialNumber: 'VCP_NEW_SERIAL' },
    ],
    ctx,
  );
  assert.equal(newSerial.state, 'ambiguous');
  if (newSerial.state === 'ambiguous') {
    assert.equal(newSerial.devices.length, 1);
    assert.equal(newSerial.devices[0]?.path, 'COM15');
  }

  // Same physical USB port topology verifies the changed serial.
  const samePort = locatePostDfuSerialCandidates(
    [
      { path: 'COM3', vendorId: '0483', productId: '5740', serialNumber: 'OTHER001' },
      { path: 'COM15', vendorId: '0483', productId: '5740', serialNumber: 'VCP_NEW_SERIAL', locationId: '1-1.2' },
    ],
    { ...ctx, topologyKey: '1-1.2' },
  );
  assert.equal(samePort.state, 'found');
  if (samePort.state === 'found') {
    assert.equal(samePort.device.path, 'COM15');
    assert.equal(samePort.matchMethod, 'new-vcp-port');
    assert.equal(samePort.portChanged, true);
  }

  // Multiple new serial ports -> ambiguous (blocked from auto-probing wrong board)
  const ambig = locatePostDfuSerialCandidates(
    [
      { path: 'COM15', vendorId: '0483', productId: '5740', serialNumber: 'NEW_A' },
      { path: 'COM16', vendorId: '0483', productId: '5740', serialNumber: 'NEW_B' },
    ],
    ctx,
  );
  assert.equal(ambig.state, 'ambiguous');
});

test('evaluateMspStartupOutcome separates confirmed, mismatch, and unconfirmed and never permits auto-reflash', () => {
  const expected = { stack: 'betaflight' as const, version: '4.5.2', target: 'MATEKF405TE', manufacturer: 'MTKS' };

  const confirmed = evaluateMspStartupOutcome(
    {
      port: 'COM14',
      responded: true,
      status: 'confirmed',
      connectionReleased: true,
      variant: 'BTFL',
      version: '4.5.2',
      apiVersion: '1.47',
      boardName: 'MATEKF405TE',
      manufacturerId: 'MTKS',
      matchesExpected: true,
    },
    expected,
  );
  assert.equal(confirmed.state, 'confirmed');
  assert.equal(confirmed.headline, 'Confirmed startup');
  assert.equal(confirmed.autoReflashAllowed, false);

  const mismatch = evaluateMspStartupOutcome(
    {
      port: 'COM14',
      responded: true,
      status: 'mismatch',
      connectionReleased: true,
      variant: 'BTFL',
      version: '4.5.0',
      boardName: 'MATEKF405TE',
      manufacturerId: 'MTKS',
      matchesExpected: false,
      mismatchReason: 'version 4.5.0 != 4.5.2',
    },
    expected,
  );
  assert.equal(mismatch.state, 'mismatch');
  assert.equal(mismatch.headline, 'Version or target mismatch');
  assert.equal(mismatch.autoReflashAllowed, false);

  const timeout = evaluateMspStartupOutcome({ port: 'COM14', responded: false, status: 'unconfirmed' }, expected);
  assert.equal(timeout.state, 'unconfirmed');
  assert.equal(timeout.headline, 'Startup unconfirmed');
  assert.equal(timeout.autoReflashAllowed, false);
  assert.match(timeout.detail, /do not automatically reflash/i);
});

test('evaluateMspStartupOutcome compares board identifier and hardware revision and emits recovery guidance', () => {
  const expected = {
    stack: 'betaflight' as const, version: '4.5.2', target: 'MATEKF405TE',
    manufacturer: 'MTKS', boardId: 'MATE', hardwareRevision: 2,
  };
  const base = {
    port: 'COM14', responded: true, status: 'confirmed' as const, connectionReleased: true,
    variant: 'BTFL', version: '4.5.2', apiVersion: '1.47', boardName: 'MATEKF405TE',
    manufacturerId: 'MTKS', boardId: 'MATE', hardwareRevision: 2, matchesExpected: true,
  };

  const ok = evaluateMspStartupOutcome(base, expected);
  assert.equal(ok.state, 'confirmed');
  assert.deepEqual(ok.recoveryGuidance, []);
  assert.match(ok.detail, /Board ID MATE/);
  assert.match(ok.detail, /HW rev 2/);

  const wrongBoard = evaluateMspStartupOutcome({ ...base, boardId: 'OMNI' }, expected);
  assert.equal(wrongBoard.state, 'mismatch');
  assert.match(wrongBoard.detail, /board identifier OMNI != MATE/);
  assert.match(wrongBoard.recoveryGuidance.join(' '), /Do not fly/);
  assert.match(wrongBoard.recoveryGuidance.join(' '), /BOOT/);

  const wrongRev = evaluateMspStartupOutcome({ ...base, hardwareRevision: 5 }, expected);
  assert.equal(wrongRev.state, 'mismatch');
  assert.match(wrongRev.detail, /hardware revision 5 != 2/);

  const missingManufacturer = evaluateMspStartupOutcome({ ...base, manufacturerId: undefined }, expected);
  assert.equal(missingManufacturer.state, 'unconfirmed');
  assert.match(missingManufacturer.recoveryGuidance.join(' '), /Betaflight Configurator/);

  const missingBoardId = evaluateMspStartupOutcome({ ...base, boardId: undefined }, expected);
  assert.equal(missingBoardId.state, 'unconfirmed');

  const timeout = evaluateMspStartupOutcome({ port: 'COM14', responded: false, status: 'unconfirmed' }, expected);
  assert.match(timeout.recoveryGuidance.join(' '), /unplug\/replug USB without holding BOOT/);
  assert.match(timeout.recoveryGuidance.join(' '), /STM32 DFU recovery/);
});

test('MspStartupCheck renders expected Betaflight package info cleanly in SSR', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { MspStartupCheck } = await server.ssrLoadModule('/src/components/FpvFirmware.tsx');
  const html = renderToStaticMarkup(
    React.createElement(MspStartupCheck, {
      expected: {
        stack: 'betaflight',
        version: '4.5.2',
        target: 'IFLIGHT_BLITZ_F722',
        manufacturer: 'IFRC',
        dfuSerial: 'ABC12345',
        baselinePaths: [],
      },
    }),
  );
  assert.match(html, /Betaflight startup verification/);
  assert.match(html, /BTFL 4\.5\.2 · IFLIGHT_BLITZ_F722/);
  assert.match(html, /Retry automatic verification/);
});
