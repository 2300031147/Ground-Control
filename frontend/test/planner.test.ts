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
} from '../src/planning/terrain.ts';
import { workflows, checkChanges, copter } from '../src/planning/firmware.ts';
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
  m.get('N00E000')!.view.setInt16(2 * (600 * 1201 + 600), -32768);
  assert.throws(() => terrainProfile(items, m, config, 5), /void/);
  assert.throws(() => terrainProfile(items, m, { ...config, homeM: NaN }, 5), /home/);
  assert.throws(() => terrainProfile(items, m, config, 0), /positive/);
  assert.throws(() => terrainProfile(items, m, { ...config, intervalM: 0.001 }, 5), /5000/);
  assert.throws(() => terrainProfile([{ ...items[0], frame: 2 }, items[1]!], m, config, 5), /relative/);
  await assert.rejects(loadTiles([new File(['x'], 'a.hgt')], new Map()), /Expected/);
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
  assert.equal(items[0]!.altM, 40);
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
    draft.map((p: { seq: number }) => p.seq),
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
  assert.equal(workflows('ardupilot', params)['Output SERVO1']!.length, 3);
  assert.throws(() => checkChanges(params, { SERVO1_TRIM: 2200 }));
  assert.throws(() => checkChanges(params, { PWM_MAIN_MIN1: 2400 }));
  assert.throws(() => checkChanges(params, { FAKE: 1 }));
  assert.equal(copter({ firmwareFamily: 'ardupilot', mavType: 1 }), false);
});

import {
  survey,
  offsetPolygon,
  patternCommands,
  performance,
  simplify,
  transitProfile,
} from '../src/planning/advanced.ts';
test('concave survey splits disconnected transects and rejects crossed edges', () => {
  const shape: import('../src/planning/advanced.ts').SurveyOptions = {
    polygon: [
      [0, 0],
      [0, 0.004],
      [0.001, 0.004],
      [0.001, 0.001],
      [0.003, 0.001],
      [0.003, 0.004],
      [0.004, 0.004],
      [0.004, 0],
    ],
    spacingM: 100,
    altitudeM: 50,
    headingDeg: 0,
  };
  const preview = survey(shape);
  assert.equal(preview.legs.length, 9);
  assert.ok(preview.connectors.flat().length > 0);
  const nav = patternRoute(preview);
  for (const [i, b] of nav.slice(1).entries()) {
    const a = nav[i];
    for (let j = 1; j < 10; j++) {
      const y = a.latDeg + ((b.latDeg - a.latDeg) * j) / 10,
        x = a.lonDeg + ((b.lonDeg - a.lonDeg) * j) / 10;
      assert.ok(x <= 0.00100001 || y <= 0.00100001 || y >= 0.00299999);
    }
  }
  const route = patternCommands(preview, { triggerM: 10 });
  assert.equal(route.filter((p) => p.command === 206).length, 18);
  assert.equal(route.at(-1).param1, 0);
  assert.throws(
    () =>
      survey({
        ...shape,
        polygon: [
          [0, 0],
          [1e-3, 1e-3],
          [0, 1e-3],
          [1e-3, 0],
        ],
      }),
    /crosses/,
  );
  assert.ok(survey(shape, 5).horizontalLegDistanceM > preview.horizontalLegDistanceM);
});
test('structure offset, heading, landing limits and wind checks', () => {
  const outer = offsetPolygon(
    [
      [0, 0],
      [0, 0.001],
      [0.001, 0.001],
      [0.001, 0],
    ],
    10,
  );
  assert.ok(outer[0]![0] < 0 && outer[0]![1] < 0);
  const scan = patternCommands(
    { kind: 'structure', legs: [[...outer, outer[0]!].map((p) => [...p, 20])] },
    { triggerM: 0 },
  );
  assert.ok(scan[0].param4 > 44 && scan[0].param4 < 46);
  const preview = {
    kind: 'landing',
    legs: [
      [
        [0, 0, 30],
        [0.003, 0, 0],
      ],
    ],
  };
  const settings = { family: 'px4', triggerM: 0, radiusM: 40, glideDeg: 10 };
  assert.deepEqual(
    patternCommands(preview, settings).map((p) => p.command),
    [189, 31, 21],
  );
  assert.deepEqual(
    patternCommands(preview, { ...settings, family: 'ardupilot' }).map((x) => x.command),
    [189, 16, 21],
  );
  assert.throws(() => patternCommands(preview, { ...settings, glideDeg: 1 }));
  assert.ok(performance(items, 5, { windMS: 12, windFromDeg: 90, bankDeg: 20 })!.blocked);
});
test('mixed altitude frames, outbound checks and conservative simplification', () => {
  const m = tiles();
  const mixed = [
    { ...items[0], altM: 140, frame: 0 },
    { ...items[1], frame: 10 },
  ];
  const p = terrainProfile(mixed, m, config, 5);
  assert.equal(p.samples[0]!.planned, 140);
  assert.equal(p.samples.at(-1)!.planned, 140);
  const short = simplify(p.samples, 1);
  assert.ok(short.length < p.samples.length);
  const route = followTerrain({ ...p, samples: short }, 100);
  assert.equal(route.length, short.length);
  assert.ok(route.every((x: { frame: number }) => x.frame === 3));
  const legs = transitProfile(items, [0.5, 0.48], m, { ...config, transitM: 50 }, 5);
  assert.equal(legs.length, 2);
  assert.ok(legs[1].min < 0);
});

