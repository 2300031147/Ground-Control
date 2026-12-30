import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cloudBuildOptions,
  defaultCloudSelection,
  isCloudBuildDone,
  isCloudBuildFailed,
  preferredCloudRelease,
  type CloudBuildOptionsCatalog,
} from '../src/planning/betaflightCloud.ts';

const catalog: CloudBuildOptionsCatalog = {
  release: '2025.12.5',
  radioProtocols: [
    { name: 'CRSF', value: 'USE_SERIALRX_CRSF', default: true, includesTelemetry: true },
    { name: 'SBUS', value: 'USE_SERIALRX_SBUS', default: false },
  ],
  telemetryProtocols: [
    { name: '[None]', value: '', default: false },
    { name: 'SMARTPORT', value: 'USE_TELEMETRY_SMARTPORT', default: true },
  ],
  generalOptions: [
    { name: 'GPS', value: 'USE_GPS', default: true },
    { name: 'OSD (Digital)', value: 'USE_OSD_HD', default: true },
    { name: 'LED Strip', value: 'USE_LED_STRIP', default: false },
  ],
  motorProtocols: [
    { name: 'DSHOT', value: 'USE_DSHOT', default: true },
    { name: 'PWM', value: 'USE_PWM_OUTPUT', default: false },
  ],
};

test('default selection follows server defaults and flattens deduped defines', () => {
  const selection = defaultCloudSelection(catalog);
  assert.deepEqual(selection, {
    radio: ['USE_SERIALRX_CRSF'],
    telemetry: 'USE_TELEMETRY_SMARTPORT',
    motor: ['USE_DSHOT'],
    general: ['USE_GPS', 'USE_OSD_HD'],
  });
  assert.deepEqual(cloudBuildOptions(selection), [
    'USE_SERIALRX_CRSF', 'USE_TELEMETRY_SMARTPORT', 'USE_DSHOT', 'USE_GPS', 'USE_OSD_HD',
  ]);
});

test('none telemetry and duplicate values collapse cleanly', () => {
  const options = cloudBuildOptions({
    radio: ['USE_SERIALRX_CRSF', 'USE_SERIALRX_CRSF'],
    telemetry: '',
    motor: ['USE_DSHOT'],
    general: ['USE_GPS'],
  });
  assert.deepEqual(options, ['USE_SERIALRX_CRSF', 'USE_DSHOT', 'USE_GPS']);
});

test('poll state classification is exact', () => {
  assert.equal(isCloudBuildDone('success'), true);
  assert.equal(isCloudBuildDone('building'), false);
  assert.equal(isCloudBuildFailed('failure'), true);
  assert.equal(isCloudBuildFailed('success'), false);
  assert.equal(isCloudBuildDone(undefined), false);
});

test('preferred release is the first stable, else the first listed', () => {
  assert.equal(preferredCloudRelease([
    { release: '2027.6.0', type: 'Unstable' },
    { release: '2025.12.5', type: 'Stable' },
  ]), '2025.12.5');
  assert.equal(preferredCloudRelease([{ release: '2027.6.0', type: 'Unstable' }]), '2027.6.0');
  assert.equal(preferredCloudRelease([]), '');
});
