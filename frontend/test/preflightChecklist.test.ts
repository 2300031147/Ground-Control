import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateManualCheck,
  evaluateChecklist,
  recordInvalidations,
  automatedChecks,
  computeConfigFingerprint,
  normalizeChecklistConfig,
  DEFAULT_CHECKLIST_CONFIG,
  BATTERY_MIN_REMAINING_PCT,
  BATTERY_MIN_CELL_V,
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
    battery: { voltageV: 16.8, remainingPct: 85 },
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
    battery: { voltageV: 16.5, remainingPct: 80 },
    evidenceAtMs: NOW,
    systemHealth: { freshness: 'current', validity: 'valid', value: { sensorsPresent: CORE, sensorsEnabled: CORE, sensorsHealth: CORE } },
    estimator: { freshness: 'current', validity: 'valid', value: { flags: 1 | 8 | 16 } },
    rcChannels: { freshness: 'current', validity: 'valid', value: { chancount: 8, rssi: 85 } },
    parameters: { ARMING_CHECK: 1, FS_THR_ENABLE: 1, FS_GCS_ENABLE: 1, FS_CRASH_CHECK: 1, BATT_FS_LOW_ACT: 1 },
    recentStatusTexts: [],
    nowMs: NOW,
    firmwareFamily: 'ardupilot',
    mavType: 2,
  });
  assert.deepEqual(
    out.map((c) => c.id),
    ['link', 'prearm', 'gps', 'battery', 'sensors', 'estimator', 'rc', 'failsafe'],
  );
  assert.ok(out.every((c) => c.state === 'pass'));
});

const failsafeOf = (args: {
  parameters: Record<string, number>;
  firmwareFamily: string;
  mavType?: number;
}) =>
  automatedChecks({
    ready: true,
    readiness: readiness('ready'),
    gps: { fixType: 3, satellitesVisible: 12 },
    battery: { voltageV: 16.5, remainingPct: 80 },
    evidenceAtMs: NOW,
    parameters: args.parameters,
    recentStatusTexts: [],
    nowMs: NOW,
    firmwareFamily: args.firmwareFamily,
    mavType: args.mavType,
  }).find((c) => c.id === 'failsafe')!;

test('PX4 failsafe check uses real PX4 parameters, not COM_ARM_CHK (task 057)', () => {
  const valid = {
    COM_RC_IN_MODE: 0,
    NAV_RCL_ACT: 2,
    NAV_DLL_ACT: 2,
    GF_ACTION: 2,
    COM_LOW_BAT_ACT: 0,
    COM_ARMABLE: 1,
  };
  const ok = failsafeOf({ parameters: valid, firmwareFamily: 'px4' });
  assert.equal(ok.state, 'pass');
  assert.match(ok.detail, /COM_LOW_BAT_ACT=0 is warning mode only/);
  assert.doesNotMatch(ok.detail, /COM_ARM_CHK/);

  const legacyOnly = failsafeOf({
    parameters: { COM_ARM_CHK: 1, NAV_RCL_ACT: 2, COM_LOW_BAT_ACT: 0 },
    firmwareFamily: 'px4',
  });
  assert.equal(legacyOnly.state, 'unknown');
  assert.match(legacyOnly.detail, /NAV_DLL_ACT/);

  const defaultDll = failsafeOf({
    parameters: { ...valid, NAV_DLL_ACT: 0 },
    firmwareFamily: 'px4',
  });
  assert.equal(defaultDll.state, 'pass');
  assert.match(defaultDll.detail, /NAV_DLL_ACT=0/);

  const rcDisabled = failsafeOf({
    parameters: { ...valid, COM_RC_IN_MODE: 4, NAV_RCL_ACT: 0 },
    firmwareFamily: 'px4',
  });
  assert.equal(rcDisabled.state, 'pass');
  const rcActive = failsafeOf({
    parameters: { ...valid, COM_RC_IN_MODE: 0, NAV_RCL_ACT: 0 },
    firmwareFamily: 'px4',
  });
  assert.equal(rcActive.state, 'fail');
});

