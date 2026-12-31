import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFlightReadiness,
  evaluateEstimatorHealth,
  evaluateRcHealth,
  evaluateFailsafeStatus,
  FRESH_STATUS_TEXT_MS,
  RC_RECEIVER_HEALTH_BIT,
} from '../src/planning/flightReadiness.ts';

const NOW = 1_700_000_000_000;
const PREARM = 268435456;
const CORE = 1 | 2 | 4 | 8 | 32;

const health = (over: Record<string, number> = {}) => ({
  freshness: 'current',
  validity: 'valid',
  value: { sensorsPresent: CORE, sensorsEnabled: CORE, sensorsHealth: CORE | PREARM, ...over },
});

test('fresh passing pre-arm evidence with no fresh warnings is ready', () => {
  const r = evaluateFlightReadiness({ armed: false, systemHealth: health(), recentStatusTexts: [], nowMs: NOW });
  assert.equal(r.state, 'ready');
  assert.equal(r.canArm, true);
});

test('historical prearm warning does not block when fresh evidence passes', () => {
  const old = [{ text: 'PreArm: Compass not calibrated', severity: 3, receivedAtMs: NOW - 10 * 60_000 }];
  const r = evaluateFlightReadiness({ armed: false, systemHealth: health(), recentStatusTexts: old, nowMs: NOW });
  assert.equal(r.state, 'ready');
  assert.equal(r.canArm, true);
  assert.deepEqual(r.freshBlockingTexts, []);
});

test('fresh prearm warning blocks even when the prearm bit is set', () => {
  const fresh = [{ text: 'PreArm: Barometer not calibrated', severity: 3, receivedAtMs: NOW - 2000 }];
  const r = evaluateFlightReadiness({ armed: false, systemHealth: health(), recentStatusTexts: fresh, nowMs: NOW });
  assert.equal(r.state, 'blocked');
  assert.equal(r.canArm, false);
  assert.deepEqual(r.freshBlockingTexts, ['PreArm: Barometer not calibrated']);
});

test('readiness is never inferred from message expiry without passing evidence', () => {
  const noBit = health({ sensorsHealth: CORE });
  const r = evaluateFlightReadiness({ armed: false, systemHealth: noBit, recentStatusTexts: [], nowMs: NOW });
  assert.equal(r.state, 'unknown');
  assert.equal(r.canArm, false);
});

test('missing or stale health evidence is unknown, not ready', () => {
  const missing = evaluateFlightReadiness({ armed: false, systemHealth: null, recentStatusTexts: [], nowMs: NOW });
  assert.equal(missing.state, 'unknown');
  assert.equal(missing.canArm, false);
  const stale = evaluateFlightReadiness({
    armed: false,
    systemHealth: { ...health(), freshness: 'stale' },
    recentStatusTexts: [],
    nowMs: NOW,
  });
  assert.equal(stale.state, 'unknown');
  assert.equal(stale.canArm, false);
});

test('unhealthy enabled core sensor blocks with a named reason', () => {
  const gpsFault = health({ sensorsHealth: CORE & ~32 });
  const r = evaluateFlightReadiness({ armed: false, systemHealth: gpsFault, recentStatusTexts: [], nowMs: NOW });
  assert.equal(r.state, 'blocked');
  assert.equal(r.canArm, false);
  assert.ok(r.reasons.some((x) => /GPS/.test(x)));
});

test('disabled or absent sensors do not count as faults', () => {
  const noGps = health({ sensorsPresent: CORE & ~32, sensorsEnabled: CORE & ~32, sensorsHealth: (CORE & ~32) | PREARM });
  const r = evaluateFlightReadiness({ armed: false, systemHealth: noGps, recentStatusTexts: [], nowMs: NOW });
  assert.equal(r.state, 'ready');
});

