import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogFor, choicesFor, optionFor, displayValue, toggleFlag } from '../src/planning/parameterChoices.ts';
const id = { firmwareFamily: 'ardupilot', mavType: 2, firmwareVersion: { formatted: '4.7.3-official' } };
const catalog = catalogFor(id);
test('match firmware and airframe before offering typed labels', () => {
  assert.equal(catalogFor({ ...id, mavType: 1 }).NTF_LED_BRIGHT, undefined);
  assert.equal(catalogFor({ ...id, firmwareVersion: { formatted: '4.7.1-official' } }).NTF_LED_BRIGHT, undefined);
  const led = choicesFor({ name: 'NTF_LED_BRIGHT' }, catalog);
  assert.equal(displayValue(led, 3), 'High (3)');
  assert.equal(displayValue(led, 42), '42');
  assert.equal(
    optionFor(choicesFor({ name: 'FS_EKF_THRESH', wireType: 9 }, catalog), Math.fround(0.8))![1],
    'Default',
  );
  assert.equal(choicesFor({ name: 'ATC_RAT_RLL_P' }, catalog).options.length, 0);
});
test('flag toggles retain unlisted bits, signed width and controller metadata', () => {
  assert.equal(toggleFlag(0x80000001, 0, 5), 0x80000000);
  assert.equal(toggleFlag(0, 7, 2), -128);
  assert.equal(toggleFlag(0, 15, 4), -32768);
  assert.ok(choicesFor({ name: 'LOG_BITMASK' }, catalog).bits.length > 0);
  assert.deepEqual(
    choicesFor({ name: 'NTF_LED_BRIGHT', metadata: { enumValues: { 2: 'Local' } } }, catalog).options,
    [['2', 'Local']],
  );
});
