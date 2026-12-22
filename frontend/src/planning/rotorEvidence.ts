import type { Fields } from '../contracts.ts';
// Sensor channel N must be physically attached to rotor position N. Positive is
// clockwise viewed from above. No inference of shaft direction from ESC sign.
export function parseTachometer(text: string, count: number) {
  if (text.length > 2_000_000) throw Error('Split sensor logs into smaller files.');
  const lines = text.trim().split(/\r?\n/);
  if (lines[0] !== ['unix_ms', ...Array.from({ length: count }, (_, i) => 'rpm' + (i + 1))].join(','))
    throw Error('Check CSV timestamp and rotor columns.');
  let previous = 0;
  return lines.slice(1).map((line: string) => {
    const fields = line.split(',');
    if (fields.length !== count + 1 || fields.some((x: string) => !x.trim() || !Number.isFinite(Number(x))))
      throw Error('Invalid or missing sensor data.');
    const [time, ...rpm] = fields.map(Number);
    if (
      time === undefined ||
      !Number.isSafeInteger(time) ||
      time <= previous ||
      rpm.some((n: number) => Math.abs(n) > 200000)
    )
      throw Error('Check timestamps and RPM units.');
    previous = time;
    return { time, rpm };
  });
}

type TachometerFrame = ReturnType<typeof parseTachometer>[number];
export function observeRotor(rows: Fields[], pulse: Fields, frames: TachometerFrame[]) {
  if (!pulse.match || pulse.end - pulse.start !== 1000) throw Error('Check output response first.');
  const window = frames.filter((f: TachometerFrame) => f.time >= pulse.start - 400 && f.time <= pulse.end + 900);
  const before = window.filter((f: TachometerFrame) => f.time < pulse.start);
  const active = window.filter((f: TachometerFrame) => f.time >= pulse.start + 150 && f.time <= pulse.end - 100);
  const after = window.filter((f: TachometerFrame) => f.time >= pulse.end + 500);
  if (
    before.length < 3 ||
    active.length < 6 ||
    after.length < 3 ||
    window.some(
      (f: TachometerFrame, i: number) =>
        f.rpm.length !== rows.length ||
        !f.rpm.every(Number.isFinite) ||
        (i && (f.time <= window[i - 1]!.time || f.time - window[i - 1]!.time > 160)),
    )
  )
    throw Error('Require continuous synchronized signed RPM at 10 Hz or faster.');
  if ([...before, ...after].some((f) => f.rpm.some((n: number) => Math.abs(n) > 15)))
    throw Error('Motion before the pulse or after coast-down. Inspect the installation.');
  const moving = rows.filter((_: unknown, i: number) =>
    window.some((f: TachometerFrame) => Math.abs(f.rpm[i]!) > 30),
  );
  if (moving.length !== 1) throw Error('Expected exactly one moving physical rotor.');
  const physical = moving[0]!.motor,
    index = physical - 1;
  const direction = active[0]!.rpm[index]! > 0 ? 'CW' : 'CCW',
    sign = direction === 'CW' ? 1 : -1;
  if (
    active.some((f: TachometerFrame) => f.rpm[index]! * sign < 60) ||
    window.some((f: TachometerFrame) => f.rpm[index]! * sign < -30)
  )
    throw Error('Unstable or conflicting rotation.');
  const expected = moving[0]!.direction;
  return {
    physical,
    direction,
    expected,
    locationMatches: physical === pulse.motor,
    directionMatches: expected ? direction === expected : null,
  };
}

export function reviewRotors(plan: Fields, pulses: Record<number, Fields>, text: string) {
  const frames = parseTachometer(text, plan.rows.length);
  const used = new Set();
  const rows: Fields[] = plan.rows;
  const evidence = rows.map((row: Fields) => {
    const pulse = pulses[row.motor];
    if (!pulse || pulse.revision !== plan.revision || pulse.motor !== row.motor || pulse.channel !== row.channel)
      throw Error('Repeat missing or outdated tests.');
    const observation = observeRotor(plan.rows, pulse, frames);
    if (used.has(observation.physical)) throw Error('Two outputs map to one rotor. Check sensor placement.');
    used.add(observation.physical);
    return { ...pulse, ...observation };
  });
  return evidence;
}
