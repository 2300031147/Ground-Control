import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  latLonToTile,
  tileToBounds,
  enumerateRegion,
  estimateStorage,
  dedupeAgainstExisting,
  resumePlan,
  reconcileTileProgress,
  importBatchesAtomically,
  tileKey,
  tileRangeForBounds,
} from '../src/planning/offlineTiles.ts';

test('slippy math: known tiles and round trip', () => {
  assert.deepEqual(latLonToTile(0, 0, 0), { z: 0, x: 0, y: 0 });
  assert.deepEqual(latLonToTile(0, 0, 1), { z: 1, x: 1, y: 1 });
  assert.deepEqual(latLonToTile(51.5074, -0.1278, 10), latLonToTile(51.5074, -0.1278, 10));
  const t = latLonToTile(51.5074, -0.1278, 12);
  const b = tileToBounds(t.x, t.y, t.z);
  assert.ok(b.south <= 51.5074 && 51.5074 <= b.north);
  assert.ok(b.west <= -0.1278 && -0.1278 <= b.east);
  assert.throws(() => latLonToTile(0, 0, 23), /Invalid zoom/);
});

test('multi-zoom region enumeration is sorted and complete', () => {
  const bounds = { north: 1, south: -1, east: 1, west: -1 };
  const tiles = enumerateRegion(bounds, [2, 1]);
  assert.ok(tiles.length > 0);
  assert.deepEqual(tiles.map((t) => t.z), [...tiles].sort((a, b) => a.z - b.z).map((t) => t.z));
  const r1 = tileRangeForBounds(bounds, 1);
  assert.equal(tiles.filter((t) => t.z === 1).length, (r1.xMax - r1.xMin + 1) * (r1.yMax - r1.yMin + 1));
  assert.throws(() => enumerateRegion({ north: -1, south: 1, east: 1, west: -1 }, [1]), /Invalid bounds/);
  assert.throws(() => enumerateRegion(bounds, []), /zoom/);
});

test('storage estimate, dedupe and resume plan', () => {
  const tiles = enumerateRegion({ north: 1, south: -1, east: 1, west: -1 }, [1, 2]);
  const est = estimateStorage(tiles, 1000);
  assert.equal(est.totalTiles, tiles.length);
  assert.equal(est.totalBytes, tiles.length * 1000);
  assert.equal(est.perZoom.reduce((s, p) => s + p.bytes, 0), est.totalBytes);
  const have = new Set([tileKey(tiles[0]!)]);
  const deduped = dedupeAgainstExisting(tiles, have);
  assert.equal(deduped.alreadyHave.length, 1);
  assert.equal(deduped.missing.length + deduped.alreadyHave.length, tiles.length);
  const plan = resumePlan(tiles, have);
  assert.equal(plan.done.length, 1);
  assert.equal(plan.pending.length, tiles.length - 1);
  assert.ok(Math.abs(plan.progress - 1 / tiles.length) < 1e-9);
  assert.throws(() => estimateStorage(tiles, {}), /average tile size/);
});

test('task 092: reconcileTileProgress drops stale entries and adopts stored tiles', () => {
  const saved = new Set(['10/1/1', '10/2/2', '10/3/3']);
  const stored = [
    { z: 10, x: 2, y: 2 },
    { z: 10, x: 4, y: 4 },
  ];
  const r = reconcileTileProgress(saved, stored);
  assert.deepEqual([...r.done].sort(), ['10/2/2', '10/4/4']);
  assert.deepEqual(r.removedStale.sort(), ['10/1/1', '10/3/3']);
  assert.deepEqual(r.addedFromStore, ['10/4/4']);
});

test('task 091: importBatchesAtomically rolls back on later failure and reports exact counts', async () => {
  const entries = Array.from({ length: 5 }, (_, i) => ({ z: 10, x: i, y: 0 }));
  const committedBatches: number[] = [];
  let rollbackCalledWith = 0;

  const ok = await importBatchesAtomically({
    entries,
    batchSize: 2,
    writeBatch: async (batch) => {
      committedBatches.push(batch.length);
    },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.committedCount, 5);
  assert.equal(ok.failedCount, 0);
  assert.deepEqual(committedBatches, [2, 2, 1]);

  let attempt = 0;
  const rolledBack = await importBatchesAtomically({
    entries,
    batchSize: 2,
    writeBatch: async () => {
      attempt++;
      if (attempt === 2) throw new Error('disk full');
    },
    rollback: async (committed) => {
      rollbackCalledWith = committed.length;
    },
  });
  assert.equal(rolledBack.ok, false);
  assert.equal(rolledBack.batchIndex, 2);
  assert.equal(rolledBack.totalBatches, 3);
  assert.equal(rolledBack.rolledBack, true);
  assert.equal(rollbackCalledWith, 2);
  assert.equal(rolledBack.committedCount, 0);
  assert.equal(rolledBack.failedCount, 5);

  attempt = 0;
  const rollbackFailed = await importBatchesAtomically({
    entries,
    batchSize: 2,
    writeBatch: async () => {
      attempt++;
      if (attempt === 2) throw new Error('server 500');
    },
    rollback: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(rollbackFailed.ok, false);
  assert.equal(rollbackFailed.rolledBack, false);
  assert.equal(rollbackFailed.committedCount, 2);
  assert.equal(rollbackFailed.failedCount, 3);
  assert.equal(rollbackFailed.rollbackError, 'offline');
});
