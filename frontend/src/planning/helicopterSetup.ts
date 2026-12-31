// Helicopter setup validation from H_* / SERVO parameters actually present.
// Parameter names verified in copter473.json metadata (H_SW_TYPE, H_SW_COL_DIR,
// H_SW_H3_ENABLE, H_SW_LIN_SVO, H_TAIL_TYPE, ...) and SERVO function ids
// 31=HeliRSC, 32=HeliTailRSC from the same metadata. FRAME_CLASS 6=Heli,
// 11=Heli_Dual, 13=HeliQuad. Anything not read is "unknown", and options
// whose evidence is absent are unavailable rather than assumed.

import { parseServoOutputs, type ParamValues } from './servoConfig.ts';

export interface HeliCheck {
  id: string;
  outcome: 'pass' | 'fail' | 'unknown';
  detail: string;
  evidence: string[];
}

export interface HelicopterOption {
  id: string;
  available: boolean;
  reason: string;
}

const HELI_FRAME_CLASSES = new Set([6, 11, 13]);

export function evaluateHelicopterSetup(params: ParamValues): { checks: HeliCheck[]; options: HelicopterOption[] } {
  const read = (n: string) => (typeof params[n] === 'number' && Number.isFinite(params[n] as number) ? (params[n] as number) : null);
  const checks: HeliCheck[] = [];

  const frameClass = read('FRAME_CLASS');
  checks.push(
    frameClass === null
      ? { id: 'frame-is-helicopter', outcome: 'unknown', detail: 'FRAME_CLASS not supplied.', evidence: [] }
      : HELI_FRAME_CLASSES.has(frameClass)
        ? { id: 'frame-is-helicopter', outcome: 'pass', detail: `FRAME_CLASS=${frameClass} is a helicopter class.`, evidence: [`FRAME_CLASS=${frameClass}`] }
        : { id: 'frame-is-helicopter', outcome: 'fail', detail: `FRAME_CLASS=${frameClass} is not a helicopter class.`, evidence: [`FRAME_CLASS=${frameClass}`] },
  );

  const swashType = read('H_SW_TYPE');
  checks.push(
    swashType === null
      ? { id: 'swashplate-type-known', outcome: 'unknown', detail: 'H_SW_TYPE not supplied; swashplate geometry unverified.', evidence: [] }
      : { id: 'swashplate-type-known', outcome: 'pass', detail: `H_SW_TYPE=${swashType} present.`, evidence: [`H_SW_TYPE=${swashType}`] },
  );

  const colMin = read('H_COL_MIN'), colMax = read('H_COL_MAX');
  checks.push(
    colMin === null || colMax === null
      ? { id: 'collective-range-ordered', outcome: 'unknown', detail: 'H_COL_MIN/H_COL_MAX not both supplied.', evidence: [] }
      : colMin < colMax
        ? { id: 'collective-range-ordered', outcome: 'pass', detail: `Collective range ${colMin} < ${colMax}.`, evidence: [`H_COL_MIN=${colMin}`, `H_COL_MAX=${colMax}`] }
        : { id: 'collective-range-ordered', outcome: 'fail', detail: `H_COL_MIN (${colMin}) must be < H_COL_MAX (${colMax}).`, evidence: [`H_COL_MIN=${colMin}`, `H_COL_MAX=${colMax}`] },
  );

  const outputs = parseServoOutputs(params);
  const hasFunction = (id: number) => outputs.some((o) => o.functionId === id);
  checks.push({
    id: 'rotor-speed-control-assigned', outcome: hasFunction(31) ? 'pass' : 'unknown',
    detail: hasFunction(31) ? 'A SERVO output has function 31 (HeliRSC).' : 'No SERVO function 31 (HeliRSC) read; RSC assignment unverified.',
    evidence: hasFunction(31) ? ['SERVOx_FUNCTION=31'] : [],
  });
  checks.push({
    id: 'tail-servo-assigned', outcome: hasFunction(32) ? 'pass' : 'unknown',
    detail: hasFunction(32) ? 'A SERVO output has function 32 (HeliTailRSC).' : 'No SERVO function 32 (HeliTailRSC) read; tail RSC assignment unverified.',
    evidence: hasFunction(32) ? ['SERVOx_FUNCTION=32'] : [],
  });

  const tailType = read('H_TAIL_TYPE');
  checks.push(
    tailType === null
      ? { id: 'tail-type-known', outcome: 'unknown', detail: 'H_TAIL_TYPE not supplied.', evidence: [] }
      : { id: 'tail-type-known', outcome: 'pass', detail: `H_TAIL_TYPE=${tailType} present.`, evidence: [`H_TAIL_TYPE=${tailType}`] },
  );

  const options: HelicopterOption[] = [
    {
      id: 'swashplate-setup', available: swashType !== null,
      reason: swashType !== null ? 'H_SW_TYPE was read.' : 'Unavailable: H_SW_TYPE not read, swashplate geometry unknown.',
    },
    {
      id: 'collective-range-edit', available: colMin !== null && colMax !== null,
      reason: colMin !== null && colMax !== null ? 'H_COL_MIN/H_COL_MAX were read.' : 'Unavailable: collective min/max parameters not read.',
    },
    {
      id: 'rsc-setup', available: hasFunction(31),
      reason: hasFunction(31) ? 'HeliRSC function assignment was read.' : 'Unavailable: no HeliRSC (31) servo assignment read.',
    },
  ];
  return { checks, options };
}
