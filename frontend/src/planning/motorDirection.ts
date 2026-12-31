// Motor direction evaluation keeping expected, measured and manually
// confirmed values strictly separate. Commanded output alone NEVER proves
// shaft direction. Signed RPM convention matches rotorEvidence.ts:
// positive RPM = clockwise viewed from above (tachometer channel attached
// to the physical rotor being judged).

export type RotorDirection = 'CW' | 'CCW';
export type DirectionVerdict = 'match' | 'mismatch' | 'unknown' | 'unverified';

export interface MotorDirectionInput {
  expected?: RotorDirection | null;
  /** Signed tachometer RPM for this physical rotor. */
  tachometerRpmSigned?: number | null;
  tachometerAttached?: boolean;
  /** RPM magnitude at/below which motion is treated as "no usable signal". */
  motionThresholdRpm?: number;
  /** Manual operator confirmation of observed direction. */
  manualConfirmed?: RotorDirection | null;
  /** ESC telemetry signed RPM, only meaningful with a stated sign convention. */
  escRpmSigned?: number | null;
  escSignConvention?: 'positive-is-cw' | 'positive-is-ccw' | null;
  /** What was commanded. Recorded for context only; never used as evidence. */
  commanded?: RotorDirection | null;
}

export interface MotorDirectionResult {
  expected: RotorDirection | null;
  measured: RotorDirection | null;
  measuredSource: 'tachometer' | 'esc-telemetry' | 'none';
  manuallyConfirmed: RotorDirection | null;
  verdict: DirectionVerdict;
  reason: string;
}

function fromSignedRpm(rpm: number, positiveIsCw: boolean): RotorDirection {
  return (rpm > 0) === positiveIsCw ? 'CW' : 'CCW';
}

export function evaluateMotorDirection(input: MotorDirectionInput): MotorDirectionResult {
  const expected = input.expected ?? null;
  const manuallyConfirmed = input.manualConfirmed ?? null;
  const threshold = input.motionThresholdRpm ?? 30;

  let measured: RotorDirection | null = null;
  let measuredSource: MotorDirectionResult['measuredSource'] = 'none';
  let reason = '';

  if (input.tachometerAttached && typeof input.tachometerRpmSigned === 'number' && Number.isFinite(input.tachometerRpmSigned)) {
    if (Math.abs(input.tachometerRpmSigned) <= threshold) {
      reason = `Tachometer RPM ${input.tachometerRpmSigned} is at/below motion threshold ${threshold}; no direction measured.`;
    } else {
      measured = fromSignedRpm(input.tachometerRpmSigned, true);
      measuredSource = 'tachometer';
      reason = `Tachometer signed RPM ${input.tachometerRpmSigned} (positive = CW from above).`;
    }
  } else if (typeof input.escRpmSigned === 'number' && Number.isFinite(input.escRpmSigned) && input.escSignConvention) {
    if (Math.abs(input.escRpmSigned) <= threshold) {
      reason = `ESC telemetry RPM ${input.escRpmSigned} is at/below motion threshold ${threshold}; no direction measured.`;
    } else {
      measured = fromSignedRpm(input.escRpmSigned, input.escSignConvention === 'positive-is-cw');
      measuredSource = 'esc-telemetry';
      reason = `ESC telemetry signed RPM ${input.escRpmSigned} using caller-stated convention ${input.escSignConvention}.`;
    }
  } else if (typeof input.escRpmSigned === 'number' && Number.isFinite(input.escRpmSigned)) {
    reason = 'ESC telemetry RPM supplied without a sign convention; sign not interpreted.';
  } else if (input.commanded) {
    reason = 'Only commanded output supplied; commanded direction is not evidence of shaft direction.';
  } else {
    reason = 'No measured direction evidence supplied.';
  }

  let verdict: DirectionVerdict;
  if (measured && expected) verdict = measured === expected ? 'match' : 'mismatch';
  else if (measured && !expected) verdict = 'unverified';
  else if (manuallyConfirmed && expected) verdict = manuallyConfirmed === expected ? 'match' : 'mismatch';
  else verdict = 'unknown';

  return { expected, measured, measuredSource, manuallyConfirmed, verdict, reason };
}

export function summarizeDirectionChecks(results: MotorDirectionResult[]): {
  total: number;
  match: number;
  mismatch: number;
  unknown: number;
  unverified: number;
  allVerified: boolean;
} {
  const count = (v: DirectionVerdict) => results.filter((r) => r.verdict === v).length;
  const mismatch = count('mismatch');
  return {
    total: results.length,
    match: count('match'),
    mismatch,
    unknown: count('unknown'),
    unverified: count('unverified'),
    allVerified: results.length > 0 && mismatch === 0 && count('unknown') === 0,
  };
}
