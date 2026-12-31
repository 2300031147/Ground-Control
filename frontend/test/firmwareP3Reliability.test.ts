import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  isBootloaderOnlyOutcome,
  isConfirmingAssessment,
  isExactOutcome,
  isSeriesOnlyOutcome,
} from '../src/planning/firmwareUpdate.ts';
import { evaluateMspStartupOutcome } from '../src/planning/betaflightStartup.ts';
import { findConflictingLibraryPackages } from '../src/planning/firmwareLibrary.ts';
import {
  parseCloudBuildHexResponse,
  parseCloudBuildLogResponse,
  parseCloudBuildOptionsResponse,
  parseCloudBuildStatusResponse,
  parseCloudBuildSubmitResponse,
  parseCloudTargetReleasesResponse,
  parseCompatibilityDashboardResponse,
  parseFpvCatalogResponse,
  parseFpvPackageResponse,
  parseInavProbeResponse,
  parseInstallSessionCreatedResponse,
  parseInstallSessions,
  parseLibraryPackageBytesResponse,
  parseMspStartupProbeResponse,
} from '../src/planning/firmwareContracts.ts';

const SHA = 'a'.repeat(64);

test('Task 003: series-only vs exact verification policy helpers and MSP outcome', () => {
  assert.equal(isConfirmingAssessment({ kind: 'confirmed-exact', message: 'ok' }), true);
  assert.equal(isConfirmingAssessment({ kind: 'series-only', message: 'series' }), true);
  assert.equal(isConfirmingAssessment({ kind: 'unconfirmed', message: 'no' }), false);
  assert.equal(isConfirmingAssessment(null), false);

  assert.equal(isSeriesOnlyOutcome('series-only'), true);
  assert.equal(isSeriesOnlyOutcome('exact'), false);
  assert.equal(isExactOutcome('exact'), true);
  assert.equal(isExactOutcome('series-only'), false);
  assert.equal(isBootloaderOnlyOutcome('bootloader-verified'), true);

  // Series-level evidence (prerelease kind without build number) against a numbered prerelease => series-only, NOT exact or mismatch.
  const series = evaluateMspStartupOutcome(
    {
      port: '/dev/ttyACM0',
      responded: true,
      status: 'confirmed',
      variant: 'BTFL',
      version: '4.5.2-rc',
      boardName: 'MATEKF405TE',
      manufacturerId: 'MTKS',
    },
    { stack: 'betaflight', version: '4.5.2-rc1', target: 'MATEKF405TE', manufacturer: 'MTKS' },
  );
  assert.equal(series.state, 'confirmed');
  assert.equal(series.verificationOutcome, 'series-only');
  assert.match(series.headline, /Series-only/i);

  // Bare MSP FC_VERSION (no prerelease kind/number) cannot prove a prerelease expectation => unconfirmed.
  const bare = evaluateMspStartupOutcome(
    {
      port: '/dev/ttyACM0',
      responded: true,
      status: 'confirmed',
      variant: 'BTFL',
      version: '4.5.2',
      boardName: 'MATEKF405TE',
      manufacturerId: 'MTKS',
    },
    { stack: 'betaflight', version: '4.5.2-rc1', target: 'MATEKF405TE', manufacturer: 'MTKS' },
  );
  assert.equal(bare.state, 'unconfirmed');
  assert.equal(bare.verificationOutcome, 'unavailable');

  // Contradicting prerelease tag in buildInfo => mismatch.
  const mismatch = evaluateMspStartupOutcome(
    {
      port: '/dev/ttyACM0',
      responded: true,
      status: 'confirmed',
      variant: 'BTFL',
      version: '4.5.2',
      buildInfo: '4.5.2-rc2',
      boardName: 'MATEKF405TE',
      manufacturerId: 'MTKS',
    },
    { stack: 'betaflight', version: '4.5.2-rc1', target: 'MATEKF405TE', manufacturer: 'MTKS' },
  );
  assert.equal(mismatch.state, 'mismatch');
  assert.equal(mismatch.verificationOutcome, 'mismatch');
});

test('Task 010: findConflictingLibraryPackages flags identical-SHA conflicting metadata', () => {
  const conflicts = findConflictingLibraryPackages([
    { packageId: 'p1', stack: 'betaflight', target: 'MATEKF405TE', version: '4.5.2', sha256: SHA, manufacturer: 'MTKS' },
    { packageId: 'p2', stack: 'betaflight', target: 'MATEKF405TE', version: '4.5.1', sha256: SHA, manufacturer: 'MTKS' },
  ]);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0]?.conflictingFields, ['version']);
  assert.equal(conflicts[0]?.packages.length, 2);

  const dupes = findConflictingLibraryPackages([
    { packageId: 'p1', stack: 'betaflight', target: 'MATEKF405TE', version: '4.5.2', sha256: SHA },
    { packageId: 'p2', stack: 'betaflight', target: 'matekf405te', version: '4.5.2', sha256: SHA },
  ]);
  assert.equal(dupes.length, 0);
});

