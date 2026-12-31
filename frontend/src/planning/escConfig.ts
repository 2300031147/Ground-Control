// ESC protocol detection from parameter names/values actually supplied.
// ArduPilot MOT_PWM_TYPE values verified in copter473.json metadata:
// 0 Normal, 1 OneShot, 2 OneShot125, 3 Brushed, 4 DShot150, 5 DShot300,
// 6 DShot600, 7 DShot1200, 8 PWMRange, 9 PWMAngle. PX4 evidence params
// DSHOT_CONFIG / SERVO_BLH_OTYPE / Q_M_PWM_TYPE are those Bench.tsx reads.
// No protocol is ever inferred from a missing parameter.

export type ParamValues = Readonly<Record<string, number | undefined>>;
export type EscProtocol = 'dshot' | 'normal-pwm' | 'oneshot' | 'oneshot125' | 'brushed' | 'pwm-range' | 'pwm-angle' | 'unknown';

const AP_MOT_PWM_TYPE: Record<number, EscProtocol> = {
  0: 'normal-pwm', 1: 'oneshot', 2: 'oneshot125', 3: 'brushed',
  4: 'dshot', 5: 'dshot', 6: 'dshot', 7: 'dshot', 8: 'pwm-range', 9: 'pwm-angle',
};

export function detectEscProtocol(params: ParamValues): {
  protocol: EscProtocol;
  evidence: string[];
  sourceParam: string | null;
  sourceValue: number | null;
} {
  const ap = params['MOT_PWM_TYPE'];
  if (typeof ap === 'number' && Number.isFinite(ap) && ap in AP_MOT_PWM_TYPE)
    return { protocol: AP_MOT_PWM_TYPE[ap]!, evidence: [`MOT_PWM_TYPE=${ap}`], sourceParam: 'MOT_PWM_TYPE', sourceValue: ap };

  const dshotConfig = params['DSHOT_CONFIG'];
  if (typeof dshotConfig === 'number' && Number.isFinite(dshotConfig) && dshotConfig !== 0)
    return { protocol: 'dshot', evidence: [`DSHOT_CONFIG=${dshotConfig} (non-zero)`], sourceParam: 'DSHOT_CONFIG', sourceValue: dshotConfig };

  const qm = params['Q_M_PWM_TYPE'];
  if (typeof qm === 'number' && Number.isFinite(qm))
    return { protocol: 'unknown', evidence: [`Q_M_PWM_TYPE=${qm} present but value mapping not assumed`], sourceParam: 'Q_M_PWM_TYPE', sourceValue: qm };

  const blh = params['SERVO_BLH_OTYPE'];
  if (typeof blh === 'number' && Number.isFinite(blh))
    return { protocol: 'unknown', evidence: [`SERVO_BLH_OTYPE=${blh} present; digital ESC type, exact protocol not assumed`], sourceParam: 'SERVO_BLH_OTYPE', sourceValue: blh };

  return { protocol: 'unknown', evidence: ['No ESC protocol parameter was supplied.'], sourceParam: null, sourceValue: null };
}

export interface EscCalibrationGuidance {
  protocol: EscProtocol;
  legacyPwmCalibration: 'applicable' | 'not-applicable' | 'unknown';
  guidance: string[];
  blockedProcedures: Array<{ procedure: string; reason: string }>;
}

export function escCalibrationGuidance(protocol: EscProtocol): EscCalibrationGuidance {
  const blockedLegacy = {
    procedure: 'legacy-pwm-endpoint-calibration',
    reason: 'Digital ESC protocols (DShot/CAN) have no analog PWM endpoint to calibrate; use the ESC configurator/digital settings instead.',
  };
  switch (protocol) {
    case 'dshot':
      return {
        protocol, legacyPwmCalibration: 'not-applicable',
        guidance: ['Verify DShot rate and bidirectional settings in the motor/ESC parameters already read.', 'Use ESC-side configuration tools for direction and idle settings; do not run PWM endpoint sweeps.'],
        blockedProcedures: [blockedLegacy],
      };
    case 'normal-pwm': case 'oneshot': case 'oneshot125': case 'pwm-range': case 'pwm-angle':
      return {
        protocol, legacyPwmCalibration: 'applicable',
        guidance: ['Set endpoints via the per-output MIN/MAX parameters that were actually read (e.g. SERVOx_MIN/SERVOx_MAX on ArduPilot).', 'Confirm with a restrained, props-off bench check before flight.'],
        blockedProcedures: [],
      };
    case 'brushed':
      return {
        protocol, legacyPwmCalibration: 'applicable',
        guidance: ['Brushed output: verify polarity/braking settings in motor parameters; endpoint sweeps still apply where MIN/MAX params exist.'],
        blockedProcedures: [],
      };
    default:
      return {
        protocol, legacyPwmCalibration: 'unknown',
        guidance: ['Read the ESC/motor output-type parameters first; protocol is unknown from current evidence.'],
        blockedProcedures: [{ procedure: 'any-endpoint-calibration', reason: 'Protocol unknown; run no calibration procedure until the output type is read.' }],
      };
  }
}

export function isEscProcedureBlocked(protocol: EscProtocol, procedure: string): boolean {
  return escCalibrationGuidance(protocol).blockedProcedures.some((b) => b.procedure === procedure);
}
