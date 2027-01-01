import { regionalFormat } from '../api/locale.ts';
import {PhotoMatch} from './PhotoMatch.tsx';
import type { Fields, Vehicle, Snapshot } from '../contracts.ts';
import { Support } from './Support.tsx';
import { transferLogs } from '../api/logTransfer.ts';
import {
  analyzeVibration,
  buildSpectrogram,
  FFT_WINDOWS,
  type FftWindowKind,
  logTimestampToMs,
  safeDtStatsFromTimestamps,
  sampleRateHzFromTimestamps,
  toDecibels,
} from '../planning/fftAnalysis.ts';
import { buildKmz, extractTrajectoryPoints } from '../planning/kmzExport.ts';
import { saveBytes } from '../api/browserFiles.ts';
import { resolveLogExtension } from '../planning/logFormat.ts';
import { planLocalRetention } from '../planning/logRetention.ts';
import { buildExtractionExport, type RecordedMessage } from '../planning/logExtraction.ts';
import { strToU8, zipSync } from 'fflate';
import {
  interpolatePosition,
  matchPhotos,
  resultFix,
  summarizeGeotag,
  type PhotoGeotagResult,
} from '../planning/cameraGeotag.ts';
import { taggedCopy, xmpSidecar } from '../planning/photoTrack.ts';
import { advanceUpload, buildUploadPlan, isFlightReviewUrl, type UploadOutcome } from '../planning/flightReview.ts';
import {
  alignSeries,
  clampWindow,
  downsamplePeakEnvelope,
  groupByUnit,
  nearestSample,
  panWindow,
  rangeExportRows,
  resolveSignalUnit,
  seriesBounds,
  seriesValueRange,
  sliceSeriesWindow,
  zoomWindow,
  type SignalSeries,
  type TimeWindow,
} from '../planning/graphSeries.ts';
import { reviewLog } from '../planning/logReview.ts';
import React, { useState, useEffect, useMemo } from 'react';
import {
  ToolPage,
  Section,
  fmt,
  auth,
  station,
  vehicle,
  useRead,
  useTask,
  endpoint,
  download,
  base64,
} from './Tools.tsx';