import { groups, tracking } from '../src/planning/tuning.ts';
test('Tracking respects masks, rate units, yaw wrap and missing targets', () => {
  const row = {
    t: 1,
    actual: { yaw: (179 * Math.PI) / 180, rollspeed: 0.5 },
    target: {
      q: [Math.cos((-179 * Math.PI) / 360), 0, 0, Math.sin((-179 * Math.PI) / 360)],
      body_roll_rate: 1,
      type_mask: 0,
    },
  };
  assert.ok(Math.abs(tracking(row, 'yaw', false)!.error! - 2) < 1e-6);
  assert.equal(tracking(row, 'roll', true)!.error, 90 / Math.PI);
  row.target.type_mask = 129;
  assert.equal(tracking(row, 'yaw', false)!.target, null);
  assert.equal(tracking(row, 'roll', true)!.target, null);
  Reflect.deleteProperty(row, 'target');
  assert.equal(tracking(row, 'roll', true)!.error, null);
  assert.deepEqual(
    Object.keys(groups(['MC_ROLLRATE_P', 'RLL_RATE_I', 'ATC_RAT_YAW_D', 'OTHER'].map((name) => ({ name })))),
    ['MC_ROLLRATE', 'RLL_RATE', 'ATC_RAT_YAW'],
  );
});
test('Landing samples include the orbit and tapered final, reject terrain conflicts and excessive descent', () => {
  const flat = tiles();
  const view = flat.get('N00E000')!.view;
  for (let i = 0; i < 1201 * 1201; i++) view.setInt16(i * 2, 100);
  for (const family of ['px4', 'ardupilot']) {
    const route = patternCommands(
      {
        kind: 'landing',
        legs: [
          [
            [0.49, 0.49, 40],
            [0.495, 0.49, 0],
          ],
        ],
      },
      { family, triggerM: 0, radiusM: 60, glideDeg: 6 },
    );
    const profile = terrainProfile(route, flat, config, 10);
    assert.ok(profile.pass);
    assert.equal(profile.min, 0);
    assert.ok(profile.distance > (family === 'px4' ? 900 : 550));
    assert.equal(terrainProfile(route, flat, config, 20).pass, false);
    assert.equal(terrainProfile(route, flat, { ...config, homeM: 98 }, 10).pass, false);
  }
});
test('VTOL keeps approach height over terrain until the landing pad', () => {
  const flat = tiles(),
    view = flat.get('N00E000')!.view;
  for (let i = 0; i < 1201 * 1201; i++) view.setInt16(i * 2, 100);
  for (const family of ['px4', 'ardupilot']) {
    const route = patternCommands(
      {
        kind: 'landing',
        legs: [
          [
            [0.49, 0.49, 60],
            [0.495, 0.49, 0],
          ],
        ],
      },
      { family, triggerM: 0, vtol: true },
    );
    assert.deepEqual(
      route.map((i) => i.command),
      family === 'px4' ? [189, 16, 85] : [16, 85],
    );
    const profile = terrainProfile(route, flat, config, 25);
    assert.equal(profile.pass, true);
    assert.equal(profile.min, 60);
    assert.equal(terrainProfile(route, flat, { ...config, homeM: 102 }, 25).pass, false);
  }
});
test('QuadPlane approach screens orbit and surveyed pad height independently', () => {
  const flat = tiles(),
    view = flat.get('N00E000')!.view;
  for (let i = 0; i < 1201 * 1201; i++) view.setInt16(i * 2, 110);
  const route = patternCommands(
    {
      kind: 'landing',
      legs: [
        [
          [0.49, 0.49, 80],
          [0.495, 0.49, 0],
        ],
      ],
    },
    { family: 'ardupilot', triggerM: 0, vtol: true, loiterM: 55 },
  );
  const check = (padHeightM: number) =>
    terrainProfile(route, flat, { ...config, padHeightM, orbitRadiusM: 75 }, 12);
  assert.equal(route.at(-1).altM, 55);
  assert.ok(check(10).pass);
  assert.ok(check(10).distance > 900);
  assert.equal(check(0).pass, false);
});
test('preserves survey trigger commands at original waypoint boundaries during terrain following', () => {
  const on = { ...items[0], command: 206, param1: 10 },
    off = { ...items[1], command: 206, param1: 0 };
  const route = followTerrain(terrainProfile([items[0]!, on, items[1]!, off], tiles(), config, 5), config.homeM);
  assert.equal(route[1].command, 206);
  assert.equal(route.at(-1).command, 206);
  assert.equal(route.at(-1).param1, 0);
  assert.equal(route.filter((p: { command: number }) => p.command === 206).length, 2);
  assert.ok(route.every((p: { seq: number }, i: number) => p.seq === i));
  assert.throws(() => terrainProfile([on, ...items], tiles(), config, 5), /Attach/);
});
