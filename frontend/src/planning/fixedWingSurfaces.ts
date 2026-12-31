// Fixed-wing surface validation. This repo's bundled metadata is Copter,
// whose SERVO function table has no aileron/elevator/rudder ids, so surface
// identity is taken from function NAME strings the caller derives from the
// vehicle's own metadata (never invented numeric ids). An optional numeric
// table may be supplied by the caller; values are then used as given.

import { parseServoOutputs, type ParamValues } from './servoConfig.ts';

export type SurfaceKind = 'aileron' | 'elevator' | 'rudder' | 'flap' | 'elevon' | 'v-tail' | 'other';

const NAME_RULES: Array<[RegExp, SurfaceKind]> = [
  [/elevon/i, 'elevon'],
  [/v[- ]?tail|vtail/i, 'v-tail'],
  [/aileron|ail/i, 'aileron'],
  [/elevator|elev/i, 'elevator'],
  [/rudder|rud/i, 'rudder'],
  [/flap|spoiler/i, 'flap'],
];

export function classifySurfaceFunctionName(name: string | null | undefined): SurfaceKind {
  if (!name) return 'other';
  for (const [re, kind] of NAME_RULES) if (re.test(name)) return kind;
  return 'other';
}

export interface SurfaceAssignment {
  channel: number;
  bank: string;
  functionId: number | null;
  functionName: string | null;
  kind: SurfaceKind;
  min: number | null;
  max: number | null;
  trim: number | null;
  reversed: boolean | null;
}

export interface SurfaceIssue { code: string; severity: 'error' | 'warning'; channel: number | null; message: string }

export function evaluateFixedWingSurfaces(
  params: ParamValues,
  opts: { functionNames?: Readonly<Record<number, string>> } = {},
): { surfaces: SurfaceAssignment[]; issues: SurfaceIssue[] } {
  const issues: SurfaceIssue[] = [];
  const outputs = parseServoOutputs(params, { functionNames: opts.functionNames });
  const surfaces: SurfaceAssignment[] = outputs
    .filter((o) => o.functionId !== null && o.functionId !== 0)
    .map((o) => ({
      channel: o.channel, bank: o.bank, functionId: o.functionId,
      functionName: o.functionName ?? null, kind: classifySurfaceFunctionName(o.functionName),
      min: o.min, max: o.max, trim: o.trim, reversed: o.reversed,
    }));

  const kinds = new Set(surfaces.map((s) => s.kind));
  const hasElevon = kinds.has('elevon');
  const hasVTail = kinds.has('v-tail');
  if (!surfaces.length)
    issues.push({ code: 'no-surface-evidence', severity: 'warning', channel: null, message: 'No assigned surface functions were read; surface setup unverified.' });
  if (!hasElevon && !kinds.has('aileron'))
    issues.push({ code: 'no-roll-surface', severity: 'warning', channel: null, message: 'No aileron or elevon assignment read; roll surface unverified.' });
  if (!hasElevon && !hasVTail && !kinds.has('elevator'))
    issues.push({ code: 'no-pitch-surface', severity: 'warning', channel: null, message: 'No elevator/elevon/V-tail assignment read; pitch surface unverified.' });
  if (!hasElevon && !hasVTail && !kinds.has('rudder'))
    issues.push({ code: 'no-yaw-surface', severity: 'warning', channel: null, message: 'No rudder/elevon/V-tail assignment read; yaw surface unverified.' });

  for (const s of surfaces) {
    if (s.min !== null && s.max !== null && s.min >= s.max)
      issues.push({ code: 'travel-invalid', severity: 'error', channel: s.channel, message: `ch${s.channel} (${s.functionName ?? s.kind}): MIN (${s.min}) must be < MAX (${s.max}).` });
    if (s.trim !== null && s.min !== null && s.max !== null && (s.trim < s.min || s.trim > s.max))
      issues.push({ code: 'trim-out-of-range', severity: 'error', channel: s.channel, message: `ch${s.channel} (${s.functionName ?? s.kind}): TRIM (${s.trim}) outside travel [${s.min}, ${s.max}].` });
    if (s.functionName === null)
      issues.push({ code: 'surface-name-unknown', severity: 'warning', channel: s.channel, message: `ch${s.channel}: function id ${s.functionId} has no caller-supplied name; kind unverified.` });
  }

  // Same named surface on multiple channels is expected only for paired
  // ailerons/flaps/elevons; identical rudder/elevator ids are an error via
  // the duplicate-function rule in servoConfig, surfaced here as warnings.
  const byName = new Map<string, SurfaceAssignment[]>();
  for (const s of surfaces) if (s.functionName) byName.set(s.functionName, [...(byName.get(s.functionName) ?? []), s]);
  for (const [name, group] of byName)
    if (group.length > 1)
      issues.push({ code: 'duplicate-surface-name', severity: 'warning', channel: null, message: `Function name "${name}" assigned ${group.length} times; confirm intentional pairing.` });

  return { surfaces, issues };
}
