import { setupFields } from '../src/planning/setupFields.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeSlot, readFlightModes, flightModeChanges } from '../src/planning/flightModes.ts';
import { routeMetrics } from '../src/planning/routeMetrics.ts';
import { filterParameters } from '../src/planning/parameterFilter.ts';
import { choicesFor } from '../src/planning/parameterChoices.ts';

test('switch boundaries match all six mode positions and distinguish absent PWM', () => {
  assert.equal(activeSlot(null), null);
  for (const [i, end] of [1230, 1360, 1490, 1620, 1749].entries()) {
    assert.equal(activeSlot(end), i + 1);
    assert.equal(activeSlot(end + 1), i + 2);
  }
});

test('mode editing preserves unknown firmware modes, unused bits and disabled channels', () => {
  const parameters = Object.fromEntries([0, 1, 2, 3, 4, 99].map((value, i) => ['FLTMODE' + (i + 1), { value }]));
  const modes = readFlightModes({ ...parameters, SIMPLE: { value: 0b11000001 } });
  modes[0]!.simple = false;
  modes[4]!.simple = true;
  const changes = flightModeChanges(0, modes, 0b11000001);
  assert.equal(changes.FLTMODE_CH, 0);
  assert.equal(changes.FLTMODE1, 0);
  assert.equal(changes.FLTMODE6, 99);
  assert.equal(changes.SIMPLE, 0b11010000);
  assert.equal('SIMPLE' in flightModeChanges(6, modes), false);
  assert.throws(() => flightModeChanges('', modes));
  assert.throws(() => flightModeChanges(6, readFlightModes({})));
  assert.throws(() => flightModeChanges(6, modes.reverse()));
});

test('parameter filters combine scope, group, option labels and controller float precision', () => {
  const rows = [
    { name: 'RTL_ALT', value: Math.fround(0.1), wireType: 9, metadata: { defaultValue: 0.1, units: 'cm' } },
    { name: 'RTL_TYPE', value: 1, wireType: 1, metadata: { defaultValue: 0, enumValues: { 1: 'Return home' } } },
    { name: 'MODE', value: 1, wireType: 1, metadata: { defaultValue: 0, enumValues: { 1: 'Return home' } } },
  ];
  const labels = Object.fromEntries(rows.map((row) => [row.name, choicesFor(row, {})]));
  assert.deepEqual(filterParameters(rows, labels, { query: '', different: true }), rows.slice(1));
  assert.deepEqual(filterParameters(rows, labels, { query: ' HOME ', different: true, scope: /^RTL/ }), [rows[1]]);
  assert.deepEqual(filterParameters(rows, labels, { query: 'home', different: false, names: new Set(['MODE']) }), [
    rows[2],
  ]);
  assert.deepEqual(filterParameters(rows, labels, { query: 'CM', different: false }), [rows[0]]);
});

test('route totals exclude home transit and report empty plans without invented time', () => {
  const home = { latDeg: 0, lonDeg: 0, altM: 0 };
  const items = [
    { ...home, lonDeg: 0.01, altM: 20 },
    { ...home, lonDeg: 0.02, altM: 10 },
  ];
  const stats = routeMetrics(items, 1, home, 5);
  assert.equal(Math.round(stats.length), 1112);
  assert.equal(stats.seconds, stats.length / 5);
  assert.equal(Math.round(stats.maxTelemDist), 2224);
  assert.equal(stats.altDiff, -10);
  assert.equal(stats.azimuth, 90);
  assert.equal(routeMetrics([], 0, home, 0).seconds, null);
});

test('setup editors distinguish missing data from zero and convert declination to degrees', () => {
  const values = setupFields({
    COMPASS_DEC: { value: Math.PI / 2 },
    COMPASS_ORIENT: { value: 0 },
    BATT_CRT_VOLT: { value: 0 },
  });
  assert.equal(values.compassOrientation, '0');
  assert.equal(values.declinationDeg, '90');
  assert.equal(values.critVoltFail, '0');
  assert.equal(values.lowVoltWarn, '');
  assert.equal(setupFields({}).declinationDeg, '');
});
