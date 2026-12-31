import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateManualCheck,
  evaluateChecklist,
  automatedChecks,
  computeConfigFingerprint,
  MANUAL_CONFIRMATION_TTL_MS,
  type ManualConfirmation,
} from '../src/planning/preflightChecklist.ts';
import type { FlightReadiness } from '../src/planning/flightReadiness.ts';

const NOW = 1_700_000_000_000;
const identity = { vehicleKey: 'usb-1:1:1', firstSeenAtMs: 1000 };
const record = (over: Partial<ManualConfirmation> = {}): ManualConfirmation => ({
  itemId: 'airframe',
  confirmedAtMs: NOW - 60_000,
  identity,
  wasArmed: false,
  evidenceAtMs: NOW - 60_000,
  ...over,
});
const live = (over: { heartbeatAgeMs?: number; armed?: boolean; nowMs?: number; configFingerprint?: string | null } = {}) => ({
  heartbeatAgeMs: 500,
  armed: false,
  nowMs: NOW,
  ...over,
});

test('valid confirmation for the same controller session is confirmed', () => {
  assert.deepEqual(evaluateManualCheck(record(), identity, live()), {
    status: 'confirmed',
    confirmedAtMs: NOW - 60_000,
  });
});

test('missing record is unconfirmed', () => {
  assert.deepEqual(evaluateManualCheck(undefined, identity, live()), { status: 'unconfirmed' });
});

test('controller or session change invalidates', () => {
  const other = evaluateManualCheck(record(), { vehicleKey: 'usb-2:1:1', firstSeenAtMs: 1000 }, live());
  assert.equal(other.status, 'invalidated');
  if (other.status === 'invalidated') assert.equal(other.reason, 'controller-changed');
  const reconnected = evaluateManualCheck(record(), { ...identity, firstSeenAtMs: 2000 }, live());
  assert.equal(reconnected.status, 'invalidated');
  if (reconnected.status === 'invalidated') assert.equal(reconnected.reason, 'controller-changed');
});

test('armed-state change invalidates', () => {
  const r = evaluateManualCheck(record(), identity, live({ armed: true }));
  assert.equal(r.status, 'invalidated');
  if (r.status === 'invalidated') assert.equal(r.reason, 'armed-state-changed');
});

test('stale telemetry invalidates', () => {
  for (const heartbeatAgeMs of [3000, 9000]) {
    const r = evaluateManualCheck(record(), identity, live({ heartbeatAgeMs }));
    assert.equal(r.status, 'invalidated');
    if (r.status === 'invalidated') assert.equal(r.reason, 'stale-telemetry');
  }
  const noHeartbeat = evaluateManualCheck(record(), identity, live({ heartbeatAgeMs: undefined }));
  assert.equal(noHeartbeat.status, 'invalidated');
});

test('confirmations expire after the TTL', () => {
  const expired = evaluateManualCheck(record(), identity, live({ nowMs: NOW - 60_000 + MANUAL_CONFIRMATION_TTL_MS }));
  assert.equal(expired.status, 'confirmed');
  const past = evaluateManualCheck(record(), identity, live({ nowMs: NOW - 60_000 + MANUAL_CONFIRMATION_TTL_MS + 1 }));
  assert.equal(past.status, 'invalidated');
  if (past.status === 'invalidated') assert.equal(past.reason, 'expired');
});

test('invalidation precedence: controller change wins over staleness', () => {
  const r = evaluateManualCheck(record(), { vehicleKey: 'other', firstSeenAtMs: 9 }, live({ heartbeatAgeMs: 99999 }));
  assert.equal(r.status, 'invalidated');
  if (r.status === 'invalidated') assert.equal(r.reason, 'controller-changed');
});

const readiness = (state: FlightReadiness['state']): FlightReadiness => ({
  state,
  canArm: state === 'ready' || state === 'armed',
  reasons: state === 'blocked' ? ['Fresh controller warnings contradict the pre-arm pass.'] : [],
  freshBlockingTexts: [],
});

