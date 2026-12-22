export const GRAVITY_MS2 = 9.80665;
export const RAD_TO_DEG = 180 / Math.PI;

export function validOrNull(val: unknown, sentinel?: number): number | null {
  if (val === undefined || val === null) return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  if (sentinel !== undefined && n === sentinel) return null;
  return n;
}
