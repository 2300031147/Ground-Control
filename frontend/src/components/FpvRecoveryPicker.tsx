import React, { useEffect, useMemo, useState } from 'react';
import { reviewFpv, type Board, type Review } from '../planning/fpvDfu.ts';
import {
  filterCompatibleProfiles,
  recoverySelection,
  type BlockedBoardInfo,
  type RecoveryProfile,
} from '../planning/fpvRecovery.ts';
import { post } from './ReleasePicker.tsx';
import { Section, useTask } from './Tools.tsx';

function stackLabel(stack: RecoveryProfile['stack']): string {
  if (stack === 'ardupilot') return 'ArduPilot + bootloader';
  if (stack === 'betaflight') return 'Betaflight';
  return 'INAV';
}

export function FpvRecoveryPicker({ board, next, back }: {
  board: Board; next: (review: Review) => void; back: () => void;
}) {
  const [profiles, load] = useState<RecoveryProfile[]>();
  const [blockedBoards, setBlockedBoards] = useState<BlockedBoardInfo[]>([]);
  const [error, warn] = useState('');
  const [brand, setBrand] = useState('');
  const [stackFilter, setStackFilter] = useState<'' | RecoveryProfile['stack']>('');
  const [model, select] = useState('');
  const [sha, choose] = useState('');
  const [revision, setRevision] = useState('');
  const [revisionConfirmed, setRevisionConfirmed] = useState(false);
  const [local, localMode] = useState(false);
  const [file, pick] = useState<File>();
  const { run, busy, feedback } = useTask();
  const { inspection, layout, diagnostic } = board;

  useEffect(() => {
    if (inspection.state === 'blocked') return;
    let stale = false;
    post<{ profiles: RecoveryProfile[]; blockedBoards?: BlockedBoardInfo[] }>('firmware/fpv/catalog', { recovery: true })
      .then(data => {
        if (stale) return;
        load(filterCompatibleProfiles(data.profiles, inspection, layout, { diagnostic }));
        setBlockedBoards(data.blockedBoards ?? []);
      })
      .catch(e => { if (!stale) warn(e.message); });
    return () => { stale = true; };
  }, [inspection, layout, diagnostic]);

  const brands = useMemo(
    () => [...new Set((profiles ?? []).map(p => p.brand).filter((b): b is string => !!b))].sort(),
    [profiles],
  );
  const stacks = useMemo(
    () => [...new Set((profiles ?? []).filter(p => !brand || p.brand === brand).map(p => p.stack))],
    [profiles, brand],
  );
  const filtered = useMemo(
    () => (profiles ?? []).filter(p => (!brand || p.brand === brand) && (!stackFilter || p.stack === stackFilter)),
    [profiles, brand, stackFilter],
  );
  const models = useMemo(
    () => [...new Set(filtered.map(p => p.model))].sort(),
    [filtered],
  );
  const options = filtered.filter(p => p.model === model);
  const selected = options.find(p => p.sha256 === sha);
  const revisions = selected?.revisions ?? [];
  const needsRevisionConfirm = !!(selected?.requiresRevisionConfirm || revisions.length > 1);
  const effectiveRevision = revisions.length === 1 ? revisions[0]! : revision;
  const revisionReady = !needsRevisionConfirm || (!!effectiveRevision && revisionConfirmed);

  // Blocked boards that share the same flash size or selected manufacturer (surface why they cannot be flashed).
  const relevantBlocked = useMemo(
    () => blockedBoards.filter(b => (!brand || b.brand === brand) && (b.flashBytes === layout.size || !!brand)),
    [blockedBoards, brand, layout.size],
  );

  async function prepare() {
    if (!selected || !revisionReady) return;
    let bytes: Uint8Array<ArrayBuffer>;
    if (local) {
      if (!file || !/\.hex$/i.test(file.name) || file.size !== selected.bytes)
        throw Error('Choose an unmodified copy of ' + selected.file);
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      const recovery = recoverySelection(selected, layout);
      const { base64 } = await post<{ base64: string }>('firmware/fpv/package', { recovery });
      bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    }
    const review = await reviewFpv(board, bytes, selected.sha256, undefined, selected);
    if (needsRevisionConfirm) {
      review.verifiedRevision = effectiveRevision;
    }
    next(review);
  }

  const firstSectorKiB = (layout.sectors[0]?.bytes ?? 0) / 1024;

  return (
    <Section title="Recover firmware">
      {inspection.state === 'blocked' ? <p role="alert">{inspection.reason}</p>
        : error ? <p role="alert">Recovery catalog unavailable. {error}</p>
        : !profiles ? <p role="status">Checking compatible hardware…</p>
        : !profiles.length ? (
          <p role="alert">
            No reviewed board matches this flash layout ({layout.size / 1024} KiB, first sector {firstSectorKiB} KiB) and firmware evidence. Use the manufacturer’s recovery tool.
          </p>
        ) : <>
          <p>
            Detected layout: <strong>{layout.size / 1024} KiB</strong> · first sector <strong>{firstSectorKiB} KiB</strong> ·{' '}
            {layout.sectors.length} sectors{diagnostic?.dualBank ? ' (dual-bank)' : ''}.{' '}
            {profiles.length} compatible recovery package{profiles.length === 1 ? '' : 's'} across {brands.length || 1} manufacturer{brands.length === 1 ? '' : 's'}.
          </p>
          <p>USB DFU cannot identify the PCB model or revision. Verify the printed board marking, revision, and processor before continuing.</p>
          {inspection.state === 'unidentified' && inspection.remnant &&
            <p>Remaining firmware mentions <strong>{inspection.remnant.target}</strong>. Verify the physical label independently.</p>}

          <div className="fw-fields">
            {brands.length > 1 && (
              <label>Manufacturer filter
                <select disabled={busy} value={brand} onChange={e => {
                  setBrand(e.target.value); setStackFilter(''); select(''); choose('');
                  setRevision(''); setRevisionConfirmed(false); pick(undefined); localMode(false);
                }}>
                  <option value="">All manufacturers ({brands.length})</option>
                  {brands.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              </label>
            )}
            {stacks.length > 1 && (
              <label>Firmware stack filter
                <select disabled={busy} value={stackFilter} onChange={e => {
                  setStackFilter(e.target.value as '' | RecoveryProfile['stack']);
                  select(''); choose(''); setRevision(''); setRevisionConfirmed(false); pick(undefined); localMode(false);
                }}>
                  <option value="">All compatible stacks</option>
                  {stacks.map(s => <option key={s} value={s}>{stackLabel(s)}</option>)}
                </select>
              </label>
            )}
            <label>Printed board model
              <select disabled={busy} value={model} onChange={e => {
                select(e.target.value); choose(''); setRevision(''); setRevisionConfirmed(false); pick(undefined); localMode(false);
              }}>
                <option value="">Choose the exact model ({models.length})</option>
                {models.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <label>Recovery firmware
              <select disabled={busy || !model} value={sha} onChange={e => {
                choose(e.target.value); setRevision(''); setRevisionConfirmed(false); pick(undefined); localMode(false);
              }}>
                <option value="">Select firmware</option>
                {options.map(p => <option key={p.sha256} value={p.sha256}>
                  {p.stack === 'ardupilot' ? 'Ardu' + p.family + ' + bootloader' : stackLabel(p.stack)} {p.version} · {p.target}
                </option>)}
              </select>
            </label>
          </div>

          {selected && <>
            <div className="fw-board">
              <span>
                <strong>{selected.brand ? `${selected.brand} ` : ''}{selected.model}</strong> ·{' '}
                <strong>{selected.cpu}</strong> · {selected.flashBytes / 1024} KiB (first sector {selected.firstSector / 1024} KiB) ·{' '}
                <code>{selected.file}</code>
              </span>
              {selected.bootloaderRequirement && <small>Bootloader: {selected.bootloaderRequirement}</small>}
              {selected.supportedTargets && selected.supportedTargets.length > 0 && (
                <small>Supported targets: {selected.supportedTargets.join(' · ')}</small>
              )}
              {selected.docsUrl && (
                <small>Docs: <a href={selected.docsUrl} target="_blank" rel="noreferrer">{selected.docsUrl}</a></small>
              )}
            </div>

            {selected.stack === 'ardupilot' && (
              <p role="alert">
                Includes the ArduPilot USB bootloader for board ID {selected.boardId} (app offset 0x{(0x08000000 + (selected.offset ?? 0)).toString(16).toUpperCase()}). Use only for a blank board or a matching interrupted write.
              </p>
            )}
            {selected.warnings?.map(w => (
              <p key={w} role="alert">{w}</p>
            ))}

            {needsRevisionConfirm && (
              <div className="fw-fields">
                {revisions.length > 1 ? (
                  <label>Printed hardware revision
                    <select disabled={busy} value={revision} onChange={e => {
                      setRevision(e.target.value); setRevisionConfirmed(false);
                    }}>
                      <option value="">Select printed revision</option>
                      {revisions.map(rev => <option key={rev} value={rev}>{rev}</option>)}
                    </select>
                  </label>
                ) : (
                  <p>Verified hardware revision: <strong>{effectiveRevision || 'Check PCB silkscreen'}</strong></p>
                )}
                <label className="fw-check">
                  <input
                    type="checkbox"
                    disabled={busy || (revisions.length > 1 && !revision)}
                    checked={revisionConfirmed}
                    onChange={e => setRevisionConfirmed(e.target.checked)}
                  />
                  I inspected the physical PCB marking and verified model {selected.model}{effectiveRevision ? ` (${effectiveRevision})` : ''} and processor {selected.cpu}.
                </label>
              </div>
            )}

            <label className="fw-check">
              <input type="checkbox" disabled={busy} checked={local}
                onChange={e => { localMode(e.target.checked); pick(undefined); }} />
              Use a saved copy of this exact release
            </label>
            {local && <input type="file" aria-label="Saved recovery HEX" accept=".hex" disabled={busy}
              onChange={e => pick(e.target.files?.[0])} />}
          </>}
        </>}

      {relevantBlocked.length > 0 && (
        <details>
          <summary>Blocked or unsupported controllers ({relevantBlocked.length})</summary>
          <ul>
            {relevantBlocked.map(b => (
              <li key={b.id}>
                <strong>{b.brand} {b.model}</strong> ({b.processor}, {b.flashBytes / 1024} KiB) — {b.blockReason}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="tool-row">
        <button disabled={busy} onClick={back}>Start over</button>
        {selected && <button className="primary" disabled={busy || !revisionReady || (local && !file)}
          onClick={() => run(prepare)}>{local ? 'Verify and review' : 'Download and review'}</button>}
      </div>
      {feedback}
    </Section>
  );
}
