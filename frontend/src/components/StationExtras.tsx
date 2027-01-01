import { regionalFormat } from '../api/locale.ts';
import type { Fields } from '../contracts.ts';
import React, { useEffect, useRef, useState } from 'react';
import { auth, Fields as FieldEditor, Section, station, vehicle, useTask, base64 } from './Tools.tsx';
import { getGcsConfig } from '../api/gcsClient.ts';
import { describeMseError, liveEdgeSeek, pickH264Mime, shouldAttemptRemux } from '../planning/h264mse.ts';
import {
  normalizeRemoteIdRegion,
  remoteIdService,
  type FixedOperatorPosition,
  type OperatorLocationSource,
  type RemoteIdBroadcastState,
} from '../api/remoteIdService.ts';
import MapCanvas from './MapCanvas.tsx';
import { resolveBufferingProfile, type BufferingProfile } from '../planning/videoLatency.ts';

export function AreaMap() {
  const [form, set] = useState({ pack: '', template: '', north: NaN, south: NaN, east: NaN, west: NaN, zoom: 15 });
  const { run, busy, feedback } = useTask(),
    [progress, update] = useState('');
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), []);
  return (
    <Section title="Download map area">
      <p>
        Use a licensed HTTPS XYZ template containing {'{z}/{x}/{y}'}. The provider must permit offline use and
        browser requests. Maximum 256 tiles per area.
      </p>
      <FieldEditor values={form} change={set} />
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            const { north, south, east, west, zoom: z, template, pack } = form;
            if (
              !/^[a-zA-Z0-9_-]{1,64}$/.test(pack) ||
              !Number.isInteger(z) ||
              z < 0 ||
              z > 19 ||
              !(north >= south && north <= 85 && south >= -85 && west <= east && west >= -180 && east <= 180) ||
              !['{z}', '{x}', '{y}'].every((p) => template.includes(p))
            )
              throw Error('Check pack, bounds, zoom and template');
            const n = 2 ** z,
              tx = (lon: number) => Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)),
              ty = (lat: number) =>
                Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2);
            const total = (tx(east) - tx(west) + 1) * (ty(south) - ty(north) + 1);
            if (total > 256) throw Error('Reduce area or zoom. Requested ' + total + ' tiles.');
            const u = new URL(template);
            if (u.protocol !== 'https:' || u.username || u.password || /[{}]/.test(u.hostname))
              throw Error('Use a fixed HTTPS provider');
            if (
              !confirm(
                'Request ' +
                  total +
                  ' tiles from ' +
                  u.hostname +
                  ' and replace matching entries in ' +
                  pack +
                  '?',
              )
            )
              return;
            const ac = new AbortController();
            cancel.current = ac;
            let done = 0;
            for (let y = ty(north); y <= ty(south); y++)
              for (let x = tx(west); x <= tx(east); x++) {
                const res = await fetch(
                  template.replaceAll('{x}', String(x)).replaceAll('{y}', String(y)).replaceAll('{z}', String(z)),
                  {
                    credentials: 'omit',
                    redirect: 'error',
                    signal: ac.signal,
                  },
                );
                if (!res.ok) throw Error('Tile request failed ' + res.status);
                const blob = await res.blob();
                if (blob.size > 1050000) throw Error('Tile too large');
                await station('maps/import', { tiles: [{ pack, x, y, z, base64: await base64(blob) }] });
                update(++done + ' / ' + total + ' saved');
              }
          })
        }
      >
        Download area
      </button>
      {busy && <button onClick={() => cancel.current?.abort()}>Stop</button>}
      {progress}
      {feedback}
    </Section>
  );
}

