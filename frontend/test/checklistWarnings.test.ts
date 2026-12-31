import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateWarningRules, validateWarningRules, acknowledgeRule, ackKey, isMandatoryRule,
  type WarningRule, type TelemetrySample,
} from '../src/planning/checklistWarnings.ts';

const rule = (over: Partial<WarningRule> = {}): WarningRule => ({
  id: 'batt-low', metric: 'batteryV', comparator: '<', threshold: 22,
  severity: 'warning', message: 'Battery low', ...over,
});
const s = (value: number, timestampMs: number): TelemetrySample => ({ metric: 'batteryV', value, timestampMs });

test('violating samples activate; clearing samples expire', () => {
  const active = evaluateWarningRules([rule()], [s(24, 0), s(21, 1000)]);
  assert.equal(active.length, 1);
  assert.equal(active[0]?.state, 'active');
  assert.equal(active[0]?.value, 21);
  assert.equal(active[0]?.sinceMs, 1000);

  const expired = evaluateWarningRules([rule()], [s(21, 0), s(24, 1000)]);
  assert.equal(expired[0]?.state, 'expired');

  const healthy = evaluateWarningRules([rule()], [s(24, 0), s(25, 1000)]);
  assert.equal(healthy.length, 0);
  assert.equal(evaluateWarningRules([rule()], []).length, 0);
});

test('duration gate holds the rule pending until the streak matures', () => {
  const r = rule({ durationMs: 5000 });
  const pending = evaluateWarningRules([r], [s(21, 0), s(21, 2000)]);
  assert.equal(pending[0]?.state, 'pending');
  const mature = evaluateWarningRules([r], [s(21, 0), s(21, 2000), s(20, 6000)]);
  assert.equal(mature[0]?.state, 'active');
  assert.equal(mature[0]?.sinceMs, 0);
  // a healthy sample breaks the streak and restarts the clock
  const restarted = evaluateWarningRules([r], [s(21, 0), s(24, 1000), s(21, 8000)]);
  assert.equal(restarted[0]?.state, 'pending');
  assert.equal(restarted[0]?.sinceMs, 8000);
});

test('acknowledgement silences warnings but never mandatory criticals', () => {
  const warn = rule();
  const inst = evaluateWarningRules([warn], [s(21, 1000)])[0]!;
  const acked = acknowledgeRule(new Set(), warn, inst.sinceMs);
  assert.ok(acked.has(ackKey(inst)));
  assert.equal(evaluateWarningRules([warn], [s(21, 1000)], acked)[0]?.state, 'acked');

  const crit = rule({ id: 'motor-fail', severity: 'critical', metric: 'motorTemp', threshold: 90, comparator: '>' });
  const critSamples = [{ metric: 'motorTemp', value: 120, timestampMs: 500 }];
  const critInst = evaluateWarningRules([crit], critSamples)[0]!;
  assert.equal(critInst.state, 'active');
  assert.equal(critInst.canAcknowledge, false);
  const refused = acknowledgeRule(new Set(), crit, critInst.sinceMs);
  assert.equal(refused.size, 0);
  // even a forged ack key cannot silence a mandatory rule
  assert.equal(evaluateWarningRules([crit], critSamples, new Set([ackKey(critInst)]))[0]?.state, 'active');
  assert.equal(isMandatoryRule(crit), true);
});

test('mandatory critical cannot be disabled; validation flags duplicates', () => {
  const crit = rule({ severity: 'critical' });
  assert.ok(validateWarningRules([{ ...crit, enabled: false }]).errors.some((e) => e.includes('cannot be disabled')));
  // disabled non-critical rules are skipped by evaluation
  assert.equal(evaluateWarningRules([rule({ enabled: false })], [s(1, 0)]).length, 0);
  // but a disabled mandatory critical still evaluates
  assert.equal(evaluateWarningRules([{ ...crit, enabled: false }], [s(1, 0)])[0]?.state, 'active');

  const v = validateWarningRules([rule(), rule(), rule({ id: '', threshold: NaN, durationMs: -1, message: '' })]);
  assert.ok(v.errors.some((e) => e.includes('Duplicate')));
  assert.ok(v.errors.some((e) => e.includes('threshold')));
  assert.ok(v.errors.some((e) => e.includes('durationMs')));
});

