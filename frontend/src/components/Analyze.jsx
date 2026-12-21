import { Support } from './Support.jsx';
import { transferLogs } from '../api/logTransfer.js';
import { LinkedReplay } from './StationExtras.jsx';
import React, { useState, useEffect } from 'react';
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
} from './Tools.jsx';

const tabs = {
  record: 'Telemetry recordings',
  playback: 'Replay flight data',
  inspect: 'MAVLink Inspector',
  logs: 'Onboard logs',
  files: 'Vehicle files',
  analysis: 'Flight analytics',
  history: 'Command history',
  traffic: 'ADS-B traffic',
  geotag: 'Geotag images',
  support: 'Remote support',
};
function Inspector({ id }) {
  const { data, error } = useRead(endpoint(id, 'inspector'), 500);
  const [name, pick] = useState('ATTITUDE'),
    [field, choose] = useState('roll'),
    [filter, search] = useState(''),
    [series, store] = useState([]);
  const messages = data?.messages || [],
    msg = messages.find((m) => m.name === name);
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
                .filter((m) => (m.name + ' ' + m.id).includes(filter.toUpperCase()))
                .map((m) => (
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
                {series.length} samples · min {low} · max {high} · latest {series.at(-1).v}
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
function Files({ id }) {
  const [path, set] = useState('/'),
    [file, pick] = useState(),
    [list, show] = useState([]);
  const { run, feedback } = useTask();
  const load = (p) =>
    run(async () => {
      const r = await vehicle(id, 'files?path=' + encodeURIComponent(p));
      set(p);
      show(
        r.entries
          .filter((e) => e.kind !== 'skip')
          .map((e) => ({ ...e, path: p.replace(/\/$/, '') + '/' + e.name })),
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
      <input type="file" onChange={(e) => pick(e.target.files[0])} />
      <button
        disabled={!file}
        onClick={() =>
          run(async () => {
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
function Logs({ id }) {
  const [logs, set] = useState([]),
    { run, feedback } = useTask();
  return (
    <Section>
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
            const folder = await window.showDirectoryPicker({ mode: 'readwrite' });
            const saved = await transferLogs(id, folder, logs);
            return saved + ' logs saved';
          })
        }
      >
        Download missing logs to folder
      </button>
      {logs.map((l) => (
        <div className="tool-row" key={l.id}>
          Log {l.id} · {l.sizeBytes} bytes
          {['summary', 'samples', 'download'].map((k) => (
            <button
              key={k}
              onClick={() =>
                run(async () => {
                  const r = await vehicle(id, 'logs/' + k + '?id=' + l.id);
                  if (k === 'download') download('log-' + l.id + '.bin', r.base64, true);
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
function Replay({ records }) {
  const { run, feedback } = useTask(),
    { data: s, error } = useRead('playback/status', 500);
  const action = (name, b = {}) =>
    run(async () => {
      await station('playback/' + name, b);
    });
  return (
    <Section title="Offline replay">
      <p>{error || 'Playback runs in an isolated engine session. Live controls remain linked to the aircraft.'}</p>
      {records
        .filter((r) => r.endedAtMs)
        .map((r) => (
          <button key={r.recordingId} onClick={() => action('open', { recordingId: r.recordingId })}>
            {new Date(r.startedAtMs).toLocaleString()} · {r.packetCount} packets
          </button>
        ))}
      {!records.length && <p>No recorded sessions available.</p>}
      {s?.recordingId && (
        <>
          <div>
            {s.recordingId} · {fmt(s.currentOffsetMs / 1000, 1)} / {fmt(s.durationMs / 1000, 1)} s · packet{' '}
            {s.cursorIndex} of {s.totalPackets}
          </div>
          <input
            aria-label="Replay position"
            type="range"
            min={0}
            max={s.durationMs}
            defaultValue={s.currentOffsetMs}
            key={s.recordingId}
            onPointerUp={(e) => action('seek', { offsetMs: Number(e.currentTarget.value) })}
            onKeyUp={(e) => action('seek', { offsetMs: Number(e.currentTarget.value) })}
          />
          <LinkedReplay key={s.recordingId} status={s} />
          <progress max={s.durationMs || 1} value={s.currentOffsetMs} />
          <div className="tool-row">
            <button onClick={() => action(s.playing ? 'pause' : 'play')}>{s.playing ? 'Pause' : 'Play'}</button>
            {[0.5, 1, 2, 4].map((rate) => (
              <button key={rate} aria-pressed={rate === s.speed} onClick={() => action('speed', { rate })}>
                {rate}×
              </button>
            ))}
          </div>
        </>
      )}
      {feedback}
    </Section>
  );
}
function Geo() {
  const { run, feedback } = useTask(),
    [photos, show] = useState([]);
  return (
    <Section title="Create XMP sidecars">
      <p>
        Choose JSON containing photos (name, utcMs) and fixes (utcMs, latitude, longitude, altitudeMslM). Optional
        offsetMs and maxDeltaMs adjust matching.
      </p>
      <input
        type="file"
        accept=".json"
        onChange={(e) => {
          const f = e.target.files[0];
          if (f)
            run(async () => {
              const r = await station('analysis/geotag', JSON.parse(await f.text()));
              show(r.photos);
              return r.photos.filter((p) => p.matched).length + ' matches';
            });
        }}
      />
      {feedback}
      {photos.map((p) => (
        <button key={p.name} disabled={!p.matched} onClick={() => download(p.name + '.xmp', p.xmp)}>
          {p.name} · {p.matched ? p.deltaMs + ' ms · Download XMP' : 'Unmatched'}
        </button>
      ))}
    </Section>
  );
}
function Report({ id, tab }) {
  const { data, error } = useRead(
    endpoint(id, { analysis: 'analytics', history: 'commands/history', traffic: 'traffic' }[tab]),
    3000,
  );
  return (
    <Section>
      <pre>{error || JSON.stringify(data, null, 2) || 'Loading…'}</pre>
    </Section>
  );
}
export default function Analyze({ id, records, start, stop, controller, snapshot }) {
  return (
    <ToolPage title="Analyze" tabs={tabs}>
      {(tab) => {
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
                records.map((r) => (
                  <div key={r.recordingId}>
                    {new Date(r.startedAtMs).toLocaleString()} · {r.vehicleKey} ·{' '}
                    {r.endedAtMs ? r.packetCount + ' packets' : 'Recording'} · {r.filePath}
                  </div>
                ))
              ) : (
                <p>No recordings yet.</p>
              )}
            </Section>
          );
        if (tab === 'support') return <Support controller={controller} snapshot={snapshot} />;
        if (tab === 'playback') return <Replay records={records} />;
        if (tab === 'geotag') return <Geo />;
        if (!id) return <p>Connect a vehicle first.</p>;
        if (tab === 'inspect') return <Inspector id={id} />;
        if (tab === 'files') return <Files id={id} />;
        if (tab === 'logs') return <Logs id={id} />;
        return <Report id={id} tab={tab} />;
      }}
    </ToolPage>
  );
}
