import { regionalFormat } from '../api/locale.ts';
import type { Fields } from '../contracts.ts';
import React, { useEffect, useRef, useState } from 'react';
import { auth, Fields as FieldEditor, Section, station, vehicle, useTask, base64 } from './Tools.tsx';
import { getGcsConfig } from '../api/gcsClient.ts';
import MapCanvas from './MapCanvas.tsx';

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

export function VideoFrames({ uri }: { uri: any }) {
  const [attempt, retry] = useState(0),
    [grid, toggleGrid] = useState(false),
    [zoom, setZoom] = useState(1);
  const [src, show] = useState(''),
    [error, report] = useState('');
  useEffect(() => {
    const ac = new AbortController(),
      { baseUrl, token } = getGcsConfig();
    show('');
    report('');
    let currentUrl: string | undefined;
    async function play() {
      const r = await fetch(baseUrl + '/api/video/preview', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri }),
        signal: ac.signal,
      });
      if (!r.ok) throw Error('Stream unavailable (' + r.status + ')');
      if (!r.body) throw Error('Video response has no body');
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
            if (currentUrl) URL.revokeObjectURL(currentUrl);
            currentUrl = next;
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
    };
  }, [uri, attempt]);
  return (
    <div style={{ height: '100%', position: 'relative', overflow: 'hidden', background: '#10141b' }}>
      {error ? (
        <span role="alert">{error}</span>
      ) : !src ? (
        'Waiting for camera…'
      ) : (
        <img
          alt="Camera preview"
          style={{ width: '100%', height: '100%', objectFit: 'contain', transform: 'scale(' + zoom + ')' }}
          src={src}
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

export function Broadcast({ id, form }: { id: string; form: any }) {
  const [status, set] = useState(''),
    [active, start] = useState(false);
  const state = useRef<Fields | undefined>(undefined);
  function stop() {
    if (state.current) {
      state.current.cancel = true;
      clearTimeout(state.current.timer);
    }
  }
  useEffect(() => {
    stop();
    start(false);
    set('');
    return stop;
  }, [id, form]);
  async function send(session: any) {
    try {
      const fix = await new Promise<GeolocationPosition>((res, rej) =>
        navigator.geolocation.getCurrentPosition(res, rej, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 4500,
        }),
      );
      if (session.cancel) return;
      const { latitude, longitude, altitude } = fix.coords;
      if (!Number.isFinite(altitude) || Date.now() - fix.timestamp > 2000)
        throw Error('Fresh ellipsoid altitude required');
      const update = {
        latitude,
        longitude,
        altitudeGeoM: altitude,
        fixMs: Math.floor(fix.timestamp),
        auth,
        confirmBroadcast: true,
        targetComponent: form.targetComponent,
      };
      if (!session.full || Date.now() - session.full > 30000) {
        await vehicle(id, 'remote-id/send', {
          ...form,
          description: form.description || undefined,
          ...update,
          locationType: 1,
        });
        session.full = Date.now();
      } else await vehicle(id, 'remote-id/update', update);
      if (session.cancel) return;
      set('Last update ' + new Date().toLocaleTimeString(regionalFormat));
      session.timer = setTimeout(() => send(session), 1000);
    } catch (cause) {
      const e = cause instanceof Error ? cause : new Error(String(cause));

      if (!session.cancel) {
        start(false);
        set('Stopped · ' + e.message);
      }
    }
  }
  return (
    <>
      <p>
        Repeated updates stop when you leave this page, edit fields or lose a fresh fix. Timing and regulatory
        compliance are unverified.
      </p>
      <button
        onClick={() => {
          if (active) {
            stop();
            start(false);
            set('Stopped');
            return;
          }
          if (
            confirm('Repeatedly transmit identity and browser position to ' + id + ' while this page is open?')
          ) {
            start(true);
            state.current = {};
            send(state.current);
          }
        }}
      >
        {active ? 'Stop position updates' : 'Start repeated updates'}
      </button>
      {status}
    </>
  );
}
