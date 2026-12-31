import React, { useCallback, useEffect, useState } from 'react';
import { gcsApi } from '../api/gcsClient';
import {
  evaluateScriptStorage,
  planScriptOperation,
  validateScriptPath,
  type ScriptEntry,
} from '../planning/luaScripts';

/**
 * Onboard Lua script management (task 042) over the backend MAVFTP routes
 * (`/api/vehicles/:key/files...`). The backend enforces trusted, connected
 * and disarmed state plus upload readback verification; this panel adds the
 * frontend path policy (`luaScripts`) and explicit confirmation for
 * destructive operations. Uploaded scripts are never executed from here.
 */

interface ListedEntry {
  kind?: 'file' | 'directory' | 'skip';
  name?: string;
  sizeBytes?: number;
}

const ROOTS = ['APM/scripts', 'scripts'] as const;
const vehiclePath = (p: string) => (p.startsWith('/') ? p : '/' + p);

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function LuaScriptPanel({
  vehicleKey,
  scrEnable,
  disabled,
}: {
  vehicleKey: string;
  scrEnable?: number;
  disabled?: boolean;
}) {
  const [root, setRoot] = useState<(typeof ROOTS)[number]>('APM/scripts');
  const [entries, setEntries] = useState<ScriptEntry[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadName, setUploadName] = useState('');
  const [uploadData, setUploadData] = useState<Uint8Array | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [crcs, setCrcs] = useState<Record<string, number>>({});

  const browse = useCallback(async () => {
    setBusy(true);
    try {
      const res = (await gcsApi.listFiles(vehicleKey, vehiclePath(root))) as { entries?: ListedEntry[] };
      const mapped: ScriptEntry[] = (res.entries ?? [])
        .filter((e) => e.kind !== 'skip' && e.name)
        .map((e) => ({
          path: `${root}/${e.name}`.replace(/\/+$/, ''),
          sizeBytes: typeof e.sizeBytes === 'number' ? e.sizeBytes : null,
          isDirectory: e.kind === 'directory',
        }));
      setEntries(mapped);
      setStatus(`Listed ${mapped.length} entr${mapped.length === 1 ? 'y' : 'ies'} in ${root}.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
      setEntries([]);
    } finally {
      setBusy(false);
    }
  }, [vehicleKey, root]);

  useEffect(() => {
    void browse();
  }, [browse]);

  const storage = evaluateScriptStorage({ entries });
  const existingPaths = entries.map((e) => e.path);
  const targetPath = uploadName.trim() ? `${root}/${uploadName.replace(/^\/+/, '')}` : '';
  const uploadPlan = targetPath
    ? planScriptOperation({
        operation: existingPaths.includes(targetPath) ? 'upload-overwrite' : 'upload-new',
        path: targetPath,
        existingPaths,
        confirmed: confirmOverwrite,
      })
    : null;

  const doUpload = async () => {
    if (!uploadData || !uploadPlan?.allowed) return;
    setBusy(true);
    try {
      const res = (await gcsApi.uploadFile(vehicleKey, vehiclePath(targetPath), toBase64(uploadData))) as {
        verified?: boolean;
        bytes?: number;
      };
      setStatus(
        res.verified
          ? `Uploaded and readback-verified ${targetPath} (${res.bytes ?? uploadData.length} bytes). Script is not executed automatically.`
          : `Upload returned without readback verification for ${targetPath}.`,
      );
      setUploadData(null);
      setUploadName('');
      setConfirmOverwrite(false);
      await browse();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const doDownload = async (path: string) => {
    setBusy(true);
    try {
      const res = (await gcsApi.downloadFile(vehicleKey, vehiclePath(path))) as { base64?: string };
      if (!res.base64) throw new Error('Vehicle returned no file data');
      const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = path.split('/').pop() ?? 'script.lua';
      a.click();
      URL.revokeObjectURL(url);
      setStatus(`Downloaded ${path} (${bytes.length} bytes).`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async (path: string) => {
    const plan = planScriptOperation({ operation: 'delete', path, existingPaths, confirmed: confirmDelete === path });
    if (!plan.allowed) {
      setStatus(plan.reasons.join(' '));
      return;
    }
    setBusy(true);
    try {
      await gcsApi.removeFile(vehicleKey, vehiclePath(path));
      setStatus(`Removed ${path}.`);
      setConfirmDelete(null);
      await browse();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const doCrc = async (path: string) => {
    try {
      const res = (await gcsApi.fileCrc(vehicleKey, vehiclePath(path))) as { crc32?: number };
      if (typeof res.crc32 === 'number') setCrcs((prev) => ({ ...prev, [path]: res.crc32! }));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="mt-2 rounded border border-slate-700 p-2 text-[11px] text-slate-300">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">Lua scripts (MAVFTP):</span>
        <span>{typeof scrEnable === 'number' ? `SCR_ENABLE=${scrEnable}` : 'SCR_ENABLE not reported'}</span>
        <label>
          Root{' '}
          <select
            value={root}
            onChange={(e) => setRoot(e.target.value as (typeof ROOTS)[number])}
            disabled={busy}
            className="bg-slate-800"
          >
            {ROOTS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void browse()} disabled={busy}>
          Browse
        </button>
      </div>
      <div className="mt-1 text-slate-400">
        Storage: {storage.reason}
        {disabled ? ' File changes require a trusted, disarmed controller with synced parameters.' : ''}
      </div>
      <ul className="mt-1 space-y-1">
        {entries.map((e) => (
          <li key={e.path} className="flex flex-wrap items-center gap-2">
            <span>
              {e.isDirectory ? '📁 ' : ''}
              {e.path}
              {typeof e.sizeBytes === 'number' ? ` (${e.sizeBytes} B)` : ''}
              {crcs[e.path] !== undefined ? ` CRC32=${crcs[e.path]}` : ''}
            </span>
            {!e.isDirectory && (
              <>
                <button type="button" onClick={() => void doDownload(e.path)} disabled={busy}>
                  Download
                </button>
                <button type="button" onClick={() => void doCrc(e.path)} disabled={busy}>
                  CRC32
                </button>
                <label>
                  <input
                    type="checkbox"
                    checked={confirmDelete === e.path}
                    onChange={(ev) => setConfirmDelete(ev.target.checked ? e.path : null)}
                  />{' '}
                  confirm delete
                </label>
                <button
                  type="button"
                  onClick={() => void doDelete(e.path)}
                  disabled={busy || disabled || confirmDelete !== e.path}
                >
                  Delete
                </button>
              </>
            )}
          </li>
        ))}
        {entries.length === 0 && <li className="text-slate-500">No entries listed (browse may have failed or the folder is empty).</li>}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="font-semibold">Upload:</span>
        <input
          type="file"
          accept=".lua,.txt"
          disabled={busy || disabled}
          onChange={(ev) => {
            const file = ev.target.files?.[0];
            if (!file) return;
            setUploadName(file.name);
            void file.arrayBuffer().then((buf) => setUploadData(new Uint8Array(buf)));
          }}
        />
        <input
          value={uploadName}
          onChange={(ev) => setUploadName(ev.target.value)}
          placeholder="file.lua"
          disabled={busy || disabled}
          className="w-36 bg-slate-800 px-1"
        />
        {uploadPlan?.requiresConfirmation && (
          <label>
            <input type="checkbox" checked={confirmOverwrite} onChange={(ev) => setConfirmOverwrite(ev.target.checked)} />{' '}
            confirm overwrite
          </label>
        )}
        <button type="button" onClick={() => void doUpload()} disabled={busy || !!disabled || !uploadData || !uploadPlan?.allowed}>
          Upload to {root}
        </button>
      </div>
      {uploadPlan && !uploadPlan.allowed && uploadName && (
        <div className="mt-1 text-amber-300">{uploadPlan.reasons.join(' ')}</div>
      )}
      <div className="mt-1 text-slate-400">
        Paths are restricted to {ROOTS.join(' / ')} (see planner validation:{' '}
        {validateScriptPath(`${root}/example.lua`).valid ? 'ok' : 'blocked'}). Uploaded scripts are never executed
        automatically.
      </div>
      {status && <div className="mt-1">{status}</div>}
    </div>
  );
}
