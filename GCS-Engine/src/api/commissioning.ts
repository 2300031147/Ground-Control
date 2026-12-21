import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError, type VehicleKey } from '../models/index.js';
import { previewSettings } from './settings.js';

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new GcsError('PRECONDITION_FAILED', reason);
}
function bench(g: GcsBackendApi, k: VehicleKey) {
  const v = g.vehicles.getVehicle(k);
  check(
    v.connectionStatus === 'connected' && v.heartbeatAgeMs < 2500 && v.armed === false && v.identity.trusted,
    'Fresh trusted disarmed controller required',
  );
  check(!g.calibration.listSessions(k).some((c) => c.endedAtMs === null), 'Finish the active calibration first');
  check(['ardupilot', 'px4'].includes(v.identity.firmwareFamily), 'Unsupported firmware');
  return v;
}
const axes = ['ROLL', 'PITCH', 'YAW', 'THROTTLE'] as const;
const capture = z.array(z.number().int().min(750).max(2250).nullable()).min(4).max(18);
type Pose = z.infer<typeof capture>;
export function stablePose(rows: Pose[]): Pose {
  check(
    rows.length >= 3 && rows.every((r) => r.length === rows[0]!.length),
    'Hold the controls still with the same receiver connected',
  );
  return rows[0]!.map((_, i) => {
    const samples = rows.map((r) => r[i]).filter((n): n is number => typeof n === 'number');
    if (!samples.length) return null;
    check(
      samples.length === rows.length && Math.max(...samples) - Math.min(...samples) <= 35,
      'Unstable RC channel ' + (i + 1) + '. Hold still and retry.',
    );
    return Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  });
}
export function inferRadio(input: unknown, px: boolean) {
  const rows = z.array(capture).length(9).parse(input),
    base = rows[0]!;
  check(
    rows.every((r) => r.length === base.length && r.every((n, j) => (n === null) === (base[j] === null))),
    'Receiver channels changed. Restart capture.',
  );
  const used = new Set<number>(),
    values: Record<string, number> = {};
  const mapping = axes.map((axis, i) => {
    const high = rows[i * 2 + 1]!,
      low = rows[i * 2 + 2]!;
    const moved = base.flatMap((b, j) =>
      b !== null && Math.max(Math.abs(high[j]! - b), Math.abs(low[j]! - b)) > 100 ? [j] : [],
    );
    check(moved.length === 1, axis + ' movement missing or mixed across channels. Repeat capture.');
    const j = moved[0]!,
      ch = j + 1;
    check(!used.has(ch), 'Duplicate channel for ' + axis);
    used.add(ch);
    const a = high[j]!,
      b = low[j]!,
      min = Math.min(a, b),
      max = Math.max(a, b),
      trim = base[j]!,
      reversed = a < b;
    check(max - min >= 600 && min >= 800 && max <= 2200 && min < 1400 && max > 1600, 'Check travel on ' + axis);
    if (axis === 'THROTTLE') {
      check(Math.abs(b - trim) < 50, 'Throttle must start and end at its low stop');
    } else
      check(
        Math.abs(trim - (min + max) / 2) <= 100 && trim - min >= 200 && max - trim >= 200,
        'Center ' + axis + ' before capture',
      );
    const prefix = 'RC' + ch + '_';
    values[(px ? 'RC_MAP_' : 'RCMAP_') + axis] = ch;
    values[prefix + 'MIN'] = min;
    values[prefix + 'MAX'] = max;
    // Throttle endpoints are captured separately from the centered axes.
    if (axis !== 'THROTTLE') values[prefix + 'TRIM'] = trim;
    values[prefix + (px ? 'REV' : 'REVERSED')] = px ? (reversed ? -1 : 1) : Number(reversed);
    return { axis, ch, min, max, trim: axis === 'THROTTLE' ? null : trim, reversed };
  });
  return { values, mapping };
}
type Capture = { since: number; firstSeen: number; rows: Pose[] };
const captures = new WeakMap<GcsBackendApi, Map<VehicleKey, Capture>>();
export async function radioStep(g: GcsBackendApi, k: VehicleKey, body: unknown) {
  const { step } = z.strictObject({ step: z.int().min(0).max(9) }).parse(body);
  const v = bench(g, k);
  const table = captures.get(g) ?? new Map<VehicleKey, Capture>();
  captures.set(g, table);
  if (step === 0) table.set(k, { since: Date.now(), firstSeen: v.firstSeenAtMs, rows: [] });
  const state = table.get(k);
  check(
    state &&
      state.firstSeen === v.firstSeenAtMs &&
      Date.now() - state.since < 300000 &&
      state.rows.length === step,
    'Capture expired or out of order. Restart.',
  );
  if (step === 9) {
    const { mapping, values } = inferRadio(state.rows, v.identity.firmwareFamily === 'px4');
    for (const { ch } of mapping) {
      const option = g.parameters.getParameter(k, 'RC' + ch + '_OPTION')?.value;
      check(!option, 'Channel ' + ch + ' has an auxiliary function. Review channel assignments.');
    }
    return { mapping, plan: previewSettings(g, k, values) };
  }
  const samples: Pose[] = [];
  const start = Date.now();
  let last = start;
  while (samples.length < 3 && Date.now() - start < 5000) {
    await delay(100);
    check(
      bench(g, k).firstSeenAtMs === state.firstSeen && table.get(k) === state && state.rows.length === step,
      'Session changed. Restart.',
    );
    const m = g.telemetry.getSnapshot(k).rcChannels;
    if (m.validity !== 'valid' || m.freshness !== 'current' || !m.value || m.receivedAtMs <= last) continue;
    last = m.receivedAtMs;
    const row = m.value.channels
      .slice(0, Math.min(m.value.chancount, 18))
      .map((v) => (v >= 750 && v <= 2250 ? v : null));
    if (row.filter((n) => n !== null).length >= 4) samples.push(capture.parse(row));
  }
  check(samples.length >= 3, 'Three fresh RC_CHANNELS frames required. Check receiver and telemetry.');
  const pose = stablePose(samples);
  state.rows.push(pose);
  return { step: step + 1, pose };
}

