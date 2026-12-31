import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';
import { GcsError, type VehicleKey } from '../models/index.js';
import type { GcsBackendApi } from './index.js';
import { createHash } from 'node:crypto';

function requireEvidence(test: unknown, why: string): asserts test {
  if (!test) throw new GcsError('PRECONDITION_FAILED', why);
}
type Direction = 'CW' | 'CCW' | null;
// ArduPilot public motor diagrams (verified against AP_MotorsMatrix.cpp).
// Stations run clockwise from test A.
// Motors in motor-number order, motor -> test position (A=1), positions in
// test order, then CCW motor numbers (null when the frame does not define
// rotor spin direction). CoaxCopter drives outputs 5 (CCW) and 6 (CW) only;
// outputs 1-4 are control actuators (AP_MotorsCoax.cpp).
type Layout = { motors: number[]; testByMotor: number[]; positionsByTest: string[]; ccw: number[] | null };
const layouts: Record<string, Layout> = {
  '1/0': { motors: [1, 2, 3, 4], testByMotor: [2, 4, 1, 3], positionsByTest: ['Front', 'Right', 'Rear', 'Left'], ccw: [1, 2] },
  '1/1': { motors: [1, 2, 3, 4], testByMotor: [1, 3, 4, 2], positionsByTest: ['Front right', 'Rear right', 'Rear left', 'Front left'], ccw: [1, 2] },
  '1/3': { motors: [1, 2, 3, 4], testByMotor: [1, 3, 4, 2], positionsByTest: ['Front right', 'Rear right', 'Rear left', 'Front left'], ccw: [3, 4] },
  '2/0': { motors: [1, 2, 3, 4, 5, 6], testByMotor: [1, 4, 5, 2, 6, 3], positionsByTest: ['Front', 'Front right', 'Rear right', 'Rear', 'Rear left', 'Front left'], ccw: [2, 4, 5] },
  '2/1': { motors: [1, 2, 3, 4, 5, 6], testByMotor: [2, 5, 6, 3, 1, 4], positionsByTest: ['Front right', 'Right', 'Rear right', 'Rear left', 'Left', 'Front left'], ccw: [2, 4, 5] },
  '3/0': { motors: [1, 2, 3, 4, 5, 6, 7, 8], testByMotor: [1, 5, 2, 4, 8, 6, 7, 3], positionsByTest: ['Front', 'Front right', 'Right', 'Rear right', 'Rear', 'Rear left', 'Left', 'Front left'], ccw: [1, 2, 7, 8] },
  '3/1': { motors: [1, 2, 3, 4, 5, 6, 7, 8], testByMotor: [1, 5, 2, 4, 8, 6, 7, 3], positionsByTest: ['Front right inner', 'Front right outer', 'Rear right outer', 'Rear right inner', 'Rear left inner', 'Rear left outer', 'Front left outer', 'Front left inner'], ccw: [1, 2, 7, 8] },
  '4/0': { motors: [1, 2, 3, 4, 5, 6, 7, 8], testByMotor: [1, 7, 5, 3, 8, 2, 4, 6], positionsByTest: ['Front upper', 'Front lower', 'Right upper', 'Right lower', 'Rear upper', 'Rear lower', 'Left upper', 'Left lower'], ccw: [2, 4, 6, 8] },
  '4/1': { motors: [1, 2, 3, 4, 5, 6, 7, 8], testByMotor: [1, 7, 5, 3, 8, 2, 4, 6], positionsByTest: ['Front right upper', 'Front right lower', 'Rear right upper', 'Rear right lower', 'Rear left upper', 'Rear left lower', 'Front left upper', 'Front left lower'], ccw: [2, 4, 6, 8] },
  '5/0': { motors: [1, 2, 3, 4, 5, 6], testByMotor: [2, 5, 6, 4, 1, 3], positionsByTest: ['Front right top', 'Front right bottom', 'Rear top', 'Rear bottom', 'Front left top', 'Front left bottom'], ccw: [1, 3, 6] },
  '5/10': { motors: [1, 2, 3, 4, 5, 6], testByMotor: [1, 2, 3, 4, 5, 6], positionsByTest: ['Front right top', 'Front right bottom', 'Rear top', 'Rear bottom', 'Front left top', 'Front left bottom'], ccw: [2, 4, 6] },
  // AP_MotorsMatrix.cpp (Copter-4.6.3) MOTOR_FRAME_TYPE_Y6F:
  // M1 rear top CCW (test 3), M2 front right top CCW (test 1), M3 front left top CCW (test 5),
  // M4 rear bottom CW (test 4), M5 front right bottom CW (test 2), M6 front left bottom CW (test 6).
  '5/11': { motors: [1, 2, 3, 4, 5, 6], testByMotor: [3, 1, 5, 4, 2, 6], positionsByTest: ['Front right top', 'Front right bottom', 'Rear top', 'Rear bottom', 'Front left top', 'Front left bottom'], ccw: [1, 2, 3] },
  '7/0': { motors: [1, 2, 4], testByMotor: [1, 4, 2], positionsByTest: ['Front right', 'Rear', '', 'Front left'], ccw: null },
  '9/0': { motors: [5, 6], testByMotor: [5, 6], positionsByTest: ['', '', '', '', 'Motor 5 (CCW)', 'Motor 6 (CW)'], ccw: [5] },
};
function layoutFor(frameClass: number, frameType: number | undefined): Layout | undefined {
  if (frameClass === 5) {
    if (frameType === undefined) return undefined;
    if (frameType === 10) return layouts['5/10'];
    if (frameType === 11) return layouts['5/11'];
    return layouts['5/0'];
  }
  if (frameClass === 7) {
    if (frameType === undefined || frameType === 6) return undefined;
    return layouts['7/0'];
  }
  if (frameClass === 9) return layouts['9/0'];
  return frameType === undefined ? undefined : layouts[frameClass + '/' + frameType];
}
export function motorLayout(px: boolean, params: Record<string, number>) {
  const frameType = typeof params.FRAME_TYPE === 'number' ? params.FRAME_TYPE : undefined;
  const layout = px ? undefined : layoutFor(params.FRAME_CLASS!, frameType);
  const ids = px
    ? Array.from({ length: 12 }, (_, i) => 101 + i)
    : [33, 34, 35, 36, 37, 38, 39, 40, 82, 83, 84, 85];
  const rows = Object.entries(params)
    .flatMap(([name, value]) => {
      const match = (px ? /^PWM_(MAIN|AUX)_FUNC(\d+)$/ : /^SERVO(\d+)_FUNCTION$/).exec(name);
      if (!match || !ids.includes(value)) return [];
      const motor = ids.indexOf(value) + 1,
        channel = Number(match.at(-1));
      requireEvidence(
        channel >= 1 && channel <= 16 && (!px || match[1] === 'MAIN'),
        'Automatic identification requires outputs 1–16 on a single MAIN bank',
      );
      let direction: Direction = null,
        position = 'Motor ' + motor,
        test = motor;
      if (px) {
        const prefix = 'CA_ROTOR' + (motor - 1) + '_';
        const [x, y, km] = ['PX', 'PY', 'KM'].map((s) => params[prefix + s]);
        if (Number.isFinite(x) && Number.isFinite(y)) position = 'X ' + x!.toFixed(2) + ' · Y ' + y!.toFixed(2);
        if (km && Number.isFinite(km)) direction = km > 0 ? 'CCW' : 'CW';
      } else {
        requireEvidence(layout && layout.motors.includes(motor), 'Select a supported Quad, Hexa, Octa, OctoQuad, Y6, Tri or Coax layout');
        const index = layout.motors.indexOf(motor);
        test = layout.testByMotor[index]!;
        position = layout.positionsByTest[test - 1]!;
        direction = layout.ccw === null ? null : layout.ccw.includes(motor) ? 'CCW' : 'CW';
      }
      return [{ name, channel, motor, test, position, direction, fn: value }];
    })
    .sort((a, b) => a.motor - b.motor);
  requireEvidence(
    rows.length === (px ? params.CA_ROTOR_COUNT : layout?.motors.length) &&
      rows.length >= 2 &&
      rows.every((r, i) => r.motor === (px ? i + 1 : layout!.motors[i])),
    'Sync one unique output for every rotor',
  );
  requireEvidence(!px || !params.CA_R_REV, 'Reversible motors require manual inspection');
  return rows;
}

