import type { Fields } from '../contracts.ts';
// Labels are display data only. Keep the controller's wire values and backend validation.
import copter473 from './copter473.json' with { type: 'json' };

const catalog473 = Object.fromEntries(
  Object.entries<Fields>(copter473.parameters).map(([name, item]) => [
    name,
    { ...item, ...copter473.sets[item.list] },
  ]),
);

export function catalogFor(identity?: Fields) {
  const v = identity?.firmwareVersion;
  return identity?.firmwareFamily === 'ardupilot' &&
    [2, 3, 4, 13, 14, 15, 29, 35].includes(identity.mavType) &&
    v?.formatted === '4.7.3-official'
    ? catalog473
    : {};
}

export function choicesFor(parameter: Fields, catalog: Record<string, Fields>) {
  const meta = parameter.metadata ?? {};
  const fallback = catalog[parameter.name] ?? {};
  const flags = meta.bitmaskFlags ?? (meta.enumValues ? undefined : fallback.bitmaskFlags);
  const values = meta.enumValues ?? fallback.enumValues;
  const bits = Object.entries<string>(flags ?? {}).filter(
    ([key, label]) => Number.isInteger(+key) && +key >= 0 && +key < 32 && label,
  );
  const options = Object.entries<string>(values ?? {})
    .filter(([key, label]) => Number.isFinite(+key) && label)
    .sort(([a], [b]) => +a - +b);
  return {
    bits,
    options,
    float: parameter.wireType === 9,
    title: fallback.title,
    readOnly: !!(meta.readOnly || fallback.readOnly),
    reboot: !!(meta.rebootRequired || fallback.rebootRequired),
  };
}

export function optionFor(
  choices: ReturnType<typeof choicesFor> | undefined,
  value: string | number | null | undefined,
) {
  if (value === '' || value == null) return undefined;
  return choices?.options.find(([key]) =>
    choices.float ? Math.fround(+key) === Math.fround(+value) : +key === +value,
  );
}

export function displayValue(
  choices: ReturnType<typeof choicesFor> | undefined,
  value: string | number | null | undefined,
) {
  const name = optionFor(choices, value)?.[1];
  return name ? name + ' (' + value + ')' : String(value);
}

export function toggleFlag(value: number | string, index: number, type: number) {
  const changed = Number(value) ^ (1 << index);
  if (type === 5) return changed >>> 0;
  if (type === 2) return (changed << 24) >> 24;
  if (type === 4) return (changed << 16) >> 16;
  return changed;
}