test('informational fresh texts do not block', () => {
  const info = [{ text: 'EKF3 IMU0 is using GPS', severity: 6, receivedAtMs: NOW - 1000 }];
  const r = evaluateFlightReadiness({ armed: false, systemHealth: health(), recentStatusTexts: info, nowMs: NOW });
  assert.equal(r.canArm, true);
});

test('freshness window boundary is inclusive', () => {
  const edge = [{ text: 'PreArm: Radio failsafe', severity: 4, receivedAtMs: NOW - FRESH_STATUS_TEXT_MS }];
  const r = evaluateFlightReadiness({ armed: false, systemHealth: health(), recentStatusTexts: edge, nowMs: NOW });
  assert.equal(r.state, 'blocked');
  const past = [{ text: 'PreArm: Radio failsafe', severity: 4, receivedAtMs: NOW - FRESH_STATUS_TEXT_MS - 1 }];
  const r2 = evaluateFlightReadiness({ armed: false, systemHealth: health(), recentStatusTexts: past, nowMs: NOW });
  assert.equal(r2.state, 'ready');
});

test('armed state never requires readiness evidence', () => {
  const r = evaluateFlightReadiness({ armed: true, systemHealth: null, recentStatusTexts: [], nowMs: NOW });
  assert.equal(r.state, 'armed');
  assert.equal(r.canArm, true);
});

test('estimator, RC, and failsafe checks integrate cleanly into readiness (task 057)', () => {
  const healthyEst = {
    freshness: 'current',
    validity: 'valid',
    value: { flags: 1 | 8 | 16, velRatio: 0.2, posHorizRatio: 0.3, posVertRatio: 0.1, magRatio: 0.2 },
  };
  assert.equal(evaluateEstimatorHealth(healthyEst).state, 'pass');
  const badEst = {
    freshness: 'current',
    validity: 'valid',
    value: { flags: 1 | 128, velRatio: 1.5 },
  };
  assert.equal(evaluateEstimatorHealth(badEst).state, 'fail');
  const blockedByEst = evaluateFlightReadiness({
    armed: false,
    systemHealth: health(),
    recentStatusTexts: [],
    nowMs: NOW,
    estimator: badEst,
  });
  assert.equal(blockedByEst.state, 'blocked');
  assert.equal(blockedByEst.canArm, false);
  assert.ok(blockedByEst.reasons.some((s) => /Estimator unhealthy/i.test(s)));

  const goodRc = { freshness: 'current', validity: 'valid', value: { chancount: 8, rssi: 90 } };
  assert.equal(evaluateRcHealth(goodRc, health()).state, 'pass');
  const rcFaultHealth = health({
    sensorsPresent: CORE | RC_RECEIVER_HEALTH_BIT,
    sensorsEnabled: CORE | RC_RECEIVER_HEALTH_BIT,
    sensorsHealth: CORE | PREARM,
  });
  assert.equal(evaluateRcHealth(goodRc, rcFaultHealth).state, 'fail');

  assert.equal(
    evaluateFailsafeStatus({
      recentStatusTexts: [],
      nowMs: NOW,
      parameters: { ARMING_CHECK: 1, FS_THR_ENABLE: 1, BATT_FS_LOW_ACT: 2 },
      firmwareFamily: 'ardupilot',
    }).state,
    'pass',
  );
  assert.equal(
    evaluateFailsafeStatus({
      recentStatusTexts: [],
      nowMs: NOW,
      parameters: { ARMING_CHECK: 0, FS_THR_ENABLE: 1 },
      firmwareFamily: 'ardupilot',
    }).state,
    'fail',
  );
  const blockedByFs = evaluateFlightReadiness({
    armed: false,
    systemHealth: health(),
    recentStatusTexts: [{ text: 'Battery failsafe active', severity: 6, receivedAtMs: NOW - 1000 }],
    nowMs: NOW,
    parameters: { ARMING_CHECK: 1 },
    firmwareFamily: 'ardupilot',
  });
  assert.equal(blockedByFs.state, 'blocked');
  assert.equal(blockedByFs.canArm, false);
});