export function reassignMotors(functions: Record<string, number>, observations: number[], px: boolean) {
  const ids = px
    ? Array.from({ length: 12 }, (_, i) => 101 + i)
    : [33, 34, 35, 36, 37, 38, 39, 40, 82, 83, 84, 85];
  const motors = Object.entries(functions).filter(
    ([n, f]) => (px ? /^PWM_(MAIN|AUX)_FUNC\d+$/ : /^SERVO\d+_FUNCTION$/).test(n) && ids.includes(f),
  );
  check(
    motors.length >= 2 &&
      motors.length === observations.length &&
      new Set(motors.map(([, f]) => f)).size === motors.length,
    'Expected one unique assigned output per motor',
  );
  check(
    new Set(observations).size === motors.length &&
      observations.every((i) => Number.isInteger(i) && i >= 1 && i <= motors.length),
    'Identify each physical rotor exactly once',
  );
  const values: Record<string, number> = {};
  for (const [name, f] of motors) {
    const index = ids.indexOf(f);
    check(index < motors.length, 'Motor functions must be contiguous from motor 1');
    values[name] = ids[observations[index]! - 1]!;
  }
  return values;
}
export function motorPlan(g: GcsBackendApi, k: VehicleKey, body: unknown) {
  const v = bench(g, k);
  const { observations, outputs } = z
    .strictObject({ observations: z.array(z.int()).min(2).max(12), outputs: z.record(z.string(), z.int()) })
    .parse(body);
  const px = v.identity.firmwareFamily === 'px4';
  const params = g.parameters.listParameters(k);
  const functions = Object.fromEntries(params.map((p) => [p.name, p.value]));
  const values = reassignMotors(functions, observations, px);
  check(
    Object.keys(values).every((n) => functions[n] === outputs[n]),
    'Output assignments changed. Sync and repeat identification.',
  );
  if (px) check(functions.CA_ROTOR_COUNT === observations.length, 'Check configured rotor count');
  return previewSettings(g, k, values);
}
