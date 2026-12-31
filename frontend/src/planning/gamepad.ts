export interface AxisMap {
  axis: number;
  reverse: boolean;
  deadband: number;
  /** Response-curve exponent applied after deadband rescaling. Default 1 (linear). */
  curve?: number;
}
export const CURVE_MIN = 0.3;
export const CURVE_MAX = 3;
export function applyCurve(value: number, curve: number | undefined): number {
  const exponent = curve ?? 1;
  if (!Number.isFinite(exponent) || exponent < CURVE_MIN || exponent > CURVE_MAX)
    throw Error(`Response curve must be between ${CURVE_MIN} and ${CURVE_MAX}`);
  if (exponent === 1) return value;
  return Math.sign(value) * Math.pow(Math.abs(value), exponent);
}
export const axisNames = ['roll', 'pitch', 'yaw', 'throttle'] as const;
export type Mapping = Record<(typeof axisNames)[number], AxisMap> & {
  deadmanButton: number;
  /** Optional button→action assignments, executed only while the deadman is held. */
  buttons?: ButtonActionMap;
};

/** Actions a joystick button may trigger through existing vehicle endpoints. */
export const JOYSTICK_BUTTON_ACTIONS = ['arm', 'disarm', 'rtl', 'land', 'loiter', 'pause'] as const;
export type JoystickButtonAction = (typeof JOYSTICK_BUTTON_ACTIONS)[number];
/** Actions that change flight state irreversibly enough to require explicit confirmation in the profile. */
export const CRITICAL_BUTTON_ACTIONS: readonly JoystickButtonAction[] = ['arm', 'disarm', 'rtl', 'land'];

export interface ButtonAction {
  action: JoystickButtonAction;
  /** Must be true for critical actions; recorded in the saved profile. */
  confirmed?: boolean;
}
export type ButtonActionMap = Record<number, ButtonAction>;
export interface Range {
  min: number;
  max: number;
  center: number;
}
export function gamepadSample(
  pad: Pick<Gamepad, 'axes' | 'buttons' | 'connected'>,
  mapping: Mapping,
  ranges: Range[],
) {
  if (!pad.connected || !pad.buttons[mapping.deadmanButton]?.pressed) throw Error('Deadman released');
  if (new Set(axisNames.map((k) => mapping[k].axis)).size !== 4) throw Error('Map four distinct axes');
  function read(name: (typeof axisNames)[number]) {
    const { axis, reverse, deadband, curve } = mapping[name],
      r = ranges[axis],
      x = pad.axes[axis];
    if (
      !r ||
      x === undefined ||
      ![x, r.min, r.max, r.center, deadband].every(Number.isFinite) ||
      r.max - r.min < 0.8 ||
      deadband < 0 ||
      deadband > 0.4
    )
      throw Error('Check calibration and deadband for ' + name);
    if (name === 'throttle') {
      const value = Math.min(1, Math.max(0, (x - r.min) / (r.max - r.min)));
      const curved = applyCurve(value, curve);
      return reverse ? 1 - curved : curved;
    }
    if (r.center - r.min < 0.3 || r.max - r.center < 0.3) throw Error('Recenter ' + name);
    const raw = (x - r.center) / (x >= r.center ? r.max - r.center : r.center - r.min);
    const magnitude = Math.min(1, Math.max(0, (Math.abs(raw) - deadband) / (1 - deadband)));
    return magnitude === 0 ? 0 : applyCurve((reverse ? -1 : 1) * Math.sign(raw) * magnitude, curve);
  }
  return { pitch: read('pitch'), roll: read('roll'), yaw: read('yaw'), throttle: read('throttle') };
}
