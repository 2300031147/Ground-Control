import React, { useState } from 'react';
import { base64, Section, useRead, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';

// Incomplete firmware-install banner (Prompt 12): sessions persisted by the engine
// before erase survive app restarts. Nothing here resumes a flash automatically —
// the operator reviews guidance, reinstalls through the normal wizard with fresh
// confirmation, and only then clears the record.
export function IncompleteInstallSessions() {
  const read = useRead('firmware/install-sessions', 5000);
  const sessions: any[] = (read.data?.sessions as any[]) ?? [];
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const { run, busy, feedback } = useTask();
  if (!sessions.length) return null;
  return (
    <Section title="Interrupted firmware installation detected">
      {sessions.map((s) => (
        <div key={s.sessionId}>
          <p role="alert">
            <strong>
              {s.stack} {s.firmwareVersion ?? ''} · {s.target ?? 'target unknown'} · phase {s.phase}
            </strong>{' '}
            · controller serial {s.controllerSerial ?? 'unknown'} · firmware SHA-256{' '}
            <code>{String(s.firmwareSha256).slice(0, 12)}…</code>
          </p>
          <p>{s.recoveryGuidance}</p>
          <label className="fw-check">
            <input
              type="checkbox"
              checked={!!checked[s.sessionId]}
              onChange={(e) => setChecked((c) => ({ ...c, [s.sessionId]: e.target.checked }))}
            />
            I inspected this controller and understand the recorded install did not complete. Automatic resume is
            never attempted; reinstall through the wizard with fresh confirmation if needed.
          </label>{' '}
          <button
            disabled={busy || !checked[s.sessionId]}
            onClick={() =>
              run(async () => {
                await post('firmware/install-sessions/complete', {
                  sessionId: s.sessionId,
                  verificationStatus: 'operator-reviewed-interrupted',
                });
                return 'Interrupted-install record cleared after operator review.';
              })
            }
          >
            Mark reviewed and clear record
          </button>
        </div>
      ))}
      {feedback}
    </Section>
  );
}

interface LibraryPackage {
  packageId: string;
  stack: string;
  manufacturer?: string;
  target: string;
  version: string;
  fileName: string;
  sha256: string;
  byteCount: number;
  addedAtMs: number;
}

const stacks = ['ardupilot', 'px4', 'radiolink', 'betaflight', 'inav'] as const;

// Offline firmware library panel (Prompt 14): packages stored by the engine with
// SHA-256 integrity, verified before every install use. Works without network once
// imported/downloaded.
export function FirmwareLibraryPanel() {
  const list = useRead('firmware/library', 5000);
  const usage = useRead('firmware/library/usage', 5000);
  const packages: LibraryPackage[] = (list.data?.packages as LibraryPackage[]) ?? [];
  const totalBytes = Number(usage.data?.totalBytes ?? list.data?.totalBytes ?? 0);
  const [stack, setStack] = useState<(typeof stacks)[number]>('betaflight');
  const [target, setTarget] = useState('');
  const [version, setVersion] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [downloadSha, setDownloadSha] = useState('');
  const [busyPkg, setBusyPkg] = useState('');
  const { run, busy, feedback } = useTask();
  const fmtBytes = (n: number) =>
    n > 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MiB` : n > 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} B`;

  return (
    <Section title="Offline firmware library">
      <p>
        Stored packages: <strong>{packages.length}</strong> · Storage used: <strong>{fmtBytes(totalBytes)}</strong>.
        Cached files are SHA-256 verified before every installation use and remain available offline.
      </p>
      {packages.length === 0 && <p role="status">No firmware packages stored yet. Import a local file or download a release below.</p>}
      {packages.map((p) => (
        <div key={p.packageId} className="tool-row">
          <span>
            <strong>{p.stack}</strong> {p.manufacturer ? `${p.manufacturer} · ` : ''}
            {p.target} {p.version} · {fmtBytes(p.byteCount)} · <code>{p.sha256.slice(0, 12)}…</code>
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
      <div className="tool-row">
        <label>
          Stack{' '}
          <select value={stack} onChange={(e) => setStack(e.target.value as (typeof stacks)[number])}>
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
                  fileName: file.name,
                  base64: await base64(file),
                });
                return `Stored ${(data as LibraryPackage).target} ${(data as LibraryPackage).version} in the offline library.`;
              });
            }}
          />
        </label>
      </div>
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
                      },
                );
                return `Downloaded and stored ${(data as LibraryPackage).target} ${(data as LibraryPackage).version} offline.`;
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
