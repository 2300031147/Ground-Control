import React, { useState } from 'react';
import { base64, Section, useRead, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';
import { libraryPackageMetaLabel } from '../planning/firmwareLibrary.ts';
import {
  parseCompatiblePackages, parseInstallSessions,
  parseLibraryPackageRecord,
  type CompatibleLibraryPackage,
} from '../planning/firmwareContracts.ts';
import { InterruptedSessionRecovery } from './firmware/InterruptedSessionRecovery.tsx';
import { fmtBytes, groupLibraryPackages } from './firmware/libraryPanelLogic.ts';

// Interrupted firmware-install recovery (Prompt 12): sessions persisted by the
// engine before erase survive app restarts. The guided wizard below reconnects
// to the intended controller, checks its identity against the record, and
// determines the safest supported operation. Nothing here resumes or replays a
// flash, and an install is marked complete only after startup verification
// confirms the expected firmware running on that controller.
export function IncompleteInstallSessions() {
  const read = useRead('firmware/install-sessions', 5000);
  const sessions = parseInstallSessions(read.data);
  if (!sessions.length) return null;
  return (
    <Section title="Interrupted firmware installation detected — guided recovery">
      <p>
        A recorded installation did not finish. Recovery never resumes erase or programming automatically and
        never installs onto a different controller. Follow the steps for this session.
      </p>
      {sessions.map((s) => (
        <InterruptedSessionRecovery key={s.sessionId} session={s} />
      ))}
    </Section>
  );
}

const vehicleTypes = ['Copter', 'Plane', 'Rover', 'Sub', 'Helicopter', 'AntennaTracker'] as const;

const stacks = ['ardupilot', 'px4', 'radiolink', 'betaflight', 'inav'] as const;

// Offline firmware library panel (Prompt 14): packages stored by the engine with
// SHA-256 integrity, verified before every install use. Works without network once
// imported/downloaded.
export function FirmwareLibraryPanel() {
  const list = useRead('firmware/library', 5000);
  const usage = useRead('firmware/library/usage', 5000);
  const packages: CompatibleLibraryPackage[] = parseCompatiblePackages(list.data);
  const totalBytes = Number(usage.data?.totalBytes ?? list.data?.totalBytes ?? 0);
  const [stack, setStack] = useState<(typeof stacks)[number]>('betaflight');
  const [target, setTarget] = useState('');
  const [version, setVersion] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [boardIdText, setBoardIdText] = useState('');
  const [hardwareRevision, setHardwareRevision] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [mcu, setMcu] = useState('');
  const [apFamily, setApFamily] = useState<(typeof vehicleTypes)[number]>('Copter');
  const [px4File, setPx4File] = useState('');
  const [px4Release, setPx4Release] = useState('');
  const [downloadSha, setDownloadSha] = useState('');
  const [busyPkg, setBusyPkg] = useState('');
  const { run, busy, feedback } = useTask();
  const boardId = /^\d+$/.test(boardIdText.trim()) ? Number(boardIdText.trim()) : undefined;
  const metaFields = {
    ...(boardId !== undefined ? { boardId } : {}),
    ...(hardwareRevision.trim() ? { hardwareRevision: hardwareRevision.trim() } : {}),
    ...(vehicleType ? { vehicleType } : {}),
    ...(mcu.trim() ? { mcu: mcu.trim() } : {}),
  };
  const groups = groupLibraryPackages(packages);

  return (
    <Section title="Offline firmware library">
      <p>
        Stored packages: <strong>{packages.length}</strong> · Storage used: <strong>{fmtBytes(totalBytes)}</strong>.
        Cached files are SHA-256 verified before every installation use and remain available offline.
      </p>
      {packages.length === 0 && <p role="status">No firmware packages stored yet. Import a local file or download a release below.</p>}
      {groups.map((group) => (
        <div key={group.key}>
          <h3>{group.heading}</h3>
          {group.items.map((p) => (
        <div key={p.packageId} className="tool-row">
          <span>
            <strong>{p.stack}</strong> {p.manufacturer ? `${p.manufacturer} · ` : ''}
            {p.target} {p.version}
            {libraryPackageMetaLabel(p) ? ` · ${libraryPackageMetaLabel(p)}` : ''}
            {' '}· {p.fileName} · {fmtBytes(p.byteCount ?? 0)} · <code>{p.sha256.slice(0, 12)}…</code>
            {p.sourceUrl ? (
              <> · <a href={p.sourceUrl} target="_blank" rel="noreferrer">source</a></>
            ) : ''}
          </span>
          <button
            disabled={busy || !!busyPkg}
            onClick={() =>
              run(async () => {
                setBusyPkg(p.packageId);
                try {
                  const v = await post<{ status: string }>('firmware/library/verify', { packageId: p.packageId });
                  return `Verify ${p.target} ${p.version}: ${v.status}`;
                } finally {
                  setBusyPkg('');
                }
              })
            }
          >
            Verify integrity
          </button>
          <button
            disabled={busy || !!busyPkg}
            onClick={() =>
              run(async () => {
                if (!confirm(`Remove ${p.stack} ${p.target} ${p.version} from the offline library?`)) return 'Removal cancelled.';
                setBusyPkg(p.packageId);
                try {
                  await post('firmware/library/remove', { packageId: p.packageId });
                  return `Removed ${p.target} ${p.version} from the offline library.`;
                } finally {
                  setBusyPkg('');
                }
              })
            }
          >
            Remove
          </button>
        </div>
          ))}
        </div>
      ))}
      <div className="tool-row">
        <label>
          Firmware family (stack){' '}
          <select value={stack} onChange={(e) => { const v = e.target.value; if ((stacks as readonly string[]).includes(v)) setStack(v as (typeof stacks)[number]); }}>
            {stacks.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <input aria-label="Library target" placeholder="Target / board (e.g. MATEKF405TE)" value={target} onChange={(e) => setTarget(e.target.value)} />
        <input aria-label="Library version" placeholder="Version (e.g. 9.1.0)" value={version} onChange={(e) => setVersion(e.target.value)} />
        <input aria-label="Library manufacturer" placeholder="Manufacturer (optional)" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
      </div>
      <div className="tool-row">
        <input aria-label="Library board ID" placeholder="Board ID (optional, e.g. 50)" inputMode="numeric" value={boardIdText} onChange={(e) => setBoardIdText(e.target.value)} />
        <input aria-label="Library hardware revision" placeholder="Hardware revision (optional)" value={hardwareRevision} onChange={(e) => setHardwareRevision(e.target.value)} />
        <label>
          Vehicle type{' '}
          <select aria-label="Library vehicle type" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)}>
            <option value="">Not recorded</option>
            {vehicleTypes.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <input aria-label="Library MCU" placeholder="MCU family (optional, e.g. H743)" value={mcu} onChange={(e) => setMcu(e.target.value)} />
      </div>
      <div className="tool-row">
        <label>
          Import local firmware file{' '}
          <input
            type="file"
            aria-label="Firmware library import file"
            disabled={busy || !target.trim() || !/^\d+\.\d+\.\d+$/.test(version.trim())}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void run(async () => {
                const data = await post('firmware/library/import', {
                  stack,
                  target: target.trim(),
                  version: version.trim(),
                  ...(manufacturer.trim() ? { manufacturer: manufacturer.trim() } : {}),
                  ...metaFields,
                  fileName: file.name,
                  base64: await base64(file),
                });
                const stored = parseLibraryPackageRecord(data);
                if (!stored.ok) throw Error('Library import response failed validation: ' + stored.errors.join('; '));
                return `Stored ${stored.value.target} ${stored.value.version} in the offline library.`;
              });
            }}
          />
        </label>
      </div>
      {stack === 'ardupilot' && (
        <div className="tool-row">
          <label>
            Vehicle family{' '}
            <select aria-label="ArduPilot vehicle family" value={apFamily} onChange={(e) => { const v = e.target.value; if ((vehicleTypes as readonly string[]).includes(v)) setApFamily(v as (typeof vehicleTypes)[number]); }}>
              {vehicleTypes.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <span>Board and version are the Target/Version/Board ID fields above (version required).</span>
          <button
            disabled={busy || !target.trim() || boardId === undefined || !/^\d+\.\d+\.\d+$/.test(version.trim())}
            onClick={() =>
              run(async () => {
                const data = await post('firmware/library/download', {
                  stack: 'ardupilot', family: apFamily, board: target.trim(), boardId, version: version.trim(),
                });
                const stored = parseLibraryPackageRecord(data);
                if (!stored.ok) throw Error('Library download response failed validation: ' + stored.errors.join('; '));
                return `Downloaded and stored ${stored.value.target} ${stored.value.version} offline.`;
              })
            }
          >
            Download ArduPilot release to library
          </button>
        </div>
      )}
      {stack === 'px4' && (
        <div className="tool-row">
          <input aria-label="PX4 firmware file" placeholder="File (e.g. px4_fmu-v6_default.px4)" value={px4File} onChange={(e) => setPx4File(e.target.value.trim())} />
          <input aria-label="PX4 release tag" placeholder="Release (e.g. v1.16.0)" value={px4Release} onChange={(e) => setPx4Release(e.target.value.trim())} />
          <button
            disabled={busy || !/^[\w-]+_default\.px4$/i.test(px4File) || !/^v\d+\.\d+\.\d+$/.test(px4Release) || boardId === undefined}
            onClick={() =>
              run(async () => {
                const data = await post('firmware/library/download', {
                  stack: 'px4', file: px4File, release: px4Release, boardId,
                });
                const stored = parseLibraryPackageRecord(data);
                if (!stored.ok) throw Error('Library download response failed validation: ' + stored.errors.join('; '));
                return `Downloaded and stored ${stored.value.target} ${stored.value.version} offline.`;
              })
            }
          >
            Download PX4 release to library
          </button>
        </div>
      )}
      {(stack === 'betaflight' || stack === 'inav' || stack === 'radiolink') && (
        <div className="tool-row">
          <input
            aria-label="Release SHA-256 for library download"
            placeholder={
              stack === 'radiolink'
                ? 'Release ID / SHA-256 pin for the exact model in Target above'
                : 'Release SHA-256 from the catalog above'
            }
            value={downloadSha}
            onChange={(e) => setDownloadSha(e.target.value.trim())}
          />
          <button
            disabled={busy || !target.trim() || !/^[a-f0-9]{64}$/i.test(downloadSha)}
            onClick={() =>
              run(async () => {
                const data = await post(
                  'firmware/library/download',
                  stack === 'radiolink'
                    ? { stack: 'radiolink', boardId: 3, model: target.trim(), id: downloadSha.toLowerCase() }
                    : {
                        stack,
                        target: target.trim().toUpperCase(),
                        sha256: downloadSha.toLowerCase(),
                        ...(manufacturer.trim() ? { manufacturer: manufacturer.trim() } : {}),
                        ...metaFields,
                      },
                );
                const stored = parseLibraryPackageRecord(data);
                if (!stored.ok) throw Error('Library download response failed validation: ' + stored.errors.join('; '));
                return `Downloaded and stored ${stored.value.target} ${stored.value.version} offline.`;
              })
            }
          >
            Download release to library
          </button>
        </div>
      )}
      {feedback}
    </Section>
  );
}