test('automated checks derive pass/fail/unknown from fresh evidence only', () => {
  const pass = automatedChecks({
    ready: true,
    readiness: readiness('ready'),
    gps: { fixType: 3, satellitesVisible: 14 },
    battery: { voltageV: 16.8 },
    evidenceAtMs: NOW,
  });
  assert.deepEqual(
    pass.map((c) => c.state),
    ['pass', 'pass', 'pass', 'pass'],
  );
  const fail = automatedChecks({
    ready: false,
    readiness: readiness('blocked'),
    gps: { fixType: 2, satellitesVisible: 5 },
    battery: { voltageV: 0 },
    evidenceAtMs: NOW,
  });
  assert.deepEqual(
    fail.map((c) => c.state),
    ['fail', 'fail', 'fail', 'fail'],
  );
  const unknown = automatedChecks({
    ready: false,
    readiness: readiness('unknown'),
    gps: null,
    battery: null,
    evidenceAtMs: null,
  });
  assert.deepEqual(
    unknown.map((c) => c.state),
    ['fail', 'unknown', 'unknown', 'unknown'],
  );
});

test('evaluateChecklist combines manual states with automated checks', () => {
  const out = evaluateChecklist({
    identity,
    confirmations: { airframe: record(), battery: record({ itemId: 'battery', confirmedAtMs: NOW - MANUAL_CONFIRMATION_TTL_MS - 1 }) },
    heartbeatAgeMs: 500,
    armed: false,
    nowMs: NOW,
    automated: [],
  });
  assert.equal(out.manual.find((m) => m.id === 'airframe')!.state.status, 'confirmed');
  assert.equal(out.manual.find((m) => m.id === 'battery')!.state.status, 'invalidated');
  assert.equal(out.manual.find((m) => m.id === 'radio')!.state.status, 'unconfirmed');
  assert.equal(out.manual.length, 4);
});

test('config/parameter fingerprint changes invalidate manual confirmations (task 111)', () => {
  const fpA = computeConfigFingerprint({ ARMING_CHECK: 1, FS_THR_ENABLE: 1 });
  const fpB = computeConfigFingerprint({ ARMING_CHECK: 0, FS_THR_ENABLE: 1 });
  assert.ok(fpA && fpB && fpA !== fpB);
  assert.equal(computeConfigFingerprint({ FS_THR_ENABLE: 1, ARMING_CHECK: 1 }), fpA);
  assert.equal(computeConfigFingerprint({}), null);

  const rec = record({ configFingerprint: fpA });
  assert.equal(evaluateManualCheck(rec, identity, live({ configFingerprint: fpA })).status, 'confirmed');
  const invalidated = evaluateManualCheck(rec, identity, live({ configFingerprint: fpB }));
  assert.equal(invalidated.status, 'invalidated');
  if (invalidated.status === 'invalidated') assert.equal(invalidated.reason, 'config-changed');
});

test('extended automatedChecks includes sensors, estimator, RC, and failsafe (task 057)', () => {
  const CORE = 1 | 2 | 4 | 8 | 32;
  const out = automatedChecks({
    ready: true,
    readiness: readiness('ready'),
    gps: { fixType: 3, satellitesVisible: 12 },
    battery: { voltageV: 16.5 },
    evidenceAtMs: NOW,
    systemHealth: { freshness: 'current', validity: 'valid', value: { sensorsPresent: CORE, sensorsEnabled: CORE, sensorsHealth: CORE } },
    estimator: { freshness: 'current', validity: 'valid', value: { flags: 1 | 8 | 16 } },
    rcChannels: { freshness: 'current', validity: 'valid', value: { chancount: 8, rssi: 85 } },
    parameters: { ARMING_CHECK: 1, FS_THR_ENABLE: 1 },
    recentStatusTexts: [],
    nowMs: NOW,
    firmwareFamily: 'ardupilot',
  });
  assert.deepEqual(
    out.map((c) => c.id),
    ['link', 'prearm', 'gps', 'battery', 'sensors', 'estimator', 'rc', 'failsafe'],
  );
  assert.ok(out.every((c) => c.state === 'pass'));
});
