import { test } from 'node:test';
import assert from 'node:assert/strict';
import { terrainProfile, waypoint } from '../src/planning/terrain.ts';

const config = { homeM: 100, clearanceM: 30, intervalM: 20, climbMS: 2, descentMS: 1 };

function tilesWithColumn(height: number) {
  const view = new DataView(new ArrayBuffer(1201 ** 2 * 2));
  for (let i = 0; i < 1201 * 1201; i++) view.setInt16(i * 2, 100);
  for (let i = 0; i < 1201; i++) view.setInt16(2 * (600 * 1201 + i), height);
  return new Map([['N00E000', { view, size: 1201 }]]);
}

test('AMSL and above-home frames normalize to the same planned altitude', () => {
  const flat = tilesWithColumn(100);
  const amsl = terrainProfile(
    [
      { ...waypoint(0.5, 0.49, 140), frame: 0 },
      { ...waypoint(0.5, 0.51, 140), frame: 0 },
    ],
    flat,
    config,
    5,
  );
  const mixed = terrainProfile(
    [
      { ...waypoint(0.5, 0.49, 140), frame: 0 },
      { ...waypoint(0.5, 0.51, 40), frame: 6 },
    ],
    flat,
    config,
    5,
  );
  assert.equal(amsl.samples[0]!.planned, 140);
  assert.equal(mixed.samples[0]!.planned, 140);
  assert.equal(mixed.samples.at(-1)!.planned, 140);
  assert.equal(mixed.min, 40);
  assert.equal(mixed.pass, true);
});

test('terrain-relative legs follow terrain instead of crediting the endpoint chord', () => {
  // Valley at mid-leg: terrain-following clearance stays at the commanded
  // 40 m above terrain; a linear AMSL model would wrongly report ~90 m.
  const valley = terrainProfile(
    [
      { ...waypoint(0.5, 0.49, 40), frame: 10 },
      { ...waypoint(0.5, 0.51, 40), frame: 10 },
    ],
    tilesWithColumn(50),
    config,
    5,
  );
  assert.ok(Math.abs(valley.min - 40) < 1, `min=${valley.min}`);
  assert.equal(valley.pass, true);
  // Ridge at mid-leg: terrain-following climbs with the terrain and keeps
  // 40 m clearance; a linear AMSL model would report a collision.
  const ridge = terrainProfile(
    [
      { ...waypoint(0.5, 0.49, 40), frame: 10 },
      { ...waypoint(0.5, 0.51, 40), frame: 10 },
    ],
    tilesWithColumn(170),
    config,
    5,
  );
  assert.ok(Math.abs(ridge.min - 40) < 1, `min=${ridge.min}`);
  assert.equal(ridge.pass, true);
});

test('mixed AMSL to terrain-relative leg keeps both endpoints exact on flat terrain', () => {
  const p = terrainProfile(
    [
      { ...waypoint(0.5, 0.49, 140), frame: 0 },
      { ...waypoint(0.5, 0.51, 40), frame: 11 },
    ],
    tilesWithColumn(100),
    config,
    5,
  );
  assert.equal(p.samples[0]!.planned, 140);
  assert.equal(p.samples.at(-1)!.planned, 140);
  assert.equal(p.min, 40);
});

test('normalization does not mutate caller waypoint frames or altitudes', () => {
  const items = [
    { ...waypoint(0.5, 0.49, 140), frame: 0 },
    { ...waypoint(0.5, 0.51, 40), frame: 10 },
  ];
  terrainProfile(items, tilesWithColumn(100), config, 5);
  assert.equal(items[0]!.frame, 0);
  assert.equal(items[0]!.altM, 140);
  assert.equal(items[1]!.frame, 10);
  assert.equal(items[1]!.altM, 40);
});

test('QuadPlane orbit screening keeps the original above-home frame eligibility', () => {
  const flat = tilesWithColumn(110);
  const approach = { ...waypoint(0.49, 0.49, 80), command: 16 };
  const endAmsl = { ...waypoint(0.495, 0.49, 120), command: 85, frame: 0 };
  assert.throws(
    () => terrainProfile([approach, endAmsl], flat, { ...config, padHeightM: 10, orbitRadiusM: 75 }, 12),
    /loiter/,
  );
  const endRelative = { ...waypoint(0.495, 0.49, 55), command: 85, frame: 3 };
  const ok = terrainProfile([approach, endRelative], flat, { ...config, padHeightM: 10, orbitRadiusM: 75 }, 12);
  assert.ok(ok.distance > 0);
});

test('turn smoothing preserves terrain-relative datum across mixed-frame corners', () => {
  const ridge = tilesWithColumn(170);
  const mixedTurn = [
    { ...waypoint(0.499, 0.499, 140), frame: 0 },
    { ...waypoint(0.5, 0.5, 40), frame: 10 },
    { ...waypoint(0.5, 0.502, 40), frame: 10 },
  ];
  const p = terrainProfile(mixedTurn, ridge, { ...config, turnRadiusM: 25 }, 5);
  // Corner at (0.5, 0.5) must stay exact at terrain + 40 = 210 m AMSL (not flattened).
  const cornerSample = p.samples.find(
    (s) => Math.abs(s.latDeg - 0.5) < 1e-6 && Math.abs(s.lonDeg - 0.5) < 1e-6,
  );
  assert.ok(cornerSample, 'mixed-frame corner must be preserved without tangent-arc flattening');
  assert.ok(Math.abs(cornerSample.planned - 210) < 1e-3, `planned=${cornerSample.planned}`);
});
