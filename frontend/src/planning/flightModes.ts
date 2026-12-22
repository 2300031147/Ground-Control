import { MODE_SLOTS } from './setupOptions.ts';

export type ModeChannel = number | '';
export type FlightMode = (typeof MODE_SLOTS)[number] & { modeCode: number | ''; simple: boolean };

export function readFlightModes(parameters: Record<string, { value: number }>): FlightMode[] {
  return MODE_SLOTS.map((slot, i) => ({
    ...slot,
    modeCode: parameters[slot.param]?.value ?? '',
    simple: Boolean((parameters.SIMPLE?.value ?? 0) & (1 << i)),
  }));
}

export function flightModeChanges(channel: ModeChannel, modes: FlightMode[], simple?: number | null) {
  if (channel === '' || modes.length !== MODE_SLOTS.length) throw Error('Flight mode setup is incomplete.');
  const changes: Record<string, number> = { FLTMODE_CH: channel };
  // The six switch positions own the low bits. Retain all other controller flags.
  let bits = (simple ?? 0) & ~63;
  for (const [index, expected] of MODE_SLOTS.entries()) {
    const mode = modes[index];
    if (!mode || mode.param !== expected.param || mode.modeCode === '') throw Error('Missing flight mode slot.');
    changes[mode.param] = mode.modeCode;
    if (mode.simple) bits |= 1 << index;
  }
  if (simple != null) changes.SIMPLE = bits;
  return changes;
}

export function activeSlot(pwm: number | null | undefined) {
  return pwm == null ? null : 1 + [1230, 1360, 1490, 1620, 1749].filter((n) => pwm > n).length;
}
