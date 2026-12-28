import test from 'node:test';
import assert from 'node:assert/strict';
import { buildingsFrom } from '../src/planning/buildings.ts';
import { checkBuildings } from '../src/planning/obstacles.ts';

test('a courtyard preserves the surrounding roof, and skipped features prevent clearance', () => {
  const roof = {
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
        [
          [0.5, 0.5],
          [0.5, 0.6],
          [0.6, 0.6],
          [0.6, 0.5],
          [0.5, 0.5],
        ],
      ],
    },
    properties: { height: 65 },
  };
  const samples = [0.1, 0.9].map((lonDeg, d) => ({ latDeg: 0.3, lonDeg, ground: 0, planned: 30, d }));
  const layer = buildingsFrom({ type: 'FeatureCollection', features: [roof] });
  assert.equal(layer.skipped, 0);
  assert.equal(checkBuildings(samples, layer, 10, false, 5).length, 1);
  assert.throws(() => checkBuildings(samples, { ...layer, skipped: 1 }, 10), /Incomplete/);
});

test('checks every multipolygon exterior and blocks an empty multipart geometry', () => {
  const box = (x: number) => [
    [x, 0],
    [x + 1, 0],
    [x + 1, 1],
    [x, 1],
    [x, 0],
  ];
  const features = [
    {
      geometry: { type: 'MultiPolygon', coordinates: [[box(4)], [box(0), box(0.25)]] },
      properties: { height: 45 },
    },
  ];
  const layer = buildingsFrom({ type: 'FeatureCollection', features });
  const path = [0.4, 0.6].map((lonDeg, d) => ({ latDeg: 0.25, lonDeg, ground: 0, planned: 20, d }));
  assert.equal(layer.buildings.length, 2);
  assert.equal(checkBuildings(path, layer, 10).length, 1);
  const partial = buildingsFrom({
    type: 'FeatureCollection',
    features: [...features, { geometry: { type: 'MultiPolygon', coordinates: [] } }],
  });
  assert.throws(() => checkBuildings(path, partial, 10), /Incomplete/);
});
