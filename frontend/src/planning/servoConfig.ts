// Servo/output validation from SERVOx_* (ArduPilot) and PWM_MAIN/AUX_FUNCx
// (PX4) parameters actually read. Motor function ranges 33-40 and 82-89
// (ArduPilot) match actuators.ts. Duplicate non-zero functions and invalid
// ranges are errors; flight-critical duplicates are called out explicitly.

export type ParamValues = Readonly<Record<string, number | undefined>>;

export interface ServoOutput {
  channel: number;
  family: 'ardupilot' | 'px4';
  bank: 'SERVO' | 'MAIN' | 'AUX';
  functionId: number | null;
  functionName?: string | null;
  min: number | null;
  max: number | null;
  trim: number | null;
  dis?: number | null;
  fail?: number | null;
  reversed: boolean | null;
  presentParams: string[];
}

export interface ServoIssue {
  code: string;
  severity: 'error' | 'warning';
  channel: number | null;
  message: string;
}

const AP_SERVO_RE = /^SERVO(\d+)_(FUNCTION|MIN|MAX|TRIM|REVERSED)$/;
const PX4_PWM_RE = /^PWM_(MAIN|AUX)_(FUNC|MIN|MAX|DIS|FAIL)(\d+)$/;

export function parseServoOutputs(
  params: ParamValues,
  opts: { functionNames?: Readonly<Record<number, string>> } = {},
): ServoOutput[] {
  const byKey = new Map<string, ServoOutput>();
  const ensure = (family: ServoOutput['family'], bank: ServoOutput['bank'], channel: number): ServoOutput => {
    const key = `${family}:${bank}:${channel}`;
    let out = byKey.get(key);
    if (!out) {
      out = { channel, family, bank, functionId: null, functionName: null, min: null, max: null, trim: null, reversed: null, presentParams: [] };
      byKey.set(key, out);
    }
    return out;
  };
  const num = (n: string) => (typeof params[n] === 'number' && Number.isFinite(params[n] as number) ? (params[n] as number) : null);

  for (const name of Object.keys(params)) {
    const ap = AP_SERVO_RE.exec(name);
    if (ap) {
      const channel = Number(ap[1]);
      const field = ap[2]!;
      const out = ensure('ardupilot', 'SERVO', channel);
      out.presentParams.push(name);
      const v = num(name);
      if (field === 'FUNCTION') { out.functionId = v; out.functionName = v !== null ? (opts.functionNames?.[v] ?? null) : null; }
      else if (field === 'MIN') out.min = v;
      else if (field === 'MAX') out.max = v;
      else if (field === 'TRIM') out.trim = v;
      else if (field === 'REVERSED') out.reversed = v === null ? null : v !== 0;
      continue;
    }
    const px = PX4_PWM_RE.exec(name);
    if (px) {
      const out = ensure('px4', px[1] as 'MAIN' | 'AUX', Number(px[3]));
      out.presentParams.push(name);
      const v = num(name);
      if (px[2] === 'FUNC') { out.functionId = v; out.functionName = v !== null ? (opts.functionNames?.[v] ?? null) : null; }
      else if (px[2] === 'MIN') out.min = v;
      else if (px[2] === 'MAX') out.max = v;
      else if (px[2] === 'DIS') out.dis = v;
      else if (px[2] === 'FAIL') out.fail = v;
    }
  }
  return [...byKey.values()].sort((a, b) => a.family.localeCompare(b.family) || a.bank.localeCompare(b.bank) || a.channel - b.channel);
}

export function isMotorFunctionId(functionId: number, family: 'ardupilot' | 'px4'): boolean {
  if (family === 'ardupilot') return (functionId >= 33 && functionId <= 40) || (functionId >= 82 && functionId <= 89);
  return functionId >= 101 && functionId <= 112; // PX4 motor functions per actuators.ts
}

export function validateServoOutputs(outputs: ServoOutput[]): ServoIssue[] {
  const issues: ServoIssue[] = [];
  const byFunction = new Map<string, ServoOutput[]>();
  for (const o of outputs) {
    const label = `${o.family} ${o.bank} ch${o.channel}`;
    if (o.functionId !== null && o.functionId !== 0) {
      const key = `${o.family}:${o.functionId}`;
      byFunction.set(key, [...(byFunction.get(key) ?? []), o]);
    }
    if (o.functionId === null) {
      issues.push({ code: 'function-missing', severity: 'warning', channel: o.channel, message: `${label}: function parameter not read.` });
      continue;
    }
    if (o.functionId !== 0) {
      if (o.min === null || o.max === null)
        issues.push({ code: 'range-missing', severity: 'error', channel: o.channel, message: `${label}: MIN/MAX not read for an assigned function.` });
      else if (o.min >= o.max)
        issues.push({ code: 'range-invalid', severity: 'error', channel: o.channel, message: `${label}: MIN (${o.min}) must be < MAX (${o.max}).` });
      if (o.family === 'ardupilot' && o.trim !== null && o.min !== null && o.max !== null && (o.trim < o.min || o.trim > o.max))
        issues.push({ code: 'trim-out-of-range', severity: 'error', channel: o.channel, message: `${label}: TRIM (${o.trim}) outside [MIN ${o.min}, MAX ${o.max}].` });
      if (o.family === 'px4' && o.min !== null && o.max !== null) {
        if (typeof o.dis === 'number' && (o.dis < o.min || o.dis > o.max) && o.dis !== 0)
          issues.push({ code: 'dis-out-of-range', severity: 'warning', channel: o.channel, message: `${label}: DIS (${o.dis}) outside [MIN ${o.min}, MAX ${o.max}].` });
        if (typeof o.fail === 'number' && (o.fail < o.min || o.fail > o.max) && o.fail !== -1)
          issues.push({ code: 'fail-out-of-range', severity: 'warning', channel: o.channel, message: `${label}: FAIL (${o.fail}) outside [MIN ${o.min}, MAX ${o.max}].` });
      }
      if (o.reversed !== null && o.family !== 'ardupilot')
        issues.push({ code: 'reversal-unsupported-family', severity: 'warning', channel: o.channel, message: `${label}: reversal flag not modelled for this family.` });
    }
  }
  for (const [key, group] of byFunction) {
    if (group.length < 2) continue;
    const [, idStr] = key.split(':');
    const id = Number(idStr);
    const critical = group.some((o) => isMotorFunctionId(id, o.family));
    const channels = group.map((o) => `${o.bank} ch${o.channel}`).join(', ');
    issues.push({
      code: critical ? 'duplicate-flight-critical-function' : 'duplicate-function',
      severity: 'error', channel: null,
      message: `Function ${id} assigned ${group.length} times (${channels})${critical ? '; flight-critical/motor function' : ''}.`,
    });
  }
  return issues;
}
