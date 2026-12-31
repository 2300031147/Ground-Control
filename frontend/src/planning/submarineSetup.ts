// ArduSub-style setup validation, evidence-based only: frame parameters,
// thruster (motor function) assignments, and presence of depth/leak/joystick
// capability parameters. Missing evidence is "unknown", never assumed present.
// Motor function ranges follow servoConfig (ArduPilot 33-40, 82-89).

import { parseServoOutputs, isMotorFunctionId, type ParamValues } from './servoConfig.ts';

export interface SubCheck {
  id: string;
  outcome: 'pass' | 'fail' | 'unknown';
  detail: string;
  evidence: string[];
}

function present(params: ParamValues, re: RegExp): string[] {
  return Object.keys(params).filter((n) => re.test(n) && params[n] !== undefined).sort();
}

export function evaluateSubmarineSetup(params: ParamValues): { checks: SubCheck[]; thrusterChannels: number[] } {
  const checks: SubCheck[] = [];
  const frameParams = present(params, /^FRAME_/);
  checks.push({
    id: 'frame-parameters-known', outcome: frameParams.length ? 'pass' : 'unknown',
    detail: frameParams.length ? `Frame parameters present: ${frameParams.slice(0, 4).join(', ')}.` : 'No FRAME_* parameters supplied.',
    evidence: frameParams.slice(0, 4),
  });

  const outputs = parseServoOutputs(params).filter((o) => o.functionId !== null && isMotorFunctionId(o.functionId, o.family));
  const thrusterChannels = outputs.map((o) => o.channel).sort((a, b) => a - b);
  const seen = new Map<number, number>();
  for (const o of outputs) if (o.functionId !== null) seen.set(o.functionId, (seen.get(o.functionId) ?? 0) + 1);
  const duplicates = [...seen.entries()].filter(([, c]) => c > 1).map(([id]) => id);
  checks.push({
    id: 'thruster-assignments-unique',
    outcome: outputs.length === 0 ? 'unknown' : duplicates.length ? 'fail' : 'pass',
    detail:
      outputs.length === 0
        ? 'No motor/thruster functions read; assignments unverified.'
        : duplicates.length
          ? `Motor function(s) ${duplicates.join(', ')} assigned more than once.`
          : `${outputs.length} thruster assignment(s) read, all unique.`,
    evidence: outputs.map((o) => `${o.bank} ch${o.channel}=func${o.functionId}`),
  });

  const depthParams = present(params, /^(BARO|DEPTH|SCALING_)/);
  checks.push({
    id: 'depth-sensing-present', outcome: depthParams.length ? 'pass' : 'unknown',
    detail: depthParams.length ? `Depth-related parameters present: ${depthParams.slice(0, 3).join(', ')}.` : 'No depth/baro parameters supplied; depth sensing unverified.',
    evidence: depthParams.slice(0, 3),
  });

  const leakParams = present(params, /^LEAK/);
  checks.push({
    id: 'leak-detection-present', outcome: leakParams.length ? 'pass' : 'unknown',
    detail: leakParams.length ? `Leak parameters present: ${leakParams.slice(0, 3).join(', ')}.` : 'No LEAK_* parameters supplied; leak detection unverified.',
    evidence: leakParams.slice(0, 3),
  });

  const joystickParams = present(params, /^(JOYSTICK|MANUAL_|RC\d?_)/);
  checks.push({
    id: 'joystick-manual-input-present', outcome: joystickParams.length ? 'pass' : 'unknown',
    detail: joystickParams.length ? `Manual-input parameters present: ${joystickParams.slice(0, 3).join(', ')}.` : 'No joystick/manual-input parameters supplied; manual control unverified.',
    evidence: joystickParams.slice(0, 3),
  });

  return { checks, thrusterChannels };
}