export type OutputSample = { time: number; values: number[] };
export function identifyOutput(samples: OutputSample[], start: number, channels: number[]) {
  const before = samples.filter((s) => s.time < start && s.time >= start - 800);
  const active = samples.filter((s) => s.time >= start + 100 && s.time <= start + 950);
  const after = samples.filter((s) => s.time >= start + 1300 && s.time <= start + 2200);
  requireEvidence(
    [before, active, after].every((set) => new Set(set.map((s) => s.time)).size >= 2),
    'Insufficient distinct before, pulse or return samples',
  );
  const peaks = channels.flatMap((channel, i) => {
    const read = (s: OutputSample) => s.values[i]!;
    requireEvidence(
      samples.every((s) => Number.isFinite(read(s)) && read(s) >= 0 && read(s) <= 2500),
      'Invalid motor output measurement',
    );
    const idle = before.map(read),
      base = Math.max(...idle);
    requireEvidence(
      base - Math.min(...idle) <= 5 && after.every((s) => Math.abs(read(s) - base) <= 5),
      'Motor output unstable or did not return to idle',
    );
    const pulse = active.map(read);
    if (samples.every((s) => Math.abs(read(s) - base) <= 5)) return [];
    const rising = active.filter((s) => read(s) - base >= 20);
    requireEvidence(
      rising.length >= 2 && rising.at(-1)!.time - rising[0]!.time >= 150 && pulse.every((n) => n >= base - 5),
      'Unstable motor response',
    );
    return [{ channel, idleUs: base, peakUs: Math.max(...pulse) }];
  });
  requireEvidence(peaks.length === 1, 'Expected exactly one responding motor output');
  return peaks[0]!;
}

