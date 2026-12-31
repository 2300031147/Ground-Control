import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enumerateRegion, tileKey } from '../src/planning/offlineTiles.ts';
import {
  withChecksum,
  serializeMapPack,
  parseMapPack,
  validateMapPack,
  decideImport,
  buildPackFile,
  parsePackFile,
  tileContentHash,
  boundsFromTiles,
  zoomsFromTiles,
  type MapPackManifest,
} from '../src/planning/mapPack.ts';

function makePack(): MapPackManifest {
  const bounds = { north: 1, south: -1, east: 1, west: -1 };
  const tiles = enumerateRegion(bounds, [1]).map((t) => ({ ...t, hash: 'abcdef0123456789' }));
  return withChecksum({
    provider: 'test-tiles',
    bounds,
    zooms: [1],
    tiles,
    createdAtMs: 1700000000000,
    licenseNote: 'Test licence allows offline use.',
  });
}

test('valid pack round-trips through serialize/parse', () => {
  const pack = makePack();
  const parsed = parseMapPack(serializeMapPack(pack));
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.equal(parsed.manifest?.checksum, pack.checksum);
  assert.deepEqual(validateMapPack(pack), []);
});

test('detects missing, duplicate, corrupt-hash and checksum errors', () => {
  const pack = makePack();
  const missing = withChecksum({ ...pack, tiles: pack.tiles.slice(1) });
  assert.ok(validateMapPack(missing).some((e) => e.code === 'missing-tile'));

  const dup = withChecksum({ ...pack, tiles: [...pack.tiles, pack.tiles[0]!] });
  assert.ok(validateMapPack(dup).some((e) => e.code === 'duplicate-tile'));

  const corrupt = { ...pack, tiles: pack.tiles.map((t, i) => (i === 0 ? { ...t, hash: 'XYZ!' } : t)) };
  const corruptChecked = withChecksum(corrupt);
  assert.ok(validateMapPack(corruptChecked).some((e) => e.code === 'corrupt-hash'));

  const tampered = { ...pack, licenseNote: 'changed after checksum' };
  assert.ok(validateMapPack(tampered).some((e) => e.code === 'checksum-mismatch'));

  assert.equal(parseMapPack('not json').ok, false);
  assert.ok(parseMapPack('not json').errors.some((e) => e.code === 'invalid-json'));
  assert.ok(validateMapPack({ ...pack, licenseNote: '' }).some((e) => e.code === 'missing-license-note'));
});

test('import decisions: keep-existing, replace, merge-missing, reject incomplete', () => {
  const existing = makePack();
  const incoming = { ...makePack(), createdAtMs: 1700000001000 };
  const incomingChecked = withChecksum(incoming);

  assert.equal(decideImport(existing, existing, 'replace').action, 'keep-existing');
  assert.equal(decideImport(existing, incomingChecked, 'keep-existing').action, 'keep-existing');
  const replaced = decideImport(existing, incomingChecked, 'replace');
  assert.equal(replaced.action, 'accept');
  assert.equal(replaced.tilesToAdd.length, incomingChecked.tiles.length);

  const merged = decideImport(existing, incomingChecked, 'merge-missing');
  assert.equal(merged.action, 'accept');
  assert.equal(merged.tilesToAdd.length, 0); // same tiles already present

  const incomplete = withChecksum({ ...incomingChecked, tiles: incomingChecked.tiles.slice(1) });
  const rejected = decideImport(existing, incomplete, 'replace');
  assert.equal(rejected.action, 'reject');
  assert.ok(rejected.errors.length > 0);

  // merge across different regions is a conflict, not a silent merge
  const otherBounds = { north: 5, south: 3, east: 5, west: 3 };
  const other = withChecksum({
    provider: 'test-tiles',
    bounds: otherBounds,
    zooms: [1],
    tiles: enumerateRegion(otherBounds, [1]).map((t) => ({ ...t, hash: 'abcdef0123456789' })),
    createdAtMs: 1700000002000,
    licenseNote: 'Test licence allows offline use.',
  });
  assert.equal(decideImport(existing, other, 'merge-missing').action, 'reject');
  assert.equal(decideImport(null, incomingChecked, 'keep-existing').action, 'accept');
  assert.ok(tileKey(incomingChecked.tiles[0]!).length > 0);
});


test('pack file round-trips and verifies every tile hash', () => {
  const bounds = { north: 1, south: -1, east: 1, west: -1 };
  const coords = enumerateRegion(bounds, [1]);
  const tiles = coords.map((c) => ({ ...c, base64: Buffer.from(`tile-${c.z}-${c.x}-${c.y}`).toString('base64') }));
  const manifest = withChecksum({
    provider: 'test-tiles',
    bounds,
    zooms: [1],
    tiles: tiles.map((x) => ({ z: x.z, x: x.x, y: x.y, hash: tileContentHash(x.base64) })),
    createdAtMs: 1700000000000,
    licenseNote: 'Test licence.',
  });
  const parsed = parsePackFile(buildPackFile('mypack', manifest, tiles));
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.equal(parsed.file?.pack, 'mypack');
  assert.equal(parsed.file?.tiles.length, tiles.length);

  const tampered = tiles.map((x, i) => (i === 0 ? { ...x, base64: Buffer.from('forged').toString('base64') } : x));
  const rejected = parsePackFile(buildPackFile('mypack', manifest, tampered));
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.some((e) => e.code === 'corrupt-hash'));

  const short = parsePackFile(buildPackFile('mypack', manifest, tiles.slice(1)));
  assert.equal(short.ok, false);
  assert.ok(short.errors.some((e) => e.code === 'missing-tile'));

  assert.deepEqual(zoomsFromTiles(coords), [1]);
  const derived = boundsFromTiles(coords);
  assert.ok(derived.north > 0 && derived.south < 0 && derived.east > 0 && derived.west < 0);
});

test('bounds/zooms derivation rejects empty tile lists', () => {
  assert.throws(() => boundsFromTiles([]), /empty/);
});