export function VideoFrames({ uri, lowLatency = false }: { uri: any; lowLatency?: boolean }) {
  const [attempt, retry] = useState(0),
    [grid, toggleGrid] = useState(false),
    [zoom, setZoom] = useState(1);
  const [src, show] = useState(''),
    [error, report] = useState('');
  const [mseUrl, setMseUrl] = useState<string | null>(null);
  const [pipelineName, setPipelineName] = useState<string | null>(null);
  const [profile, setProfile] = useState<BufferingProfile | null>(null);
  const [dropped, setDropped] = useState(0);
  const loadedRef = useRef(true);
  const dropRef = useRef(false);
  const lowLatencyRef = useRef(lowLatency);
  lowLatencyRef.current = lowLatency;
  // Task 095: propagate lowLatency preference changes reactively without
  // tearing down the active preview stream.
  useEffect(() => {
    if (pipelineName === null) return;
    const resolved = resolveBufferingProfile({
      lowLatency,
      pipeline: { pipeline: pipelineName, codec: 'mjpeg' },
    });
    dropRef.current = resolved.decoder.lowLatencyMode;
    setProfile(resolved);
  }, [lowLatency, pipelineName]);
  useEffect(() => {
    const ac = new AbortController(),
      { baseUrl, token } = getGcsConfig();
    show('');
    report('');
    setMseUrl(null);
    setPipelineName(null);
    setProfile(null);
    dropRef.current = false;
    loadedRef.current = true;
    setDropped(0);
    let currentUrl: string | undefined;
    let mseObjectUrl: string | undefined;
    async function playMse(h264Mime: string): Promise<void> {
      const r = await fetch(baseUrl + '/api/video/stream', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri }),
        signal: ac.signal,
      });
      if (!shouldAttemptRemux({ status: r.status, codecHeader: r.headers.get('x-video-codec'), h264Mime }))
        throw new FallbackToMjpeg();
      if (!r.body) throw Error('Video response has no body');
      const mediaSource = new MediaSource();
      mseObjectUrl = URL.createObjectURL(mediaSource);
      setMseUrl(mseObjectUrl);
      const opened = new Promise<void>((resolve, reject) => {
        mediaSource.addEventListener('sourceopen', () => resolve(), { once: true });
        mediaSource.addEventListener('error', () => reject(new Error('MediaSource error')), { once: true });
      });
      await opened;
      let sb: SourceBuffer;
      try {
        sb = mediaSource.addSourceBuffer(h264Mime);
      } catch (e) {
        throw new Error('addSourceBuffer failed: ' + (e instanceof Error ? e.message : String(e)));
      }
      sb.mode = 'segments';
      let queue: Promise<void> = Promise.resolve();
      const append = (chunk: Uint8Array) => {
        queue = queue.then(
          () =>
            new Promise<void>((resolve, reject) => {
              if (mediaSource.readyState !== 'open') return resolve();
              sb.addEventListener(
                'updateend',
                () => resolve(),
                { once: true },
              );
              try {
                sb.appendBuffer(chunk as unknown as BufferSource);
              } catch (e) {
                reject(e instanceof Error ? e : new Error(String(e)));
              }
            }),
        );
      };
      const reader = r.body.getReader();
      let lastSeekAtMs = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw Error('Video ended');
        append(value);
        // Low latency: if decoding fell behind the live edge beyond the
        // budget, jump to the newest buffered data (counted as dropped).
        const video2 = document.querySelector<HTMLVideoElement>('video[data-stream-preview]');
        if (dropRef.current && video2 && sb.buffered.length && Date.now() - lastSeekAtMs > 1000) {
          const target = liveEdgeSeek(sb.buffered.end(sb.buffered.length - 1), video2.currentTime);
          if (target !== null) {
            video2.currentTime = target;
            lastSeekAtMs = Date.now();
            setDropped((n) => n + 1);
          }
        }
      }
    }
    class FallbackToMjpeg extends Error {}
    async function play() {
      const mime = pickH264Mime((m) => typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(m));
      if (mime) {
        try {
          await playMse(mime);
          return;
        } catch (e) {
          if (e instanceof FallbackToMjpeg) {
            // not H.264 (or endpoint refused) — try MJPEG below
          } else if (!ac.signal.aborted) {
            report(describeMseError(e));
            ac.abort();
            return;
          } else {
            return;
          }
        }
      }
      const r = await fetch(baseUrl + '/api/video/preview', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri }),
        signal: ac.signal,
      });
      if (!r.ok) throw Error('Stream unavailable (' + r.status + ')');
      if (!r.body) throw Error('Video response has no body');
      // Task 095: buffering profile from the backend-advertised pipeline.
      const pipeline = r.headers.get('x-video-pipeline');
      const resolved = resolveBufferingProfile({
        lowLatency: lowLatencyRef.current,
        pipeline: { pipeline, codec: 'mjpeg' },
      });
      dropRef.current = resolved.decoder.lowLatencyMode;
      if (!ac.signal.aborted) {
        setPipelineName(pipeline);
        setProfile(resolved);
      }
      const reader = r.body.getReader();
      let chunks = [],
        size = 0,
        last = -1;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw Error('Video ended');
        let start = 0;
        for (let i = 0; i < value.length; i++) {
          if (last === 255 && value[i] === 217) {
            chunks.push(value.slice(start, i + 1));
            const next = URL.createObjectURL(new Blob(chunks, { type: 'image/jpeg' }));
            if (ac.signal.aborted) {
              URL.revokeObjectURL(next);
              return;
            }
            // Low-latency profile: never queue stale frames behind a slow
            // decode. If the previous frame has not finished displaying,
            // this frame is shown instead of it (counted as dropped).
            if (dropRef.current && currentUrl && !loadedRef.current) {
              URL.revokeObjectURL(currentUrl);
              currentUrl = next;
              loadedRef.current = false;
              show(next);
              if (!ac.signal.aborted) setDropped((n) => n + 1);
              last = value[i]!;
              start = i + 1;
              chunks = [];
              size = 0;
              continue;
            }
            if (currentUrl) URL.revokeObjectURL(currentUrl);
            currentUrl = next;
            loadedRef.current = false;
            show(next);
            start = i + 1;
            chunks = [];
            size = 0;
          }
          last = value[i]!;
        }
        if (start < value.length) chunks.push(value.slice(start));
        size += value.length - start;
        if (size > 8e6) throw Error('Invalid video frame');
      }
    }
    play().catch((e) => {
      if (!ac.signal.aborted) report(e.message);
      ac.abort();
    });
    return () => {
      ac.abort();
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      if (mseObjectUrl) URL.revokeObjectURL(mseObjectUrl);
    };
  }, [uri, attempt]);
  return (
    <div style={{ height: '100%', position: 'relative', overflow: 'hidden', background: '#10141b' }}>
      {error ? (
        <span role="alert">{error}</span>
      ) : !src && !mseUrl ? (
        'Waiting for camera…'
      ) : mseUrl ? (
        <video
          data-stream-preview
          muted
          autoPlay
          playsInline
          style={{ width: '100%', height: '100%', objectFit: 'contain', transform: 'scale(' + zoom + ')' }}
          src={mseUrl}
        />
      ) : (
        <img
          alt="Camera preview"
          style={{ width: '100%', height: '100%', objectFit: 'contain', transform: 'scale(' + zoom + ')' }}
          src={src}
          onLoad={() => { loadedRef.current = true; }}
        />
      )}
      {grid && (
        <div
          aria-hidden
          style={{ position: 'absolute', inset: '33.33%', border: '1px solid #fffa', pointerEvents: 'none' }}
        />
      )}
      <div style={{ position: 'absolute', bottom: 6, left: 6, background: '#111c', padding: 4 }}>
        <button onClick={() => retry(attempt + 1)}>Reconnect video</button>
        {profile && (
          <span style={{ marginLeft: 6 }}>
            {profile.profile} buffering{profile.bufferMs !== null ? ` ≤${profile.bufferMs}ms target` : ''}
            {profile.achievedLowLatency ? ' · low latency measured' : lowLatency ? ' · achieved latency not measured' : ''}
            {dropped > 0 ? ` · ${dropped} stale frames dropped` : ''}
          </span>
        )}
        <button aria-pressed={grid} onClick={() => toggleGrid(!grid)}>
          Center guide
        </button>
        <select aria-label="Preview digital zoom" value={zoom} onChange={(e) => setZoom(+e.target.value)}>
          {[1, 2, 4].map((n) => (
            <option key={n} value={n}>
              {n}× preview
            </option>
          ))}
        </select>
        {src && !error && (
          <a href={src} download="preview.jpg">
            Save frame
          </a>
        )}
      </div>
    </div>
  );
}

