import test from 'node:test';
import assert from 'node:assert/strict';
import { rebootEvidenceOf, restartNotice } from '../src/planning/firmwareUpdate.ts';

// Prompt 15: restart evidence is a typed outcome. Absent evidence is
// 'unknown' — never an assumed acknowledgement.
test('typed outcomes pass through unchanged', () => {
  for (const outcome of ['acknowledged', 'requested', 'failed', 'unsupported', 'unknown'] as const) {
    assert.equal(rebootEvidenceOf({ outcome }).outcome, outcome);
  }
  assert.equal(rebootEvidenceOf({ outcome: 'failed', bootError: 'timeout' }).bootError, 'timeout');
});

test('legacy boolean pairs map unambiguously', () => {
  assert.equal(rebootEvidenceOf({ bootAcknowledged: true, bootRequested: true }).outcome, 'acknowledged');
  assert.equal(rebootEvidenceOf({ bootRequested: true }).outcome, 'requested');
  assert.equal(rebootEvidenceOf({ bootRequested: false }).outcome, 'failed');
  assert.equal(rebootEvidenceOf({ bootRequested: false, bootAcknowledged: false }).outcome, 'failed');
});

test('absent or malformed evidence is unknown, never success', () => {
  assert.equal(rebootEvidenceOf(undefined).outcome, 'unknown');
  assert.equal(rebootEvidenceOf(null).outcome, 'unknown');
  assert.equal(rebootEvidenceOf({}).outcome, 'unknown');
  assert.equal(rebootEvidenceOf({ outcome: 'yes' }).outcome, 'unknown');
  assert.equal(rebootEvidenceOf({ bootAcknowledged: false }).outcome, 'unknown');
});

test('typed outcome wins over contradictory legacy booleans', () => {
  assert.equal(
    rebootEvidenceOf({ outcome: 'unknown', bootAcknowledged: true, bootRequested: true }).outcome,
    'unknown',
  );
});

test('restartNotice distinguishes every outcome', () => {
  assert.match(restartNotice({ outcome: 'acknowledged' }), /accepted/);
  assert.match(restartNotice({ outcome: 'requested' }), /did not acknowledge/);
  assert.match(restartNotice({ outcome: 'failed', bootError: 'no device' }), /could not be sent.*no device/);
  assert.match(restartNotice({ outcome: 'unsupported' }), /not supported.*manually/);
  assert.match(restartNotice(undefined), /^Keep USB connected/);
  assert.match(restartNotice({}), /^Keep USB connected/);
});

test('restartNotice keeps legacy boolean rendering for backend payloads', () => {
  assert.match(restartNotice({ bootAcknowledged: true }), /accepted/);
  assert.match(restartNotice({ bootRequested: true }), /did not acknowledge/);
  assert.match(restartNotice({ bootRequested: false }), /could not be sent/);
});
