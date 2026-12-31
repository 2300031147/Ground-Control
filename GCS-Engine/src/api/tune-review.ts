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
const runSchema = z.object({
  runId: z.uuid(),
  session: z.int().positive(),
  actor: z.string().min(1).max(128),
  family: z.enum(['px4', 'ardupilot']).optional(),
  baseline: z.record(z.string(), z.number().finite()),
  policy: z.number(),
  progress: z.number().min(0).max(100).nullable(),
  last: z.number(),
  phase: z.string(),
  review: z.uuid().optional(),
  readback: z.record(z.string(), z.number().finite()).optional(),
});
type Gains = Record<string, number>;
type Run = z.infer<typeof runSchema>;
const runs = new WeakMap<GcsBackendApi, Map<VehicleKey, Run>>();
const STORAGE_PREFIX = 'tune_review:';

function storageKey(key: VehicleKey): string {
  return STORAGE_PREFIX + key;
}

function getCache(g: GcsBackendApi): Map<VehicleKey, Run> {
  const map = runs.get(g) ?? new Map<VehicleKey, Run>();
  runs.set(g, map);
  return map;
}

function getDb(g: GcsBackendApi) {
  try {
    const db = g.storage?.getConnection?.() as
      | { exec?: unknown; prepare?: (sql: string) => { get?: (...args: unknown[]) => unknown; run?: (...args: unknown[]) => unknown } }
      | undefined;
    // Skip minimal audit-only test stubs that lack real SQLite exec/prepare semantics.
    if (!db || typeof db.prepare !== 'function' || typeof db.exec !== 'function') return null;
    return db;
  } catch {
    return null;
  }
}

function loadRun(g: GcsBackendApi, key: VehicleKey): Run | undefined {
  const map = getCache(g);
  const cached = map.get(key);
  if (cached) return cached;
  const db = getDb(g);
  if (!db) return undefined;
  try {
    const stmt = db.prepare!('SELECT value_json FROM app_settings WHERE key = ?');
    if (typeof stmt.get === 'function') {
      const row = stmt.get(storageKey(key)) as { value_json?: string } | undefined;
      if (row?.value_json) {
        const parsed = runSchema.safeParse(JSON.parse(row.value_json));
        if (parsed.success) {
          map.set(key, parsed.data);
          return parsed.data;
        }
      }
    }
  } catch {
    // Ignore storage read errors if table/column is unavailable.
  }
  return undefined;
}

function persistRun(g: GcsBackendApi, key: VehicleKey, run: Run): void {
  getCache(g).set(key, run);
  const db = getDb(g);
  if (!db) return;
  try {
    const stmt = db.prepare!(
      'INSERT OR REPLACE INTO app_settings(key, value_json, updated_at_ms) VALUES(?, ?, ?)',
    );
    if (typeof stmt.run === 'function') {
      stmt.run(storageKey(key), JSON.stringify(run), Date.now());
    }
  } catch {
    // Ignore write errors only if app_settings is unavailable.
  }
}

function deleteRun(g: GcsBackendApi, key: VehicleKey): void {
  getCache(g).delete(key);
  const db = getDb(g);
  if (!db) return;
  try {
    const stmt = db.prepare!('DELETE FROM app_settings WHERE key = ?');
    if (typeof stmt.run === 'function') {
      stmt.run(storageKey(key));
    }
  } catch {
    // Ignore delete errors only if app_settings is unavailable.
  }
}

export function getPersistedTuneRun(g: GcsBackendApi, key: VehicleKey): Run | null {
  return loadRun(g, key) ?? null;
}

