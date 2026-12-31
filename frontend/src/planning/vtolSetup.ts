// VTOL (QuadPlane / PX4 VTOL) setup evidence checks. Parameter names follow
// those already used in planning/vtol.ts (FW_AIRSPD_TRIM, VT_B_TRANS_DUR,
// Q_TRANS_DECEL, TRIM_ARSPD_CM ...). Presence/value checks only; anything
// not read is "unknown".

import { parseServoOutputs, isMotorFunctionId, type ParamValues } from './servoConfig.ts';

export interface VtolCheck {
  id: string;
  outcome: 'pass' | 'fail' | 'unknown';
  detail: string;
  evidence: string[];
}

const AIRSPEED_PARAMS = ['AIRSPEED_CRUISE', 'TRIM_ARSPD_CM', 'FW_AIRSPD_TRIM'] as const;

export function evaluateVtolSetup(params: ParamValues): { checks: VtolCheck[] } {
  const read = (n: string) => (typeof params[n] === 'number' && Number.isFinite(params[n] as number) ? (params[n] as number) : null);
  const checks: VtolCheck[] = [];

  const qEnable = read('Q_ENABLE');
  const vtType = read('VT_TYPE');
  const isVtol = qEnable === 1 || (vtType !== null && vtType !== 0);
  checks.push({
    id: 'vtol-evidence-present',
    outcome: isVtol ? 'pass' : qEnable === null && vtType === null ? 'unknown' : 'fail',
    detail: isVtol
      ? `VTOL evidence read (Q_ENABLE=${qEnable ?? 'absent'}, VT_TYPE=${vtType ?? 'absent'}).`
      : qEnable === null && vtType === null
        ? 'Neither Q_ENABLE nor VT_TYPE supplied; VTOL configuration unverified.'
        : `Q_ENABLE=${qEnable} and VT_TYPE=${vtType} do not indicate VTOL.`,
    evidence: [qEnable !== null ? `Q_ENABLE=${qEnable}` : null, vtType !== null ? `VT_TYPE=${vtType}` : null].filter((x): x is string => x !== null),
  });

  const transitionParams = Object.keys(params).filter((n) => params[n] !== undefined && (/^Q_TRANS/.test(n) || /^VT_.*TRANS/.test(n) || /^VT_B_/.test(n)));
  checks.push({
    id: 'transition-parameters-present', outcome: transitionParams.length ? 'pass' : 'unknown',
    detail: transitionParams.length ? `Transition parameters present: ${transitionParams.slice(0, 4).join(', ')}.` : 'No transition parameters (Q_TRANS*/VT_*TRANS*) supplied.',
    evidence: transitionParams.slice(0, 4),
  });

  const motorOutputs = parseServoOutputs(params).filter((o) => o.functionId !== null && isMotorFunctionId(o.functionId, o.family));
  const caCount = read('CA_ROTOR_COUNT');
  const allocated = motorOutputs.length > 0 || (caCount !== null && caCount > 0);
  checks.push({
    id: 'motor-allocation-present', outcome: allocated ? 'pass' : 'unknown',
    detail: allocated ? `Motor allocation evidence read (${motorOutputs.length} motor output(s), CA_ROTOR_COUNT=${caCount ?? 'absent'}).` : 'No motor-function outputs or CA_ROTOR_COUNT supplied.',
    evidence: [...motorOutputs.map((o) => `${o.bank} ch${o.channel}=func${o.functionId}`), ...(caCount !== null ? [`CA_ROTOR_COUNT=${caCount}`] : [])],
  });

  let airspeed: { name: string; value: number } | null = null;
  for (const name of AIRSPEED_PARAMS) {
    const v = read(name);
    if (v !== null) { airspeed = { name, value: name === 'TRIM_ARSPD_CM' ? v / 100 : v }; break; }
  }
  checks.push({
    id: 'airspeed-requirement-known',
    outcome: airspeed === null ? 'unknown' : airspeed.value > 0 ? 'pass' : 'fail',
    detail: airspeed === null
      ? 'No airspeed parameter (AIRSPEED_CRUISE/TRIM_ARSPD_CM/FW_AIRSPD_TRIM) supplied; transition airspeed unverified.'
      : airspeed.value > 0
        ? `${airspeed.name} gives ${airspeed.value} m/s.`
        : `${airspeed.name}=${airspeed.value}; VTOL transition requires a positive airspeed.`,
    evidence: airspeed ? [`${airspeed.name} -> ${airspeed.value} m/s`] : [],
  });

  return { checks };
}
