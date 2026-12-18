import test from 'node:test';
import assert from 'node:assert/strict';
import {
  elevation,
  followTerrain,
  loadTiles,
  patternRoute,
  terrainProfile,
  tileKey,
  waypoint,
} from '../src/planning/terrain.js';
import { workflows, checkChanges, copter } from '../src/planning/firmware.js';
const config = { homeM: 100, clearanceM: 30, intervalM: 20, climbMS: 2, descentMS: 1 };
const items = [waypoint(0.5, 0.49, 40), waypoint(0.5, 0.51, 40)];
function tiles() {
  const view = new DataView(new ArrayBuffer(1201 ** 2 * 2));
  for (let i = 0; i < 1201; i++) view.setInt16(2 * (600 * 1201 + i), i === 600 ? 170 : 100);
  return new Map([['N00E000', { view, size: 1201 }]]);
}
test('HGT handles hemispheres, big endian, interpolation and tile boundaries', () => {
  assert.equal(tileKey(-0.1, -3.4), 'S01W004');
  const m = tiles();
  assert.equal(elevation(m, 0.5, 0.5), 170);
  assert.ok(Math.abs(elevation(m, 0.5, 600.5 / 1200) - 135) < 1e-7);
  assert.throws(() => elevation(m, 0.5, 1), /N00E001/);
});
test('Reject unknown elevation, voids and invalid inputs', async () => {
  const m = tiles();
  m.get('N00E000').view.setInt16(2 * (600 * 1201 + 600), -32768);
  assert.throws(() => terrainProfile(items, m, config, 5), /void/);
  assert.throws(() => terrainProfile(items, m, { ...config, homeM: NaN }, 5), /home/);
  assert.throws(() => terrainProfile(items, m, config, 0), /positive/);
  assert.throws(() => terrainProfile(items, m, { ...config, intervalM: 0.001 }, 5), /5000/);
  assert.throws(() => terrainProfile([{ ...items[0], frame: 0 }, items[1]], m, config, 5), /relative/);
  await assert.rejects(loadTiles([{ name: 'a.hgt', size: 1 }], new Map()), /Expected/);
});
test('Detect intermediate ridge and respect climb and descent rates after conversion', () => {
  const m = tiles(),
    profile = terrainProfile(items, m, config, 5);
  assert.ok(profile.min < 0);
  assert.equal(profile.pass, false);
  const draft = followTerrain(profile, 100);
  assert.equal(draft.at(-1).seq, draft.length - 1);
  const result = terrainProfile(draft, m, config, 5);
  assert.equal(result.pass, true);
  assert.ok(result.min >= 29.999);
  assert.equal(items[0].altM, 40);
});
test('Generated routes preserve order, include connectors and exclude landing previews', () => {
  const legs = [
    [
      [1, 2, 50],
      [2, 2, 50],
    ],
    [
      [2, 3, 50],
      [1, 3, 50],
    ],
  ];
  const draft = patternRoute({ kind: 'survey', legs });
  assert.deepEqual(
    draft.map((p) => p.seq),
    [0, 1, 2, 3],
  );
  assert.throws(() => patternRoute({ kind: 'landing', legs }));
});
test('Firmware groups only use fields on this controller and enforce output bounds', () => {
  const params = {
    SERVO1_MIN: { value: 1000 },
    SERVO1_MAX: { value: 2000 },
    SERVO1_TRIM: { value: 1500 },
    COM_FLTMODE1: { value: 1 },
    PWM_MAIN_MIN1: { value: 900 },
    PWM_MAIN_MAX1: { value: 2000 },
  };
  assert.deepEqual(workflows('px4', params)['Flight mode switch'], ['COM_FLTMODE1']);
  assert.equal(workflows('ardupilot', params)['Output SERVO1'].length, 3);
  assert.throws(() => checkChanges(params, { SERVO1_TRIM: 2200 }));
  assert.throws(() => checkChanges(params, { PWM_MAIN_MIN1: 2400 }));
  assert.throws(() => checkChanges(params, { FAKE: 1 }));
  assert.equal(copter({ firmwareFamily: 'ardupilot', mavType: 1 }), false);
});
