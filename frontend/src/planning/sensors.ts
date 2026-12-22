import type { Fields } from '../contracts.ts';
// Stationary bench screening only. No inference of flight readiness.
const current = (m: Fields | undefined) => (m?.validity === 'valid' && m.freshness === 'current' ? m.value : null);
const flags = ['Gyroscope', 'Accelerometer', 'Magnetometer', 'Absolute pressure', 'Differential pressure', 'GPS'];
export function sensorReport(frames: Fields[]) {
  const last = frames.at(-1);
  const health = current(last?.systemHealth);
  const checks = flags.map((name, i) => {
    const mask = 1 << i;
    return {
      name,
      state: !health
        ? 'Unknown'
        : !(health.sensorsPresent & mask)
          ? 'Not reported'
          : !(health.sensorsEnabled & mask)
            ? 'Disabled'
            : health.sensorsHealth & mask
              ? 'Firmware healthy'
              : 'Firmware fault',
    };
  });
  const imus = Object.entries<Fields>(last?.imu ?? {}).map(([id, m]) => {
    const row = { name: m.sourceMessage + ' #' + id };
    if (!current(m)) return { ...row, state: 'No fresh data' };
    if (!m.units?.startsWith('m/s^2,rad/s,gauss')) return { ...row, state: 'Unscaled data' };
    const samples = [
      ...new Map(
        frames.flatMap((f: Fields) => {
          const sample = f.imu?.[id];
          if (
            !current(sample) ||
            sample.sourceMessage !== m.sourceMessage ||
            sample.units !== m.units ||
            sample.vehicleKey !== m.vehicleKey
          )
            return [];
          const age = m.receivedAtMs - sample.receivedAtMs;
          if (!Number.isFinite(age) || age < 0 || age > 8000) return [];
          return [[sample.receivedAtMs, sample.value]];
        }),
      ).values(),
    ];
    if (samples.length < 5) return { ...row, state: 'Need 5 distinct samples', samples: samples.length };
    const norms = (k: string) =>
      samples.map((s) =>
        Array.isArray(s[k]) && s[k].length === 3 && s[k].every(Number.isFinite) ? Math.hypot(...s[k]) : NaN,
      );
    const a = norms('accelMS2'),
      w = norms('gyroRadS'),
      mag = norms('magGauss');
    const peak = Math.max(...w),
      deviation = Math.max(...a.map((x) => Math.abs(x - 9.80665)));
    const field = mag.at(-1);
    const ok = peak <= 0.1 && deviation <= 0.8;
    return {
      ...row,
      state: a.every((n) => n === 0)
        ? 'No usable acceleration · all zeros'
        : ok
          ? 'Stationary range'
          : 'Check motion or sensor',
      samples: samples.length,
      peak,
      deviation,
      field: field != null && field > 0 && Number.isFinite(field) ? field : null,
    };
  });
  const pressures = Object.entries<Fields>(last?.pressure ?? {}).map(([id, m]) => {
    const p = current(m);
    return {
      name: 'Pressure #' + id,
      state: !p
        ? 'No fresh data'
        : Number.isFinite(p.absPressureHpa) && p.absPressureHpa > 0
          ? 'Reading available'
          : 'Invalid pressure',
      absolute: p?.absPressureHpa,
      differential: p?.diffPressureHpa,
    };
  });
  return { checks, imus, pressures, pairs: compareSensors(frames) };
}

// Only compare matching scaled vectors from the same capture window.
export function compareSensors(frames: Fields[]) {
  const last = frames.at(-1),
    pairs = [];
  const ids = Object.keys(last?.imu ?? {});
  const vector = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  for (const [i, a] of ids.entries())
    for (const b of ids.slice(i + 1)) {
      const usedA = new Set(),
        usedB = new Set(),
        acc: number[] = [],
        gyro: number[] = [],
        mag: number[] = [];
      for (const f of [...frames].reverse()) {
        const x = f.imu?.[a],
          y = f.imu?.[b];
        if (
          !current(x) ||
          !current(y) ||
          !x.units?.startsWith('m/s^2,rad/s,gauss') ||
          x.units !== y.units ||
          x.vehicleKey !== y.vehicleKey ||
          x.vehicleKey !== last!.imu[a].vehicleKey ||
          usedA.has(x.receivedAtMs) ||
          usedB.has(y.receivedAtMs)
        )
          continue;
        if (
          ![x, y].every((m, j) => {
            const ref = last!.imu[j ? b : a],
              age = ref.receivedAtMs - m.receivedAtMs;
            return current(ref) && m.sourceMessage === ref.sourceMessage && age >= 0 && age <= 8000;
          }) ||
          Math.abs(x.receivedAtMs - y.receivedAtMs) > 250
        )
          continue;
        usedA.add(x.receivedAtMs);
        usedB.add(y.receivedAtMs);
        for (const [key, out] of [
          ['accelMS2', acc],
          ['gyroRadS', gyro],
          ['magGauss', mag],
        ] as const) {
          const u = x.value[key],
            v = y.value[key];
          if (
            vector(u) &&
            vector(v) &&
            (out === gyro || (Math.hypot(...u) > 0 && Math.hypot(...v) > 0)) &&
            (out !== mag || (Math.hypot(...u) > 0 && Math.hypot(...v) > 0))
          )
            out.push(Math.hypot(...u.map((n: number, k: number) => n - v[k])));
        }
      }
      const peak = (r: number[]) => (r.length >= 5 ? Math.max(...r) : null);
      const acceleration = peak(acc),
        rate = peak(gyro),
        field = peak(mag);
      pairs.push({
        name: a + ' ↔ ' + b,
        acceleration,
        rate,
        field,
        state:
          (acceleration ?? 0) > 0.8 || (rate ?? 0) > 0.05 || (field ?? 0) > 0.15
            ? 'Review disagreement'
            : [acceleration, rate, field].includes(null)
              ? 'Incomplete'
              : 'Within screening limits',
      });
    }
  return pairs;
}
