// Follow-me gating: evaluate operator position fixes. This module only ever
// answers "may the operator start follow-me?" — it never starts anything.

export interface OperatorFix {
  latDeg: number;
  lonDeg: number;
  /** horizontal accuracy radius in metres; null/undefined = unknown */
  accuracyM?: number | null;
  /** operator altitude in metres (ellipsoid/MSL as reported by geolocation); null/undefined = unknown */
  altitudeM?: number | null;
  timestampMs: number | null;
  source: string;
}

export interface FollowMeLimits {
  maxAgeMs: number;
  maxAccuracyM: number;
}

export type FollowMeState = 'ready' | 'no-fix' | 'stale' | 'inaccurate' | 'invalid';

export interface FollowMeEvaluation {
  state: FollowMeState;
  canStart: boolean;
  reasons: string[];
  ageMs: number | null;
  fix: OperatorFix | null;
}

export const DEFAULT_FOLLOW_ME_LIMITS: FollowMeLimits = { maxAgeMs: 5_000, maxAccuracyM: 25 };

export function fixAgeMs(fix: OperatorFix, nowMs: number): number | null {
  if (fix.timestampMs == null || !Number.isFinite(fix.timestampMs) || !Number.isFinite(nowMs)) return null;
  return nowMs - fix.timestampMs;
}

export function isFixFresh(fix: OperatorFix, nowMs: number, maxAgeMs: number): boolean {
  const age = fixAgeMs(fix, nowMs);
  return age !== null && age >= 0 && age <= maxAgeMs;
}

function fixProblems(fix: OperatorFix, nowMs: number, limits: FollowMeLimits): { state: FollowMeState; reason: string }[] {
  const problems: { state: FollowMeState; reason: string }[] = [];
  if (!Number.isFinite(fix.latDeg) || Math.abs(fix.latDeg) > 85 || !Number.isFinite(fix.lonDeg) || Math.abs(fix.lonDeg) > 180)
    problems.push({ state: 'invalid', reason: `Fix from '${fix.source}' has an invalid position.` });
  const age = fixAgeMs(fix, nowMs);
  if (age === null) problems.push({ state: 'stale', reason: `Fix from '${fix.source}' has no usable timestamp.` });
  else if (age < 0) problems.push({ state: 'invalid', reason: `Fix from '${fix.source}' is timestamped in the future.` });
  else if (age > limits.maxAgeMs)
    problems.push({ state: 'stale', reason: `Fix from '${fix.source}' is ${Math.round(age)} ms old, over the ${limits.maxAgeMs} ms limit.` });
  if (fix.accuracyM == null || !Number.isFinite(fix.accuracyM))
    problems.push({ state: 'inaccurate', reason: `Fix from '${fix.source}' has unknown accuracy.` });
  else if (fix.accuracyM > limits.maxAccuracyM)
    problems.push({ state: 'inaccurate', reason: `Fix from '${fix.source}' accuracy ${fix.accuracyM} m exceeds the ${limits.maxAccuracyM} m limit.` });
  return problems;
}

const STATE_PRIORITY: FollowMeState[] = ['invalid', 'stale', 'inaccurate'];

/** Evaluate one fix. `enabled` false always blocks (follow-me off). */
export function evaluateFollowMe(args: {
  fix: OperatorFix | null | undefined;
  nowMs: number;
  limits?: FollowMeLimits;
  enabled?: boolean;
}): FollowMeEvaluation {
  const limits = args.limits ?? DEFAULT_FOLLOW_ME_LIMITS;
  if (!Number.isFinite(args.nowMs)) throw new Error('nowMs must be finite.');
  if (!(limits.maxAgeMs > 0) || !(limits.maxAccuracyM > 0)) throw new Error('Follow-me limits must be positive.');
  if (args.enabled === false)
    return { state: 'no-fix', canStart: false, reasons: ['Follow-me is disabled.'], ageMs: null, fix: args.fix ?? null };
  if (!args.fix)
    return { state: 'no-fix', canStart: false, reasons: ['No operator position fix has been received.'], ageMs: null, fix: null };
  const ageMs = fixAgeMs(args.fix, args.nowMs);
  const problems = fixProblems(args.fix, args.nowMs, limits);
  if (problems.length) {
    const state = STATE_PRIORITY.find((s) => problems.some((p) => p.state === s)) ?? 'stale';
    return { state, canStart: false, reasons: problems.map((p) => p.reason), ageMs, fix: args.fix };
  }
  return { state: 'ready', canStart: true, reasons: [], ageMs, fix: args.fix };
}

