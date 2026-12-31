import { test } from 'node:test';
import assert from 'node:assert/strict';
import { terrainProfile, waypoint } from '../src/planning/terrain.ts';
import { checkBuildingsDetailed, type ObstacleLayer } from '../src/planning/obstacles.ts';

const config = { homeM: 100, clearanceM: 30, intervalM: 20, climbMS: 2, descentMS: 1 };
const LAT = 0.5;
const SCALE = 111195 * Math.cos((LAT * Math.PI) / 180);
const ll = (xM: number, yM: number): [number, number] => [0.5 + xM / SCALE, LAT + yM / 111195];

function flatTiles(height: number) {
  const view = new DataView(new ArrayBuffer(1201 ** 2 * 2));
  for (let i = 0; i < 1201 * 1201; i++) view.setInt16(i * 2, height);
  return new Map([['N00E000', { view, size: 1201 }]]);
}

function square(cxM: number, cyM: number, halfM: number) {
  return [
    ll(cxM - halfM, cyM - halfM),
    ll(cxM + halfM, cyM - halfM),
    ll(cxM + halfM, cyM + halfM),
    ll(cxM - halfM, cyM + halfM),
    ll(cxM - halfM, cyM - halfM),
  ] as [number, number][];
}

test('turn arcs cover the inside of a waypoint turn that straight legs miss', () => {
  const tiles = flatTiles(100);
  const [aLon, aLat] = ll(-1112, 0);
  const [bLon, bLat] = ll(0, 1112);
  const items = [waypoint(aLat, aLon, 40), waypoint(LAT, 0.5, 40), waypoint(bLat, bLon, 40)];
  // 90-degree left turn with radius 50 m: arc midpoint sits 14.6 m inside the
  // corner on both axes, clear of both straight legs.
  const ring = square(-14.6, 14.6, 10);
  const layer: ObstacleLayer = { buildings: [{ ring, height: 130 }] };

  const straight = terrainProfile(items, tiles, config, 5);
  assert.equal(checkBuildingsDetailed(straight.samples, layer, 30, false, 0).hits.length, 0);

  const turned = terrainProfile(items, tiles, { ...config, turnRadiusM: 50 }, 5);
  const nearestToVertex = Math.min(
    ...turned.samples.map((s) => Math.hypot((s.lonDeg - 0.5) * SCALE, (s.latDeg - LAT) * 111195)),
  );
  assert.ok(nearestToVertex > 10, `nearest=${nearestToVertex}`);
  const hit = checkBuildingsDetailed(turned.samples, layer, 30, false, 0).hits;
  assert.equal(hit.length, 1);
  assert.equal(hit[0]!.evidence, 'validated');
});

test('obstacle evidence distinguishes surveyed, estimated and unknown heights', () => {
  const tiles = flatTiles(100);
  const [aLon, aLat] = ll(-1112, 0);
  const [bLon, bLat] = ll(0, 1112);
  const items = [waypoint(aLat, aLon, 40), waypoint(LAT, 0.5, 40), waypoint(bLat, bLon, 40)];
  const turned = terrainProfile(items, tiles, { ...config, turnRadiusM: 50 }, 5);
  const ring = square(-14.6, 14.6, 10);

  const estimated = checkBuildingsDetailed(
    turned.samples,
    { buildings: [{ ring, height: 130, estimated: true }] },
    30,
    false,
    0,
  );
  assert.equal(estimated.hits[0]!.evidence, 'estimated');

  const unknown = checkBuildingsDetailed(
    turned.samples,
    { buildings: [], unknown: [{ ring, height: null }] },
    30,
    false,
    0,
  );
  assert.equal(unknown.hits[0]!.evidence, 'unknown-height');

  // An estimated feature that clears only on its estimated height is reported
  // as an estimated reliance, not a validated pass.
  const nearPass = checkBuildingsDetailed(
    turned.samples,
    { buildings: [{ ring, height: 5, estimated: true }] },
    30,
    false,
    0,
  );
  assert.equal(nearPass.hits.length, 0);
  assert.equal(nearPass.estimatedNearPass, 1);
});

test('QuadPlane landing orbit samples are obstacle-checked around the full circle', () => {
  const tiles = flatTiles(110);
  const route = [
    waypoint(0.49, 0.49, 80),
    { ...waypoint(0.495, 0.49, 55), command: 85 },
  ];
  const profile = terrainProfile(route, tiles, { ...config, padHeightM: 10, orbitRadiusM: 75 }, 12);
  const eastLon = 0.49 + 75 / (111195 * Math.cos((0.495 * Math.PI) / 180));
  const ring = square(
    (eastLon - 0.5) * SCALE,
    (0.495 - LAT) * 111195,
    15,
  );
  // square() is centred on (0.5, LAT); rebuild it around the orbit end point.
  const halfLat = 15 / 111195;
  const halfLon = 15 / (111195 * Math.cos((0.495 * Math.PI) / 180));
  const orbitRing: [number, number][] = [
    [eastLon - halfLon, 0.495 - halfLat],
    [eastLon + halfLon, 0.495 - halfLat],
    [eastLon + halfLon, 0.495 + halfLat],
    [eastLon - halfLon, 0.495 + halfLat],
    [eastLon - halfLon, 0.495 - halfLat],
  ];
  void ring;
  const { hits } = checkBuildingsDetailed(
    profile.samples,
    { buildings: [{ ring: orbitRing, height: 60 }] },
    30,
    true,
    0,
  );
  assert.equal(hits.length, 1);
});