test('comparators and multi-metric evaluation', () => {
  const rules: WarningRule[] = [
    rule({ id: 'eq', metric: 'mode', comparator: '==', threshold: 3 }),
    rule({ id: 'ge', metric: 'speed', comparator: '>=', threshold: 10 }),
  ];
  const samples: TelemetrySample[] = [
    { metric: 'mode', value: 3, timestampMs: 0 },
    { metric: 'speed', value: 10, timestampMs: 0 },
    { metric: 'other', value: 999, timestampMs: 0 },
  ];
  const out = evaluateWarningRules(rules, samples);
  assert.deepEqual(out.map((i) => i.ruleId).sort(), ['eq', 'ge']);
});

test('non-finite samples are ignored', () => {
  assert.equal(evaluateWarningRules([rule()], [s(NaN, 0), s(Infinity, 1)]).length, 0);
});

import { evaluateMessageRules, type WarningMessageSample } from '../src/planning/checklistWarnings.ts';

const msgRule = (over: Partial<WarningRule> = {}): WarningRule => ({
  id: 'imu-fail', source: 'message', pattern: 'imu failure', metric: 'message',
  comparator: '==', threshold: 0, severity: 'critical', message: 'IMU failure reported', ...over,
});
const m = (text: string, timestampMs: number): WarningMessageSample => ({ text, timestampMs });

test('message rules match case-insensitively and expire after a non-matching message', () => {
  const active = evaluateMessageRules([msgRule()], [m('GPS locked', 0), m('IMU Failure detected', 1000)]);
  assert.equal(active[0]?.state, 'active');
  assert.equal(active[0]?.metric, 'message');
  assert.equal(active[0]?.value, null);
  assert.equal(active[0]?.sinceMs, 1000);

  const expired = evaluateMessageRules([msgRule()], [m('imu failure', 0), m('recovered', 500)]);
  assert.equal(expired[0]?.state, 'expired');

  assert.equal(evaluateMessageRules([msgRule()], []).length, 0);
  // telemetry evaluator ignores message rules entirely
  assert.equal(evaluateWarningRules([msgRule()], [{ metric: 'message', value: 1, timestampMs: 0 }]).length, 0);
});

test('message rule duration gate and mandatory criticals cannot be acked', () => {
  const r = msgRule({ durationMs: 5000, severity: 'warning' });
  const pending = evaluateMessageRules([r], [m('imu failure', 0), m('imu failure again', 2000)]);
  assert.equal(pending[0]?.state, 'pending');
  const mature = evaluateMessageRules([r], [m('imu failure', 0), m('IMU FAILURE', 6000)]);
  assert.equal(mature[0]?.state, 'active');
  assert.equal(mature[0]?.sinceMs, 0);

  const crit = msgRule();
  const inst = evaluateMessageRules([crit], [m('imu failure', 100)])[0]!;
  assert.equal(inst.canAcknowledge, false);
  const acked = acknowledgeRule(new Set(), crit, inst.sinceMs);
  assert.equal(evaluateMessageRules([crit], [m('imu failure', 100)], acked)[0]?.state, 'active');
});

test('validation requires patterns for message rules and forbids them for telemetry rules', () => {
  assert.ok(validateWarningRules([msgRule({ pattern: undefined })]).errors.length > 0);
  assert.ok(validateWarningRules([msgRule({ pattern: 'x'.repeat(201) })]).errors.length > 0);
  assert.ok(validateWarningRules([{ ...rule(), pattern: 'oops' }]).errors.length > 0);
  assert.equal(validateWarningRules([msgRule()]).errors.length, 0);
});
