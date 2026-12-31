// Device-specific joystick mapping profiles + conflict validation (task 060).
// Profiles are operator preferences stored in the browser; they never enable
// input by themselves. Button actions execute only inside the joystick
// service while the deadman is held; critical actions require an explicit
// confirmation flag recorded in the profile (validated above).

import {
  axisNames, CURVE_MAX, CURVE_MIN, CRITICAL_BUTTON_ACTIONS, JOYSTICK_BUTTON_ACTIONS,
  type ButtonActionMap, type Mapping,
} from './gamepad.ts';

export interface JoystickProfile {
  name: string;
  /** Browser gamepad id or Linux device path the profile was saved for. */
  deviceId: string;
  mapping: Mapping;
}

/** Structural conflicts that must be resolved before live input is enabled. */
export function validateJoystickMapping(mapping: Mapping): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(mapping.deadmanButton) || mapping.deadmanButton < 0)
    errors.push('Deadman button must be a non-negative integer index.');
  const byAxis = new Map<number, string[]>();
  for (const name of axisNames) {
    const m = mapping[name];
    if (!m || !Number.isInteger(m.axis) || m.axis < 0) {
      errors.push(`${name}: axis must be a non-negative integer.`);
      continue;
    }
    byAxis.set(m.axis, [...(byAxis.get(m.axis) ?? []), name]);
    if (!Number.isFinite(m.deadband) || m.deadband < 0 || m.deadband > 0.3)
      errors.push(`${name}: deadband must be between 0 and 0.3.`);
    if (m.curve !== undefined && (!Number.isFinite(m.curve) || m.curve < CURVE_MIN || m.curve > CURVE_MAX))
      errors.push(`${name}: response curve must be between ${CURVE_MIN} and ${CURVE_MAX}.`);
  }
  for (const [axis, names] of byAxis)
    if (names.length > 1) errors.push(`Axis ${axis} is assigned to ${names.join(', ')}; choose distinct axes.`);
  if (mapping.buttons !== undefined) {
    if (!mapping.buttons || typeof mapping.buttons !== 'object' || Array.isArray(mapping.buttons))
      errors.push('Button actions must be an index-keyed object.');
    else
      for (const [key, entry] of Object.entries(mapping.buttons)) {
        const index = Number(key);
        if (!Number.isInteger(index) || index < 0 || String(index) !== key)
          errors.push(`Button action key '${key}' must be a non-negative integer index.`);
        else if (index === mapping.deadmanButton)
          errors.push(`Button ${index} is the deadman; it cannot also carry an action.`);
        if (!entry || typeof entry !== 'object' || !(JOYSTICK_BUTTON_ACTIONS as readonly string[]).includes(entry.action))
          errors.push(`Button ${key}: action must be one of ${JOYSTICK_BUTTON_ACTIONS.join(', ')}.`);
        else if (CRITICAL_BUTTON_ACTIONS.includes(entry.action) && entry.confirmed !== true)
          errors.push(`Button ${key}: critical action '${entry.action}' requires explicit confirmation in the profile.`);
      }
  }
  return errors;
}

function isMapping(value: unknown): value is Mapping {
  if (!value || typeof value !== 'object') return false;
  const m = value as Mapping;
  return (
    axisNames.every(
      (n) =>
        !!m[n] &&
        Number.isInteger(m[n].axis) &&
        typeof m[n].reverse === 'boolean' &&
        Number.isFinite(m[n].deadband),
    ) && Number.isInteger(m.deadmanButton) &&
    (m.buttons === undefined ||
      (!!m.buttons && typeof m.buttons === 'object' && !Array.isArray(m.buttons) &&
        Object.values(m.buttons as ButtonActionMap).every(
          (b) => !!b && typeof b === 'object' && (JOYSTICK_BUTTON_ACTIONS as readonly string[]).includes(b.action),
        )))
  );
}

export function parseJoystickProfiles(text: string | null): JoystickProfile[] {
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (p): p is JoystickProfile =>
      !!p &&
      typeof p === 'object' &&
      typeof (p as JoystickProfile).name === 'string' &&
      typeof (p as JoystickProfile).deviceId === 'string' &&
      isMapping((p as JoystickProfile).mapping) &&
      validateJoystickMapping((p as JoystickProfile).mapping).length === 0,
  );
}

export function serializeJoystickProfiles(profiles: readonly JoystickProfile[]): string {
  return JSON.stringify(profiles);
}

/** Upsert by (deviceId, name); returns the new list without mutating the input. */
export function upsertJoystickProfile(
  profiles: readonly JoystickProfile[],
  profile: JoystickProfile,
): JoystickProfile[] {
  const errors = validateJoystickMapping(profile.mapping);
  if (errors.length) throw Error(errors.join(' '));
  if (!profile.name.trim()) throw Error('Profile name is required.');
  return [
    ...profiles.filter((p) => !(p.deviceId === profile.deviceId && p.name === profile.name)),
    profile,
  ];
}

export function removeJoystickProfile(
  profiles: readonly JoystickProfile[],
  deviceId: string,
  name: string,
): JoystickProfile[] {
  return profiles.filter((p) => !(p.deviceId === deviceId && p.name === name));
}
