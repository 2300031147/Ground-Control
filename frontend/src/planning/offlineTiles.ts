// Slippy-map tile math and offline-region planning. Pure functions only.

export interface LatLonBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface TileRef {
  z: number;
  x: number;
  y: number;
}

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 22;
export const MAX_LAT = 85.05112878;

export function isValidZoom(z: number): boolean {
  return Number.isInteger(z) && z >= MIN_ZOOM && z <= MAX_ZOOM;
}

export function validateBounds(b: LatLonBounds): string[] {
  const errors: string[] = [];
  if (![b.north, b.south, b.east, b.west].every(Number.isFinite)) errors.push('bounds-not-finite');
  if (b.north < b.south) errors.push('north-before-south');
  if (Math.abs(b.north) > MAX_LAT || Math.abs(b.south) > MAX_LAT) errors.push('latitude-out-of-range');
  if (Math.abs(b.east) > 180 || Math.abs(b.west) > 180) errors.push('longitude-out-of-range');
  if (b.east < b.west) errors.push('antimeridian-crossing-unsupported');
  return errors;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function latLonToTile(lat: number, lon: number, z: number): TileRef {
  if (!isValidZoom(z)) throw new Error(`Invalid zoom ${z}`);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('Non-finite coordinate');
  const n = 2 ** z;
  const clampedLat = clamp(lat, -MAX_LAT, MAX_LAT);
  const latRad = (clampedLat * Math.PI) / 180;
  const x = clamp(Math.floor(((lon + 180) / 360) * n), 0, n - 1);
  const y = clamp(
    Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n),
    0,
    n - 1,
  );
  return { z, x, y };
}

export function tileToBounds(x: number, y: number, z: number): LatLonBounds {
  if (!isValidZoom(z)) throw new Error(`Invalid zoom ${z}`);
  const n = 2 ** z;
  const lonAt = (tx: number) => (tx / n) * 360 - 180;
  const latAt = (ty: number) => {
    const r = Math.PI * (1 - (2 * ty) / n);
    return (Math.atan(Math.sinh(r)) * 180) / Math.PI;
  };
  return { north: latAt(y), south: latAt(y + 1), east: lonAt(x + 1), west: lonAt(x) };
}

export function tileKey(t: TileRef): string {
  return `${t.z}/${t.x}/${t.y}`;
}

export function parseTileKey(key: string): TileRef | null {
  const m = /^(\d{1,2})\/(\d+)\/(\d+)$/.exec(key);
  if (!m) return null;
  const z = Number(m[1]), x = Number(m[2]), y = Number(m[3]);
  if (!isValidZoom(z)) return null;
  const n = 2 ** z;
  if (x < 0 || x >= n || y < 0 || y >= n) return null;
  return { z, x, y };
}

export function tileRangeForBounds(bounds: LatLonBounds, z: number): { xMin: number; xMax: number; yMin: number; yMax: number } {
  const errors = validateBounds(bounds);
  if (errors.length) throw new Error(`Invalid bounds: ${errors.join(', ')}`);
  const nw = latLonToTile(bounds.north, bounds.west, z);
  const se = latLonToTile(bounds.south, bounds.east, z);
  return { xMin: nw.x, xMax: se.x, yMin: nw.y, yMax: se.y };
}

export function enumerateRegion(bounds: LatLonBounds, zooms: readonly number[]): TileRef[] {
  const errors = validateBounds(bounds);
  if (errors.length) throw new Error(`Invalid bounds: ${errors.join(', ')}`);
  if (!zooms.length) throw new Error('At least one zoom level is required');
  const uniqueZooms = [...new Set(zooms)];
  for (const z of uniqueZooms) if (!isValidZoom(z)) throw new Error(`Invalid zoom ${z}`);
  const out: TileRef[] = [];
  for (const z of [...uniqueZooms].sort((a, b) => a - b)) {
    const r = tileRangeForBounds(bounds, z);
    for (let y = r.yMin; y <= r.yMax; y++) for (let x = r.xMin; x <= r.xMax; x++) out.push({ z, x, y });
  }
  return out;
}

export interface StorageEstimate {
  totalTiles: number;
  totalBytes: number;
  perZoom: Array<{ z: number; tiles: number; bytes: number }>;
}

export function estimateStorage(
  tiles: readonly TileRef[],
  avgBytesByZoom: Readonly<Record<number, number>> | number,
): StorageEstimate {
  const perZoom = new Map<number, { tiles: number; bytes: number }>();
  let totalBytes = 0;
  for (const t of tiles) {
    const avg = typeof avgBytesByZoom === 'number' ? avgBytesByZoom : avgBytesByZoom[t.z];
    if (avg === undefined || !Number.isFinite(avg) || avg < 0)
      throw new Error(`Missing/invalid average tile size for zoom ${t.z}`);
    const e = perZoom.get(t.z) ?? { tiles: 0, bytes: 0 };
    e.tiles += 1;
    e.bytes += avg;
    perZoom.set(t.z, e);
    totalBytes += avg;
  }
  return {
    totalTiles: tiles.length,
    totalBytes,
    perZoom: [...perZoom.entries()].sort((a, b) => a[0] - b[0]).map(([z, e]) => ({ z, tiles: e.tiles, bytes: e.bytes })),
  };
}

