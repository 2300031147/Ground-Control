// Pure helpers for offline firmware library package metadata display and
// compatible-package queries (browser-safe, no I/O).

export interface LibraryPackageMeta {
  boardId?: number;
  hardwareRevision?: string;
  vehicleType?: string;
  mcu?: string;
  manufacturer?: string;
  sourceUrl?: string;
}

/** Compact hardware-compatibility summary, e.g. "board 50 · rev3 · Copter · STM32H743". */
export function libraryPackageMetaLabel(p: LibraryPackageMeta): string {
  const parts: string[] = [];
  if (p.boardId !== undefined) parts.push(`board ${p.boardId}`);
  if (p.hardwareRevision) {
    parts.push(/^rev/i.test(p.hardwareRevision) ? p.hardwareRevision : `rev ${p.hardwareRevision}`);
  }
  if (p.vehicleType) parts.push(p.vehicleType);
  if (p.mcu) parts.push(p.mcu);
  return parts.join(' · ');
}

export interface CompatibleQueryParams {
  stack: string;
  target: string;
  manufacturer?: string;
  boardId?: number;
  hardwareRevision?: string;
  vehicleType?: string;
  mcu?: string;
}

/** Query string for GET firmware/library/compatible with only present params. */
export function compatibleLibraryQuery(params: CompatibleQueryParams): string {
  const q = new URLSearchParams({ stack: params.stack, target: params.target });
  if (params.manufacturer) q.set('manufacturer', params.manufacturer);
  if (params.boardId !== undefined && Number.isFinite(params.boardId) && params.boardId > 0) {
    q.set('boardId', String(Math.trunc(params.boardId)));
  }
  if (params.hardwareRevision) q.set('hardwareRevision', params.hardwareRevision);
  if (params.vehicleType) q.set('vehicleType', params.vehicleType);
  if (params.mcu) q.set('mcu', params.mcu);
  return q.toString();
}

export interface LibraryConflictCandidate extends LibraryPackageMeta {
  packageId: string;
  stack: string;
  target: string;
  version: string;
  sha256: string;
}

export interface LibraryPackageConflictGroup {
  sha256: string;
  conflictingFields: string[];
  packages: LibraryConflictCandidate[];
}

const CONFLICT_FIELDS = [
  'stack',
  'target',
  'version',
  'manufacturer',
  'boardId',
  'hardwareRevision',
  'vehicleType',
  'mcu',
] as const;

/**
 * Task 010: Detects offline library packages that share identical SHA-256 bytes
 * while carrying conflicting metadata. Never collapses records; surfaces all
 * conflicting groups so the operator must select by explicit package ID.
 */
export function findConflictingLibraryPackages(
  packages: readonly LibraryConflictCandidate[],
): LibraryPackageConflictGroup[] {
  const norm = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim().toLowerCase());
  const byHash = new Map<string, LibraryConflictCandidate[]>();
  for (const p of packages) {
    const hash = p.sha256.trim().toLowerCase();
    let bucket = byHash.get(hash);
    if (!bucket) {
      bucket = [];
      byHash.set(hash, bucket);
    }
    bucket.push(p);
  }
  const conflicts: LibraryPackageConflictGroup[] = [];
  for (const [sha256, group] of byHash) {
    if (group.length < 2) continue;
    const conflictingFields = CONFLICT_FIELDS.filter(
      (f) => new Set(group.map((item) => norm(item[f]))).size > 1,
    );
    if (conflictingFields.length > 0) {
      conflicts.push({ sha256, conflictingFields: [...conflictingFields], packages: [...group] });
    }
  }
  return conflicts;
}
