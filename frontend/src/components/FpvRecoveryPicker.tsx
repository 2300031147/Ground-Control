import React, { useEffect, useState } from 'react';
import { reviewFpv, type Board, type Review } from '../planning/fpvDfu.ts';
import { fitsProfile, recoverySelection, type RecoveryProfile } from '../planning/fpvRecovery.ts';
import { post } from './ReleasePicker.tsx';
import { Section, useTask } from './Tools.tsx';

export function FpvRecoveryPicker({ board, next, back }: {
  board: Board; next: (review: Review) => void; back: () => void;
}) {
  const [profiles, load] = useState<RecoveryProfile[]>();
  const [error, warn] = useState('');
  const [model, select] = useState('');
  const [sha, choose] = useState('');
  const [local, localMode] = useState(false);
  const [file, pick] = useState<File>();
  const { run, busy, feedback } = useTask();
  const { inspection, layout } = board;
  useEffect(() => {
    if (inspection.state === 'blocked') return;
    let stale = false;
    post<{ profiles: RecoveryProfile[] }>('firmware/fpv/catalog', { recovery: true })
      .then(data => {
        if (!stale) load(data.profiles.filter(p => fitsProfile(p, inspection, layout)));
      })
      .catch(e => { if (!stale) warn(e.message); });
    return () => { stale = true; };
  }, [inspection, layout]);

  const models = [...new Set(profiles?.map(p => p.model))];
  const options = profiles?.filter(p => p.model === model);
  const selected = options?.find(p => p.sha256 === sha);
  async function prepare() {
    if (!selected) return;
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
    next(await reviewFpv(board, bytes, selected.sha256, undefined, selected));
  }
  return (
    <Section title="Recover firmware">
      {inspection.state === 'blocked' ? <p role="alert">{inspection.reason}</p>
        : error ? <p role="alert">Recovery catalog unavailable. {error}</p>
        : !profiles ? <p role="status">Checking compatible hardware…</p>
        : !profiles.length ? <p role="alert">No reviewed board matches this flash layout and firmware evidence. Use the manufacturer’s recovery tool.</p>
        : <>
          <p>USB cannot identify the model. Check the printed board revision and processor. If either is uncertain, stop here.</p>
          {inspection.state === 'unidentified' && inspection.remnant &&
            <p>Remaining firmware mentions {inspection.remnant.target}. Verify the label independently.</p>}
          <div className="fw-fields">
            <label>Printed board model
              <select disabled={busy} value={model} onChange={e => {
                select(e.target.value); choose(''); pick(undefined); localMode(false);
              }}>
                <option value="">Choose the exact model</option>
                {models.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <label>Recovery firmware
              <select disabled={busy || !model} value={sha} onChange={e => {
                choose(e.target.value); pick(undefined); localMode(false);
              }}>
                <option value="">Select firmware</option>
                {options?.map(p => <option key={p.sha256} value={p.sha256}>
                  {p.stack === 'ardupilot' ? 'Ardu' + p.family + ' + bootloader' :
                    p.stack === 'betaflight' ? 'Betaflight' : 'INAV'} {p.version} · {p.target}
                </option>)}
              </select>
            </label>
          </div>
          {selected && <>
            <p><strong>{selected.cpu}</strong> · {selected.file}</p>
            {selected.stack === 'ardupilot' &&
              <p role="alert">Includes the ArduPilot USB bootloader for board ID {selected.boardId}. Use only for a blank board or a matching interrupted write.</p>}
            <label className="fw-check">
              <input type="checkbox" disabled={busy} checked={local}
                onChange={e => { localMode(e.target.checked); pick(undefined); }} />
              Use a saved copy of this exact release
            </label>
            {local && <input type="file" aria-label="Saved recovery HEX" accept=".hex" disabled={busy}
              onChange={e => pick(e.target.files?.[0])} />}
          </>}
        </>}
      <div className="tool-row">
        <button disabled={busy} onClick={back}>Start over</button>
        {selected && <button className="primary" disabled={busy || (local && !file)}
          onClick={() => run(prepare)}>{local ? 'Verify and review' : 'Download and review'}</button>}
      </div>
      {feedback}
    </Section>
  );
}
