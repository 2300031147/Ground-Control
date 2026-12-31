import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildParameterTree, searchParameterTree, flattenParameterTree, treePrefixes } from '../src/planning/paramTree.ts';
import {
  createCollection, addToCollection, removeFromCollection, moveInCollection, renameCollection,
  deleteCollection, exportCollections, importCollections, collectionsForFamily,
} from '../src/planning/paramFavourites.ts';

const rows = [
  { name: 'BATT_CAPACITY', value: 5000, metadata: { description: 'battery capacity mAh' } },
  { name: 'BATT_MONITOR', value: 4 },
  { name: 'BATT2_CAPACITY', value: 3000 },
  { name: 'SERVO1_FUNCTION', value: 33 },
  { name: 'SERVO1_MIN', value: 1000 },
  { name: 'SERVO10_FUNCTION', value: 0 },
];

test('tree groups by name segments and flattens losslessly preserving row objects', () => {
  const tree = buildParameterTree(rows);
  assert.equal(flattenParameterTree(tree).length, rows.length);
  assert.ok(tree.children.some((c) => c.label === 'BATT'));
  assert.ok(treePrefixes(tree).includes('SERVO1'));
  const found = flattenParameterTree(tree).find((r) => r.name === 'BATT_CAPACITY');
  assert.equal(found, rows[0]);
});

test('tree search matches name/description and prunes empty branches', () => {
  const tree = buildParameterTree(rows);
  const byDesc = searchParameterTree(tree, 'capacity mah');
  assert.deepEqual(byDesc.rows.map((r) => r.name), ['BATT_CAPACITY']);
  const byName = searchParameterTree(tree, 'servo1');
  assert.deepEqual(byName.rows.map((r) => r.name).sort(), ['SERVO10_FUNCTION', 'SERVO1_FUNCTION', 'SERVO1_MIN']);
  assert.equal(searchParameterTree(tree, 'zzz-no-match').rows.length, 0);
  assert.equal(searchParameterTree(tree, '').rows.length, rows.length);
});

test('favourites CRUD and ordering are immutable and validated', () => {
  let cols = [createCollection({ id: 'a', name: 'Flight', family: 'ardupilot', paramNames: ['BATT_CAPACITY'] })];
  cols = addToCollection(cols, 'a', 'SERVO1_MIN');
  cols = addToCollection(cols, 'a', 'SERVO1_MIN');
  assert.deepEqual(cols[0]!.paramNames, ['BATT_CAPACITY', 'SERVO1_MIN']);
  cols = moveInCollection(cols, 'a', 'SERVO1_MIN', 0);
  assert.deepEqual(cols[0]!.paramNames, ['SERVO1_MIN', 'BATT_CAPACITY']);
  cols = removeFromCollection(cols, 'a', 'BATT_CAPACITY');
  assert.deepEqual(cols[0]!.paramNames, ['SERVO1_MIN']);
  assert.throws(() => addToCollection(cols, 'a', 'bad name!'));
  cols = renameCollection(cols, 'a', '  Renamed  ');
  assert.equal(cols[0]?.name, 'Renamed');
  assert.equal(deleteCollection(cols, 'a').length, 0);
  assert.equal(createCollection({ id: 'x', name: 'X', family: 'px4', paramNames: ['OK_1', 'OK_1', 'bad name'] }).paramNames.length, 1);
});

test('export/import round-trips and quarantines other-family collections', () => {
  const cols = [
    createCollection({ id: 'a', name: 'AP', family: 'ardupilot', paramNames: ['MOT_PWM_TYPE'] }),
    createCollection({ id: 'b', name: 'PX', family: 'px4', paramNames: ['VT_TYPE'] }),
  ];
  assert.equal(collectionsForFamily(cols, 'px4').length, 1);
  const result = importCollections(exportCollections(cols), { expectedFamily: 'ardupilot' });
  assert.equal(result.imported.length, 1);
  assert.equal(result.quarantined.length, 1);
  assert.equal(result.quarantined[0]?.familyMismatch, true);
  assert.equal(result.rejected.length, 0);
  assert.equal(importCollections('not json', { expectedFamily: 'ardupilot' }).rejected.length, 1);
  const bad = importCollections(JSON.stringify({ collections: [{ id: 'z', name: 'Z', family: 'ardupilot', paramNames: ['bad name'] }] }), { expectedFamily: 'ardupilot' });
  assert.equal(bad.rejected.length, 1);
  assert.equal(bad.imported.length, 0);
});
