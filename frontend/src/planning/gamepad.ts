export interface AxisMap {
  axis: number;
  reverse: boolean;
  deadband: number;
}
export const axisNames = ['roll', 'pitch', 'yaw', 'throttle'] as const;
export type Mapping = Record<(typeof axisNames)[number], AxisMap> & { deadmanButton: number };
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
    const { axis, reverse, deadband } = mapping[name],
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
      return reverse ? 1 - value : value;
    }
    if (r.center - r.min < 0.3 || r.max - r.center < 0.3) throw Error('Recenter ' + name);
    const raw = (x - r.center) / (x >= r.center ? r.max - r.center : r.center - r.min);
    const magnitude = Math.min(1, Math.max(0, (Math.abs(raw) - deadband) / (1 - deadband)));
    return magnitude === 0 ? 0 : (reverse ? -1 : 1) * Math.sign(raw) * magnitude;
  }
  return { pitch: read('pitch'), roll: read('roll'), yaw: read('yaw'), throttle: read('throttle') };
}