test('ArduPilot failsafe check uses vehicle-family parameter sets (task 057)', () => {
  const plane = {
    ARMING_CHECK: 1,
    THR_FAILSAFE: 1,
    FS_GCS_ENABL: 1,
    FS_SHORT_ACTN: 0,
    FS_LONG_ACTN: 1,
    BATT_FS_LOW_ACT: 1,
  };
  assert.equal(failsafeOf({ parameters: plane, firmwareFamily: 'ardupilot', mavType: 1 }).state, 'pass');
  assert.equal(
    failsafeOf({ parameters: { ...plane, FS_SHORT_ACTN: 3 }, firmwareFamily: 'ardupilot', mavType: 1 }).state,
    'fail',
  );
  // Copter-only parameters must not satisfy a plane check.
  const copterOnly = { ARMING_CHECK: 1, FS_THR_ENABLE: 1, FS_GCS_ENABLE: 1, FS_CRASH_CHECK: 1, BATT_FS_LOW_ACT: 1 };
  assert.equal(failsafeOf({ parameters: copterOnly, firmwareFamily: 'ardupilot', mavType: 1 }).state, 'unknown');

  const rover = {
    ARMING_CHECK: 1,
    FS_THR_ENABLE: 1,
    FS_ACTION: 1,
    FS_GCS_ENABLE: 1,
    FS_CRASH_CHECK: 1,
    FS_EKF_ACTION: 1,
    BATT_FS_LOW_ACT: 1,
  };
  assert.equal(failsafeOf({ parameters: rover, firmwareFamily: 'ardupilot', mavType: 10 }).state, 'pass');
  assert.equal(
    failsafeOf({ parameters: { ...rover, FS_ACTION: 0 }, firmwareFamily: 'ardupilot', mavType: 10 }).state,
    'fail',
  );

  const sub = {
    ARMING_CHECK: 1,
    FS_GCS_ENABLE: 1,
    FS_LEAK_ENABLE: 1,
    FS_PRESS_ENABLE: 1,
    FS_TEMP_ENABLE: 1,
    FS_CRASH_CHECK: 1,
    FS_EKF_ACTION: 1,
    BATT_FS_LOW_ACT: 1,
  };
  assert.equal(failsafeOf({ parameters: sub, firmwareFamily: 'ardupilot', mavType: 12 }).state, 'pass');
  assert.equal(
    failsafeOf({ parameters: { ...sub, FS_LEAK_ENABLE: 0 }, firmwareFamily: 'ardupilot', mavType: 12 }).state,
    'fail',
  );

  // ArduPilot 4.7+ uses ARMING_SKIPCHK instead of legacy ARMING_CHECK.
  const copter47 = {
    ARMING_SKIPCHK: 0,
    FS_THR_ENABLE: 1,
    FS_GCS_ENABLE: 1,
    FS_CRASH_CHECK: 1,
    BATT_FS_LOW_ACT: 1,
  };
  assert.equal(failsafeOf({ parameters: copter47, firmwareFamily: 'ardupilot', mavType: 2 }).state, 'pass');
  const skipSome = failsafeOf({ parameters: { ...copter47, ARMING_SKIPCHK: 4 }, firmwareFamily: 'ardupilot', mavType: 2 });
  assert.equal(skipSome.state, 'pass');
  assert.match(skipSome.detail, /ARMING_SKIPCHK=4 skips specific arming checks/);
  const skipAll = failsafeOf({ parameters: { ...copter47, ARMING_SKIPCHK: 1 }, firmwareFamily: 'ardupilot', mavType: 2 });
  assert.equal(skipAll.state, 'fail');
  assert.match(skipAll.detail, /skips all arming checks/);
});

test('battery check rejects low remaining, low cell voltage, and configured thresholds (task 057)', () => {
  const batteryCheck = (args: {
    battery: Record<string, unknown> | null;
    parameters?: Record<string, number>;
    firmwareFamily?: string;
  }) =>
    automatedChecks({
      ready: true,
      readiness: readiness('ready'),
      gps: { fixType: 3, satellitesVisible: 12 },
      battery: args.battery,
      evidenceAtMs: NOW,
      parameters: args.parameters,
      firmwareFamily: args.firmwareFamily,
    }).find((c) => c.id === 'battery')!;

  assert.equal(batteryCheck({ battery: { voltageV: 16.8 } }).state, 'unknown');
  assert.equal(batteryCheck({ battery: { voltageV: 16.8, remainingPct: 80 } }).state, 'pass');
  assert.equal(batteryCheck({ battery: { voltageV: 16.8, cellVoltagesV: [16.8] } }).state, 'unknown');
  const packWithThreshold = batteryCheck({
    battery: { voltageV: 16.8, cellVoltagesV: [16.8] },
    parameters: { BATT_LOW_VOLT: 14.0 },
    firmwareFamily: 'ardupilot',
  });
  assert.equal(packWithThreshold.state, 'pass');
  assert.doesNotMatch(packWithThreshold.detail, /1 cells/);
  const faulted = batteryCheck({ battery: { voltageV: 16.8, remainingPct: 90, faultBitmask: 4 } });
  assert.equal(faulted.state, 'fail');
  assert.match(faulted.detail, /cell fail/);
  assert.equal(batteryCheck({ battery: { voltageV: 15.2, remainingPct: 12 } }).state, 'fail');
  assert.equal(batteryCheck({ battery: { voltageV: 15.2, remainingPct: BATTERY_MIN_REMAINING_PCT } }).state, 'pass');
  const lowCell = batteryCheck({ battery: { voltageV: 15.2, cellVoltagesV: [3.8, 3.2, 3.8, 3.8] } });
  assert.equal(lowCell.state, 'fail');
  assert.match(lowCell.detail, new RegExp(BATTERY_MIN_CELL_V.toFixed(1).replace('.', '\\.')));
  assert.equal(
    batteryCheck({ battery: { voltageV: 15.2, remainingPct: 22 }, parameters: { BAT_LOW_THR: 0.25 }, firmwareFamily: 'px4' }).state,
    'fail',
  );
  assert.equal(
    batteryCheck({
      battery: { voltageV: 14.5, remainingPct: 60 },
      parameters: { BATT_LOW_VOLT: 15.0 },
      firmwareFamily: 'ardupilot',
    }).state,
    'fail',
  );
});

