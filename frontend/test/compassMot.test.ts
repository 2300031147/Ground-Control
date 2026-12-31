import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectCompassMotCapability,
  checkCompassMotPrerequisites,
  evaluateCompassMotStatus,
  compassMotCancellationState,
} from '../src/planning/compassMot.ts';

test('capability: COMPASSMOT present is supported, complete set without is unsupported, partial is unknown', () => {
  assert.equal(detectCompassMotCapability({ COMPASSMOT_THROTTLE: 0.2 }).support, 'supported');
  // Bundled ArduCopter 4.7.3 metadata names: COMPASS_PMOT_EN / COMPASS_MOTCT.
  assert.equal(detectCompassMotCapability({ COMPASS_PMOT_EN: 0 }).support, 'supported');
  assert.equal(detectCompassMotCapability({ COMPASS_MOTCT: 2 }).support, 'supported');
  assert.equal(detectCompassMotCapability({ COMPASS_ENABLE: 1 }).support, 'unknown');
  assert.equal(detectCompassMotCapability({}, { parameterSetComplete: true }).support, 'unsupported');
  assert.equal(detectCompassMotCapability({}).support, 'unknown');
  assert.equal(detectCompassMotCapability({ MOT_PWM_TYPE: 4 }).support, 'unknown');
});

test('prerequisites block armed and unauthorized, never auto-activate', () => {
  const armed = checkCompassMotPrerequisites({ params: { COMPASSMOT_THROTTLE: 0.1 }, armed: true, motorsAuthorized: true, maxAllowedThrottle: 0.5 });
  assert.equal(armed.ready, false);
  assert.ok(armed.blockers.some((b) => b.code === 'armed'));
  const unauth = checkCompassMotPrerequisites({ params: {}, armed: false });
  assert.equal(unauth.ready, false);
  assert.ok(unauth.blockers.some((b) => b.code === 'motors-not-authorized'));
  assert.equal(unauth.autoActivate, false);
  const over = checkCompassMotPrerequisites({ params: { COMPASSMOT_THROTTLE: 0.9 }, armed: false, motorsAuthorized: true, maxAllowedThrottle: 0.5 });
  assert.ok(over.blockers.some((b) => b.code === 'throttle-limit-exceeded'));
  const ok = checkCompassMotPrerequisites({ params: { COMPASSMOT_THROTTLE: 0.2 }, armed: false, motorsAuthorized: true, propsRemovedConfirmed: true, maxAllowedThrottle: 0.5 });
  assert.equal(ok.ready, true);
});

test('status: completion requires fresh sample, minimum sample count, and stability/readback verification (Task 027)', () => {
  const now = 10000;
  const bareDone = evaluateCompassMotStatus({ receivedAtMs: 9900, throttle: 0, current: 0, completeReported: true, sampleCount: 1 }, now);
  assert.equal(bareDone.phase, 'unverified-complete');
  assert.equal(bareDone.completionEvidence, 'insufficient');
  assert.ok(bareDone.missingEvidence.length >= 2);
  const done = evaluateCompassMotStatus({ receivedAtMs: 9900, throttle: 0, current: 0, completeReported: true, sampleCount: 6, readbackVerified: true }, now);
  assert.equal(done.phase, 'complete-confirmed');
  assert.equal(done.completionEvidence, 'verified');
  const staleDone = evaluateCompassMotStatus({ receivedAtMs: 1000, completeReported: true, sampleCount: 6, stable: true }, now);
  assert.equal(staleDone.phase, 'stale');
  const noReport = evaluateCompassMotStatus({ receivedAtMs: 9900, throttle: 5 }, now);
  assert.equal(noReport.phase, 'running');
  assert.equal(evaluateCompassMotStatus(null, now).phase, 'unknown');
  const cancelled = evaluateCompassMotStatus({ receivedAtMs: 9900, cancelledReported: true }, now);
  assert.equal(cancelled.phase, 'cancelled');
  assert.equal(compassMotCancellationState({ receivedAtMs: 1, cancelledReported: true }).state, 'cancelled');
  assert.equal(compassMotCancellationState({ receivedAtMs: 1 }).state, 'not-reported');
});

test('interference level needs a caller threshold', () => {
  const s = { receivedAtMs: 9900, interference: 42 };
  assert.equal(evaluateCompassMotStatus(s, 10000).interferenceLevel, 'unknown');
  assert.equal(evaluateCompassMotStatus(s, 10000, { interferenceWarnAbove: 10 }).interferenceLevel, 'above-limit');
  assert.equal(evaluateCompassMotStatus(s, 10000, { interferenceWarnAbove: 100 }).interferenceLevel, 'within-limit');
});
