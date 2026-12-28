import { test } from 'node:test';
import assert from 'node:assert/strict';
import { altitudeLabel } from '../src/planning/altitudeFrame.ts';

test('labels the datum consistently for classic and integer MAVLink frames', () => {
  for (const frame of [0, 5]) assert.equal(altitudeLabel(frame), 'AMSL');
  for (const frame of [3, 6]) assert.equal(altitudeLabel(frame), 'Above home');
  for (const frame of [10, 11]) assert.equal(altitudeLabel(frame), 'Above terrain');
  assert.match(altitudeLabel(255), /Unknown/);
});
