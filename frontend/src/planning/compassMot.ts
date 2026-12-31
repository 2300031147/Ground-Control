// Pure CompassMot (ArduPilot motor-interference compensation) evaluation.
// Every input is a value the caller actually read from the vehicle. Nothing
// here activates motors: authorization is an explicit caller flag, and the
// returned decisions never become a motor command on their own.
// COMPASSMOT_STATUS wire fields (ardupilotmega): current (A), CompensationX/Y/Z,
// throttle (uint16), interference (uint16). The message carries no "done"
// field, so completion is only confirmed when the caller reports vehicle-side
// completion AND the sample is fresh.

export type ParamValues = Readonly<Record<string, number | undefined>>;

export interface CompassMotSample {
  current?: number;
  compensationX?: number;
  compensationY?: number;
  compensationZ?: number;
  throttle?: number;
  interference?: number;
  receivedAtMs: number;
  /** Caller-mapped vehicle completion report. Absent means "not reported". */
  completeReported?: boolean;
  cancelledReported?: boolean;
  /** Caller-computed progress 0..100, when the vehicle/UI reported one. */
  progressPercent?: number;
  /** Total COMPASSMOT_STATUS samples recorded in this session (Task 027). */
  sampleCount?: number;
  /** True when compensation/interference values stabilized over recent samples. */
  stable?: boolean;
  /** True when resulting compensation offsets were read back from the controller. */
  readbackVerified?: boolean;
  /** True when saved offsets matched expected CompassMot output after completion. */
  savedOffsetsVerified?: boolean;
}

export type CompassMotSupport = 'supported' | 'unsupported' | 'unknown';

export function detectCompassMotCapability(
  params: ParamValues,
  opts: { parameterSetComplete?: boolean } = {},
): { support: CompassMotSupport; presentParams: string[]; evidence: string[] } {
  const present = Object.keys(params).filter((n) => /^(COMPASSMOT_|MOT_)/.test(n) && params[n] !== undefined);
  // Bundled ArduCopter 4.7.3 metadata names the same feature COMPASS_PMOT_EN
  // ("per-motor compass correction enable", enum 0/1) and COMPASS_MOTCT
  // ("Motor interference compensation type", 0/1/2); either present counts.
  const pmot = ['COMPASS_PMOT_EN', 'COMPASS_MOTCT'].filter((n) => typeof params[n] === 'number');
  const compassMot = [...present.filter((n) => n.startsWith('COMPASSMOT_')), ...pmot];
  if (compassMot.length)
    return { support: 'supported', presentParams: present, evidence: [`${compassMot.join(', ')} present`] };
  if (present.length)
    return {
      support: 'unknown',
      presentParams: present,
      evidence: ['MOT_* present but no COMPASSMOT_* parameter was read; capability not proven'],
    };
  return {
    support: opts.parameterSetComplete ? 'unsupported' : 'unknown',
    presentParams: [],
    evidence: [opts.parameterSetComplete ? 'complete parameter set has no COMPASSMOT_*/MOT_*' : 'no COMPASSMOT_*/MOT_* values supplied'],
  };
}

export interface CompassMotPrerequisitesInput {
  params: ParamValues;
  armed: boolean;
  /** Explicit operator authorization to spin motors. Absent/false blocks. */
  motorsAuthorized?: boolean;
  propsRemovedConfirmed?: boolean;
  /** Caller-supplied maximum allowed CompassMot throttle (same units as the param). */
  maxAllowedThrottle?: number;
  throttleParamName?: string;
}

export interface CompassMotBlocker { code: string; message: string }

export function checkCompassMotPrerequisites(input: CompassMotPrerequisitesInput): {
  ready: boolean;
  blockers: CompassMotBlocker[];
  warnings: CompassMotBlocker[];
  /** Always false: this module never authorizes automatic motor activation. */
  autoActivate: false;
  throttleParamValue: number | null;
} {
  const blockers: CompassMotBlocker[] = [];
  const warnings: CompassMotBlocker[] = [];
  const throttleName = input.throttleParamName ?? 'COMPASSMOT_THROTTLE';
  const throttle = input.params[throttleName];
  const throttleParamValue = typeof throttle === 'number' && Number.isFinite(throttle) ? throttle : null;
  if (input.armed) blockers.push({ code: 'armed', message: 'Vehicle is armed; CompassMot requires disarmed state.' });
  if (!input.motorsAuthorized)
    blockers.push({ code: 'motors-not-authorized', message: 'Explicit motors-authorized flag was not passed in.' });
  if (!input.propsRemovedConfirmed)
    warnings.push({ code: 'props-not-confirmed', message: 'Propeller removal was not confirmed by the caller.' });
  if (throttleParamValue === null)
    warnings.push({ code: 'throttle-unverified', message: `${throttleName} was not read; throttle limit cannot be verified.` });
  else if (input.maxAllowedThrottle === undefined)
    warnings.push({ code: 'throttle-limit-unchecked', message: 'No caller throttle limit supplied to check against.' });
  else if (throttleParamValue > input.maxAllowedThrottle)
    blockers.push({
      code: 'throttle-limit-exceeded',
      message: `${throttleName}=${throttleParamValue} exceeds caller limit ${input.maxAllowedThrottle}.`,
    });
  return { ready: blockers.length === 0, blockers, warnings, autoActivate: false, throttleParamValue };
}