export interface FollowSourceSelection {
  fix: OperatorFix | null;
  evaluation: FollowMeEvaluation;
  rejected: { fix: OperatorFix; reasons: string[] }[];
}

/**
 * Pick the best usable fix: among fresh+accurate fixes the freshest wins
 * (ties broken by accuracy, then source name for determinism). When none is
 * usable, the evaluation describes the freshest rejected fix so the operator
 * sees why. Selection never implies follow-me has started.
 */
export function selectFollowSource(
  fixes: readonly OperatorFix[],
  nowMs: number,
  limits: FollowMeLimits = DEFAULT_FOLLOW_ME_LIMITS,
): FollowSourceSelection {
  const evaluated = fixes.map((fix) => ({ fix, evaluation: evaluateFollowMe({ fix, nowMs, limits }) }));
  const usable = evaluated
    .filter((e) => e.evaluation.canStart)
    .sort((a, b) => {
      const ageDiff = (a.evaluation.ageMs ?? Infinity) - (b.evaluation.ageMs ?? Infinity);
      if (ageDiff !== 0) return ageDiff;
      const accDiff = (a.fix.accuracyM ?? Infinity) - (b.fix.accuracyM ?? Infinity);
      if (accDiff !== 0) return accDiff;
      return a.fix.source.localeCompare(b.fix.source);
    });
  if (usable.length)
    return {
      fix: usable[0]!.fix,
      evaluation: usable[0]!.evaluation,
      rejected: evaluated.filter((e) => !e.evaluation.canStart).map((e) => ({ fix: e.fix, reasons: e.evaluation.reasons })),
    };
  const bestRejected = [...evaluated].sort(
    (a, b) => (a.evaluation.ageMs ?? Infinity) - (b.evaluation.ageMs ?? Infinity),
  )[0];
  return {
    fix: null,
    evaluation: bestRejected?.evaluation ?? { state: 'no-fix', canStart: false, reasons: ['No operator position fixes available.'], ageMs: null, fix: null },
    rejected: evaluated.map((e) => ({ fix: e.fix, reasons: e.evaluation.reasons })),
  };
}

export interface GeolocationLike {
  watchPosition(
    success: (pos: GeolocationPosition) => void,
    error: (err: { message?: string; code?: number }) => void,
    options?: PositionOptions,
  ): number;
  clearWatch(id: number): void;
}

export interface OperatorWatchHandle {
  isActive(): boolean;
  stop(): void;
}

/**
 * Manage a continuous `watchPosition` lifecycle for Follow Me operator fixes.
 * Callers explicitly start it and stop/clean up on stop, unmount, aircraft
 * switch, or geolocation error.
 */
export function startOperatorPositionWatch(
  geo: GeolocationLike | null | undefined,
  callbacks: {
    onFix: (fix: OperatorFix) => void;
    onError: (message: string) => void;
  },
  options: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 10_000 },
): OperatorWatchHandle {
  if (!geo || typeof geo.watchPosition !== 'function' || typeof geo.clearWatch !== 'function') {
    callbacks.onError('Browser geolocation watchPosition is unavailable.');
    return { isActive: () => false, stop: () => undefined };
  }
  let active = true;
  let watchId: number | null = null;
  const stop = () => {
    if (!active && watchId === null) return;
    active = false;
    if (watchId !== null) {
      try {
        geo.clearWatch(watchId);
      } finally {
        watchId = null;
      }
    }
  };
  try {
    watchId = geo.watchPosition(
      (position) => {
        if (!active) return;
        callbacks.onFix({
          latDeg: position.coords.latitude,
          lonDeg: position.coords.longitude,
          accuracyM: position.coords.accuracy,
          altitudeM:
            typeof position.coords.altitude === 'number' && Number.isFinite(position.coords.altitude)
              ? position.coords.altitude
              : null,
          timestampMs: Number.isFinite(position.timestamp) ? Math.floor(position.timestamp) : Date.now(),
          source: 'browser-gnss',
        });
      },
      (err) => {
        if (!active) return;
        stop();
        callbacks.onError(err?.message || 'Geolocation watch failed.');
      },
      options,
    );
  } catch (err) {
    stop();
    callbacks.onError(err instanceof Error ? err.message : 'Could not start geolocation watch.');
  }
  return { isActive: () => active, stop };
}
