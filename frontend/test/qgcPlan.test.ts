import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQgcPlan, exportQgcPlan } from '../src/planning/qgcPlan.ts';
import type { MissionItem } from '../src/planning/mission.ts';

const wp = (lat: number, lon: number, alt: number): MissionItem => ({
  command: 16, frame: 3, latDeg: lat, lonDeg: lon, altM: alt, autocontinue: true,
  param1: 0, param2: 5, param3: 0, param4: 90,
});

test('export produces the QGC Plan shape', () => {
  const plan = exportQgcPlan({
    items: [wp(47.4, 8.5, 60), { ...wp(47.41, 8.51, 70), command: 21 }],
    rallyPoints: [wp(47.39, 8.49, 50)],
    homePosition: [47.4, 8.5, 500],
  });
  assert.equal(plan.fileType, 'Plan');
  assert.equal(typeof plan.version, 'number');
  assert.deepEqual(plan.missionPlan.plannedHomePosition, [47.4, 8.5, 500]);
  assert.equal(plan.missionPlan.items.length, 2);
  assert.equal(plan.missionPlan.items[0]?.type, 'SimpleItem');
  assert.deepEqual(plan.missionPlan.items[0]?.params, [0, 5, 0, 90, 47.4, 8.5, 60]);
  assert.deepEqual(plan.rallyPoints[0]?.coordinate, [47.39, 8.49, 50]);
  assert.equal(plan.geoFence.enable, false);
});

test('export/import round-trips items, rally points and home', () => {
  const items = [wp(47.4, 8.5, 60), wp(47.41, 8.51, 70)];
  const exported = exportQgcPlan({ items, rallyPoints: [wp(47.39, 8.49, 50)], homePosition: [47.4, 8.5, 500] });
  const parsed = parseQgcPlan(JSON.parse(JSON.stringify(exported)) as unknown);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.unsupported, []);
  assert.deepEqual(parsed.homePosition, [47.4, 8.5, 500]);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0]?.command, 16);
  assert.equal(parsed.items[0]?.latDeg, 47.4);
  assert.equal(parsed.items[0]?.lonDeg, 8.5);
  assert.equal(parsed.items[0]?.altM, 60);
  assert.equal(parsed.items[0]?.param2, 5);
  assert.equal(parsed.items[0]?.param4, 90);
  assert.equal(parsed.rallyPoints.length, 1);
  assert.equal(parsed.rallyPoints[0]?.latDeg, 47.39);
});

test('complex items are reported unsupported, never converted', () => {
  const raw = {
    fileType: 'Plan', version: 2,
    geoFence: { circles: [], polygons: [], enable: false, maxAltitude: 0 },
    rallyPoints: [],
    missionPlan: {
      plannedHomePosition: [47.4, 8.5, 500],
      items: [
        { type: 'ComplexItem', complexItemType: 'Survey', params: { complexItemType: 'FlatTransecs' } },
        { type: 'SimpleItem', command: 22, frame: 3, autoContinue: true, params: [0, 0, 0, 0, 47.4, 8.5, 10], coordinate: [47.4, 8.5, 10] },
        { type: 'ComplexItem', complexItemType: 'StructureScan' },
        { type: 'ComplexItem', complexItemType: 'CorridorScan' },
      ],
    },
  };
  const parsed = parseQgcPlan(raw);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0]?.command, 22);
  assert.deepEqual(parsed.unsupported.map((u) => u.complexItemType), ['Survey', 'StructureScan', 'CorridorScan']);
  assert.deepEqual(parsed.unsupported.map((u) => u.index), [0, 2, 3]);
  assert.ok(parsed.unsupported.every((u) => u.reason.includes('not supported')));
});

test('malformed plans produce errors, not fabricated items', () => {
  assert.ok(parseQgcPlan(null).errors.length);
  assert.ok(parseQgcPlan({ fileType: 'Other' }).errors.some((e) => e.includes('fileType')));
  const bad = parseQgcPlan({
    fileType: 'Plan', version: 2, rallyPoints: [{ coordinate: ['x'] }],
    missionPlan: { plannedHomePosition: [47.4, 8.5, 500], items: [{ type: 'SimpleItem', command: 'x' }] },
  });
  assert.equal(bad.items.length, 0);
  assert.ok(bad.errors.length >= 2);
  assert.ok(bad.errors.some((e) => e.includes('rallyPoints[0]')));
});

test('export rejects non-finite positions', () => {
  assert.throws(() => exportQgcPlan({ items: [wp(NaN, 8.5, 60)] }), /non-finite/);
  assert.throws(() => exportQgcPlan({ items: [], homePosition: [0, Infinity, 0] }), /finite/);
});