export function identificationPlan(g: GcsBackendApi, key: VehicleKey) {
  const v = g.vehicles.getVehicle(key);
  requireEvidence(
    v.connectionStatus === 'connected' &&
      v.heartbeatAgeMs < 2000 &&
      v.armed === false &&
      v.identity.trusted &&
      g.vehicles.getActiveVehicle()?.identity.vehicleKey === key,
    'Select a trusted, disarmed controller with fresh telemetry',
  );
  requireEvidence(!g.calibration.listSessions(key).some((s) => s.endedAtMs === null), 'Finish calibration first');
  const px = v.identity.firmwareFamily === 'px4';
  requireEvidence(
    (px || v.identity.firmwareFamily === 'ardupilot') && [2, 3, 13, 14, 15, 29, 35].includes(v.identity.mavType),
    'Select a supported multicopter',
  );
  const params = g.parameters.listParameters(key);
  requireEvidence(
    params.length > 0 && params.every((p, i) => p.index === i && p.count === params.length),
    'Full parameter sync required',
  );
  const rows = motorLayout(px, Object.fromEntries(params.map((p) => [p.name, p.value])));
  const revision = createHash('sha256')
    .update(
      JSON.stringify([
        key,
        v.firstSeenAtMs,
        rows,
        params.filter((p) => /^(CA_|MOT_|SERVO|PWM_|FRAME_)/.test(p.name)).map((p) => [p.name, p.value]),
      ]),
    )
    .digest('hex');
  return { rows, revision, firstSeenAtMs: v.firstSeenAtMs };
}

