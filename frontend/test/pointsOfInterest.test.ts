import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPoi, validatePoi, addPoi, upsertPoi, removePoi, getPoi, updatePoi,
  dedupePois, sortPois, serializePois, deserializePois, type PointOfInterest,
} from '../src/planning/pointsOfInterest.ts';

const poi = (id: string, name = id): PointOfInterest => ({
  id, name, latDeg: 47.4, lonDeg: 8.5, category: 'landmark', notes: '', elevationRef: 'amsl', elevationM: 500,
});

test('CRUD is pure and duplicate ids are rejected', () => {
  const empty: PointOfInterest[] = [];
  const one = addPoi(empty, poi('a'));
  assert.equal(empty.length, 0);
  assert.equal(one.length, 1);
  assert.throws(() => addPoi(one, poi('a')), /already exists/);
  const replaced = upsertPoi(one, { ...poi('a'), name: 'renamed' });
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0]?.name, 'renamed');
  assert.equal(getPoi(one, 'a')?.name, 'a');
  assert.equal(getPoi(one, 'zzz'), undefined);
  assert.equal(removePoi(one, 'a').length, 0);
  assert.equal(one.length, 1);
});

test('update validates and preserves id', () => {
  const list = [poi('a'), poi('b')];
  const out = updatePoi(list, 'b', { name: 'B2', elevationM: null });
  assert.equal(out[1]?.name, 'B2');
  assert.equal(out[1]?.elevationM, null);
  assert.equal(out[0]?.name, 'b'.length ? 'a' : '');
  assert.throws(() => updatePoi(list, 'nope', { name: 'x' }), /No POI/);
  assert.throws(() => updatePoi(list, 'a', { latDeg: 999 }), /latitude/);
});

test('validation rejects malformed POIs with reasons', () => {
  assert.equal(validatePoi(poi('x')).poi?.id, 'x');
  assert.equal(validatePoi(null).poi, null);
  assert.equal(validatePoi({ ...poi('x'), id: '  ' }).poi, null);
  assert.ok(validatePoi({ ...poi('x'), lonDeg: 181 }).errors.some((e) => e.includes('longitude')));
  assert.ok(validatePoi({ ...poi('x'), elevationRef: 'guess' }).errors.some((e) => e.includes('elevationRef')));
  assert.ok(validatePoi({ ...poi('x'), elevationM: 'high' }).errors.some((e) => e.includes('elevationM')));
  assert.equal(validatePoi({ ...poi('x'), elevationM: undefined }).poi?.elevationM, null);
});

test('createPoi generates an id when none is given and trims', () => {
  const p = createPoi({ name: '  Tower ', latDeg: 1, lonDeg: 2, category: '', notes: 'n', elevationRef: 'terrain', elevationM: null });
  assert.ok(p.id.length > 0);
  assert.equal(p.name, 'Tower');
  assert.equal(p.category, 'general');
});

test('dedupe keeps first by id; sort is stable by key', () => {
  const dup = [poi('a', 'first'), poi('a', 'second'), poi('b')];
  const d = dedupePois(dup);
  assert.equal(d.length, 2);
  assert.equal(d[0]?.name, 'first');
  assert.deepEqual(sortPois([poi('2'), poi('1')], 'id').map((p) => p.id), ['1', '2']);
  assert.equal(dup.length, 3);
});

test('serialize/deserialize round-trips and reports bad entries', () => {
  const list = [poi('a'), poi('b')];
  const json = serializePois(list);
  const back = deserializePois(json);
  assert.deepEqual(back.pois, list);
  assert.deepEqual(back.errors, []);
  assert.equal(back.version, 1);

  const mixed = JSON.stringify({ version: 1, pois: [poi('a'), { id: 'bad' }, poi('a', 'dupe')] });
  const r = deserializePois(mixed);
  assert.equal(r.pois.length, 1);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0]?.index, 1);

  assert.equal(deserializePois('not json').errors[0]?.index, -1);
  assert.equal(deserializePois(JSON.stringify({ version: 99, pois: [] })).pois.length, 0);
  assert.equal(deserializePois(JSON.stringify([poi('bare')])).pois.length, 1);
});