export function LinkedReplay({ status }: { status: Fields }) {
  const vid = useRef<HTMLVideoElement>(null),
    [url, set] = useState(''),
    [offset, adjust] = useState(0),
    [pan, move] = useState({ x: 0, y: 0 }),
    [zoom, scale] = useState(16);
  const p = status.position;
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  useEffect(() => {
    const v = vid.current;
    if (!v || !Number.isFinite(v.duration)) return;
    const t = status.currentOffsetMs / 1000 - offset;
    if (Math.abs(v.currentTime - t) > 0.35) v.currentTime = Math.min(v.duration, Math.max(0, t));
    v.playbackRate = status.speed;
    if (status.playing && t >= 0 && t < v.duration) v.play().catch(() => {});
    else v.pause();
  }, [status, offset]);
  return (
    <>
      <label>
        Local video
        <input
          type="file"
          accept="video/*"
          onChange={(e) => {
            if (e.target.files?.[0]) set(URL.createObjectURL(e.target.files?.[0]));
          }}
        />
      </label>
      <label>
        Video start relative to log (seconds)
        <input type="number" value={offset} onChange={(e) => adjust(+e.target.value)} />
      </label>
      <div className="tool-grid">
        {url && <video ref={vid} src={url} muted style={{ width: '100%', maxHeight: 320 }} />}
        {p && (p.latDeg || p.lonDeg) ? (
          <div style={{ height: 300, position: 'relative', overflow: 'hidden' }}>
            <MapCanvas
              centerLat={p.latDeg}
              centerLon={p.lonDeg}
              zoom={zoom}
              onZoomChange={scale}
              panOffset={pan}
              onPanChange={move}
              dronePosition={{ lat: p.latDeg, lon: p.lonDeg }}
              headingDeg={p.headingDeg ?? 0}
              mapStyle="dark"
            />
          </div>
        ) : (
          <p>No recorded position at this time.</p>
        )}
      </div>
    </>
  );
}

interface StickCalibrationProps {
  id: string;
  config: Fields;
  set: any;
  available: any;
}