const tabs = {
  record: 'Telemetry recordings',
  inspect: 'MAVLink Inspector',
  logs: 'Onboard logs',
  files: 'Vehicle files',
  analysis: 'Flight analytics',
  history: 'Command history',
  traffic: 'ADS-B traffic',
  geotag: 'Geotag images',
  unified: 'Unified logs',
  support: 'Remote support',
};
function Inspector({ id }: { id: string }) {
  const { data, error } = useRead(endpoint(id, 'inspector'), 500);
  const [name, pick] = useState('ATTITUDE'),
    [field, choose] = useState('roll'),
    [filter, search] = useState(''),
    [series, store] = useState<Fields[]>([]);
  const messages = data?.messages || [],
    msg = messages.find((m: any) => m.name === name);
  useEffect(() => {
    store([]);
  }, [name, field]);
  useEffect(() => {
    if (!Number.isFinite(msg?.fields[field]) || msg.ageMs > 3000) return;
    store((s) =>
      s.at(-1)?.t === msg.receivedAtMs ? s : [...s.slice(-119), { t: msg.receivedAtMs, v: msg.fields[field] }],
    );
  }, [msg, field]);
  const low = Math.min(...series.map((s) => s.v)),
    high = Math.max(...series.map((s) => s.v));
  return (
    <>
      <Section title="Message traffic">
        <input placeholder="Filter message or ID" value={filter} onChange={(e) => search(e.target.value)} />
        <p>{error || 'Select a message to inspect its fields. Rates are measured at the receiver.'}</p>
        <div className="tool-scroll">
          <table>
            <thead>
              <tr>
                <th>Message</th>
                <th>ID</th>
                <th>Count</th>
                <th>Hz</th>
                <th>Age</th>
              </tr>
            </thead>
            <tbody>
              {messages
                .filter((m: any) => (m.name + ' ' + m.id).includes(filter.toUpperCase()))
                .map((m: any) => (
                  <tr key={m.id}>
                    <td>
                      <button
                        aria-pressed={m === msg}
                        onClick={() => {
                          pick(m.name);
                          choose(Object.keys(m.fields).find((k) => Number.isFinite(m.fields[k])) || '');
                        }}
                      >
                        {m.name}
                      </button>
                    </td>
                    <td>{m.id}</td>
                    <td>{m.count}</td>
                    <td>{fmt(m.hz)}</td>
                    <td>{m.ageMs} ms</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>
      {msg && (
        <Section title={name + ' · ' + field}>
          <select value={field} onChange={(e) => choose(e.target.value)}>
            {Object.entries(msg.fields)
              .filter(([, v]) => Number.isFinite(v))
              .map(([k]) => (
                <option key={k}>{k}</option>
              ))}
          </select>
          {series.length > 1 && (
            <>
              <small>
                {series.length} samples · min {low} · max {high} · latest {series.at(-1)?.v}
              </small>
              <svg height="130" viewBox="0 0 700 130" preserveAspectRatio="none">
                <polyline
                  fill="none"
                  stroke="#58a6ff"
                  strokeWidth="2"
                  points={series
                    .map(({ v }, i) =>
                      [(i * 700) / (series.length - 1), 120 - (110 * (v - low)) / (high - low || 1)].join(','),
                    )
                    .join(' ')}
                />
              </svg>
            </>
          )}
          <pre>{JSON.stringify(msg.fields, null, 2)}</pre>
        </Section>
      )}
    </>
  );
}
function Files({ id }: { id: string }) {
  const [path, set] = useState('/'),
    [file, pick] = useState<File>(),
    [list, show] = useState<Fields[]>([]);
  const { run, feedback } = useTask();
  const load = (p: any) =>
    run(async () => {
      const r = await vehicle(id, 'files?path=' + encodeURIComponent(p));
      set(p);
      show(
        r.entries
          .filter((e: any) => e.kind !== 'skip')
          .map((e: any) => ({ ...e, path: p.replace(/\/$/, '') + '/' + e.name })),
      );
      return r.entries.length + ' entries';
    });
  return (
    <Section title="MAVFTP">
      <div className="tool-row">
        <input value={path} onChange={(e) => set(e.target.value)} />
        <button onClick={() => load(path)}>List directory</button>
        <button onClick={() => load('/')}>Root</button>
      </div>
      {list.map((e) => (
        <div className="tool-row" key={e.path}>
          <span>{e.path}</span>
          {e.kind === 'directory' ? (
            <button onClick={() => load(e.path)}>Open</button>
          ) : (
            <>
              <button
                onClick={() =>
                  run(async () =>
                    download(
                      e.name,
                      (await vehicle(id, 'files/download?path=' + encodeURIComponent(e.path))).base64,
                      true,
                    ),
                  )
                }
              >
                Download
              </button>
              <button onClick={() => run(() => vehicle(id, 'files/crc?path=' + encodeURIComponent(e.path)))}>
                CRC32
              </button>
            </>
          )}
        </div>
      ))}
      <input type="file" onChange={(e) => pick(e.target.files?.[0])} />
      <button
        disabled={!file}
        onClick={() =>
          run(async () => {
            if (!file) return;
            const dest = path.replace(/\/$/, '') + '/' + file.name;
            if (confirm('Upload and potentially overwrite ' + dest + ' on ' + id + '?'))
              return vehicle(id, 'files/upload', { auth, path: dest, base64: await base64(file) });
          })
        }
      >
        Upload into specified directory
      </button>
      {feedback}
    </Section>
  );
}
function Logs({ id, firstSeenAtMs, retainLocal, controller }: { id: string; firstSeenAtMs?: number; retainLocal?: boolean; controller?: Vehicle | null }) {
  const [logs, set] = useState<import('../contracts.ts').LogEntry[]>([]),
    [pinnedIds, setPinnedIds] = useState<Set<number>>(() => new Set()),
    [maxCountText, setMaxCountText] = useState(''),
    [maxAgeDaysText, setMaxAgeDaysText] = useState(''),
    [eraseOpen, setEraseOpen] = useState(false),
    [eraseConfirm, setEraseConfirm] = useState(''),
    { run, feedback } = useTask();
  const eraseReady = Boolean(controller?.identity.trusted && controller.connectionStatus === 'connected' && !controller.armed);
  const maxCount = maxCountText.trim() !== '' && /^\d+$/.test(maxCountText.trim()) ? Number(maxCountText.trim()) : null;
  const maxAgeDays = maxAgeDaysText.trim() !== '' && Number.isFinite(Number(maxAgeDaysText)) && Number(maxAgeDaysText) >= 0 ? Number(maxAgeDaysText) : null;
  const retentionPlan = useMemo(
    () =>
      planLocalRetention(
        logs.map((l) => ({
          id: String(l.id),
          savedAtMs: l.timeUtc > 0 ? l.timeUtc * 1000 : Date.now(),
          sizeBytes: l.sizeBytes,
          pinned: pinnedIds.has(l.id),
        })),
        {
          retainLocal,
          maxCount,
          maxAgeMs: maxAgeDays !== null ? maxAgeDays * 86_400_000 : null,
        },
      ),
    [logs, pinnedIds, retainLocal, maxCount, maxAgeDays],
  );
  const reviewIdSet = useMemo(() => new Set(retentionPlan.candidatesForReview.map((x) => x.id)), [retentionPlan]);
  const togglePin = (logId: number) =>
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(logId)) next.delete(logId);
      else next.add(logId);
      return next;
    });
  return (
    <Section>
      <p>
        Local retention preference: <strong>{retainLocal === false ? 'Review old copies' : 'Retain all'}</strong>.
        Onboard and local logs are never auto-deleted (autoDelete: {String(retentionPlan.autoDelete)}).
      </p>
      <div className="tool-row">
        <label>
          Keep newest (review hint)
          <input type="number" min={0} placeholder="All" value={maxCountText} onChange={(e) => setMaxCountText(e.target.value)} />
        </label>
        <label>
          Max age days (review hint)
          <input type="number" min={0} placeholder="Any" value={maxAgeDaysText} onChange={(e) => setMaxAgeDaysText(e.target.value)} />
        </label>
        {logs.length > 0 && (
          <span>
            Keep: {retentionPlan.keep.length} · Pinned: {retentionPlan.protectedIds.length} · Review candidates:{' '}
            {retentionPlan.candidatesForReview.length}
          </span>
        )}
      </div>
      <button
        onClick={() =>
          run(async () => {
            const r = await vehicle(id, 'logs');
            set(r.logs);
            return r.logs.length + ' logs';
          })
        }
      >
        Request onboard list
      </button>
      <button
        disabled={!logs.length}
        onClick={() =>
          run(async () => {
            const folder = await window.showDirectoryPicker!({ mode: 'readwrite' });
            if (firstSeenAtMs === undefined) throw Error('Controller session identity unavailable; reconnect and retry.');
            const saved = await transferLogs({ vehicleKey: id, firstSeenAtMs }, folder, logs);
            return saved + ' logs saved';
          })
        }
      >
        Download missing logs to folder
      </button>
      <div className="tool-row logs-erase">
        <button disabled={!eraseReady || !logs.length} onClick={() => setEraseOpen((open) => !open)}>
          Erase all onboard logs
        </button>
        <small>
          Sends MAVLink LOG_ERASE to the controller (ArduPilot and PX4). It permanently deletes every onboard log.
          {controller && controller.armed ? ' Land and disarm before erasing.' : ''}
          {!controller ? ' Connect a controller first.' : ''}
        </small>
      </div>
      {eraseOpen && (
        <section className="logs-erase-confirm" aria-label="Erase all onboard logs">
          <p>Type ERASE to permanently delete all {logs.length} onboard log(s) on the controller.</p>
          <label>
            Type ERASE to confirm{' '}
            <input value={eraseConfirm} onChange={(e) => setEraseConfirm(e.target.value)} />
          </label>
          <div className="tool-row">
            <button
              className="logs-danger"
              disabled={eraseConfirm !== 'ERASE' || !eraseReady}
              onClick={() =>
                run(async () => {
                  const result = await vehicle(id, 'logs/erase', { auth, confirm: eraseConfirm });
                  setEraseOpen(false);
                  setEraseConfirm('');
                  const refreshed = await vehicle(id, 'logs');
                  set(refreshed.logs);
                  return typeof result.note === 'string' ? result.note : result.erased ? 'Onboard logs erased' : 'Erase requested';
                })
              }
            >
              Erase all logs
            </button>
            <button
              disabled={false}
              onClick={() => {
                setEraseOpen(false);
                setEraseConfirm('');
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
      {logs.map((l) => (
        <div className="tool-row" key={l.id}>
          <label>
            <input type="checkbox" checked={pinnedIds.has(l.id)} onChange={() => togglePin(l.id)} /> Pin
          </label>
          Log {l.id} · {l.sizeBytes} bytes
          {reviewIdSet.has(String(l.id)) ? ' · [Review candidate]' : ''}
          {['summary', 'samples', 'download'].map((k) => (
            <button
              key={k}
              onClick={() =>
                run(async () => {
                  const r = await vehicle(id, 'logs/' + k + '?id=' + l.id);
                  if (k === 'download') {
                    const extension = resolveLogExtension(Uint8Array.fromBase64(r.base64), {
                      format: typeof r.format === 'string' ? r.format : undefined,
                      extension: typeof r.extension === 'string' ? r.extension : undefined,
                    });
                    download('log-' + l.id + extension, r.base64, true);
                  }
                  else return r;
                })
              }
            >
              {k}
            </button>
          ))}
        </div>
      ))}
      {feedback}
    </Section>
  );
}
function Geo() {
  const { run, busy, feedback } = useTask(),
    [photos, show] = useState<Fields[]>([]);
  return (
    <Section title="Create XMP sidecars">
      <p>
        Choose JSON containing photos (name, utcMs) and fixes (utcMs, latitude, longitude, altitudeMslM). Optional
        offsetMs and maxDeltaMs adjust matching.
      </p>
      <label>
        Photos and fixes JSON{' '}
        <input
          type="file"
          accept=".json"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f)
              run(async () => {
                const r = await station('analysis/geotag', JSON.parse(await f.text()));
                show(r.photos);
                return r.photos.filter((p: any) => p.matched).length + ' matches';
              });
          }}
        />
      </label>
      {feedback}
      {photos.map((p) => (
        <button key={p.name} disabled={!p.matched} onClick={() => download(p.name + '.xmp', p.xmp)}>
          {p.name} · {p.matched ? p.deltaMs + ' ms · Download XMP' : 'Unmatched'}
        </button>
      ))}
    </Section>
  );
}

function FlightReviewUpload() {
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [outcome, setOutcome] = useState<UploadOutcome | null>(null);
  const { run, feedback } = useTask();
  const plan = buildUploadPlan({
    fileName: file?.name ?? null,
    sizeBytes: file?.size ?? 0,
    consent,
    privacyAcknowledged: privacy,
  });
  return (
    <div>
      <h4>PX4 Flight Review upload (optional, explicit consent)</h4>
      <p>
        Uploads a selected PX4 ULog (.ulg) to PX4 Flight Review (review.px4.io or configured endpoint) through the
        backend. Logs can contain GPS positions, timestamps and vehicle identifiers that become publicly associated
        with the review. Nothing is sent until you tick both boxes and press Upload; the local file is never
        modified or deleted.
      </p>
      <div className="tool-row">
        <input
          type="file"
          accept=".ulg"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setOutcome(null);
          }}
        />
        <label>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I explicitly
          consent to this upload
        </label>
        <label>
          <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /> I understand
          the privacy exposure
        </label>
        <button
          disabled={!plan.allowed}
          onClick={() =>
            run(async () => {
              if (!file) throw new Error('Select a .ulg file first');
              const started = advanceUpload(plan, { type: 'start' });
              if (!started.accepted) throw new Error(started.reason);
              setOutcome({ ...started, plan: started.plan });
              const bytes = new Uint8Array(await file.arrayBuffer());
              let binary = '';
              for (let i = 0; i < bytes.length; i += 0x8000)
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
              const r = await station('logs/flight-review-upload', {
                base64: btoa(binary),
                fileName: file.name,
                consent: true,
                privacyAcknowledged: true,
                auth,
              });
              let current = advanceUpload(started.plan, { type: 'uploaded' });
              if (r.state === 'failed' || !r.httpStatus || r.httpStatus >= 400) {
                current = advanceUpload(current.plan, {
                  type: 'failed',
                  message: `Flight Review endpoint returned HTTP ${r.httpStatus ?? 'unknown'}; local file unchanged.`,
                });
                setOutcome(current);
                throw new Error(current.reason);
              }
              const candidateUrl =
                r.resultUrl ||
                (Array.isArray(r.candidateUrls)
                  ? r.candidateUrls.find((u: unknown) => typeof u === 'string' && isFlightReviewUrl(u))
                  : null);
              if (candidateUrl) {
                const linked = advanceUpload(current.plan, { type: 'result', url: String(candidateUrl) });
                if (!linked.accepted && !isFlightReviewUrl(String(candidateUrl))) {
                  // Self-hosted endpoint URL: backend returned exactly one candidate.
                  current = { ...linked, accepted: true, reason: 'Upload accepted; Flight Review link returned by the configured endpoint (non-official host).' };
                } else {
                  current = linked;
                }
              }
              setOutcome(current);
              return current.reason;
            })
          }
        >
          Upload to Flight Review
        </button>
      </div>
      {plan.blockedReasons.length > 0 && file && <p>Blocked: {plan.blockedReasons.join(', ')}</p>}
      {outcome && (
        <p>
          State: {outcome.state} — {outcome.reason}
          {outcome.resultUrl ? (
            <>
              {' '}
              <a href={outcome.resultUrl} target="_blank" rel="noreferrer">
                {outcome.resultUrl}
              </a>
            </>
          ) : outcome.state === 'processing' ? ' (no review link was returned by the endpoint yet)' : ''}
        </p>
      )}
      {feedback}
    </div>
  );
}

