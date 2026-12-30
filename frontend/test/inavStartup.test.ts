import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  evaluateInavSensorHealthOutcome,
  evaluateInavStartupOutcome,
  locatePostDfuSerialCandidates,
  type InavProbeResponse,
} from '../src/planning/inavStartup.ts';

const expected = { version: '9.1.0', target: 'MATEKF405TE', boardId: 'MTKS' };

function probe(overrides: Partial<InavProbeResponse> = {}): InavProbeResponse {
  return {
    port: 'COM14',
    responded: true,
    connectionReleased: true,
    firmware: {
      status: 'confirmed',
      variant: 'INAV',
      version: '9.1.0',
      apiVersion: '2.5',
      boardId: 'MTKS',
      targetName: 'MATEKF405TE',
      matchesExpected: true,
      autoReflashAllowed: false,
    },
    sensorHealth: {
      state: 'healthy',
      available: ['gyro', 'accelerometer', 'barometer', 'gps'],
      faults: [],
      activeSensors: ['gyro', 'accelerometer', 'barometer', 'gps'],
    },
    autoReflashAllowed: false,
    ...overrides,
  };
}

test('evaluateInavStartupOutcome reports firmware verification and sensor health separately', () => {
  // Both confirmed/healthy.
  const ok = evaluateInavStartupOutcome(probe(), expected);
  assert.equal(ok.firmware.state, 'confirmed');
  assert.equal(ok.sensorHealth.state, 'healthy');
  assert.deepEqual(ok.sensorHealth.available, ['gyro', 'accelerometer', 'barometer', 'gps']);
  assert.equal(ok.autoReflashAllowed, false);

  // Firmware confirmed, sensor degraded: the sensor fault must not downgrade firmware.
  const degraded = evaluateInavStartupOutcome(
    probe({ sensorHealth: { state: 'degraded', available: ['gyro'], faults: ['accelerometer unavailable (selected but not detected)'] } }),
    expected,
  );
  assert.equal(degraded.firmware.state, 'confirmed');
  assert.equal(degraded.sensorHealth.state, 'degraded');
  assert.match(degraded.sensorHealth.detail, /accelerometer unavailable/);
  assert.equal(degraded.sensorHealth.autoReflashAllowed, false);

  // Firmware mismatch, sensors healthy: healthy sensors must not mask the mismatch.
  const mismatch = evaluateInavStartupOutcome(
    probe({
      firmware: {
        status: 'mismatch',
        variant: 'INAV',
        version: '8.0.1',
        boardId: 'MTKS',
        targetName: 'MATEKF405TE',
        matchesExpected: false,
        mismatchReason: 'version 8.0.1 != 9.1.0',
        autoReflashAllowed: false,
      },
    }),
    expected,
  );
  assert.equal(mismatch.firmware.state, 'mismatch');
  assert.match(mismatch.firmware.detail, /8\.0\.1/);
  assert.equal(mismatch.sensorHealth.state, 'healthy');

  // Board identifier mismatch is a firmware mismatch even if the backend also flags it.
  const boardMismatch = evaluateInavStartupOutcome(
    probe({
      firmware: {
        status: 'confirmed',
        variant: 'INAV',
        version: '9.1.0',
        boardId: 'IFRC',
        targetName: 'MATEKF405TE',
        matchesExpected: true,
        autoReflashAllowed: false,
      },
    }),
    expected,
  );
  assert.equal(boardMismatch.firmware.state, 'mismatch');
  assert.match(boardMismatch.firmware.detail, /board identifier IFRC != MTKS/i);

  // Sensor health unconfirmed (no sensor response) leaves firmware verdict untouched.
  const unconfirmedSensors = evaluateInavStartupOutcome(
    probe({ sensorHealth: { state: 'unconfirmed', available: [], faults: [] } }),
    expected,
  );
  assert.equal(unconfirmedSensors.firmware.state, 'confirmed');
  assert.equal(unconfirmedSensors.sensorHealth.state, 'unconfirmed');

  // Silent controller: both verdicts unconfirmed, auto-reflash still blocked.
  const silent = evaluateInavStartupOutcome(
    probe({ responded: false, firmware: { status: 'unconfirmed', autoReflashAllowed: false }, sensorHealth: { state: 'unconfirmed' } }),
    expected,
  );
  assert.equal(silent.firmware.state, 'unconfirmed');
  assert.equal(silent.sensorHealth.state, 'unconfirmed');
  assert.equal(silent.firmware.autoReflashAllowed, false);
});

