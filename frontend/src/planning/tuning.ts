import type { Fields } from '../contracts.ts';
export function groups(params: Fields[]) {
  const result: Record<string, Fields[]> = {};
  for (const p of params) {
    const match = p.name.match(
      /^((?:Q_)?ATC_(?:RAT|ANG)_(?:RLL|PIT|YAW)|(?:RLL|PTCH|YAW)_RATE|MC_(?:ROLL|PITCH|YAW)(?:RATE)?|FW_(?:RR|PR|YR|R|P|Y)|(?:Q_)?PSC_(?:POS|VEL|ACC)(?:XY|Z)|MPC_(?:XY|Z|ACC|JERK)|IMU_GYRO|INS_(?:GYRO|HNTCH)|TECS|FW_T)_(.+)$/,
    );
    if (match) (result[match[1]] ??= []).push(p);
  }
  return result;
}
export function tracking({ actual, target, t }: Fields, axis: any, rate: any) {
  const deg = 180 / Math.PI,
    index = ['roll', 'pitch', 'yaw'].indexOf(axis);
  const measured = actual[axis + (rate ? 'speed' : '')];
  if (!Number.isFinite(measured)) return null;
  let desired;
  if (target && Number.isInteger(target.type_mask)) {
    if (rate && !(target.type_mask & (1 << index))) desired = target['body_' + axis + '_rate'];
    if (
      !rate &&
      !(target.type_mask & 128) &&
      Array.isArray(target.q) &&
      target.q.length === 4 &&
      target.q.every(Number.isFinite)
    ) {
      const norm = Math.hypot(...target.q);
      if (Math.abs(norm - 1) < 0.01) {
        const [w, x, y, z] = target.q.map((v: any) => v / norm);
        desired = [
          Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
          Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))),
          Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
        ][index];
      }
    }
  }
  const value = measured * deg;
  if (!Number.isFinite(desired)) return { t, actual: value, target: null, error: null };
  desired *= deg;
  const error = desired - value;
  return { t, actual: value, target: desired, error: rate ? error : ((error + 540) % 360) - 180 };
}