test('checklist items are operator-configurable (task 057)', () => {
  assert.deepEqual(normalizeChecklistConfig(null), DEFAULT_CHECKLIST_CONFIG);
  assert.deepEqual(normalizeChecklistConfig({ manualItems: 'bad', automatedCheckIds: [42] }), DEFAULT_CHECKLIST_CONFIG);

  const custom = normalizeChecklistConfig({
    manualItems: [{ id: ' payload ', label: ' Payload secured ' }, { id: 'payload', label: 'duplicate' }, { id: '', label: 'x' }],
    automatedCheckIds: ['battery', 'failsafe', 'battery', 'nonexistent'],
  });
  assert.deepEqual(custom.manualItems, [{ id: 'payload', label: 'Payload secured' }]);
  assert.deepEqual(custom.automatedCheckIds, ['battery', 'failsafe']);

  const empty = normalizeChecklistConfig({ manualItems: [], automatedCheckIds: [] });
  assert.deepEqual(empty, { manualItems: [], automatedCheckIds: [] });

  const out = evaluateChecklist({
    identity,
    confirmations: {},
    heartbeatAgeMs: 500,
    armed: false,
    nowMs: NOW,
    automated: [
      { id: 'link', label: 'Link', state: 'pass', detail: '', evidenceAtMs: NOW },
      { id: 'battery', label: 'Battery', state: 'pass', detail: '', evidenceAtMs: NOW },
      { id: 'failsafe', label: 'Failsafe', state: 'fail', detail: '', evidenceAtMs: NOW },
    ],
    manualItems: custom.manualItems,
    automatedCheckIds: custom.automatedCheckIds,
  });
  assert.deepEqual(out.manual.map((m) => m.id), ['payload']);
  assert.deepEqual(out.automated.map((c) => c.id), ['battery', 'failsafe']);
});

test('evaluateChecklist records permanent invalidation into stored confirmations (task 111)', () => {
  const stale = record({ confirmedAtMs: NOW - MANUAL_CONFIRMATION_TTL_MS - 1 });
  const otherIdentity = { vehicleKey: 'usb-2:1:1', firstSeenAtMs: 1000 };
  const first = evaluateChecklist({
    identity: otherIdentity,
    confirmations: { airframe: stale },
    heartbeatAgeMs: 500,
    armed: false,
    nowMs: NOW,
    automated: [],
  });
  assert.equal(first.manual.find((m) => m.id === 'airframe')!.state.status, 'invalidated');
  const persisted = first.confirmations.airframe!;
  assert.equal(persisted.invalidatedReason, 'controller-changed');
  assert.equal(persisted.invalidatedAtMs, NOW);

  // Returning to the original session must not revive an invalidated confirmation.
  const back = evaluateChecklist({
    identity,
    confirmations: first.confirmations,
    heartbeatAgeMs: 500,
    armed: false,
    nowMs: NOW + 1000,
    automated: [],
  });
  const afterReturn = back.manual.find((m) => m.id === 'airframe')!.state;
  assert.equal(afterReturn.status, 'invalidated');
  if (afterReturn.status === 'invalidated') assert.equal(afterReturn.reason, 'controller-changed');
  assert.equal(back.confirmations, first.confirmations);

  // Unchanged records keep the same object reference so the UI does not loop.
  const valid = { airframe: record() };
  assert.equal(recordInvalidations(valid, identity, live()), valid);
});
