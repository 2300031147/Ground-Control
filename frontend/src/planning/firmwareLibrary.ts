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
