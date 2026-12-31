import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMigrationPreview, summarizeMigrationPreview } from '../src/planning/paramMigrationPreview.ts';

const report = {
  changed: [
    { name: 'WP_RADIUS', previousValue: 10, currentValue: 20, delta: 10, identitySensitive: false },
    { name: 'FRAME_CLASS', previousValue: 1, currentValue: 2, delta: 1, identitySensitive: true },
    { name: 'TRIM_ARSPD_CM', previousValue: 1500, currentValue: 15, delta: -1485, identitySensitive: false },
  ],
  missingInCurrent: [
    { name: 'OLD_PARAM', previousValue: 3 },
    { name: 'GONE_PARAM', previousValue: 1 },
    { name: 'BROKEN_RENAME', previousValue: 2 },
  ],
  addedInCurrent: [
    { name: 'NEW_PARAM', currentValue: 3 },
    { name: 'BRAND_NEW', currentValue: 9 },
  ],
  unchangedCount: 42,
};

test('preview actions: rename, removed, unit-changed, uncertain, unchanged', () => {
  const rows = buildMigrationPreview(report, {
    renames: { OLD_PARAM: 'NEW_PARAM', BROKEN_RENAME: 'STILL_MISSING' },
    unitChanges: { TRIM_ARSPD_CM: { fromUnit: 'cm/s', toUnit: 'm/s', conversionFactor: 0.01 } },
  });
  const byName = new Map(rows.map((r) => [r.name, r]));
  assert.equal(byName.get('OLD_PARAM')?.action, 'rename');
  assert.equal(byName.get('OLD_PARAM')?.targetName, 'NEW_PARAM');
  assert.equal(byName.get('OLD_PARAM')?.currentValue, 3);
  assert.equal(byName.get('GONE_PARAM')?.action, 'removed');
  assert.equal(byName.get('BROKEN_RENAME')?.action, 'uncertain');
  assert.equal(byName.get('TRIM_ARSPD_CM')?.action, 'unit-changed');
  assert.equal(byName.get('FRAME_CLASS')?.action, 'uncertain');
  assert.equal(byName.get('WP_RADIUS')?.action, 'uncertain');
  assert.equal(byName.get('WP_RADIUS')?.autoAppliable, false);
  assert.equal(byName.get('WP_RADIUS')?.requiresApproval, true);
  assert.equal(byName.get('BRAND_NEW')?.action, 'unchanged');
  // Rename target consumed: NEW_PARAM must not also appear as added row.
  assert.equal(rows.filter((r) => r.name === 'NEW_PARAM').length, 0);
  for (const row of rows)
    if (row.action !== 'unchanged') { assert.equal(row.requiresApproval, true); assert.equal(row.autoAppliable, false); }
  const summary = summarizeMigrationPreview(rows);
  assert.equal(summary.total, rows.length);
  assert.equal(summary.uncertain, 3);
  assert.equal(summary.rename, 1);
});

test('without rules, missing params are removed and nothing is renamed', () => {
  const rows = buildMigrationPreview(report);
  assert.equal(rows.find((r) => r.name === 'OLD_PARAM')?.action, 'removed');
  assert.ok(rows.every((r) => r.action !== 'rename' && r.action !== 'unit-changed'));
});

test('unchanged names supplied by caller become unchanged rows once', () => {
  const rows = buildMigrationPreview(report, {}, { unchangedNames: ['SOME_PARAM', 'WP_RADIUS'] });
  assert.equal(rows.filter((r) => r.name === 'SOME_PARAM').length, 1);
  assert.equal(rows.filter((r) => r.name === 'WP_RADIUS').length, 1);
});
