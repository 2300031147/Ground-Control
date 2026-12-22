import type { Fields } from '../contracts.ts';
export function fresh(m: Fields | undefined, now = Date.now()) {
  const age = now - m?.receivedAtMs;
  return m && age >= 0 && age <= 2500 && m.validity === 'valid' && m.freshness === 'current' ? m.value : null;
}
export function scaleReading(
  frames: Fields[],
  id: number,
  field: string,
  scale: number,
  meter: number | string,
  now = Date.now(),
) {
  const min = field === 'currentA' ? 1 : 2;
  const readings = [
    ...new Map(
      frames.flatMap((f: Fields) => {
        const m = f.batteries?.[id],
          v = fresh(m, now);
        return v?.id === id && !v.faultBitmask ? [[m.receivedAtMs, v[field]]] : [];
      }),
    ).values(),
  ].slice(-3);
  if (readings.length !== 3 || readings.some((n) => !Number.isFinite(n) || n < min))
    throw Error('Need three fresh, fault-free readings above ' + min + (field === 'currentA' ? ' A' : ' V'));
  const mean = readings.reduce((a, b) => a + b) / 3;
  if (Math.max(...readings) - Math.min(...readings) > mean * 0.03)
    throw Error('Reading unstable. Repeat with steady load.');
  const ratio = Number(meter) / mean;
  if (!Number.isFinite(scale) || scale <= 0 || !(ratio >= 0.75 && ratio <= 1.25))
    throw Error('Check meter units, positive scale and monitor selection. Limit correction to ±25%.');
  return { mean, value: Math.round(scale * ratio * 1e6) / 1e6 };
}
export function detectSwitch(frames: Fields[]) {
  const rows = [
    ...new Map(frames.map((m: Fields) => [m.receivedAtMs, m.value.channels.slice(0, m.value.chancount)])).values(),
  ];
  if (rows.length < 6 || rows.some((r) => r.length !== rows[0].length))
    throw Error('Wait for six stable frames from the same receiver.');
  const changed: { channel: number; min: number; max: number }[] = [];
  rows[0].forEach((_: unknown, i: number) => {
    const samples = rows.map((r) => r[i]);
    if (samples.every((x) => x === 65535 || x === 0)) return;
    if (samples.some((n) => !Number.isFinite(n) || n < 750 || n > 2250)) throw Error('Invalid channel data');
    const min = Math.min(...samples),
      max = Math.max(...samples);
    if (max - min < 100) return;
    const stable = (x: number) =>
      samples.some((v, k) => Math.abs(v - x) < 40 && Math.abs(samples[k + 1] - x) < 40);
    if (max - min < 500 || !stable(min) || !stable(max))
      throw Error('Hold each switch position longer and keep sticks still.');
    changed.push({ channel: i + 1, min, max });
  });
  if (changed.length !== 1) throw Error('Move exactly one switch. Restart capture.');
  return changed[0];
}
export function auxChoices(params: Fields, ch: number, px: boolean) {
  const used = Object.entries(params).find(
    ([name, p]) => /^(RCMAP_\w+|RC_MAP_\w+|FLTMODE_CH|MODE_CH)$/.test(name) && p.value === ch,
  );
  if (used) throw Error('Already mapped to ' + used[0]);
  const key = 'RC' + ch + '_OPTION';
  if (params[key]?.value) throw Error('Channel already assigned. Review ' + key);
  if (px)
    return Object.keys(params)
      .filter((n) => /^RC_MAP_(AUX\d+|\w+_SW)$/.test(n) && params[n].value === 0 && !params[n].metadata?.readOnly)
      .map((n) => ({ label: n, values: { [n]: ch } }));
  return Object.entries(params[key]?.metadata?.enumValues ?? {})
    .filter(
      ([k]) =>
        Number(k) > 0 &&
        !Object.entries(params).some(([n, p]) => /^RC\d+_OPTION$/.test(n) && p.value === Number(k)),
    )
    .map(([k, label]) => ({ label, values: { [key]: Number(k) } }));
}
export function rcHealth(m: Fields, now?: number) {
  const h = fresh(m, now);
  if (!h || !(h.sensorsPresent & 65536) || !(h.sensorsEnabled & 65536)) return 'Unknown';
  return h.sensorsHealth & 65536 ? 'Healthy' : 'Fault';
}
export function receiverEvidence(events: Fields[]) {
  const last = events.at(-1)?.health;
  if (last === 'Fault') return 'Controller reports a receiver fault.';
  if (last !== 'Healthy') return 'Receiver state unknown. Check the telemetry link.';
  if (events.at(-2)?.health === 'Fault' && events.at(-3)?.health === 'Healthy')
    return 'Receiver fault and recovery observed. Review failsafe messages and settings.';
  return 'Healthy signal reported. No complete fault and recovery sequence.';
}