function UlogStreamPanel({ id }: { id: string }) {
  const [status, setStatus] = useState<Fields | null>(null);
  const { run, feedback } = useTask();
  const refresh = async () => {
    try {
      setStatus(await vehicle(id, 'ulog-stream/status'));
    } catch {
      setStatus(null);
    }
  };
  useEffect(() => {
    if (!status?.active) return;
    const timer = setInterval(() => void refresh(), 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.active, id]);
  return (
    <div>
      <h4>Live PX4 ULog streaming</h4>
      <p>
        Records LOGGING_DATA chunks streamed by a PX4 vehicle (enable MAVLink ULog streaming on the vehicle first;
        this GCS does not send a start command). Sequences are tracked, LOGGING_DATA_ACKED chunks are acknowledged,
        and incomplete recordings are preserved and flagged partial with their missing sequences.
      </p>
      <div className="tool-row">
        <button
          disabled={status?.active === true}
          onClick={() =>
            run(async () => {
              const s = await vehicle(id, 'ulog-stream/start', { auth });
              setStatus(s);
              return 'ULog stream recording started';
            })
          }
        >
          Start recording
        </button>
        <button
          disabled={status?.active !== true}
          onClick={() =>
            run(async () => {
              const s = await vehicle(id, 'ulog-stream/stop', { auth });
              setStatus(s);
              return s.partial
                ? `Stream stopped; partial recording preserved (${s.missingCount} missing sequences)`
                : 'Stream stopped';
            })
          }
        >
          Stop recording
        </button>
        <button onClick={() => void refresh()}>Refresh status</button>
        <button
          disabled={!status || status.receivedChunks === 0}
          onClick={() =>
            run(async () => {
              const r = await vehicle(id, 'ulog-stream/download');
              const bytes = Uint8Array.from(atob(String(r.base64)), (c) => c.charCodeAt(0));
              saveBytes(`streamed${resolveLogExtension(bytes, { format: 'ulog' })}`, bytes);
              return r.partial
                ? `Downloaded partial streaming log (${r.bytes} bytes; missing sequences: ${r.missingSeqs?.join(', ') || 'see status'})`
                : `Downloaded streaming log (${r.bytes} bytes)`;
            })
          }
        >
          Download .ulg
        </button>
      </div>
      {status ? (
        <p>
          State: {status.active ? 'recording' : 'stopped'} · chunks {status.receivedChunks} · duplicates{' '}
          {status.duplicateChunks} · missing sequences {status.missingCount}
          {status.missingSeqs?.length ? ` (${status.missingSeqs.slice(0, 20).join(', ')})` : ''} · buffered{' '}
          {status.bufferedBytes} B · dropped {status.droppedBytes} B · last acked seq {status.ackedSeq ?? '—'} ·
          partial: {String(status.partial === true)}
          {status.terminationReason ? ` · termination: ${status.terminationReason}` : ''}
        </p>
      ) : (
        <p>No stream session yet (PX4 vehicles only).</p>
      )}
      {feedback}
    </div>
  );
}

function UnifiedLogs({ id }: { id: string }) {
  const [logs, setLogs] = useState<import('../contracts.ts').LogEntry[]>([]),
    [result, setResult] = useState<Fields | null>(null),
    [field, setField] = useState(''),
    [geoResults, setGeoResults] = useState<PhotoGeotagResult[]>([]),
    [geoFiles, setGeoFiles] = useState<File[]>([]),
    [geoOffsetSec, setGeoOffsetSec] = useState('0'),
    [fieldB, setFieldB] = useState(''),
    [graphWindow, setGraphWindow] = useState<TimeWindow | null>(null),
    [fftWindow, setFftWindow] = useState<FftWindowKind>('hann'),
    [cursorMs, setCursorMs] = useState(''),
    [msgTypeFilter, setMsgTypeFilter] = useState(''),
    [msgPage, setMsgPage] = useState(0),
    [msgPageSize, setMsgPageSize] = useState(25),
    [filterMessagesToWindow, setFilterMessagesToWindow] = useState(false),
    { run, busy, feedback } = useTask();
  const samples: Fields[] = useMemo(
    () => (result?.summary?.samples as Fields[]) ?? (result?.summary?.records as Fields[]) ?? [],
    [result],
  );
  const rawFormat = String(result?.format ?? result?.summary?.format ?? '');
  const review = useMemo(() => (result ? reviewLog(rawFormat, samples) : null), [result, samples, rawFormat]);
  const totalReportedMessages = (() => {
    const raw = result?.summary?.messageCount ?? result?.summary?.packetCount;
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  })();
  const unitMap =
    result?.summary?.units && typeof result.summary.units === 'object'
      ? (result.summary.units as Record<string, string>)
      : null;
  const sampleName = (row: Fields) => String(row.messageName ?? row.name ?? 'sample');
  const numericFields = useMemo(
    () => [
      ...new Set(
        samples.flatMap((row) =>
          Object.entries(row.fields ?? {}).filter(([, v]) => typeof v === 'number').map(([k]) => k),
        ),
      ),
    ],
    [samples],
  );
  const messageTypeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of samples) {
      const name = sampleName(row);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [samples]);
  const timeField = ['TimeUS', 'timestamp', 'timestamp_us', 'time_boot_ms', 'time'].find((f) =>
    numericFields.includes(f),
  );
  const selectedField = field && numericFields.includes(field) ? field : numericFields[0];
  const seriesFor = (name: string) =>
    !selectedField
      ? []
      : samples
          .filter((row) => sampleName(row) === name)
          .flatMap((row, index) => {
            const value = row.fields?.[selectedField];
            const rawT = timeField ? Number(row.fields?.[timeField]) : NaN;
            const tMs = timeField ? logTimestampToMs(timeField, rawT, rawFormat) : NaN;
            return typeof value === 'number' && Number.isFinite(value) && Number.isFinite(tMs)
              ? [{ tMs, value, index }]
              : [];
          });
  const [showSpectrogram, setShowSpectrogram] = useState(false);
  const specHolder: { samples: number[]; tMs: number[]; rate: number } = { samples: [], tMs: [], rate: 0 };
  const fft = (() => {
    if (!timeField || !selectedField) return null;
    const byName = new Map<string, ReturnType<typeof seriesFor>>();
    for (const row of samples) {
      const name = sampleName(row);
      if (!byName.has(name)) byName.set(name, seriesFor(name));
    }
    let best: ReturnType<typeof analyzeVibration> | null = null;
    for (const rawSeries of byName.values()) {
      const windowed = graphWindow
        ? rawSeries.filter((p) => p.tMs >= graphWindow.startMs && p.tMs <= graphWindow.endMs)
        : rawSeries;
      // Sort by timestamp and deduplicate equal timestamps before FFT rate estimation (#101).
      const sorted = [...windowed].sort((a, b) => a.tMs - b.tMs);
      const series: typeof sorted = [];
      for (const pt of sorted) {
        if (series.length === 0 || pt.tMs > series[series.length - 1]!.tMs) series.push(pt);
      }
      if (series.length < 16) continue;
      const tMs = series.map((p) => p.tMs);
      const sampleRateHz = sampleRateHzFromTimestamps(tMs);
      if (!sampleRateHz || !(sampleRateHz > 0)) continue;
      const dtStats = safeDtStatsFromTimestamps(tMs);
      const analysis = analyzeVibration(
        series.map((p) => p.value),
        { sampleRateHz, dtStats, window: fftWindow },
      );
      if (analysis.suitable && (!best?.suitable || (analysis.peaks[0]?.amplitude ?? 0) > (best.peaks[0]?.amplitude ?? 0))) {
        best = analysis;
        specHolder.samples = series.map((p) => p.value);
        specHolder.tMs = tMs;
        specHolder.rate = sampleRateHz;
      } else if (!best) {
        best = analysis;
      }
    }
    return best;
  })();
  const spectrogram = (() => {
    if (!showSpectrogram || !fft?.suitable || !(fft.sampleRateHz > 0)) return null;
    try {
      return buildSpectrogram(specHolder.samples, specHolder.tMs, { sampleRateHz: specHolder.rate, window: fftWindow });
    } catch {
      return null;
    }
  })();
  // 104: read-only mission/parameter extraction over the parsed samples.
  const recordedMessages: RecordedMessage[] = useMemo(
    () =>
      samples.map((row) => {
        const f = row.fields ?? {};
        const rowTimeField = ['TimeUS', 'timestamp_us', 'timestamp', 'time_boot_ms', 'time'].find(
          (k) => f[k] != null && Number.isFinite(Number(f[k])),
        );
        const tMs = rowTimeField ? logTimestampToMs(rowTimeField, Number(f[rowTimeField]), rawFormat) : 0;
        return { name: sampleName(row), fields: f, tMs: Number.isFinite(tMs) ? tMs : 0 };
      }),
    [samples, rawFormat],
  );
  // 103: KMZ export preserves real timestamps, degE7 scaling, and explicit altitude references.
  const kmz = (() => {
    const points = extractTrajectoryPoints(recordedMessages);
    return points.length >= 2 ? buildKmz(points) : null;
  })();
  const extraction = samples.length ? buildExtractionExport(recordedMessages) : null;
  // 102: positions + camera-trigger events derived from the same samples.
  const logPositions = recordedMessages.flatMap((m) => {
    if (!Number.isFinite(m.tMs)) return [];
    const latRaw = m.fields.Lat ?? m.fields.lat ?? m.fields.latitude ?? m.fields.latitude_deg;
    const lonRaw = m.fields.Lng ?? m.fields.lon ?? m.fields.longitude ?? m.fields.longitude_deg;
    if (latRaw == null || lonRaw == null) return [];
    const latNum = Number(latRaw);
    const lonNum = Number(lonRaw);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum) || (latNum === 0 && lonNum === 0)) return [];
    const lat = Math.abs(latNum) > 90 ? latNum / 1e7 : latNum;
    const lon = Math.abs(lonNum) > 180 ? lonNum / 1e7 : lonNum;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
    const altRaw = m.fields.altitude_msl_m ?? m.fields.altitudeMslM ?? m.fields.Alt ?? m.fields.alt ?? m.fields.altitude;
    const altNum = altRaw == null ? NaN : Number(altRaw);
    if (!Number.isFinite(altNum)) return [];
    const altM = m.name === 'GLOBAL_POSITION_INT' || m.name === 'GPS_RAW_INT' ? altNum / 1000 : altNum;
    return [{ tMs: m.tMs, lat, lon, altM }];
  });
  const triggerSource = rawFormat.toLowerCase().includes('ulog')
    ? ('ulog' as const)
    : rawFormat.toLowerCase().includes('tlog')
      ? ('mavlink' as const)
      : ('dataflash' as const);
  const logTriggers = recordedMessages
    .filter((m) => m.name.includes('CAMERA_TRIGGER'))
    .map((m) => ({ tMs: m.tMs, source: triggerSource, name: m.name }));
  const geoSummary = geoResults.length ? summarizeGeotag(geoResults) : null;
  const geoTaggedCount = geoFiles.filter((f) =>
    geoResults.some((r) => r.fileName === f.name && r.status === 'matched'),
  ).length;
  // 100: interactive multi-signal graph over the same samples.
  const graphSeriesFor = (fieldName: string): SignalSeries => ({
    id: fieldName,
    unit: resolveSignalUnit(fieldName, unitMap),
    samples: recordedMessages
      .flatMap((m) => {
        const value = m.fields[fieldName];
        return typeof value === 'number' && Number.isFinite(value) && Number.isFinite(m.tMs)
          ? [{ tMs: m.tMs, value }]
          : [];
      })
      .sort((a, b) => a.tMs - b.tMs),
  });
  const graphA = selectedField ? graphSeriesFor(selectedField) : null;
  const graphB = fieldB && fieldB !== selectedField ? graphSeriesFor(fieldB) : null;
  const graphList = timeField
    ? [graphA, graphB].filter((s): s is SignalSeries => !!s && s.samples.length > 1)
    : [];
  const unitGroups = groupByUnit(graphList);
  const graphBounds = graphList.length ? seriesBounds(graphList) : null;
  const effectiveWindow =
    graphBounds && graphWindow ? clampWindow(graphWindow, graphBounds) : graphBounds;
  const renderedTraces = effectiveWindow
    ? graphList.map((s) => {
        const inWindow = sliceSeriesWindow(s.samples, effectiveWindow);
        const envelope = downsamplePeakEnvelope(inWindow, 250);
        const range = seriesValueRange(inWindow);
        return { series: s, envelope, range };
      })
    : [];
  const filteredMessageEntries = useMemo(() => {
    const entries: Array<{ index: number; row: Fields; tMs: number | null }> = [];
    const applyWindow = filterMessagesToWindow && effectiveWindow !== null;
    for (let i = 0; i < samples.length; i++) {
      const row = samples[i]!;
      const name = sampleName(row);
      if (msgTypeFilter && name !== msgTypeFilter) continue;
      const msg = recordedMessages[i];
      const hasTime = !!timeField && msg != null && Number.isFinite(msg.tMs);
      if (applyWindow && effectiveWindow) {
        if (!hasTime || msg!.tMs < effectiveWindow.startMs || msg!.tMs > effectiveWindow.endMs) continue;
      }
      entries.push({ index: i, row, tMs: hasTime ? msg!.tMs : null });
    }
    return entries;
  }, [samples, recordedMessages, msgTypeFilter, filterMessagesToWindow, effectiveWindow, timeField]);
  const totalPages = Math.max(1, Math.ceil(filteredMessageEntries.length / msgPageSize));
  const safeMsgPage = Math.min(msgPage, totalPages - 1);
  const pageStart = safeMsgPage * msgPageSize;
  const pageEntries = filteredMessageEntries.slice(pageStart, pageStart + msgPageSize);
  const cursorT = Number(cursorMs);
  const cursorPosition =
    Number.isFinite(cursorT) && cursorMs !== '' && logPositions.length > 0
      ? interpolatePosition(logPositions, cursorT)
      : null;
  const cursorMessage = (() => {
    if (!Number.isFinite(cursorT) || cursorMs === '' || !recordedMessages.length) return null;
    let best: RecordedMessage | null = null;
    let bestDelta = Infinity;
    for (const m of recordedMessages) {
      const d = Math.abs(m.tMs - cursorT);
      if (d < bestDelta) {
        bestDelta = d;
        best = m;
      }
    }
    return best;
  })();
  const graphExport = () =>
    effectiveWindow && graphList.length
      ? rangeExportRows(alignSeries(graphList, effectiveWindow), effectiveWindow)
      : [];
  return (
    <Section title="Unified log analysis">
      <p>
        Onboard DataFlash (.bin), PX4 ULog (.ulg) and MAVLink TLog (.tlog) downloads are detected by
        content (see Onboard logs). This workspace reuses the backend parsers behind the samples
        endpoint; synchronized timelines and FFT need a numeric timestamp field in the records.
      </p>
      <label>
        Open local log file (DataFlash .bin / ULog .ulg / TLog .tlog, max 32 MiB):
        <input
          type="file"
          accept=".bin,.ulg,.tlog"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            run(async () => {
              const bytes = new Uint8Array(await f.arrayBuffer());
              let binary = '';
              for (let i = 0; i < bytes.length; i += 0x8000)
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
              const r = await station('logs/parse-local', { base64: btoa(binary), limit: 2000 });
              setResult(r);
              setField('');
              setFieldB('');
              setGraphWindow(null);
              setCursorMs('');
              setMsgTypeFilter('');
              setMsgPage(0);
              setFilterMessagesToWindow(false);
              setGeoResults([]);
              return f.name + ' · format ' + r.format + ' · ' + ((r.summary?.samples?.length ?? r.summary?.records?.length ?? 0)) + ' samples';
            });
          }}
        />
      </label>
      <button
        onClick={() =>
          run(async () => {
            const r = await vehicle(id, 'logs');
            setLogs(r.logs);
            return r.logs.length + ' logs';
          })
        }
      >
        Request onboard list
      </button>
      {logs.map((l) => (
        <div className="tool-row" key={l.id}>
          Log {l.id} · {l.sizeBytes} bytes
          <button
            disabled={false}
            onClick={() =>
              run(async () => {
                const r = await vehicle(id, 'logs/samples?id=' + l.id + '&limit=2000');
                setResult(r);
                setField('');
                setFieldB('');
                setGraphWindow(null);
                setCursorMs('');
                setMsgTypeFilter('');
                setMsgPage(0);
                setFilterMessagesToWindow(false);
                setGeoResults([]);
                return 'format ' + r.format + ' · ' + ((r.summary?.samples?.length ?? r.summary?.records?.length ?? 0)) + ' samples';
              })
            }
          >
            Analyze
          </button>
        </div>
      ))}
      {result && (
        <>
          <p>
            Format: {String(result.format)} · messages {String(result.summary?.messageCount ?? result.summary?.packetCount ?? '—')} ·{' '}
            {samples.length} sampled records
            {totalReportedMessages !== null && totalReportedMessages > samples.length
              ? ` (loaded ${samples.length} of ${totalReportedMessages} messages; capped at parse limit)`
              : ''}
            {timeField ? ' · timestamp field ' + timeField : ' · no numeric timestamp field in sampled records, so no synchronized timeline or FFT is claimed'}
          </p>
          {review && (
            <Section title="Log review">
              <p>
                Heuristic review of the loaded sample only ({review.recordCount} records); it does not prove the vehicle is healthy.
              </p>
              {review.findings.length === 0 ? (
                <p>No findings in the loaded records.</p>
              ) : (
                <ul className="log-review">
                  {review.findings.map((f) => (
                    <li key={f.title} className={f.severity}>
                      <strong>{f.title}</strong> {f.detail}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          {numericFields.length > 0 && (
            <label>
              Signal
              <select value={selectedField} onChange={(e) => setField(e.target.value)}>
                {numericFields.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </label>
          )}
          {numericFields.length > 0 && (
            <label>
              Second signal
              <select value={fieldB} onChange={(e) => setFieldB(e.target.value)}>
                <option value="">None</option>
                {numericFields.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </label>
          )}
          {effectiveWindow && graphList.length > 0 && (
            <div>
              <small>
                Window {effectiveWindow.startMs.toFixed(0)}–{effectiveWindow.endMs.toFixed(0)} ms
                {renderedTraces.map(({ series: s, envelope, range }) => {
                  const unitLabel = s.unit !== 'unknown' ? ` (${s.unit})` : '';
                  const ptsLabel = `${envelope.returnedCount}/${envelope.totalInWindow} pts${envelope.downsampled ? ' peak-envelope' : ''}`;
                  return range
                    ? ` · ${s.id}${unitLabel} [${ptsLabel}] min ${range.min} max ${range.max}`
                    : ` · ${s.id}${unitLabel} [${ptsLabel}]`;
                })}
                {unitGroups.size === 1 && !unitGroups.has('unknown')
                  ? `. Shared unit: ${[...unitGroups.keys()][0]}; each trace is still normalized to its own min/max range.`
                  : '. Units are unknown or differ across signals, so each signal is scaled to its own range.'}
              </small>
              <svg height="150" viewBox="0 0 700 150" preserveAspectRatio="none">
                {renderedTraces.map(({ series: s, envelope, range }, si) => {
                  const vis = envelope.points;
                  if (vis.length < 2 || !range) return null;
                  const low = range.min,
                    high = range.max,
                    span = effectiveWindow.endMs - effectiveWindow.startMs || 1;
                  return (
                    <polyline
                      key={s.id}
                      fill="none"
                      stroke={si === 0 ? '#58a6ff' : '#3fb68b'}
                      strokeWidth="1.5"
                      points={vis
                        .map(
                          (p) =>
                            `${(((p.tMs - effectiveWindow.startMs) / span) * 700).toFixed(1)},${(140 - (130 * (p.value - low)) / (high - low || 1)).toFixed(1)}`,
                        )
                        .join(' ')}
                    />
                  );
                })}
                {Number.isFinite(cursorT) &&
                  cursorT >= effectiveWindow.startMs &&
                  cursorT <= effectiveWindow.endMs && (
                    <line
                      x1={(((cursorT - effectiveWindow.startMs) / (effectiveWindow.endMs - effectiveWindow.startMs || 1)) * 700).toFixed(1)}
                      x2={(((cursorT - effectiveWindow.startMs) / (effectiveWindow.endMs - effectiveWindow.startMs || 1)) * 700).toFixed(1)}
                      y1={0}
                      y2={150}
                      stroke="#d29922"
                      strokeWidth="1"
                    />
                  )}
              </svg>
              <div className="tool-row">
                <button onClick={() => effectiveWindow && setGraphWindow(zoomWindow(effectiveWindow, (effectiveWindow.startMs + effectiveWindow.endMs) / 2, 2, graphBounds ?? effectiveWindow))}>
                  Zoom in
                </button>
                <button onClick={() => effectiveWindow && setGraphWindow(zoomWindow(effectiveWindow, (effectiveWindow.startMs + effectiveWindow.endMs) / 2, 0.5, graphBounds ?? effectiveWindow))}>
                  Zoom out
                </button>
                <button onClick={() => effectiveWindow && setGraphWindow(panWindow(effectiveWindow, -(effectiveWindow.endMs - effectiveWindow.startMs) * 0.1, graphBounds ?? effectiveWindow))}>
                  Pan earlier
                </button>
                <button onClick={() => effectiveWindow && setGraphWindow(panWindow(effectiveWindow, (effectiveWindow.endMs - effectiveWindow.startMs) * 0.1, graphBounds ?? effectiveWindow))}>
                  Pan later
                </button>
                <button onClick={() => setGraphWindow(null)}>Reset window</button>
                <button
                  onClick={() =>
                    saveBytes('graph-range.json', new TextEncoder().encode(JSON.stringify(graphExport(), null, 2)))
                  }
                >
                  Export visible range JSON
                </button>
              </div>
              <label>
                Cursor at (ms):
                <input type="number" value={cursorMs} onChange={(e) => setCursorMs(e.target.value)} />
              </label>
              {logPositions.length >= 2 && (() => {
                const lats = logPositions.map((p) => p.lat);
                const lons = logPositions.map((p) => p.lon);
                const minLat = Math.min(...lats), maxLat = Math.max(...lats);
                const minLon = Math.min(...lons), maxLon = Math.max(...lons);
                const spanLat = Math.max(1e-6, maxLat - minLat);
                const spanLon = Math.max(1e-6, maxLon - minLon);
                const mapW = 320, mapH = 140, pad = 10;
                const toX = (lon: number) => pad + ((lon - minLon) / spanLon) * (mapW - 2 * pad);
                const toY = (lat: number) => mapH - pad - ((lat - minLat) / spanLat) * (mapH - 2 * pad);
                const pts = logPositions.map((p) => `${toX(p.lon).toFixed(1)},${toY(p.lat).toFixed(1)}`).join(' ');
                const tMin = logPositions[0]!.tMs;
                const tMax = logPositions[logPositions.length - 1]!.tMs;
                return (
                  <div>
                    <svg
                      role="img"
                      aria-label="Flight log track"
                      width={mapW}
                      height={mapH}
                      viewBox={`0 0 ${mapW} ${mapH}`}
                      style={{ background: 'rgba(15,23,42,0.7)', borderRadius: 6, marginTop: 6, cursor: 'pointer' }}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const cx = e.clientX - rect.left;
                        const cy = e.clientY - rect.top;
                        let nearest = logPositions[0]!;
                        let bestD = Infinity;
                        for (const p of logPositions) {
                          const d = (toX(p.lon) - cx) ** 2 + (toY(p.lat) - cy) ** 2;
                          if (d < bestD) { bestD = d; nearest = p; }
                        }
                        setCursorMs(String(Math.round(nearest.tMs)));
                      }}
                    >
                      <polyline fill="none" stroke="#38bdf8" strokeWidth={1.5} points={pts} />
                      {cursorPosition && (
                        <circle
                          cx={toX(cursorPosition.lon)}
                          cy={toY(cursorPosition.lat)}
                          r={4.5}
                          fill="#f59e0b"
                          stroke="#0f172a"
                          strokeWidth={1.5}
                        />
                      )}
                    </svg>
                    {tMax > tMin && (
                      <input
                        aria-label="Track timeline scrubber"
                        type="range"
                        min={tMin}
                        max={tMax}
                        step={Math.max(1, (tMax - tMin) / 200)}
                        value={Number.isFinite(cursorT) && cursorMs !== '' ? Math.min(tMax, Math.max(tMin, cursorT)) : tMin}
                        onChange={(e) => setCursorMs(e.target.value)}
                      />
                    )}
                  </div>
                );
              })()}
              {Number.isFinite(cursorT) && cursorMs !== '' && (
                <small>
                  {' '}
                  {graphList
                    .map((s) => {
                      const hit = nearestSample(s, cursorT);
                      return hit ? `${s.id}=${hit.sample.value} @${hit.sample.tMs.toFixed(0)}ms` : `${s.id}: no sample`;
                    })
                    .join(' · ')}
                  {cursorMessage ? ` · msg ${cursorMessage.name} @${cursorMessage.tMs.toFixed(0)}ms` : ''}
                  {cursorPosition
                    ? ` · pos ${cursorPosition.lat.toFixed(6)}, ${cursorPosition.lon.toFixed(6)} (${cursorPosition.altM.toFixed(1)} m${cursorPosition.interpolated ? ', interp' : ''})`
                    : ''}
                </small>
              )}
            </div>
          )}
          <div>
            <h4>Message browser</h4>
            <div className="tool-row">
              <label>
                Message type
                <select
                  value={msgTypeFilter}
                  onChange={(e) => {
                    setMsgTypeFilter(e.target.value);
                    setMsgPage(0);
                  }}
                >
                  <option value="">All ({samples.length})</option>
                  {messageTypeCounts.map(([name, count]) => (
                    <option key={name} value={name}>
                      {name} ({count})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Rows per page
                <select
                  value={msgPageSize}
                  onChange={(e) => {
                    setMsgPageSize(Number(e.target.value));
                    setMsgPage(0);
                  }}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
              {effectiveWindow && timeField && (
                <label>
                  <input
                    type="checkbox"
                    checked={filterMessagesToWindow}
                    onChange={(e) => {
                      setFilterMessagesToWindow(e.target.checked);
                      setMsgPage(0);
                    }}
                  />{' '}
                  Only graph window
                </label>
              )}
              <button
                disabled={safeMsgPage <= 0}
                onClick={() => setMsgPage((p) => Math.max(0, p - 1))}
              >
                Prev
              </button>
              <button
                disabled={safeMsgPage >= totalPages - 1}
                onClick={() => setMsgPage((p) => Math.min(totalPages - 1, p + 1))}
              >
                Next
              </button>
              <small>
                {filteredMessageEntries.length === 0
                  ? 'Showing 0 of 0'
                  : `Showing ${pageStart + 1}–${pageStart + pageEntries.length} of ${filteredMessageEntries.length}`}
                {totalReportedMessages !== null && totalReportedMessages > samples.length
                  ? ` (from ${samples.length} loaded of ${totalReportedMessages} total)`
                  : ''}
                {` · page ${safeMsgPage + 1}/${totalPages}`}
              </small>
            </div>
            <div className="tool-scroll">
              {pageEntries.map(({ index, row, tMs }) => (
                <div key={index}>
                  #{index} {tMs !== null ? `[${tMs.toFixed(1)} ms] ` : ''}
                  {sampleName(row)}: {JSON.stringify(row.fields)?.slice(0, 260)}
                </div>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2">
            <span>FFT window:</span>
            <select
              aria-label="FFT window function"
              value={fftWindow}
              onChange={(e) => setFftWindow(e.target.value as FftWindowKind)}
            >
              {FFT_WINDOWS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </select>
          </label>
          {fft && (
            <div>
              <p>
                {fft.suitable
                  ? `FFT (${selectedField ?? 'signal'} @ ${fft.sampleRateHz.toFixed(1)} Hz, ${fftWindow} window): dominant peaks ${fft.peaks.slice(0, 3).map((p) => p.freqHz.toFixed(1) + ' Hz').join(', ')}`
                  : `FFT (${selectedField ?? 'signal'}, ${fftWindow} window) unsuitable: ${fft.reasons.join(', ')}`}
              </p>
              {fft.suitable && fft.spectrum && fft.spectrum.freqsHz.length > 1 && (
                <svg
                  role="img"
                  aria-label={`Frequency spectrum for ${selectedField ?? 'signal'} (${fftWindow} window, Hz vs magnitude)`}
                  viewBox="0 0 320 80"
                  className="h-24 w-full max-w-xl text-sky-400"
                  preserveAspectRatio="none"
                >
                  <path
                    d={fft.spectrum.magnitudes
                      .map((m, i) => {
                        const max = Math.max(...fft.spectrum!.magnitudes, 1e-12);
                        const x = (i / Math.max(1, fft.spectrum!.magnitudes.length - 1)) * 320;
                        const y = 80 - (m / max) * 76;
                        return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                  <line x1="0" y1="80" x2="320" y2="80" stroke="currentColor" strokeOpacity="0.35" strokeWidth="0.8" />
                </svg>
              )}
              {fft.suitable && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={showSpectrogram} onChange={(e) => setShowSpectrogram(e.target.checked)} />
                  <span>Show spectrogram (STFT heatmap)</span>
                </label>
              )}
              {spectrogram && (
                <div>
                  <svg
                    role="img"
                    aria-label={`Spectrogram for ${selectedField ?? 'signal'} (${fftWindow} window, time vs frequency, dB color)`}
                    viewBox={`0 0 ${Math.max(spectrogram.frames.length, 1)} ${spectrogram.freqsHz.length}`}
                    className="h-32 w-full max-w-xl"
                    preserveAspectRatio="none"
                    shapeRendering="crispEdges"
                  >
                    {spectrogram.frames.map((frame, x) =>
                      toDecibels(frame.magnitudes).map((db, y) => {
                        const t = Math.max(0, Math.min(1, (db + 100) / 100));
                        return (
                          <rect
                            key={`${x}-${y}`}
                            x={x}
                            y={spectrogram.freqsHz.length - 1 - y}
                            width={1}
                            height={1}
                            fill={`rgb(${Math.round(255 * t)},${Math.round(160 * (1 - t))},40)`}
                          />
                        );
                      }),
                    )}
                  </svg>
                  <p>
                    Spectrogram: {spectrogram.frames.length} frames · {spectrogram.windowSize}-sample {fftWindow} window ·{' '}
                    {(spectrogram.binHz).toFixed(1)} Hz/bin · 0–{Math.round(spectrogram.freqsHz[spectrogram.freqsHz.length - 1] ?? 0)} Hz
                  </p>
                </div>
              )}
              {showSpectrogram && fft.suitable && !spectrogram && (
                <p role="status">Not enough contiguous samples in this series for a spectrogram.</p>
              )}
            </div>
          )}
          {kmz && (
            <button onClick={() => saveBytes('flight.kmz', kmz)}>Download KMZ replay</button>
          )}
          {extraction && (
            <div>
              <p>
                Extraction (read-only, never applied to a controller): {extraction.missionItems.length}
                {extraction.completeness.expectedMissionCount !== null
                  ? `/${extraction.completeness.expectedMissionCount}`
                  : ''}{' '}
                mission items, {extraction.parameters.length}
                {extraction.completeness.expectedParameterCount !== null
                  ? `/${extraction.completeness.expectedParameterCount}`
                  : ''}{' '}
                latest parameters ({extraction.parameterSnapshots} snapshots)
                — {extraction.completeness.complete ? 'complete snapshot' : 'PARTIAL'}.
                {!extraction.completeness.complete &&
                  ' Reasons: ' + extraction.completeness.reasons.join('; ') + '.'}
              </p>
              <button
                onClick={() =>
                  saveBytes(
                    'log-extraction.json',
                    new TextEncoder().encode(JSON.stringify(extraction, null, 2)),
                  )
                }
              >
                Download extraction JSON
              </button>
            </div>
          )}
          <div>
            <p>
              Camera-event geotagging: {logTriggers.length} CAMERA_TRIGGER events, {logPositions.length} log
              positions. Choose a photos JSON ([{'{fileName, capturedAtMs}'}] or [{' {name, utcMs} '}]) and a
              camera-clock offset; originals are never modified.
            </p>
            <label>
              Offset (seconds):
              <input
                type="number"
                step="0.1"
                value={geoOffsetSec}
                onChange={(e) => setGeoOffsetSec(e.target.value)}
              />
            </label>
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                run(async () => {
                  const parsed: unknown = JSON.parse(await f.text());
                  if (!Array.isArray(parsed)) throw new Error('Photos JSON must be an array');
                  const photos = parsed.map((p) => {
                    const o = (p ?? {}) as Fields;
                    const fileName = String(o.fileName ?? o.name ?? '');
                    const capturedAtMs = Number(o.capturedAtMs ?? o.utcMs ?? o.timestampMs);
                    if (!fileName) throw new Error('Photo entry missing fileName/name');
                    return { fileName, capturedAtMs: Number.isFinite(capturedAtMs) ? capturedAtMs : null };
                  });
                  const offsetSec = Number(geoOffsetSec);
                  if (!Number.isFinite(offsetSec)) throw new Error('Offset must be a number of seconds');
                  const results = matchPhotos(photos, logTriggers, logPositions, {
                    offsetMs: offsetSec * 1000,
                    maxDeltaMs: 1000,
                    strategy: 'nearest-trigger',
                  });
                  setGeoResults(results);
                  const s = summarizeGeotag(results);
                  return `${s.matched}/${s.total} photos matched`;
                });
              }}
            />
            {geoSummary && (
              <p>
                {geoSummary.matched} matched, {geoSummary.unmatched} unmatched
                {Object.entries(geoSummary.byReason)
                  .map(([r, n]) => ` (${r} ×${n})`)
                  .join('')}
                .
              </p>
            )}
            {geoResults.map((r) => (
              <div key={r.outputFileName}>
                {r.outputFileName}: {r.status}
                {r.position ? ` @ ${r.position.lat.toFixed(6)}, ${r.position.lon.toFixed(6)}` : ''}
                {r.reason ? ` (${r.reason})` : ''}
              </div>
            ))}
            <label>
              JPEG copies to tag (optional, same file names as the photos JSON):
              <input
                type="file"
                accept=".jpg,.jpeg"
                multiple
                disabled={busy}
                onChange={(e) => setGeoFiles(Array.from(e.target.files ?? []))}
              />
            </label>
            <button
              disabled={busy || geoTaggedCount === 0}
              onClick={() =>
                run(async () => {
                  if (geoFiles.reduce((n, f) => n + f.size, 0) > 120 * 1024 * 1024)
                    throw Error('Select up to 120 MB of photos.');
                  if (new Set(geoFiles.map((f) => f.name)).size !== geoFiles.length)
                    throw Error('Duplicate photo names');
                  const output: Record<string, Uint8Array> = Object.create(null);
                  let written = 0;
                  let skipped = 0;
                  for (const file of geoFiles) {
                    const result = geoResults.find((r) => r.fileName === file.name && r.status === 'matched');
                    const fix = result ? resultFix(result) : null;
                    if (!result || !fix) {
                      skipped++;
                      continue;
                    }
                    output[result.outputFileName] = taggedCopy(atob(await base64(file)), fix);
                    output['xmp/' + result.outputFileName.replace(/\.[^.]+$/, '') + '.xmp'] = strToU8(
                      xmpSidecar(file.name, fix),
                    );
                    written++;
                  }
                  if (!written)
                    throw Error(
                      'None of the selected JPEGs matched a photo entry; use the same file names as the photos JSON.',
                    );
                  saveBytes('geotagged-photos.zip', zipSync(output, { level: 0 }));
                  return (
                    `${written} geotagged copies written` +
                    (skipped ? `, ${skipped} skipped (unmatched or not in JSON)` : '')
                  );
                })
              }
            >
              Download geotagged copies (ZIP)
            </button>
            {geoFiles.length > 0 && geoTaggedCount === 0 && geoResults.length > 0 && (
              <p>No selected JPEG name matches a matched photo entry.</p>
            )}
          </div>
          <FlightReviewUpload />
          <UlogStreamPanel id={id} />
        </>
      )}
      {feedback}
    </Section>
  );
}

function Report({ id, tab }: { id: string; tab: string }) {
  const { data, error } = useRead(
    endpoint(id, { analysis: 'analytics', history: 'commands/history', traffic: 'traffic' }[tab]!),
    3000,
  );
  return (
    <Section>
      <pre>{error || JSON.stringify(data, null, 2) || 'Loading…'}</pre>
    </Section>
  );
}
interface AnalyzeProps {
  id: string | null;
  records: any;
  start: any;
  stop: any;
  controller: Vehicle | null | undefined;
  snapshot: Snapshot | null;
  retainLocal?: boolean;
}

export default function Analyze({ id, records, start, stop, controller, snapshot, retainLocal }: AnalyzeProps) {
  return (
    <ToolPage title="Analyze" tabs={tabs}>
      {(tab: string) => {
        if (tab === 'record')
          return (
            <Section title="Local telemetry">
              <div className="tool-row">
                <button className="primary" disabled={!id} onClick={start}>
                  Start recording
                </button>
                <button onClick={stop}>Stop recording</button>
              </div>
              {records.length ? (
                records.map((r: any) => (
                  <div key={r.recordingId}>
                    {new Date(r.startedAtMs).toLocaleString(regionalFormat)} · {r.vehicleKey} ·{' '}
                    {r.endedAtMs ? r.packetCount + ' packets' : 'Recording'} · {r.filePath}
                  </div>
                ))
              ) : (
                <p>No recordings yet.</p>
              )}
            </Section>
          );
        if (tab === 'support') return <Support controller={controller} snapshot={snapshot} />;
        if (tab === 'geotag') return <><PhotoMatch /><Geo /></>;
        if (!id) return <p>Connect a vehicle first.</p>;
        if (tab === 'inspect') return <Inspector id={id} />;
        if (tab === 'files') return <Files id={id} />;
        if (tab === 'logs') return <Logs id={id} firstSeenAtMs={controller?.firstSeenAtMs} retainLocal={retainLocal} controller={controller} />;
        if (tab === 'unified') return <UnifiedLogs id={id} />;
        return <Report id={id} tab={tab} />;
      }}
    </ToolPage>
  );
}
