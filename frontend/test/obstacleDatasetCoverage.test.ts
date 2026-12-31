import { test } from 'node:test';
import assert from 'node:assert/strict';
import { obstacleCoverage, OBSTACLE_DATA_STALE_MS, type ObstacleLayer } from '../src/planning/obstacles.ts';
import { buildingsFrom } from '../src/planning/buildings.ts';

const now = 1_700_000_000_000;
const points = [
  { latDeg: 0.5, lonDeg: 0.49 },
  { latDeg: 0.5, lonDeg: 0.51 },
];
const bounds = { west: 0.48, east: 0.52, south: 0.49, north: 0.51 };

function layer(over: Partial<ObstacleLayer> = {}): ObstacleLayer {
  return {
    buildings: [{ ring: [[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]], height: 20 }],
    unknown: [],
    obstacles: [],
    skipped: 0,
    ...over,
  };
}

test('fresh fetched layer covering the route reports complete coverage', () => {
  const r = obstacleCoverage(layer({ bounds, source: 'overpass', loadedAtMs: now - 1000 }), points, 0, now);
  assert.equal(r.status, 'complete');
  assert.deepEqual(r.problems, []);
  assert.equal(r.bounded, true);
  assert.equal(r.counts.buildings, 1);
});

test('imported file layer without verified bounds is partial, never complete', () => {
  const r = obstacleCoverage(layer({ source: 'file', loadedAtMs: now - 1000 }), points, 0, now);
  assert.equal(r.status, 'partial');
  assert.equal(r.bounded, false);
  assert.ok(r.problems.some((p) => /No verified geographic coverage bounds/.test(p)));
});

test('legacy layer without provenance or load time is partial', () => {
  const r = obstacleCoverage(layer({ bounds }), points, 0, now);
  assert.equal(r.status, 'partial');
  assert.ok(r.problems.some((p) => /no recorded load time/.test(p)));
  assert.ok(r.problems.some((p) => /provenance is unknown/.test(p)));
});

test('skipped features make coverage unavailable', () => {
  const r = obstacleCoverage(
    layer({ bounds, source: 'overpass', loadedAtMs: now, skipped: 3 }),
    points,
    0,
    now,
  );
  assert.equal(r.status, 'unavailable');
  assert.equal(r.counts.skipped, 3);
});

test('route outside fetched bounds is unavailable', () => {
  const r = obstacleCoverage(
    layer({ bounds, source: 'overpass', loadedAtMs: now }),
    [{ latDeg: 0.6, lonDeg: 0.5 }],
    0,
    now,
  );
  assert.equal(r.status, 'unavailable');
  assert.ok(r.problems.some((p) => /outside the fetched obstacle area/.test(p)));
});

test('stale data is reported as partial with a refetch problem', () => {
  const stale = obstacleCoverage(
    layer({ bounds, source: 'overpass', loadedAtMs: now - OBSTACLE_DATA_STALE_MS - 1 }),
    points,
    0,
    now,
  );
  assert.equal(stale.status, 'partial');
  assert.equal(stale.stale, true);
  assert.ok(stale.problems.some((p) => /over 7 days old/.test(p)));
  const fresh = obstacleCoverage(
    layer({ bounds, source: 'overpass', loadedAtMs: now - OBSTACLE_DATA_STALE_MS + 1 }),
    points,
    0,
    now,
  );
  assert.equal(fresh.stale, false);
});

test('counts reflect estimated, unknown and point/line features', () => {
  const r = obstacleCoverage(
    layer({
      bounds,
      source: 'overpass',
      loadedAtMs: now,
      buildings: [
        { ring: [[0, 0], [0.001, 0], [0.001, 0.001], [0, 0]], height: 20, estimated: true },
        { ring: [[0, 0], [0.001, 0], [0.001, 0.001], [0, 0]], height: 9 },
      ],
      unknown: [{ ring: [[0, 0], [0.001, 0], [0.001, 0.001], [0, 0]], height: null }],
      obstacles: [{ ring: [[0, 0], [0.001, 0.001]], height: 30, linear: true }],
    }),
    points,
    0,
    now,
  );
  assert.deepEqual(r.counts, { buildings: 2, estimated: 1, unknown: 1, obstacles: 1, skipped: 0 });
});

test('buildingsFrom layers carry no bounds or provenance until the importer stamps them', () => {
  const doc = {
    type: 'FeatureCollection',
    features: [
      {
        geometry: { type: 'Polygon', coordinates: [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]] },
        properties: { height: '12 m' },
      },
      {
        geometry: { type: 'Polygon', coordinates: [[[0.01, 0.01], [0.011, 0.01], [0.011, 0.011], [0.01, 0.011], [0.01, 0.01]]] },
        properties: {},
      },
      {
        geometry: { type: 'Polygon', coordinates: [[[0.02, 0.02], [0.021, 0.02], [0.021, 0.021], [0.02, 0]]] },
        properties: { height: '9 m' },
      },
    ],
  };
  const parsed = buildingsFrom(doc);
  assert.equal(parsed.buildings.length, 1);
  assert.equal(parsed.unknown.length, 1);
  assert.equal(parsed.skipped, 1);
  const r = obstacleCoverage(parsed as ObstacleLayer, points, 0, now);
  assert.equal(r.status, 'unavailable');
  assert.equal(r.bounded, false);
});