export interface DedupeResult {
  missing: TileRef[];
  alreadyHave: TileRef[];
  reuseRatio: number;
}

export function dedupeAgainstExisting(needed: readonly TileRef[], existingKeys: ReadonlySet<string>): DedupeResult {
  const missing: TileRef[] = [];
  const alreadyHave: TileRef[] = [];
  const seen = new Set<string>();
  for (const t of needed) {
    const k = tileKey(t);
    if (seen.has(k)) continue;
    seen.add(k);
    if (existingKeys.has(k)) alreadyHave.push(t);
    else missing.push(t);
  }
  return { missing, alreadyHave, reuseRatio: needed.length ? alreadyHave.length / seen.size : 1 };
}

export interface ResumePlan {
  done: TileRef[];
  pending: TileRef[];
  total: number;
  progress: number;
}

export function resumePlan(needed: readonly TileRef[], doneKeys: ReadonlySet<string>): ResumePlan {
  const done: TileRef[] = [];
  const pending: TileRef[] = [];
  const seen = new Set<string>();
  for (const t of needed) {
    const k = tileKey(t);
    if (seen.has(k)) continue;
    seen.add(k);
    if (doneKeys.has(k)) done.push(t);
    else pending.push(t);
  }
  return { done, pending, total: seen.size, progress: seen.size ? done.length / seen.size : 1 };
}

export interface ReconciledTileProgress {
  done: Set<string>;
  removedStale: string[];
  addedFromStore: string[];
}

/**
 * Reconciles cached browser resume keys strictly against tiles actually stored
 * in the backend/IndexedDB store (Task 092). Stale keys whose tiles vanished
 * are removed; tiles present in storage but absent from cache are added.
 */
export function reconcileTileProgress(
  savedKeys: ReadonlySet<string>,
  storedTiles: readonly TileRef[],
): ReconciledTileProgress {
  const stored = new Set(storedTiles.map(tileKey));
  const removedStale: string[] = [];
  const addedFromStore: string[] = [];
  for (const key of savedKeys) {
    if (!stored.has(key)) removedStale.push(key);
  }
  for (const key of stored) {
    if (!savedKeys.has(key)) addedFromStore.push(key);
  }
  return { done: stored, removedStale, addedFromStore };
}

export interface AtomicBatchImportOptions<T extends TileRef> {
  entries: readonly T[];
  batchSize?: number;
  writeBatch: (batch: T[]) => Promise<void>;
  /** Restores original pack state or deletes newly created pack on failure. */
  rollback?: (committed: T[]) => Promise<void>;
}

export interface AtomicBatchImportResult {
  ok: boolean;
  committedCount: number;
  failedCount: number;
  totalCount: number;
  batchIndex: number | null;
  totalBatches: number;
  rolledBack: boolean;
  error: string | null;
  rollbackError: string | null;
}

/**
 * Writes a multi-batch map-pack import with rollback on later batch failure
 * (Task 091). Reports exact committed vs failed counts even if rollback fails.
 */
export async function importBatchesAtomically<T extends TileRef>(
  options: AtomicBatchImportOptions<T>,
): Promise<AtomicBatchImportResult> {
  const batchSize = options.batchSize ?? 256;
  const totalCount = options.entries.length;
  const totalBatches = totalCount === 0 ? 0 : Math.ceil(totalCount / batchSize);
  const committed: T[] = [];

  for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
    const start = batchIndex * batchSize;
    const batch = options.entries.slice(start, start + batchSize);
    try {
      await options.writeBatch(batch);
      committed.push(...batch);
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      let rolledBack = false;
      let rollbackError: string | null = null;
      if (options.rollback && committed.length > 0) {
        try {
          await options.rollback(committed);
          rolledBack = true;
        } catch (rbCause) {
          rollbackError = rbCause instanceof Error ? rbCause.message : String(rbCause);
        }
      } else if (committed.length === 0) {
        rolledBack = true;
      }
      return {
        ok: false,
        committedCount: rolledBack ? 0 : committed.length,
        failedCount: rolledBack ? totalCount : totalCount - committed.length,
        totalCount,
        batchIndex: batchIndex + 1,
        totalBatches,
        rolledBack,
        error,
        rollbackError,
      };
    }
  }

  return {
    ok: true,
    committedCount: committed.length,
    failedCount: 0,
    totalCount,
    batchIndex: null,
    totalBatches,
    rolledBack: false,
    error: null,
    rollbackError: null,
  };
}