test('evaluateInavSensorHealthOutcome never overrides the firmware verdict', () => {
  const health = evaluateInavSensorHealthOutcome({
    responded: true,
    sensorHealth: { state: 'degraded', available: ['gyro'], faults: ['gps unhealthy (detected but not healthy)'] },
  });
  assert.equal(health.state, 'degraded');
  assert.match(health.headline, /degraded/i);
  assert.deepEqual(health.faults, ['gps unhealthy (detected but not healthy)']);
  assert.equal(health.autoReflashAllowed, false);
});

test('INAV reconnect reuses shared post-DFU serial discovery for the same physical controller', () => {
  const ctx = { dfuSerial: '3756335A3236', baselinePaths: ['COM3'], previousPort: 'COM3' };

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

  const ambiguous = locatePostDfuSerialCandidates(
    [
      { path: 'COM15', vendorId: '0483', productId: '5740', serialNumber: 'NEW_A' },
      { path: 'COM16', vendorId: '0483', productId: '5740', serialNumber: 'NEW_B' },
    ],
    ctx,
  );
  assert.equal(ambiguous.state, 'ambiguous');
});

test('MspStartupCheck renders INAV expected package and separate-reporting note in SSR', async (t) => {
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
        stack: 'inav',
        version: '9.1.0',
        target: 'MATEKF405TE',
        boardId: 'MTKS',
        dfuSerial: 'ABC12345',
        baselinePaths: [],
      },
    }),
  );
  assert.match(html, /INAV startup verification \(read-only MSP\)/);
  assert.match(html, /INAV 9\.1\.0 · MATEKF405TE/);
  assert.match(html, /Board ID MTKS/);
  assert.match(html, /Firmware verification and sensor health are reported separately/);
  assert.match(html, /No configuration-changing commands/);
  assert.match(html, /Retry automatic verification/);
});

test('evaluateInavStartupOutcome distinguishes verified, incorrect firmware, communication failure and missing sensors', () => {
  const expectedWithManufacturer = { ...expected, manufacturer: 'Matek' };

  // Verified: firmware confirmed; absent manufacturer (INAV does not report it) must not block.
  const verified = evaluateInavStartupOutcome(probe(), expectedWithManufacturer);
  assert.equal(verified.classification, 'verified');
  assert.equal(verified.firmware.state, 'confirmed');
  assert.equal(verified.sensorHealth.state, 'healthy');

  // Incorrect firmware: version mismatch stays incorrect even with healthy sensors.
  const incorrect = evaluateInavStartupOutcome(
    probe({ firmware: { status: 'mismatch', variant: 'INAV', version: '8.0.1', boardId: 'MTKS', targetName: 'MATEKF405TE', matchesExpected: false, mismatchReason: 'version 8.0.1 != 9.1.0', autoReflashAllowed: false } }),
    expectedWithManufacturer,
  );
  assert.equal(incorrect.classification, 'incorrect-firmware');
  assert.equal(incorrect.firmware.state, 'mismatch');

  // Communication failure: no MSP response at all.
  const commFail = evaluateInavStartupOutcome(
    probe({ responded: false, firmware: { status: 'unconfirmed', autoReflashAllowed: false }, sensorHealth: { state: 'unconfirmed' } }),
    expectedWithManufacturer,
  );
  assert.equal(commFail.classification, 'communication-failure');

  // Missing sensors: firmware confirmed but a selected sensor is unavailable.
  const missingSensors = evaluateInavStartupOutcome(
    probe({ sensorHealth: { state: 'degraded', available: ['gyro'], faults: ['accelerometer unavailable (selected but not detected)'] } }),
    expectedWithManufacturer,
  );
  assert.equal(missingSensors.classification, 'missing-sensors');
  assert.equal(missingSensors.firmware.state, 'confirmed');
  assert.equal(missingSensors.sensorHealth.state, 'degraded');
  assert.deepEqual(missingSensors.firmware.recoveryGuidance, []);

  // Unconfirmed: MSP responded but identity fields are incomplete.
  const incomplete = evaluateInavStartupOutcome(
    probe({ firmware: { status: 'unconfirmed', variant: 'INAV', autoReflashAllowed: false } }),
    expectedWithManufacturer,
  );
  assert.equal(incomplete.classification, 'unconfirmed');
});
