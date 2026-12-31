import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { gcsApi } from '../api/gcsClient';
import {
  analyzeLuaScript,
  evaluateScriptStorage,
  planScriptOperation,
  validateScriptPath,
  type LuaScriptAnalysis,
  type ScriptEntry,
} from '../planning/luaScripts';

/**
 * Onboard Lua scripting panel & static diagnostics (task 042).
 *
 * Uses existing backend MAVFTP routes (`/api/vehicles/:key/files...`) to list,
 * inspect, download, verify CRC32, upload, and delete scripts. Static
 * diagnostics (`analyzeLuaScript`) run strictly offline before upload and when
 * inspecting downloaded scripts. Scripts are NEVER auto-executed.
 */

export interface LuaScriptsPanelProps {
  vehicleKey?: string;
  params?: Readonly<Record<string, number | undefined>>;
  scrEnable?: number;
  scrHeapSize?: number;
  disabled?: boolean;
  onSave?: (values: Record<string, number>) => void;
}

interface ListedEntry {
  kind?: 'file' | 'directory' | 'skip';
  name?: string;
  sizeBytes?: number;
}

interface InspectedScript {
  path: string;
  source: string;
  analysis: LuaScriptAnalysis;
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

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function DiagnosticsView({ title, analysis }: { title: string; analysis: LuaScriptAnalysis }) {
  const heap = analysis.heapEstimate;
  const badgeClass = analysis.ok
    ? analysis.diagnostics.some((d) => d.severity === 'warning')
      ? 'bg-amber-900/70 text-amber-200 border-amber-500/50'
      : 'bg-emerald-900/70 text-emerald-200 border-emerald-500/50'
    : 'bg-rose-900/70 text-rose-200 border-rose-500/50';
  const heapClass =
    heap.status === 'exceeds'
      ? 'text-rose-300'
      : heap.status === 'tight'
        ? 'text-amber-300'
        : heap.status === 'ok'
          ? 'text-emerald-300'
          : 'text-slate-400';

  return (
    <div className="mt-1.5 rounded border border-slate-700/70 bg-slate-950/60 p-2 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-200">{title}</span>
        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${badgeClass}`}>
          {analysis.summary}
        </span>
      </div>
      <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[10px] text-slate-400 sm:grid-cols-4">
        <div>Size: <span className="text-slate-200">{analysis.byteSize} B</span></div>
        <div>Lines: <span className="text-slate-200">{analysis.lineCount} ({analysis.codeLineCount} code)</span></div>
        <div>Scheduler return: <span className={analysis.hasSchedulerReturn ? 'text-emerald-300' : 'text-amber-300'}>{analysis.hasSchedulerReturn ? 'yes' : analysis.hasReturnStatement ? 'no interval' : 'missing'}</span></div>
        <div>Loop yield: <span className={analysis.hasInfiniteLoopWithoutYield ? 'text-rose-300' : 'text-emerald-300'}>{analysis.hasInfiniteLoopWithoutYield ? 'unbounded loop!' : 'ok'}</span></div>
      </div>
      <div className={`mt-1 text-[10px] ${heapClass}`}>
        Heap estimate: {heap.note}
        {heap.utilizationPct !== null && (
          <div className="mt-0.5 h-1.5 w-full max-w-xs overflow-hidden rounded bg-slate-800">
            <div
              className={`h-full ${heap.status === 'exceeds' ? 'bg-rose-500' : heap.status === 'tight' ? 'bg-amber-400' : 'bg-emerald-400'}`}
              style={{ width: `${Math.min(100, Math.max(2, heap.utilizationPct))}%` }}
            />
          </div>
        )}
      </div>
      {analysis.diagnostics.length > 0 ? (
        <ul className="mt-1.5 space-y-0.5">
          {analysis.diagnostics.map((d, idx) => (
            <li key={`${d.code}-${idx}`} className="flex flex-wrap items-start gap-1.5 text-[10px]">
              <span
                className={
                  d.severity === 'error'
                    ? 'font-semibold text-rose-300'
                    : d.severity === 'warning'
                      ? 'font-semibold text-amber-300'
                      : 'text-sky-300'
                }
              >
                [{d.severity}]
              </span>
              {d.line !== null && <span className="font-mono text-slate-500">L{d.line}</span>}
              <span className="text-slate-300">{d.message}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-1 text-[10px] text-emerald-300">No static issues detected.</div>
      )}
    </div>
  );
}

export function LuaScriptsPanel({
  vehicleKey,
  params,
  scrEnable,
  scrHeapSize,
  disabled,
  onSave,
}: LuaScriptsPanelProps) {
  const effectiveScrEnable = scrEnable ?? params?.['SCR_ENABLE'];
  const effectiveScrHeapSize = scrHeapSize ?? params?.['SCR_HEAP_SIZE'];

  const luaParamNames = useMemo(
    () =>
      params
        ? Object.keys(params)
            .filter((n) => /^SCR_/.test(n) && typeof params[n] === 'number')
            .sort()
        : [],
    [params],
  );
  const paramKey = luaParamNames.map((n) => `${n}=${params?.[n]}`).join('|');
  const [paramDraftState, setParamDraftState] = useState<{ key: string; draft: Record<string, string> }>(() => ({
    key: paramKey,
    draft: Object.fromEntries(luaParamNames.map((n) => [n, String(params?.[n] ?? '')])),
  }));
  const paramDraft =
    paramDraftState.key === paramKey
      ? paramDraftState.draft
      : Object.fromEntries(luaParamNames.map((n) => [n, String(params?.[n] ?? '')]));
  const [paramNote, setParamNote] = useState('');

  const [root, setRoot] = useState<(typeof ROOTS)[number]>('APM/scripts');
  const [entries, setEntries] = useState<ScriptEntry[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadName, setUploadName] = useState('');
  const [uploadData, setUploadData] = useState<Uint8Array | null>(null);
  const [uploadText, setUploadText] = useState<string | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [ackDiagnostics, setAckDiagnostics] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [crcs, setCrcs] = useState<Record<string, number>>({});
  const [inspected, setInspected] = useState<InspectedScript | null>(null);

  const browse = useCallback(async () => {
    if (!vehicleKey) return;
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
    if (vehicleKey) void browse();
  }, [vehicleKey, browse]);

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

  const uploadAnalysis = useMemo(
    () =>
      uploadText !== null
        ? analyzeLuaScript(uploadText, {
            scrHeapSizeBytes: effectiveScrHeapSize,
            fileName: uploadName || undefined,
          })
        : null,
    [uploadText, effectiveScrHeapSize, uploadName],
  );
  const blockedByDiagnostics = Boolean(uploadAnalysis && !uploadAnalysis.ok && !ackDiagnostics);

  const doUpload = async () => {
    if (!vehicleKey || !uploadData || !uploadPlan?.allowed || blockedByDiagnostics) return;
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
      setUploadText(null);
      setUploadName('');
      setConfirmOverwrite(false);
      setAckDiagnostics(false);
      await browse();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const doInspect = async (path: string) => {
    if (!vehicleKey) return;
    setBusy(true);
    try {
      const res = (await gcsApi.downloadFile(vehicleKey, vehiclePath(path))) as { base64?: string };
      if (!res.base64) throw new Error('Vehicle returned no file data');
      const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
      const source = decodeUtf8(bytes);
      const analysis = analyzeLuaScript(source, {
        scrHeapSizeBytes: effectiveScrHeapSize,
        fileName: path.split('/').pop() ?? path,
      });
      setInspected({ path, source, analysis });
      setStatus(`Inspected ${path} (${bytes.length} bytes). Static analysis only — script was not executed.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const doDownload = async (path: string) => {
    if (!vehicleKey) return;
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
    if (!vehicleKey) return;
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
      if (inspected?.path === path) setInspected(null);
      await browse();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const doCrc = async (path: string) => {
    if (!vehicleKey) return;
    try {
      const res = (await gcsApi.fileCrc(vehicleKey, vehiclePath(path))) as { crc32?: number };
      if (typeof res.crc32 === 'number') setCrcs((prev) => ({ ...prev, [path]: res.crc32! }));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const changedParams: Record<string, number> = {};
  let paramInvalid = false;
  for (const n of luaParamNames) {
    const text = paramDraft[n] ?? '';
    if (text.trim() === '') continue;
    const value = Number(text);
    if (!Number.isFinite(value)) paramInvalid = true;
    else if (value !== params?.[n]) changedParams[n] = value;
  }

  return (
    <div className="mt-2 rounded border border-slate-700/70 bg-slate-900/50 p-2.5 text-[11px] text-slate-300">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-100">Lua scripts &amp; static diagnostics:</span>
        <span>{typeof effectiveScrEnable === 'number' ? `SCR_ENABLE=${effectiveScrEnable}` : 'SCR_ENABLE not reported'}</span>
        <span className="text-slate-400">
          {typeof effectiveScrHeapSize === 'number' ? `SCR_HEAP_SIZE=${effectiveScrHeapSize} B` : 'SCR_HEAP_SIZE not reported'}
        </span>
      </div>

      {luaParamNames.length > 0 && (
        <div className="mt-1.5">
          <div className="flex flex-wrap gap-2">
            {luaParamNames.map((n) => (
              <label key={n} className="text-[11px] text-slate-400">
                {n}
                <input
                  aria-label={n}
                  type="number"
                  step="any"
                  className="ml-1 w-24 rounded border border-slate-700 bg-slate-800 px-1 py-0.5 text-slate-200"
                  value={paramDraft[n] ?? ''}
                  disabled={!onSave}
                  onChange={(e) => {
                    setParamNote('');
                    setParamDraftState({ key: paramKey, draft: { ...paramDraft, [n]: e.target.value } });
                  }}
                />
              </label>
            ))}
          </div>
          {onSave && (
            <div className="mt-1 flex items-center gap-2">
              <button
                type="button"
                className="rounded border border-slate-600 px-2 py-0.5 text-[11px] text-slate-200 disabled:opacity-50"
                disabled={paramInvalid || Object.keys(changedParams).length === 0}
                onClick={() => {
                  onSave(changedParams);
                  setParamNote(`Submitted ${Object.keys(changedParams).length} SCR_* change(s) for confirmation.`);
                }}
              >
                Apply {Object.keys(changedParams).length} SCR_* change(s)
              </button>
              {paramInvalid && <span className="text-[10px] text-rose-300">Enter numeric values.</span>}
              {paramNote && <span className="text-[10px] text-slate-400">{paramNote}</span>}
            </div>
          )}
        </div>
      )}

      {!vehicleKey ? (
        <div className="mt-1.5 text-[11px] text-slate-500">
          Connect a vehicle to access onboard MAVFTP script storage; no onboard script listing is available offline. You can still run local static checks by selecting a script below.
        </div>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label>
              Root{' '}
              <select
                value={root}
                onChange={(e) => setRoot(e.target.value as (typeof ROOTS)[number])}
                disabled={busy}
                className="rounded border border-slate-700 bg-slate-800 px-1 py-0.5"
              >
                {ROOTS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="rounded border border-slate-600 px-2 py-0.5" onClick={() => void browse()} disabled={busy}>
              Browse
            </button>
            <span className="text-[10px] text-slate-400">
              Storage: {storage.reason}
              {disabled ? ' File changes require a trusted, disarmed controller with synced parameters.' : ''}
            </span>
          </div>

          <ul className="mt-1.5 space-y-1">
            {entries.map((e) => (
              <li key={e.path} className="flex flex-wrap items-center gap-2 rounded border border-slate-800 bg-slate-900/40 px-2 py-1">
                <span>
                  {e.isDirectory ? '📁 ' : ''}
                  {e.path}
                  {typeof e.sizeBytes === 'number' ? ` (${e.sizeBytes} B)` : ''}
                  {crcs[e.path] !== undefined ? ` CRC32=${crcs[e.path]}` : ''}
                </span>
                {!e.isDirectory && (
                  <>
                    <button type="button" className="rounded border border-sky-700/70 px-1.5 py-0.5 text-[10px] text-sky-200" onClick={() => void doInspect(e.path)} disabled={busy}>
                      Inspect
                    </button>
                    <button type="button" className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px]" onClick={() => void doDownload(e.path)} disabled={busy}>
                      Download
                    </button>
                    <button type="button" className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px]" onClick={() => void doCrc(e.path)} disabled={busy}>
                      CRC32
                    </button>
                    <label className="text-[10px] text-slate-400">
                      <input
                        type="checkbox"
                        checked={confirmDelete === e.path}
                        onChange={(ev) => setConfirmDelete(ev.target.checked ? e.path : null)}
                      />{' '}
                      confirm delete
                    </label>
                    <button
                      type="button"
                      className="rounded border border-rose-700/70 px-1.5 py-0.5 text-[10px] text-rose-200 disabled:opacity-50"
                      onClick={() => void doDelete(e.path)}
                      disabled={busy || disabled || confirmDelete !== e.path}
                    >
                      Delete
                    </button>
                  </>
                )}
              </li>
            ))}
            {entries.length === 0 && (
              <li className="text-slate-500">No entries listed (browse may have failed or the folder is empty).</li>
            )}
          </ul>
        </>
      )}

      {inspected && (
        <div className="mt-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-slate-300">Inspected onboard script: {inspected.path}</span>
            <button type="button" className="text-[10px] text-slate-400 hover:text-slate-200" onClick={() => setInspected(null)}>
              Close
            </button>
          </div>
          <DiagnosticsView title="Downloaded script diagnostics" analysis={inspected.analysis} />
          <pre className="mt-1 max-h-40 overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
            {inspected.source}
          </pre>
        </div>
      )}

      <div className="mt-2 border-t border-slate-800 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-200">{vehicleKey ? 'Pre-upload diagnostics & upload:' : 'Local script diagnostics:'}</span>
          <input
            type="file"
            accept=".lua,.txt"
            disabled={busy || (Boolean(vehicleKey) && Boolean(disabled))}
            onChange={(ev) => {
              const file = ev.target.files?.[0];
              if (!file) return;
              setUploadName(file.name);
              setAckDiagnostics(false);
              void file.arrayBuffer().then((buf) => {
                const bytes = new Uint8Array(buf);
                setUploadData(bytes);
                setUploadText(decodeUtf8(bytes));
              });
            }}
          />
          {vehicleKey && (
            <>
              <input
                value={uploadName}
                onChange={(ev) => setUploadName(ev.target.value)}
                placeholder="file.lua"
                disabled={busy || disabled}
                className="w-36 rounded border border-slate-700 bg-slate-800 px-1 py-0.5"
              />
              {uploadPlan?.requiresConfirmation && (
                <label className="text-[10px] text-amber-200">
                  <input type="checkbox" checked={confirmOverwrite} onChange={(ev) => setConfirmOverwrite(ev.target.checked)} />{' '}
                  confirm overwrite
                </label>
              )}
              <button
                type="button"
                className="rounded border border-emerald-600/70 bg-emerald-950/60 px-2 py-0.5 text-emerald-200 disabled:opacity-50"
                onClick={() => void doUpload()}
                disabled={busy || Boolean(disabled) || !uploadData || !uploadPlan?.allowed || blockedByDiagnostics}
              >
                Upload to {root}
              </button>
            </>
          )}
        </div>

        {uploadAnalysis && (
          <div className="mt-1">
            <DiagnosticsView title="Pre-upload static diagnostics" analysis={uploadAnalysis} />
            {!uploadAnalysis.ok && vehicleKey && (
              <label className="mt-1 flex items-center gap-1.5 text-[10px] text-rose-300">
                <input
                  type="checkbox"
                  checked={ackDiagnostics}
                  onChange={(ev) => setAckDiagnostics(ev.target.checked)}
                />
                Acknowledge error-level static diagnostics before uploading (script will still never be auto-executed).
              </label>
            )}
          </div>
        )}

        {uploadPlan && !uploadPlan.allowed && uploadName && vehicleKey && (
          <div className="mt-1 text-[10px] text-amber-300">{uploadPlan.reasons.join(' ')}</div>
        )}
      </div>

      <div className="mt-1.5 text-[10px] text-slate-500">
        Paths are restricted to {ROOTS.join(' / ')} (planner validation: {validateScriptPath(`${root}/example.lua`).valid ? 'ok' : 'blocked'}). Uploaded and inspected scripts are never executed automatically.
      </div>
      {status && <div className="mt-1 text-[10px] text-slate-300">{status}</div>}
    </div>
  );
}
