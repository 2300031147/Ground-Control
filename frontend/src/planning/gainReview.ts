import type { Fields, Vehicle } from '../contracts.ts';
const gains: Record<string, RegExp> = {
  ardupilot: /^((ATC|Q_A)_(RAT|ANG|ACC)_|(RLL|PTCH|YAW)_RATE_)/,
  px4: /^(MC_(ROLL|PITCH|YAW)|FW_(RR|PR|YR)_)/,
};
export function gainSnapshot(
  id: string,
  {
    vehicle,
    parameters,
    indexed,
  }: {
    vehicle: Pick<Vehicle, 'armed' | 'firstSeenAtMs'> & { identity: Fields };
    parameters: Fields;
    indexed: any;
  },
) {
  const { firmwareFamily, firmwareVersion, mavType } = vehicle.identity;
  const filter = gains[firmwareFamily];
  if (!indexed || !filter || vehicle.armed !== false) throw Error('A complete disarmed snapshot is required.');
  const rows = Object.values(parameters)
    .filter((p) => filter.test(p.name) && Number.isFinite(p.value))
    .map(({ name, value, wireType }) => ({ name, value, wireType }));
  if (!rows.length) throw Error('No supported gains found.');
  return { key: JSON.stringify([id, vehicle.firstSeenAtMs, firmwareFamily, firmwareVersion, mavType]), rows };
}
export function compareGains(before: any, after: any) {
  if (before.key !== after.key) throw Error('Vehicle or firmware changed. Capture a new baseline.');
  const current = new Map<string, Fields>(after.rows.map((p: any) => [p.name, p]));
  return before.rows.flatMap((p: any) => {
    const next = current.get(p.name);
    if (!next || next.wireType !== p.wireType) throw Error('Gain list changed. Capture a new baseline.');
    return next.value === p.value ? [] : [{ name: p.name, before: p.value, after: next.value }];
  });
}

export function reviewedGains(baseline: any, candidate: any, fresh: any, restore: any) {
  const changes = compareGains(baseline, candidate);
  if (!changes.length || compareGains(candidate, fresh).length || fresh.rows.length !== candidate.rows.length)
    throw Error('Gains changed or no differences. Compare again before review.');
  return Object.fromEntries(changes.map((p: any) => [p.name, restore ? p.before : p.after]));
}

export const AUTOTUNE_STORAGE_PREFIX = 'aerovhyn.autoTuneReview.v1.';
const memoryFallback = new Map<string, string>();

function sessionStorageKey(id: string, firstSeenAtMs: number | string | undefined): string {
  return `${AUTOTUNE_STORAGE_PREFIX}${id}:${String(firstSeenAtMs ?? 'unknown')}`;
}

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

export function loadAutoTuneSnapshot<T extends { firstSeen?: number } = any>(
  id: string,
  firstSeenAtMs: number | undefined,
): T | null {
  const key = sessionStorageKey(id, firstSeenAtMs);
  try {
    const store = getStorage();
    const raw = store ? store.getItem(key) : memoryFallback.get(key) ?? null;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    if (!parsed || typeof parsed !== 'object' || parsed.firstSeen !== firstSeenAtMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveAutoTuneSnapshot(id: string, firstSeenAtMs: number | undefined, snapshot: unknown): void {
  const key = sessionStorageKey(id, firstSeenAtMs);
  const serialized = JSON.stringify(snapshot);
  memoryFallback.set(key, serialized);
  try {
    getStorage()?.setItem(key, serialized);
  } catch {
    // Storage unavailable (private mode/quota): session fallback remains in memory.
  }
}

export function clearAutoTuneSnapshot(id: string, firstSeenAtMs: number | undefined): void {
  const key = sessionStorageKey(id, firstSeenAtMs);
  memoryFallback.delete(key);
  try {
    getStorage()?.removeItem(key);
  } catch {
    // Ignore storage removal errors.
  }
}