function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new GcsError('PRECONDITION_FAILED', msg);
}
export const gainNames = ['ROLL', 'PITCH', 'YAW'].flatMap((axis) => [
  'MC_' + axis + '_P',
  ...['P', 'I', 'D', 'K'].map((k) => 'MC_' + axis + 'RATE_' + k),
]);
export const arduGainNames = ['RLL', 'PIT', 'YAW'].flatMap((axis) => [
  `ATC_RAT_${axis}_P`,
  `ATC_RAT_${axis}_I`,
  `ATC_RAT_${axis}_D`,
  `ATC_ANG_${axis}_P`,
]);
function compareNamedGains(names: readonly string[], before: Gains, after: Gains) {
  return names.flatMap((name) => {
    const a = before[name],
      b = after[name];
    check(
      a !== undefined && b !== undefined && [a, b].every((n) => Number.isFinite(n) && n >= 0),
      'Missing or invalid ' + name,
    );
    return a === b ? [] : [{ name, before: a, after: b }];
  });
}
export function compareGains(before: Gains, after: Gains) {
  return compareNamedGains(gainNames, before, after);
}
export function compareArduPilotGains(before: Gains, after: Gains) {
  return compareNamedGains(arduGainNames, before, after);
}
export async function tuneReview(g: GcsBackendApi, key: VehicleKey, action: string, input: unknown) {
  const b =
    action === 'start' ? start.parse(input) : action === 'accept' ? accept.parse(input) : follow.parse(input);
  const v = g.vehicles.getVehicle(key);
  const prior = loadRun(g, key);
  if (v.identity.firmwareFamily === 'ardupilot' || prior?.family === 'ardupilot') {
    const arduCurrent = () => {
      const s = g.vehicles.getVehicle(key);
      check(
        s.identity.firmwareFamily === 'ardupilot' &&
          s.identity.trusted &&
          s.firstSeenAtMs === b.firstSeenAtMs &&
          s.connectionStatus === 'connected' &&
          s.heartbeatAgeMs < 2000 &&
          g.vehicles.getActiveVehicle()?.identity.vehicleKey === key,
        'Select the same live trusted ArduPilot session',
      );
      return s;
    };
    const flight = () => g.telemetry.getSnapshot(key).flight;
    const mode = () => String(flight().modeName ?? '').toUpperCase();
    if (action === 'start') {
      arduCurrent();
      check(
        !prior ||
          prior.session !== b.firstSeenAtMs ||
          ['accepted', 'rejected'].includes(prior.phase) ||
          Date.now() - prior.last > 300000,
        'Existing AutoTune review is still active',
      );
      const baseline: Gains = {};
      for (const name of arduGainNames) {
        const value = g.parameters.getParameter(key, name)?.value;
        check(
          value !== undefined && Number.isFinite(value) && value >= 0,
          `Sync ArduPilot attitude gains (${name}) before starting AutoTune`,
        );
        baseline[name] = value;
      }
      const result = await g.flightControl.startAutoTune(key, b.firstSeenAtMs, b.auth);
      const ardRun: Run = {
        runId: randomUUID(),
        session: b.firstSeenAtMs,
        actor: b.auth.actor,
        family: 'ardupilot',
        baseline,
        policy: -1,
        progress: null,
        last: Date.now(),
        phase: result.accepted ? 'requested' : 'rejected',
      };
      persistRun(g, key, ardRun);
      return { ...result, ...ardRun, completionConfirmed: false };
    }
    const run = prior;
    check(
      run &&
        'runId' in b &&
        b.runId === run.runId &&
        run.session === b.firstSeenAtMs &&
        run.actor === b.auth.actor,
      'Wrong pilot or run',
    );
    const landed = () => {
      const s = arduCurrent();
      const f = flight();
      check(
        s.armed === false && Date.now() - (f.landedReceivedAtMs ?? 0) < 3000,
        'Land and disarm before verifying ArduPilot gains',
      );
      return s;
    };
    if (action === 'poll') {
      check(
        ['requested', 'running', 'awaiting-disarm', 'complete', 'interrupted'].includes(run.phase),
        'No AutoTune run awaiting status check',
      );
      const s = arduCurrent();
      const inAutoTune = mode() === 'AUTOTUNE';
      if (s.armed === true) run.phase = inAutoTune ? 'running' : 'interrupted';
      else run.phase = inAutoTune ? 'awaiting-disarm' : 'complete';
      run.last = Date.now();
      persistRun(g, key, run);
      return {
        ...run,
        completionConfirmed: false,
        message:
          run.phase === 'complete'
            ? 'Pilot exited AUTOTUNE and disarmed. Verify gains to confirm the result.'
            : run.phase === 'awaiting-disarm'
              ? 'Switch out of AUTOTUNE mode and disarm before verifying gains.'
              : 'AutoTune is active on the vehicle.',
      };
    }
    check(
      ['verify', 'accept'].includes(action) &&
        ['requested', 'running', 'awaiting-disarm', 'complete', 'interrupted', 'review'].includes(run.phase),
      'No ArduPilot run awaiting verification',
    );
    landed();
    check(mode() !== 'AUTOTUNE', 'Exit AUTOTUNE mode before verifying gains');
    if (action === 'accept')
      check(
        'review' in b && b.review === run.review && run.phase === 'review' && Date.now() - run.last < 60000,
        'Review changed or expired',
      );
    const values: Gains = {};
    for (const name of arduGainNames) {
      landed();
      values[name] = (await g.parameters.refreshParameter(key, name)).value;
    }
    landed();
    const changes = compareArduPilotGains(run.baseline, values);
    if (action === 'accept') {
      check(
        run.readback && !compareArduPilotGains(run.readback, values).length,
        'Gains changed after review. Verify again.',
      );
      new StorageRepositories(g.storage).appendAudit({
        action: 'tuning:accept',
        vehicleKey: key,
        actor: run.actor,
        authorized: true,
        outcome: 'accepted',
        details: { runId: run.runId, session: run.session, family: 'ardupilot', changes, progress: null },
        createdAtMs: Date.now(),
      });
      run.phase = 'accepted';
    } else {
      check(changes.length, 'No changed gains detected after AutoTune');
      run.phase = 'review';
      run.review = randomUUID();
      run.readback = values;
    }
    run.last = Date.now();
    persistRun(g, key, run);
    return { ...run, changes, localOnly: true, completionConfirmed: action === 'accept' };
  }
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
  let run = loadRun(g, key);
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
      family: 'px4',
      policy: mode,
      baseline,
      last: Date.now(),
      progress: null,
      phase: 'starting',
    };
    persistRun(g, key, run);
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
    persistRun(g, key, r);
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
      persistRun(g, key, r);
      return { ...result, ...r };
    } catch (e) {
      if (
        action === 'start' &&
        e instanceof GcsError &&
        ['PRECONDITION_FAILED', 'UNAUTHORIZED', 'UNSUPPORTED'].includes(e.code)
      )
        deleteRun(g, key);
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
  persistRun(g, key, r);
  return { ...r, changes, localOnly: true };
}