const request = z.strictObject({
  revision: z.string().length(64),
  motor: z.int().min(1).max(12),
  propellersRemoved: z.literal(true),
  secured: z.literal(true),
  auth: z.strictObject({ actor: z.string().min(1).max(128), authorized: z.literal(true) }),
});
export async function identifyMotor(g: GcsBackendApi, key: VehicleKey, input: unknown) {
  const body = request.parse(input);
  const plan = identificationPlan(g, key);
  const row = plan.rows.find((r) => r.motor === body.motor);
  requireEvidence(
    row && plan.revision === body.revision,
    'Controller or assignments changed. Restart identification.',
  );
  const channels = plan.rows.map((r) => r.channel);
  const samples: OutputSample[] = [];
  const seen = new Set<number>();
  const capture = () => {
    const v = g.vehicles.getVehicle(key);
    requireEvidence(
      v.firstSeenAtMs === plan.firstSeenAtMs &&
        v.connectionStatus === 'connected' &&
        v.identity.trusted &&
        v.heartbeatAgeMs < 2200 &&
        g.vehicles.getActiveVehicle()?.identity.vehicleKey === key,
      'Controller changed or disconnected',
    );
    const msg = g.inspector.snapshot(key).find((m) => m.id === 36);
    if (!msg || msg.ageMs > 400 || msg.fields.port !== 0 || seen.has(msg.receivedAtMs)) return;
    seen.add(msg.receivedAtMs);
    samples.push({
      time: msg.receivedAtMs,
      values: channels.map((c) => Number(msg.fields['servo' + c + '_raw'])),
    });
  };
  const prepare = async () => {
    // This endpoint never queues the next motor. FlightControl enforces both output policies.
    for (let i = 0; i < 12; i++) {
      capture();
      await wait(50);
    }
    requireEvidence(
      samples.length >= 3 &&
        Date.now() - samples.at(-1)!.time <= 250 &&
        samples.every((s) =>
          s.values.every(
            (n, i) => Number.isFinite(n) && n >= 0 && n <= 1100 && Math.abs(n - samples[0]!.values[i]!) <= 5,
          ),
        ),
      'Need stable disarmed SERVO_OUTPUT_RAW at 8 Hz or more',
    );
    requireEvidence(identificationPlan(g, key).revision === plan.revision, 'Controller changed before test');
  };
  const rpm = new Map<number, number>();
  let start = 0;
  // Collect during the command wait as well as after it. A slow ACK must not
  // consume the pulse. Errors are caught immediately and reported below.
  let observation: Promise<void> | undefined;
  let failure: unknown;
  let cancelled = false;
  const observe = async () => {
    while (!cancelled && Date.now() - start < 2100) {
      capture();
      const m = g.telemetry.getSnapshot(key).escTelemetry[row.motor - 1];
      if (
        m?.freshness === 'current' &&
        m.validity === 'valid' &&
        m.receivedAtMs > start &&
        m.receivedAtMs <= start + 1000 &&
        m.value?.rpm != null
      )
        rpm.set(m.receivedAtMs, m.value.rpm);
      await wait(40);
    }
  };
  try {
    const ack = await g.flightControl.testMotor(
      key,
      { motor: row.test, percent: 5, durationMs: 1000, propellersRemoved: true },
      body.auth,
      {
        prepare,
        dispatch(time) {
          start = time;
          observation = observe().catch(error => { failure = error; });
        },
      },
    );
    requireEvidence(ack.accepted, ack.message);
    await observation;
    if (failure) throw failure;
  } finally {
    cancelled = true;
  }
  requireEvidence(
    identificationPlan(g, key).revision === plan.revision,
    'Controller changed after test. Inspect outputs.',
  );
  const observed = identifyOutput(samples, start, channels);
  const speed = [...rpm.values()].filter((n) => Number.isFinite(n) && Math.abs(n) > 20);
  const sign =
    speed.length >= 2 && speed.every((n) => Math.sign(n) === Math.sign(speed[0]!)) ? Math.sign(speed[0]!) : null;
  return {
    revision: plan.revision,
    motor: row.motor,
    test: row.test,
    start,
    end: start + 1000,
    expectedChannel: row.channel,
    ...observed,
    match: observed.channel === row.channel,
    peakRpm: speed.length ? Math.max(...speed.map(Math.abs)) : null,
    // Signed ESC RPM at peak magnitude, only when every usable sample agreed
    // on sign. The sign convention belongs to the ESC, not this GCS: callers
    // must state it before interpreting direction.
    signedPeakRpm: sign == null || !speed.length ? null : speed.reduce((best, n) => (Math.abs(n) > Math.abs(best) ? n : best), speed[0]!),
    escRotation: sign == null ? null : sign > 0 ? 'forward' : 'reverse',
  };
}
