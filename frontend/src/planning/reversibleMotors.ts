// Reversible-motor support detection from parameters actually present.
// Evidence sources verified in this repo: PX4 CA_R_REV bitmask (actuators.ts,
// VehicleLab.tsx), ArduPilot SERVO_BLH_OTYPE / MOT_PWM_TYPE (Bench.tsx), and
// any caller-supplied parameter whose name or metadata description states
// reversibility. Absence of evidence is "unknown", never "supported".

export type ParamValues = Readonly<Record<string, number | undefined>>;

export interface ReversibleEvidence {
  source: string;
  detail: string;
  motorIndexes: number[];
}

export function detectReversibleSupport(
  params: ParamValues,
  opts: { descriptions?: Readonly<Record<string, string>> } = {},
): { status: 'supported' | 'not-supported' | 'unknown'; evidence: ReversibleEvidence[]; motorIndexes: number[] } {
  const evidence: ReversibleEvidence[] = [];
  const motors = new Set<number>();

  const caRev = params['CA_R_REV'];
  if (typeof caRev === 'number' && Number.isFinite(caRev)) {
    const bits: number[] = [];
    for (let i = 0; i < 32; i++) if (caRev & (1 << i)) bits.push(i + 1);
    bits.forEach((m) => motors.add(m));
    evidence.push({
      source: 'CA_R_REV',
      detail: bits.length ? `reversible bitmask set for rotor(s) ${bits.join(', ')}` : 'CA_R_REV present with no bits set',
      motorIndexes: bits,
    });
    return { status: bits.length ? 'supported' : 'not-supported', evidence, motorIndexes: bits };
  }

  const blh = params['SERVO_BLH_OTYPE'];
  if (typeof blh === 'number' && Number.isFinite(blh)) {
    evidence.push({ source: 'SERVO_BLH_OTYPE', detail: `BLHeli output type ${blh} present; reversibility depends on ESC firmware config not read here`, motorIndexes: [] });
    return { status: 'unknown', evidence, motorIndexes: [] };
  }

  for (const name of Object.keys(params)) {
    if (params[name] === undefined) continue;
    const desc = opts.descriptions?.[name] ?? '';
    if (/revers/i.test(name) || /revers/i.test(desc)) {
      evidence.push({ source: name, detail: `parameter/metadata indicates reversibility: ${desc || name}`, motorIndexes: [] });
    }
  }
  if (evidence.length) return { status: 'supported', evidence, motorIndexes: [] };
  return { status: 'unknown', evidence, motorIndexes: [] };
}

export function evaluateNeutralPosition(input: {
  minPulseUs?: number;
  maxPulseUs?: number;
  neutralPulseUs?: number;
}): { usable: boolean; neutral: number | null; issues: string[] } {
  const issues: string[] = [];
  const { minPulseUs: min, maxPulseUs: max, neutralPulseUs: neutral } = input;
  if (typeof min !== 'number' || typeof max !== 'number' || !(min < max))
    issues.push('Valid min/max pulse parameters were not supplied (min < max required).');
  if (typeof neutral !== 'number' || !Number.isFinite(neutral))
    issues.push('Neutral (stopped) pulse was not supplied; reversible stop point is unverified.');
  else if (typeof min === 'number' && typeof max === 'number') {
    if (neutral <= min || neutral >= max) issues.push(`Neutral ${neutral} is not strictly between min ${min} and max ${max}.`);
  }
  return { usable: issues.length === 0, neutral: typeof neutral === 'number' && Number.isFinite(neutral) ? neutral : null, issues };
}

export function autoIdentificationAllowed(input: {
  reversibleStatus: 'supported' | 'not-supported' | 'unknown';
  neutralUsable: boolean;
  armed: boolean;
  operatorAuthorized?: boolean;
}): { allowed: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (input.armed) blockers.push('Vehicle is armed.');
  if (!input.operatorAuthorized) blockers.push('Explicit operator authorization was not passed in.');
  if (input.reversibleStatus === 'supported' && !input.neutralUsable)
    blockers.push('Reversible motors detected but no verified neutral/stop pulse; auto-identification blocked.');
  if (input.reversibleStatus === 'unknown')
    blockers.push('Reversible support is unknown from supplied evidence; treating identification as unsafe until verified.');
  return { allowed: blockers.length === 0, blockers };
}

/**
 * Operator-facing reversible / bidirectional motor guidance derived strictly
 * from reported parameters (Task 029). Never omits reversible outputs silently.
 */
export function reversibleMotorGuidance(params: ParamValues): {
  support: ReturnType<typeof detectReversibleSupport>;
  neutral: ReturnType<typeof evaluateNeutralPosition>;
  autoId: ReturnType<typeof autoIdentificationAllowed>;
  bidirectionalEscHint: boolean;
  notes: string[];
} {
  const support = detectReversibleSupport(params);
  const dshotBidir = params['DSHOT_BIDIR_EN'];
  const bidirectionalEscHint =
    (typeof dshotBidir === 'number' && dshotBidir > 0) ||
    typeof params['SERVO_BLH_OTYPE'] === 'number';

  const minPulseUs =
    typeof params['PWM_MAIN_MIN'] === 'number'
      ? params['PWM_MAIN_MIN']
      : typeof params['MOT_PWM_MIN'] === 'number'
        ? params['MOT_PWM_MIN']
        : undefined;
  const maxPulseUs =
    typeof params['PWM_MAIN_MAX'] === 'number'
      ? params['PWM_MAIN_MAX']
      : typeof params['MOT_PWM_MAX'] === 'number'
        ? params['MOT_PWM_MAX']
        : undefined;
  const neutralPulseUs =
    typeof params['PWM_MAIN_DIS'] === 'number'
      ? params['PWM_MAIN_DIS']
      : typeof params['MOT_PWM_MIN'] === 'number'
        ? params['MOT_PWM_MIN']
        : undefined;

  const neutral = evaluateNeutralPosition({ minPulseUs, maxPulseUs, neutralPulseUs });
  const autoId = autoIdentificationAllowed({
    reversibleStatus: support.status,
    neutralUsable: neutral.usable,
    armed: false,
    operatorAuthorized: false,
  });

  const notes: string[] = [];
  if (support.status === 'supported') {
    notes.push(
      support.motorIndexes.length
        ? `Reversible output bitmask (CA_R_REV) is enabled for rotor(s) ${support.motorIndexes.join(', ')}. Standard unidirectional motor-spin tests can reverse thrust unexpectedly.`
        : 'Reversible motor parameters are present. Verify ESC neutral/stop pulse before any automated spin test.',
    );
    if (!neutral.usable) {
      notes.push('Neutral/stop pulse is unverified — automatic identification is blocked until neutral is strictly between min and max.');
    }
  } else if (bidirectionalEscHint) {
    notes.push(
      'Bidirectional/BLHeli ESC telemetry or configuration parameter detected (DSHOT_BIDIR_EN/SERVO_BLH_OTYPE); confirm ESC firmware reversal mode externally before testing.',
    );
  } else if (support.status === 'unknown') {
    notes.push('Reversible capability cannot be determined from reported parameters; treat motors as potentially reversible until confirmed.');
  }

  return { support, neutral, autoId, bidirectionalEscHint, notes };
}
