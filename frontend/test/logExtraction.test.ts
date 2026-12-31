import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMissionItems,
  extractParameters,
  extractExpectedMissionCount,
  extractExpectedParameterCount,
  latestParameters,
  validateCompleteness,
  buildExtractionExport,
  type RecordedMessage,
} from '../src/planning/logExtraction.ts';

function msgs(seqs: number[]): RecordedMessage[] {
  return seqs.map((seq, i) => ({
    name: 'MISSION_ITEM_INT',
    tMs: 1000 + i,
    fields: { seq, command: 16, frame: 3, x: 470000000, y: 80000000, z: 50, param1: 0, param2: 0, param3: 0, param4: 0, autocontinue: 1, current: seq === 0 ? 1 : 0 },
  }));
}

const params: RecordedMessage[] = [
  { name: 'PARAM_VALUE', tMs: 10, fields: { param_id: 'ARMING_CHECK', param_value: 1 } },
  { name: 'PARAM_VALUE', tMs: 20, fields: { param_id: 'ARMING_CHECK', param_value: 0 } },
  { name: 'PARAM_VALUE', tMs: 30, fields: { param_id: 'FS_THR_ENABLE', param_value: 1 } },
  { name: 'HEARTBEAT', tMs: 40, fields: { type: 2 } },
];

test('mission items decode deg*1e7 and sort by seq', () => {
  const items = extractMissionItems(msgs([2, 0, 1]));
  assert.deepEqual(items.map((i) => i.seq), [0, 1, 2]);
  assert.equal(items[0]!.latDeg, 47);
  assert.equal(items[0]!.lonDeg, 8);
  assert.equal(items[0]!.altM, 50);
  assert.equal(items[0]!.current, true);
});

test('parameter snapshots keep history; latest wins per id', () => {
  const snaps = extractParameters(params);
  assert.equal(snaps.length, 3);
  assert.equal(latestParameters(snaps).get('ARMING_CHECK')?.value, 0);
  assert.equal(latestParameters(snaps).size, 2);
});

test('completeness flags gaps, duplicates and empty inputs', () => {
  const gapped = validateCompleteness(extractMissionItems(msgs([0, 2])), 2);
  assert.equal(gapped.complete, false);
  assert.equal(gapped.partial, true);
  assert.deepEqual(gapped.seqGaps, [1]);

  const dup = validateCompleteness(extractMissionItems(msgs([0, 0, 1])), 1);
  assert.deepEqual(dup.duplicateSeqs, [0]);

  const ok = validateCompleteness(extractMissionItems(msgs([0, 1])), 2);
  assert.equal(ok.complete, true);

  const empty = validateCompleteness([], 0);
  assert.equal(empty.complete, false);
  assert.ok(empty.reasons.includes('no-mission-items'));
  assert.ok(empty.reasons.includes('no-parameters'));
});

test('export shape carries items, latest params and completeness', () => {
  const exp = buildExtractionExport([...msgs([0, 1]), ...params]);
  assert.equal(exp.missionItems.length, 2);
  assert.equal(exp.parameters.length, 2);
  assert.equal(exp.parameterSnapshots, 3);
  assert.equal(exp.completeness.complete, true);
  assert.equal(exp.completeness.expectedMissionCount, null);
  assert.equal(exp.completeness.expectedParameterCount, null);
});

test('expected mission and parameter counts must match before marking complete', () => {
  const incompleteMessages: RecordedMessage[] = [
    { name: 'MISSION_COUNT', tMs: 100, fields: { count: 4 } },
    ...msgs([0, 1]),
    { name: 'PARAM_VALUE', tMs: 10, fields: { param_id: 'A', param_value: 1, param_count: 3, param_index: 0 } },
    { name: 'PARAM_VALUE', tMs: 20, fields: { param_id: 'B', param_value: 2, param_count: 3, param_index: 1 } },
  ];
  assert.equal(extractExpectedMissionCount(incompleteMessages), 4);
  assert.equal(extractExpectedParameterCount(incompleteMessages), 3);
  const partial = buildExtractionExport(incompleteMessages);
  assert.equal(partial.completeness.complete, false);
  assert.equal(partial.completeness.partial, true);
  assert.deepEqual(partial.completeness.seqGaps, [2, 3]);
  assert.equal(partial.completeness.missingCount, 2);
  assert.ok(partial.completeness.reasons.includes('mission-count-mismatch:2/4'));
  assert.ok(partial.completeness.reasons.includes('parameter-count-mismatch:2/3'));

  const completeMessages: RecordedMessage[] = [
    { name: 'MISSION_COUNT', tMs: 100, fields: { count: 2 } },
    ...msgs([0, 1]),
    { name: 'PARAM_VALUE', tMs: 10, fields: { param_id: 'A', param_value: 1, param_count: 2, param_index: 0 } },
    { name: 'PARAM_VALUE', tMs: 20, fields: { param_id: 'B', param_value: 2, param_count: 2, param_index: 1 } },
  ];
  const ok = buildExtractionExport(completeMessages);
  assert.equal(ok.completeness.complete, true);
  assert.equal(ok.completeness.expectedMissionCount, 2);
  assert.equal(ok.completeness.expectedParameterCount, 2);
});
