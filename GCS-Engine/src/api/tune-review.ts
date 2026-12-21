import { StorageRepositories } from '../storage/index.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError, type VehicleKey } from '../models/index.js';

const auth = z.strictObject({ actor: z.string().trim().min(1).max(128), authorized: z.literal(true) });
const common = { auth, firstSeenAtMs: z.int().positive(), pilotConfirmed: z.literal(true) };
const start = z.strictObject(common);
const follow = z.strictObject({ ...common, runId: z.uuid() });
const accept = follow.extend({ review: z.uuid(), confirmGains: z.literal(true) });
type Gains = Record<string, number>;
type Run = {
  runId: string;
  session: number;
  actor: string;
  baseline: Gains;
  policy: number;
  progress: number | null;
  last: number;
  phase: string;
  review?: string;
  readback?: Gains;
};
const runs = new WeakMap<GcsBackendApi, Map<VehicleKey, Run>>();
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new GcsError('PRECONDITION_FAILED', msg);
}
export const gainNames = ['ROLL', 'PITCH', 'YAW'].flatMap((axis) => [
  'MC_' + axis + '_P',
  ...['P', 'I', 'D', 'K'].map((k) => 'MC_' + axis + 'RATE_' + k),
]);
export function compareGains(before: Gains, after: Gains) {
  return gainNames.flatMap((name) => {
    const a = before[name],
      b = after[name];
    check(
      a !== undefined && b !== undefined && [a, b].every((n) => Number.isFinite(n) && n >= 0),
      'Missing or invalid ' + name,
    );
    return a === b ? [] : [{ name, before: a, after: b }];
  });
}
export async function tuneReview(g: GcsBackendApi, key: VehicleKey, action: string, input: unknown) {
  const b =
    action === 'start' ? start.parse(input) : action === 'accept' ? accept.parse(input) : follow.parse(input);
  const v = g.vehicles.getVehicle(key);
  if (action === 'start' && v.identity.firmwareFamily === 'ardupilot')
    return g.flightControl.startAutoTune(key, b.firstSeenAtMs, b.auth);
  const map = runs.get(g) ?? new Map<VehicleKey, Run>();
  runs.set(g, map);
  const current = () => {
    const s = g.vehicles.getVehicle(key);
    check(
      s.identity.firmwareFamily === 'px4' &&
        s.identity.trusted &&
        s.firstSeenAtMs === b.firstSeenAtMs &&
        s.connectionStatus === 'connected' &&
        s.heartbeatAgeMs < 2000 &&
        g.vehicles.getActiveVehicle()?.identity.vehicleKey === key,
      'Select the same live trusted PX4 session',
    );
    return s;
  };
  current();
  const policy = () => g.parameters.getParameter(key, 'MC_AT_APPLY')?.value;
  let run = map.get(key);
  if (action === 'start') {
    check(
      !run ||
        run.session !== b.firstSeenAtMs ||
        ['accepted', 'rejected', 'test-only'].includes(run.phase) ||
        Date.now() - run.last > 300000,
      'Existing AutoTune review is still active',
    );
    const mode = policy();
    check(mode === 0 || mode === 1, 'Sync and review MC_AT_APPLY');
    const baseline = Object.fromEntries(
      gainNames.map((n) => [n, g.parameters.getParameter(key, n)?.value ?? NaN]),
    );
    compareGains(baseline, baseline);
    run = {
      runId: randomUUID(),
      actor: b.auth.actor,
      session: b.firstSeenAtMs,
      policy: mode,
      baseline,
      last: Date.now(),
      progress: null,
      phase: 'starting',
    };
    map.set(key, run);
  } else {
    check(
      run &&
        'runId' in b &&
        b.runId === run.runId &&
        run.session === b.firstSeenAtMs &&
        run.actor === b.auth.actor &&
        policy() === run.policy,
      'Wrong pilot, application policy or run',
    );
  }
  const r = run;
  if (action === 'start' || action === 'poll') {
    if (action === 'poll') {
      const elapsed = Date.now() - r.last;
      check(
        r.phase === 'running' && elapsed >= 800 && elapsed <= 3500,
        'Progress request expired, too early or stopped',
      );
    }
    r.phase = 'interrupted';
    // PX4 polls with the start command. Never retry on timeout or poll in the background.
    try {
      const result = await g.flightControl.startAutoTune(key, r.session, b.auth);
      current();
      const pct = 'progress' in result ? result.progress : null;
      check(
        pct === null || (typeof pct === 'number' && pct >= 0 && pct <= 100 && pct >= (r.progress ?? 0)),
        'Unexpected progress regression',
      );
      r.progress = pct;
      r.last = Date.now();
      r.phase = !result.accepted
        ? 'rejected'
        : pct === 100
          ? 'complete'
          : pct === null
            ? 'unknown'
            : pct === 95 && r.policy === 1
              ? 'awaiting-disarm'
              : 'running';
      return { ...result, ...r };
    } catch (e) {
      if (
        action === 'start' &&
        e instanceof GcsError &&
        ['PRECONDITION_FAILED', 'UNAUTHORIZED', 'UNSUPPORTED'].includes(e.code)
      )
        map.delete(key);
      throw e;
    }
  }
  check(
    ['verify', 'accept'].includes(action) &&
      ['running', 'awaiting-disarm', 'complete', 'review', 'interrupted', 'unknown'].includes(r.phase),
    'No run awaiting verification',
  );
  const landed = () => {
    const s = current(),
      f = g.telemetry.getSnapshot(key).flight;
    check(
      s.armed === false &&
        f.landedState === 1 &&
        Date.now() - (f.landedReceivedAtMs ?? 0) < 3000 &&
        policy() === r.policy,
      'Land and disarm without changing application policy',
    );
  };
  landed();
  if (action === 'accept')
    check(
      'review' in b && b.review === r.review && r.phase === 'review' && Date.now() - r.last < 60000,
      'Review changed or expired',
    );
  const values: Gains = {};
  for (const name of [...gainNames, 'MC_AT_APPLY']) {
    landed();
    values[name] = (await g.parameters.refreshParameter(key, name)).value;
  }
  landed();
  const changes = compareGains(r.baseline, values);
  if (action === 'accept') {
    check(r.readback && !compareGains(r.readback, values).length, 'Gains changed after review. Verify again.');
    new StorageRepositories(g.storage).appendAudit({
      action: 'tuning:accept',
      vehicleKey: key,
      actor: r.actor,
      authorized: true,
      outcome: 'accepted',
      details: { runId: r.runId, session: r.session, policy: r.policy, changes, progress: r.progress },
      createdAtMs: Date.now(),
    });
    r.phase = 'accepted';
  } else if (r.policy === 0) {
    check(!changes.length, 'Test-only gains changed unexpectedly');
    r.phase = 'test-only';
  } else {
    check(
      changes.length && r.progress !== null && r.progress >= 95,
      'No changed gains or insufficient terminal progress',
    );
    r.phase = 'review';
    r.review = randomUUID();
    r.readback = values;
  }
  r.last = Date.now();
  return { ...r, changes, localOnly: true };
}