test('Task 015: parseInstallSessions preserves persisted reboot evidence fields', () => {
  const parsed = parseInstallSessions({
    sessions: [{
      sessionId: 's1',
      kind: 'serial',
      stack: 'ardupilot',
      phase: 'restart-requested',
      bootRequested: true,
      bootAcknowledged: false,
      rebootOutcome: 'requested',
      bootError: 'disconnect before ACK',
    }],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.bootRequested, true);
  assert.equal(parsed[0]?.bootAcknowledged, false);
  assert.equal(parsed[0]?.rebootOutcome, 'requested');
  assert.equal(parsed[0]?.bootError, 'disconnect before ACK');
});

test('Task 117: runtime validators accept valid shapes and reject malformed API responses', () => {
  assert.equal(parseInstallSessionCreatedResponse({ sessionId: 'abc' }).ok, true);
  assert.equal(parseInstallSessionCreatedResponse({}).ok, false);

  const msp = parseMspStartupProbeResponse({ port: 'COM5', responded: true, status: 'confirmed', variant: 'BTFL', version: '4.5.2' });
  assert.equal(msp.responded, true);
  assert.equal(msp.autoReflashAllowed, false);
  assert.equal(parseMspStartupProbeResponse('bad').responded, false);

  const inav = parseInavProbeResponse({
    port: 'COM5',
    responded: true,
    firmware: { status: 'confirmed', variant: 'INAV', version: '9.1.0' },
    sensorHealth: { state: 'healthy', available: ['gyro'], faults: [] },
  });
  assert.equal(inav.firmware.status, 'confirmed');
  assert.equal(inav.sensorHealth.state, 'healthy');
  assert.equal(parseInavProbeResponse(null).responded, false);

  const cat = parseFpvCatalogResponse({
    releases: [
      { version: '4.5.2', target: 'MATEKF405TE', file: 'a.hex', sha256: SHA, mcu: 'STM32F405' },
      { version: 'bad', target: 'X', file: 'b.hex', sha256: 'nope' },
    ],
  });
  assert.equal(cat.ok, true);
  if (cat.ok) assert.equal(cat.value.releases.length, 1);
  assert.equal(parseFpvCatalogResponse({}).ok, false);

  assert.equal(parseFpvPackageResponse({ base64: 'YQ==' }).ok, true);
  assert.equal(parseFpvPackageResponse({ base64: '' }).ok, false);
  assert.equal(parseLibraryPackageBytesResponse({ base64: 'YQ==', package: { sha256: SHA } }).ok, true);
  assert.equal(parseLibraryPackageBytesResponse({ base64: 'YQ==', package: { sha256: 'bad' } }).ok, false);

  assert.equal(parseCloudTargetReleasesResponse({ releases: [{ release: '4.5.2', type: 'release' }] }).ok, true);
  assert.equal(parseCloudBuildOptionsResponse({ release: '4.5.2', radioProtocols: [{ name: 'CRSF', value: 'USE_SERIALRX_CRSF', default: true }] }).ok, true);
  assert.equal(parseCloudBuildStatusResponse({ state: 'success', target: 'MATEKF405TE' }).ok, true);
  assert.equal(parseCloudBuildLogResponse({ log: 'ok' }).ok, true);
  assert.equal(parseCloudBuildSubmitResponse({ buildKey: 'k1', status: 'queued' }).ok, true);
  assert.equal(parseCloudBuildHexResponse({ base64: 'YQ==', sha256: SHA, bytes: 10 }).ok, true);
  assert.equal(parseCloudBuildHexResponse({ base64: 'YQ==', sha256: 'bad', bytes: 10 }).ok, false);

  const compat = parseCompatibilityDashboardResponse({
    reviewedAt: '2026-12-30',
    releases: { ardupilot: '4.7.3' },
    totalBoards: 1,
    byValidationStatus: { 'software-reviewed': 1 },
    rows: [{
      boardId: 'holybro:pixhawk4',
      manufacturer: 'Holybro',
      model: 'Pixhawk4',
      revisions: ['v5'],
      processor: 'STM32F765',
      processorFamily: 'STM32F7',
      flashBytes: 2097152,
      firmwareFamilies: ['ardupilot', 'px4'],
      targets: ['ArduPilot: Pixhawk4'],
      availableVersions: [{ stack: 'ardupilot', target: 'Pixhawk4', version: '4.7.3', family: 'Copter', source: 'pinned' }],
      installationMethods: ['usb-serial-bootloader', 'usb-dfu'],
      recoveryMethods: ['dfu'],
      recoveryStatus: 'supported',
      validationStatus: 'software-reviewed',
      requiresRevisionConfirm: true,
    }],
  });
  assert.equal(compat.ok, true);
  if (compat.ok) assert.equal(compat.value.rows[0]?.availableVersions[0]?.version, '4.7.3');
  assert.equal(parseCompatibilityDashboardResponse({}).ok, false);
});

test('Task 026: CompatibilityDashboardPanel renders in SSR', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { CompatibilityDashboardPanel } = await server.ssrLoadModule('/src/components/firmware/CompatibilityDashboardPanel.tsx');
  const html = renderToStaticMarkup(React.createElement(CompatibilityDashboardPanel));
  assert.match(html, /Hardware compatibility/);
  assert.match(html, /Loading compatibility database/);
});