export function StickCalibration({ id, config, set, available }: StickCalibrationProps) {
  const { run, busy, feedback } = useTask();
  const [mid, center] = useState<Fields | null>(null);
  return (
    <details>
      <summary>Calibrate axis travel</summary>
      <p>
        Stop live input. Map the axes above. Hold roll, pitch and yaw centered, then capture. During the second
        capture, move every axis over its full range and finish at low throttle. Check direction before enabling
        control.
      </p>
      <button
        disabled={!available || busy}
        onClick={() =>
          run(async () => {
            const r = await vehicle(id, 'joystick/calibrate', { device: config.device, seconds: 1 });
            center(r.axes);
            return r.axes;
          })
        }
      >
        Capture centers
      </button>
      <button
        disabled={!available || busy || !mid}
        onClick={() =>
          run(async () => {
            const { axes } = await vehicle(id, 'joystick/calibrate', { device: config.device, seconds: 8 });
            const next = { ...config };
            for (const name of ['pitch', 'yaw', 'roll', 'throttle']) {
              const { axis } = config[name],
                a = axes[axis];
              if (!a || !mid?.[axis]) throw Error('Missing ' + name);
              const { low, high } = a,
                m = name === 'throttle' ? (low + high) / 2 : mid[axis].last;
              if (m - low <= 0.1 || high - m <= 0.1) throw Error('Insufficient range on ' + name);
              next[name] = { ...config[name], calibration: { low, mid: m, high } };
            }
            set(next);
            center(null);
            return { calibrated: next };
          })
        }
      >
        Capture travel for 8 seconds
      </button>
      {feedback}
    </details>
  );
}

export function Broadcast({
  id,
  sessionKey,
  form,
  locationSource = 'gnss',
  fixedPosition,
  region = '',
}: {
  id: string;
  sessionKey?: string | null;
  form: Fields;
  locationSource?: OperatorLocationSource;
  fixedPosition?: FixedOperatorPosition;
  region?: string;
}) {
  const [broadcastState, setBroadcastState] = useState<RemoteIdBroadcastState>(() => remoteIdService.getState());
  const [error, setError] = useState('');
  useEffect(() => remoteIdService.subscribe(setBroadcastState), []);
  const active =
    broadcastState.active &&
    broadcastState.vehicleKey === id &&
    (!sessionKey || !broadcastState.sessionKey || broadcastState.sessionKey === sessionKey);
  const statusText = active
    ? `Active (${broadcastState.operatorLocationSource}, type ${broadcastState.locationType}) · ${broadcastState.transmittedCount} submitted` +
      (broadcastState.lastSubmittedAtMs
        ? ' · last ' + new Date(broadcastState.lastSubmittedAtMs).toLocaleTimeString(regionalFormat)
        : '') +
      ' · over-air broadcast unverified'
    : broadcastState.lastError
      ? 'Stopped · ' + broadcastState.lastError
      : broadcastState.stopReason === 'operator'
        ? 'Stopped'
        : broadcastState.stopReason === 'session-changed'
          ? 'Stopped · vehicle/session changed'
          : '';
  return (
    <>
      <p>
        Repeated updates persist in the browser session even if you close Settings or switch tabs.
        Source: {locationSource === 'fixed' ? 'fixed coordinates (type 2)' : 'live GNSS browser position (type 1)'}.
        Stop explicitly below or on session change. Timing and regulatory compliance are unverified.
      </p>
      <button
        onClick={() => {
          setError('');
          if (active) {
            remoteIdService.stop('operator');
            return;
          }
          const sourceLabel = locationSource === 'fixed' ? 'fixed operator coordinates' : 'browser position';
          if (!confirm(`Repeatedly transmit identity and ${sourceLabel} to ${id} until stopped?`)) return;
          try {
            remoteIdService.start({
              vehicleKey: id,
              ...(sessionKey ? { sessionKey } : {}),
              region: normalizeRemoteIdRegion(region),
              operatorLocationSource: locationSource,
              fixedPosition: locationSource === 'fixed' ? fixedPosition : undefined,
              form: {
                targetComponent: Number(form.targetComponent),
                operatorId: String(form.operatorId ?? ''),
                ...(form.uasId
                  ? {
                      uasId: String(form.uasId),
                      idType: Number(form.idType) || 1,
                      uaType: Number(form.uaType) || 2,
                    }
                  : {}),
                ...(form.categoryEu !== undefined ? { categoryEu: Number(form.categoryEu) || 0 } : {}),
                ...(form.classEu !== undefined ? { classEu: Number(form.classEu) || 0 } : {}),
                description: form.description ? String(form.description) : undefined,
              },
              auth,
            });
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
          }
        }}
      >
        {active ? 'Stop position updates' : 'Start repeated updates'}
      </button>{' '}
      {error ? <span role="alert">{error}</span> : statusText}
    </>
  );
}
