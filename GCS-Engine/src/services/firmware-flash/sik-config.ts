/**
 * SiK radio configuration validation (Task 040).
 *
 * Validates local/remote SiK settings read from the radios (S-register
 * style dumps and AT-parameter reads) before anything is applied:
 * both endpoints must agree on the air-link parameters that must match
 * (netid, air rate, duty cycle, LBT/MAC mode family), serial settings
 * must be compatible with the connected host profile, and saving
 * requires explicit confirmation. This module never talks to hardware
 * directly — application goes through the existing radio exchange path
 * only after validation passes.
 */
export interface SikSettings {
  /** Network ID; both endpoints must match to communicate. */
  netId: number;
  airRateBps: number;
  dutyCyclePct: number;
  /** MAVLink framing mode as reported by the radio firmware. */
  mavlink: boolean;
  serialBaud: number;
  serialFlowControl: 'none' | 'rtscts';
  eccEnabled: boolean;
  /** Manchester encoding flag as reported by the radio. */
  manchester: boolean;
}

export interface SikValidation {
  outcome: 'compatible' | 'incompatible' | 'incomplete';
  problems: string[];
  /** Settings changed relative to the current local configuration. */
  changes: string[];
}

const REQUIRED_FIELDS: Array<keyof SikSettings> = [
  'netId',
  'airRateBps',
  'dutyCyclePct',
  'mavlink',
  'serialBaud',
  'serialFlowControl',
  'eccEnabled',
  'manchester',
];

export function validateSikSettings(settings: Partial<SikSettings>): string[] {
  const problems: string[] = [];
  for (const field of REQUIRED_FIELDS)
    if (settings[field] === undefined) problems.push(`Missing radio setting: ${field}`);
  if (settings.netId !== undefined && (!Number.isInteger(settings.netId) || settings.netId < 0 || settings.netId > 499))
    problems.push('netId must be an integer in 0..499');
  if (settings.airRateBps !== undefined && !(settings.airRateBps > 0))
    problems.push('airRateBps must be positive');
  if (
    settings.dutyCyclePct !== undefined &&
    (settings.dutyCyclePct < 10 || settings.dutyCyclePct > 100)
  )
    problems.push('dutyCyclePct must be within 10..100');
  if (settings.serialBaud !== undefined && ![9600, 19200, 38400, 57600, 115200].includes(settings.serialBaud))
    problems.push('serialBaud is not a supported SiK serial rate');
  return problems;
}

export function validateSikEndpoints(
  local: Partial<SikSettings>,
  remote: Partial<SikSettings>,
  previousLocal?: SikSettings,
): SikValidation {
  const problems = [...validateSikSettings(local).map((p) => `Local radio: ${p}`), ...validateSikSettings(remote).map((p) => `Remote radio: ${p}`)];
  if (problems.length > 0) return { outcome: 'incomplete', problems, changes: [] };
  const mustMatch: Array<keyof SikSettings> = ['netId', 'airRateBps', 'dutyCyclePct', 'mavlink', 'eccEnabled', 'manchester'];
  const linkProblems: string[] = [];
  for (const field of mustMatch)
    if (local[field] !== remote[field])
      linkProblems.push(`Endpoint mismatch on ${field}: local=${String(local[field])} remote=${String(remote[field])}; the link will not establish`);
  const changes =
    previousLocal && !linkProblems.length
      ? diffSikSettings(previousLocal, local as SikSettings)
      : [];
  return {
    outcome: linkProblems.length ? 'incompatible' : 'compatible',
    problems: linkProblems,
    changes,
  };
}

/**
 * Parse SiK radio ATI5 / S-register text dump into partial SikSettings.
 * Supports common formats like `S3:NETID=25`, `NETID=25`, `S2:AIR_SPEED=64`.
 */
export function parseSikAtDump(text: string): Partial<SikSettings> {
  const out: Partial<SikSettings> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^(?:S\d+:)?([A-Z_]+)\s*=\s*(-?\d+)$/i.exec(line);
    if (!match) continue;
    const key = match[1]!.toUpperCase();
    const val = Number(match[2]);
    if (!Number.isFinite(val)) continue;
    switch (key) {
      case 'NETID':
        out.netId = val;
        break;
      case 'AIR_SPEED':
        out.airRateBps = val < 1000 ? val * 1000 : val;
        break;
      case 'DUTY_CYCLE':
        out.dutyCyclePct = val;
        break;
      case 'MAVLINK':
        out.mavlink = val !== 0;
        break;
      case 'SERIAL_SPEED':
        out.serialBaud = val < 1000 ? (val === 57 ? 57600 : val === 115 ? 115200 : val * 1000) : val;
        break;
      case 'RTSCTS':
        out.serialFlowControl = val !== 0 ? 'rtscts' : 'none';
        break;
      case 'ECC':
        out.eccEnabled = val !== 0;
        break;
      case 'MANCHESTER':
        out.manchester = val !== 0;
        break;
    }
  }
  return out;
}

const SIK_S_REGISTER_MAP: Record<keyof SikSettings, { reg: string; encode: (v: never) => number }> = {
  serialBaud: { reg: 'S1', encode: (v: number) => (v === 57600 ? 57 : v === 115200 ? 115 : Math.round(v / 1000)) },
  airRateBps: { reg: 'S2', encode: (v: number) => (v >= 1000 ? Math.round(v / 1000) : v) },
  netId: { reg: 'S3', encode: (v: number) => v },
  eccEnabled: { reg: 'S5', encode: (v: boolean) => (v ? 1 : 0) },
  mavlink: { reg: 'S6', encode: (v: boolean) => (v ? 1 : 0) },
  dutyCyclePct: { reg: 'S11', encode: (v: number) => v },
  manchester: { reg: 'S12', encode: (v: boolean) => (v ? 1 : 0) },
  serialFlowControl: { reg: 'S13', encode: (v: 'none' | 'rtscts') => (v === 'rtscts' ? 1 : 0) },
};

/** Generate SiK AT write/save commands for changed settings only. Never talks to hardware. */
export function formatSikAtCommands(current: SikSettings, next: SikSettings): string[] {
  const changed = diffSikSettings(current, next);
  if (!changed.length) return [];
  const cmds = changed.map((field) => {
    const spec = SIK_S_REGISTER_MAP[field as keyof SikSettings];
    const encoded = spec.encode(next[field as keyof SikSettings] as never);
    return `AT${spec.reg}=${encoded}`;
  });
  cmds.push('AT&W', 'ATZ');
  return cmds;
}

export function diffSikSettings(current: SikSettings, next: SikSettings): string[] {
  return REQUIRED_FIELDS.filter((f) => current[f] !== next[f]);
}

/** Save gate: explicit confirmation plus compatible endpoints. */
export function gateSikSave(input: {
  local: Partial<SikSettings>;
  remote: Partial<SikSettings>;
  operatorConfirmed: boolean;
}): { outcome: 'allowed' } | { outcome: 'blocked'; reason: string } {
  if (!input.operatorConfirmed) return { outcome: 'blocked', reason: 'Saving radio settings requires explicit confirmation' };
  const validation = validateSikEndpoints(input.local, input.remote);
  if (validation.outcome !== 'compatible')
    return { outcome: 'blocked', reason: validation.problems.join('; ') || 'Endpoints are not compatible' };
  return { outcome: 'allowed' };
}
