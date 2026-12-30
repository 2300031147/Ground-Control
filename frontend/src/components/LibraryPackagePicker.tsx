import React, { useEffect, useState } from 'react';
import { station } from './Tools.tsx';
import { compatibleLibraryQuery, libraryPackageMetaLabel } from '../planning/firmwareLibrary.ts';

export interface LibraryPackageSummary {
  packageId: string;
  stack: string;
  manufacturer?: string;
  target: string;
  version: string;
  boardId?: number;
  hardwareRevision?: string;
  vehicleType?: string;
  mcu?: string;
  fileName: string;
  sha256: string;
  byteCount: number;
  sourceUrl?: string;
  /** 'verified' = exact target+board identity match; 'potential' matched
   *  by board ID only and requires explicit printed-model confirmation. */
  matchClass?: 'verified' | 'potential';
}

/**
 * Offline-library selection for the guided install wizard: lists cached
 * packages compatible with the identified controller (metadata-ranked by the
 * engine) and hands the chosen record to the caller's staging flow, which
 * fetches it through the verify-before-use library/package endpoint.
 */
export function LibraryPackagePicker({
  stack,
  target,
  boardId,
  vehicleType,
  manufacturer,
  mcu,
  disabled,
  onUse,
}: {
  stack: string;
  target: string;
  boardId?: number;
  vehicleType?: string;
  manufacturer?: string;
  mcu?: string;
  disabled?: boolean;
  onUse: (pkg: LibraryPackageSummary) => void;
}) {
  const [pkgs, setPkgs] = useState<LibraryPackageSummary[]>([]);
  const [id, setId] = useState('');
  const [confirmExactModel, setConfirmExactModel] = useState(false);
  useEffect(() => {
    setId('');
    if (!target && boardId === undefined) { setPkgs([]); return; }
    let stale = false;
    const query = compatibleLibraryQuery({
      stack,
      target: target || 'unknown',
      ...(boardId !== undefined ? { boardId } : {}),
      ...(vehicleType ? { vehicleType } : {}),
      ...(manufacturer ? { manufacturer } : {}),
      ...(mcu ? { mcu } : {}),
    });
    station(`firmware/library/compatible?${query}`)
      .then((res: any) => { if (!stale) setPkgs(res?.packages ?? []); })
      .catch(() => { if (!stale) setPkgs([]); });
    return () => { stale = true; };
  }, [stack, target, boardId, vehicleType, manufacturer, mcu]);
  if (!pkgs.length) return null;
  const selected = pkgs.find((p) => p.packageId === id);
  const needsModelConfirmation = selected?.matchClass === 'potential';
  return (
    <div className="tool-row">
      <label>
        Compatible locally available firmware (offline library)
        <select
          value={id}
          disabled={disabled}
          onChange={(e) => { setId(e.target.value); setConfirmExactModel(false); }}
        >
          <option value="">Select cached package</option>
          {pkgs.map((p) => (
            <option key={p.packageId} value={p.packageId}>
              {p.target} {p.version} · {p.fileName}
              {libraryPackageMetaLabel(p) ? ` · ${libraryPackageMetaLabel(p)}` : ''}
              {p.matchClass === 'potential' ? ' (potential — confirm model)' : ''}
            </option>
          ))}
        </select>
      </label>
      {needsModelConfirmation && (
        <label>
          <input
            type="checkbox"
            checked={confirmExactModel}
            onChange={(e) => setConfirmExactModel(e.target.checked)}
          />
          I confirm the printed controller model is {selected.target} (board-ID-only match)
        </label>
      )}
      <button
        disabled={disabled || !selected || (needsModelConfirmation && !confirmExactModel)}
        onClick={() => selected && onUse(selected)}
      >
        Use offline package
      </button>
    </div>
  );
}
