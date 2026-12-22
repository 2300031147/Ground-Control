import test from 'node:test';
import assert from 'node:assert/strict';
import { gainSnapshot, compareGains } from '../src/planning/gainReview.ts';
import { buildingsFrom } from '../src/planning/buildings.ts';
import { packProject, unpackProject } from '../src/planning/project.ts';
test('compare disarmed gains only within one controller session', () => {
  const snap = (value: number, firstSeenAtMs = 1, armed = false) =>
    gainSnapshot('a', {
      indexed: true,
      vehicle: { armed, firstSeenAtMs, identity: { firmwareFamily: 'ardupilot' } },
      parameters: [
        { name: 'ATC_RAT_RLL_P', wireType: 9, value },
        { name: 'FORMAT_VERSION', value },
      ],
    });
  assert.deepEqual(compareGains(snap(1), snap(2)), [{ name: 'ATC_RAT_RLL_P', before: 1, after: 2 }]);
  assert.throws(() => compareGains(snap(1), snap(2, 2)));
  assert.throws(() => snap(1, 1, true));
});
test('height and closed polygon required', () => {
  const feature = (properties: object) => ({
    properties,
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [1, 1],
          [2, 1],
          [2, 2],
          [1, 1],
        ],
      ],
    },
  });
  const layer = buildingsFrom({
    type: 'FeatureCollection',
    features: [feature({ height: 0 }), feature({ 'building:levels': 3 })],
  });
  assert.equal(layer.unknown.length, 1);
  assert.equal(layer.buildings[0]!.height, 9);
  assert.throws(() => buildingsFrom({ type: 'FeatureCollection', features: [] }));
});
test('editable geometry is validated separately', async () => {
  const settings = (names: string) => Object.fromEntries(names.split(' ').map((k) => [k, 1]));
  const pattern = {
    family: 'px4',
    vtol: false,
    landMarker: false,
    shape: 'survey',
    points: [{ latDeg: 1, lonDeg: 2 }],
    options: settings('altitudeM speedMps averageCurrentA spacingM headingDeg widthM bottomM'),
    advanced: settings('turnaroundM triggerM structureOffsetM radiusM glideDeg windMS windFromDeg bankDeg'),
  };
  const load = () =>
    unpackProject(packProject('plan', pattern), async (_path: string, { data }: { data?: unknown }) =>
      data ? { text: JSON.stringify(data) } : { data: {} },
    );
  assert.deepEqual((await load()).pattern.points, pattern.points);
  pattern.points[0]!.latDeg = 100;
  await assert.rejects(load, /coordinate/);
  await assert.rejects(unpackProject('{"version":9}', assert.fail), /Unsupported/);
});
import { checkBuildings, routeBounds } from '../src/planning/obstacles.ts';
import { reviewedGains } from '../src/planning/gainReview.ts';
import { transition, checkFinal } from '../src/planning/vtol.ts';
import { patternCommands } from '../src/planning/advanced.ts';
test('narrow roof between samples, shifted coverage, vertical descent and margins', () => {
  const layer: import('../src/planning/obstacles.ts').ObstacleLayer = {
    buildings: [
      {
        height: 15,
        ring: [
          [0.49, 0],
          [0.51, 0],
          [0.51, 1],
          [0.49, 1],
          [0.49, 0],
        ],
      },
    ],
  };
  const p = (lonDeg: number) => ({ lonDeg, latDeg: 0.5, ground: 100, planned: 120, d: 0 });
  const line = [p(0), p(1)];
  assert.equal(
    checkBuildings(line, { buildings: [], unknown: [{ ...layer.buildings[0]!, height: null }] }, 1).length,
    1,
  );
  assert.equal(checkBuildings(line, layer, 6).length, 1);
  assert.equal(checkBuildings(line, layer, 4).length, 0);
  assert.equal(checkBuildings([p(0), p(0.5)], layer, 4, true).length, 1);
  assert.equal(checkBuildings([p(-2), p(-1)], layer, 8).length, 0);
  assert.throws(() => checkBuildings(line, { ...layer, bounds: routeBounds([p(3)]) }, 6), /outside/);
});
test('accepted and restored gains require fresh matching snapshot', () => {
  const s = (value: number) => ({ key: 'a', rows: [{ name: 'MC_ROLL_P', wireType: 9, value }] });
  assert.deepEqual(reviewedGains(s(2), s(3), s(3), true), { MC_ROLL_P: 2 });
  assert.deepEqual(reviewedGains(s(2), s(3), s(3), false), { MC_ROLL_P: 3 });
  assert.throws(() => reviewedGains(s(2), s(3), s(4), true));
});
test('staged VTOL preserves terminal sequence and rejects insufficient distance with tailwind', () => {
  const limits = { FW_AIRSPD_TRIM: 20, VT_B_DEC_MSS: 2, NAV_ACC_RAD: 10, VT_B_TRANS_DUR: 20, MPC_XY_CRUISE: 5 };
  const route = patternCommands(
    {
      kind: 'landing',
      legs: [
        [
          [0, 0, 60],
          [0.0012, 0, 0],
        ],
      ],
    },
    { family: 'px4', triggerM: 0, vtol: true, entryM: 200 },
  );
  assert.deepEqual(
    route.map((p) => p.command),
    [16, 189, 16, 85],
  );
  assert.ok(route[0].latDeg < 0);
  assert.ok(checkFinal(route, 'px4', limits, { windMS: 0, windFromDeg: 0 }).pass);
  assert.throws(() => checkFinal(route, 'px4', limits, { windMS: 10, windFromDeg: 180 }), /Lengthen/);
  assert.throws(() => transition('px4', limits, 0, 300, 22, 90), /Wind/);
  assert.equal(
    transition('ardupilot', { TRIM_ARSPD_CM: 2000, WP_RADIUS: 10, Q_TRANS_DECEL: 2 }, 0, 150, 0, 0).required,
    110,
  );
});
test('screens tower radius, lateral route margin and overhead wires', () => {
  const layer = buildingsFrom({
    type: 'FeatureCollection',
    features: [
      { geometry: { type: 'Point', coordinates: [0.0005, 0.0001] }, properties: { radius: 2, height: 100 } },
      {
        geometry: {
          type: 'LineString',
          coordinates: [
            [0.0003, -0.0001],
            [0.0003, 0.0001],
          ],
        },
        properties: { height: 80 },
      },
    ],
  });
  const line = [0, 0.001].map((lonDeg) => ({ lonDeg, latDeg: 0, ground: 10, planned: 50, d: 0 }));
  assert.equal(checkBuildings(line, layer, 20, false, 1).length, 1);
  assert.equal(checkBuildings(line, layer, 20, false, 10).length, 2);
  assert.throws(() => checkBuildings(line, layer, 20, false, -1));
});