export type CompassMotPhase =
  | 'unknown' | 'idle' | 'running' | 'unverified-complete' | 'complete-confirmed' | 'stale' | 'cancelled' | 'invalid';

export const DEFAULT_MIN_COMPASSMOT_SAMPLES = 5;

export function evaluateCompassMotStatus(
  sample: CompassMotSample | null | undefined,
  nowMs: number,
  opts: { maxAgeMs?: number; interferenceWarnAbove?: number; minSamplesForCompletion?: number } = {},
): {
  phase: CompassMotPhase;
  fresh: boolean;
  ageMs: number | null;
  progressPercent: number | null;
  interference: number | null;
  interferenceLevel: 'unknown' | 'within-limit' | 'above-limit';
  completionEvidence: 'verified' | 'insufficient' | 'not-reported';
  missingEvidence: string[];
  reason: string;
} {
  const maxAge = opts.maxAgeMs ?? 5000;
  const minSamples = Math.max(2, opts.minSamplesForCompletion ?? DEFAULT_MIN_COMPASSMOT_SAMPLES);
  if (!sample || !Number.isFinite(sample.receivedAtMs))
    return {
      phase: 'unknown',
      fresh: false,
      ageMs: null,
      progressPercent: null,
      interference: null,
      interferenceLevel: 'unknown',
      completionEvidence: 'not-reported',
      missingEvidence: ['No COMPASSMOT_STATUS sample'],
      reason: 'No COMPASSMOT_STATUS sample supplied.',
    };
  const ageMs = nowMs - sample.receivedAtMs;
  const fresh = ageMs >= 0 && ageMs <= maxAge;
  const interference = typeof sample.interference === 'number' && Number.isFinite(sample.interference) ? sample.interference : null;
  const interferenceLevel: 'unknown' | 'within-limit' | 'above-limit' =
    interference === null || opts.interferenceWarnAbove === undefined
      ? 'unknown'
      : interference > opts.interferenceWarnAbove ? 'above-limit' : 'within-limit';
  const progressPercent =
    typeof sample.progressPercent === 'number' && Number.isFinite(sample.progressPercent)
      ? Math.min(100, Math.max(0, sample.progressPercent))
      : null;
  const base = { fresh, ageMs, progressPercent, interference, interferenceLevel };
  if (sample.cancelledReported === true)
    return {
      ...base,
      phase: 'cancelled',
      completionEvidence: 'not-reported',
      missingEvidence: [],
      reason: 'Cancellation was reported for this sample.',
    };
  if (!fresh)
    return {
      ...base,
      phase: 'stale',
      completionEvidence: 'not-reported',
      missingEvidence: ['Fresh COMPASSMOT_STATUS sample'],
      reason: `Sample is ${ageMs} ms old (limit ${maxAge} ms); not treated as complete.`,
    };
  if (sample.completeReported === true) {
    const missingEvidence: string[] = [];
    if (typeof sample.sampleCount !== 'number' || !Number.isFinite(sample.sampleCount) || sample.sampleCount < minSamples) {
      missingEvidence.push(
        `at least ${minSamples} samples (got ${typeof sample.sampleCount === 'number' ? sample.sampleCount : 'unknown'})`,
      );
    }
    const verifiedStabilityOrReadback =
      sample.stable === true || sample.readbackVerified === true || sample.savedOffsetsVerified === true;
    if (!verifiedStabilityOrReadback) {
      missingEvidence.push('sample stability or saved-offset/readback verification');
    }
    if (missingEvidence.length > 0) {
      return {
        ...base,
        phase: 'unverified-complete',
        completionEvidence: 'insufficient',
        missingEvidence,
        reason: `Completion reported without sufficient evidence; missing ${missingEvidence.join(' and ')}.`,
      };
    }
    return {
      ...base,
      phase: 'complete-confirmed',
      completionEvidence: 'verified',
      missingEvidence: [],
      reason: 'Fresh sample with vehicle-reported completion, sufficient sample count, and stability/readback verification.',
    };
  }
  const active = (sample.throttle ?? 0) > 0 || (sample.current ?? 0) > 0;
  return {
    ...base,
    phase: active ? 'running' : 'idle',
    completionEvidence: 'not-reported',
    missingEvidence: [],
    reason: active ? 'Fresh sample shows throttle/current active; completion not reported.' : 'Fresh sample, no throttle/current; completion not reported.',
  };
}

export function compassMotCancellationState(sample: CompassMotSample | null | undefined): {
  state: 'cancelled' | 'not-reported' | 'unknown';
  reason: string;
} {
  if (!sample) return { state: 'unknown', reason: 'No sample supplied.' };
  return sample.cancelledReported === true
    ? { state: 'cancelled', reason: 'Caller reported cancellation for this sample.' }
    : { state: 'not-reported', reason: 'No cancellation reported in supplied sample.' };
}
