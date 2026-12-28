import { version as frontendVersion } from '../../package.json';
import { StationDevices } from './StationDevices.tsx';
import { GamepadInput } from './GamepadInput.tsx';
import type { Mapping } from '../planning/gamepad.ts';
import type { Fields } from '../contracts.ts';
import { AreaMap, Broadcast, StickCalibration, VideoFrames } from './StationExtras.tsx';
import React, { useState } from 'react';
import {
  ToolPage,
  Section,
  Fields as FieldEditor,
  station,
  vehicle,
  endpoint,
  useRead,
  useTask,
  auth,
} from './Tools.tsx';
const tabs = {
  general: 'General',
  fly: 'Flight display',
  plan: 'Planning',
  links: 'Communication links',
  telemetry: 'Telemetry & logging',
  maps: 'Offline maps',
  video: 'Video',
  joystick: 'Joystick',
  gnss: 'GNSS receiver',
  rtk: 'RTK & NTRIP',
  remoteId: 'Remote ID',
  adsb: 'ADS-B',
  px4Logs: 'PX4 log preferences',
};
const defaults: Record<string, Fields> = {
  general: { theme: 'dark', language: 'en', units: 'metric', audio: false },
  fly: { showCompass: true, showTelemetry: true, trailSeconds: 0 },
  plan: { altitudeM: 50, speedMps: 5, terrainFollowing: false },
  links: { serialPath: '/dev/ttyUSB0', baudRate: 57600, udpPort: 14550, tcpHost: '127.0.0.1', tcpPort: 5760 },
  telemetry: { record: false, displayHz: 3, showLinkStats: true },
  maps: { provider: 'satellite', style: 'satellite', offline: false },
  video: { source: 'disabled', port: 5600, lowLatency: true, format: 'mkv' },
  joystick: { device: '/dev/input/js0', deadband: 0.05 },
  gnss: { serialPath: '/dev/ttyUSB1', baudRate: 115200 },
  rtk: { host: '', port: 2101, mountpoint: '', surveySeconds: 60, accuracyM: 2 },
  remoteId: { region: '', operatorLocationSource: 'gnss' },
  adsb: { host: '', port: 30003 },
  px4Logs: { autoDownload: false, retainLocal: true },
};
const options = {
  language: ['en', 'en-IN', 'en-GB', 'en-US', 'hi-IN', 'gu-IN', 'de-DE', 'es-ES', 'fr-FR', 'pt-BR'],
  theme: ['dark', 'light', 'system'],
  units: ['metric', 'imperial'],
  style: ['satellite', 'dark'],
  source: ['disabled', 'udp', 'rtsp'],
  format: ['mkv', 'mov', 'mp4'],
  operatorLocationSource: ['gnss', 'fixed'],
};
function BuildInfo() {
  const { data } = useRead('health');
  return (
    <p>
      Desktop {window.desktopVersion ?? 'browser'} · Frontend {frontendVersion} · Engine{' '}
      {data?.engineVersion ?? '—'}
      {((data?.engineVersion && data.engineVersion !== frontendVersion) ||
        (window.desktopVersion && window.desktopVersion !== frontendVersion)) && (
        <strong role="alert"> · Versions differ</strong>
      )}
    </p>
  );
}
function Preferences({
  tab,
  prefs,
  setPrefs,
}: {
  tab: string;
  prefs: Fields;
  setPrefs: (settings: Fields, section?: string) => void;
}) {
  const [values, set] = useState(prefs[tab] ?? defaults[tab]);
  const { run, busy, feedback } = useTask();
  return (
    <Section title={prefs[tab] ? 'Saved preferences' : 'Suggested preferences'}>
      <FieldEditor
        values={values}
        change={set}
        options={options}
        titles={{ language: 'Date and time format' }}
      />
      {tab === 'maps' && (
        <p>
          For offline startup, enter the imported tile pack name as the provider and enable offline. Missing
          tiles stay blank.
        </p>
      )}
      {tab === 'general' && (
        <>
          <p>Menus are in English. The regional format applies to dates and times.</p>
          <BuildInfo />
        </>
      )}
      {tab === 'telemetry' && <p>Saving applies the automatic recording preference.</p>}
      {['gnss', 'rtk', 'adsb'].includes(tab) && <p>Save changes before connecting.</p>}
      <div>
        <button
          disabled={busy}
          className="primary"
          onClick={() =>
            run(async () => {
              const result = await station('settings', { [tab]: values });
              setPrefs(result.values, tab);
              return 'Preferences saved';
            })
          }
        >
          Save preferences
        </button>
      </div>
      {feedback}
    </Section>
  );
}
function Maps({ pack, change }: { pack: string; change: any }) {
  const { data, error } = useRead('maps', 2500),
    { run, feedback } = useTask();
  return (
    <Section title="XYZ tile library">
      <p>
        Import licensed PNG, JPEG or WebP tiles in a JSON array. Each entry requires pack, z, x, y and base64.
        Up to 512 tiles per batch. Imported coordinates replace matching tiles.
      </p>
      <input
        type="file"
        accept=".json"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f)
            run(async () => {
              const entries = JSON.parse(await f.text());
              if (confirm('Import ' + entries.length + ' tiles and replace matching entries?'))
                return station('maps/import', { tiles: entries });
            });
        }}
      />
      <button aria-pressed={!pack} onClick={() => change('')}>
        Use online map
      </button>
      {data?.map((p: any) => (
        <div key={p.pack} className="tool-row">
          <button aria-pressed={pack === p.pack} onClick={() => change(p.pack)}>
            {p.pack}
          </button>
          {p.tiles} tiles · zoom {p.minZoom}–{p.maxZoom} · {p.bytes} bytes
          <button
            onClick={() =>
              run(async () => {
                if (confirm('Delete local pack ' + p.pack + '?')) {
                  const r = await station('maps/delete', { pack: p.pack, confirm: true });
                  if (pack === p.pack) change('');
                  return r;
                }
              })
            }
          >
            Delete
          </button>
        </div>
      ))}
      {error}
      {feedback}
    </Section>
  );
}
function Video({
  settings,
  source,
  setSource,
}: {
  settings: Fields;
  source: string;
  setSource: (value: string) => void;
}) {
  const { run, feedback } = useTask(),
    { data } = useRead('video', 2000);
  const [uri, set] = useState(source || 'udp://0.0.0.0:' + settings.port),
    [image, show] = useState('');
  return (
    <Section title="Stream controls">
      <p>
        UDP or RTSP for backend capture. Use a trusted HTTP(S) MP4, WebM or MJPEG source for browser playback.
        Never embed passwords.
      </p>
      {/^(udp|rtsp):/.test(source) && <VideoFrames key={source} uri={source} />}
      <input value={uri} onChange={(e) => set(e.target.value)} aria-label="Video URL" />
      <div className="tool-row">
        <button
          onClick={() =>
            run(() => {
              const u = new URL(uri);
              if (!['http:', 'https:', 'udp:', 'rtsp:'].includes(u.protocol) || u.username || u.password)
                throw Error('Use a supported URL without credentials.');
              setSource(['udp:', 'rtsp:'].includes(u.protocol) ? uri : u.href);
              return 'Selected for flight view';
            })
          }
        >
          Show in flight view
        </button>
        <button onClick={() => setSource('')}>Clear</button>
        <button onClick={() => run(() => station('video/probe', { uri }))}>Probe</button>
        <button
          onClick={() =>
            run(async () => {
              const r = await station('video/snapshot', { uri });
              show('data:image/jpeg;base64,' + r.base64);
            })
          }
        >
          Snapshot
        </button>
        <button onClick={() => run(() => station('video/start', { uri, format: settings.format }))}>
          Record {settings.format}
        </button>
      </div>
      {image && <img width="400" src={image} alt="Captured frame" />}
      {data?.map((r: any) => (
        <button
          key={r.streamSessionId}
          onClick={() => run(() => station('video/stop', { id: r.streamSessionId }))}
        >
          Stop · {r.outputPath}
        </button>
      ))}
      {feedback}
    </Section>
  );
}
export function Stick({ id, settings = defaults.joystick! }: { id: string; settings?: Fields }) {
  const { data, error } = useRead(endpoint(id, 'joystick'), 1000),
    { run, feedback } = useTask();
  const [config, set] = useState<Fields>(() => ({
    device: settings.device,
    deadmanButton: 0,
    ...Object.fromEntries(
      ['roll', 'pitch', 'throttle', 'yaw'].map((name, axis) => [
        name,
        { axis, reverse: false, deadband: settings.deadband },
      ]),
    ),
  }));
  return (
    <Section title="Joystick mapping">
      <p>
        {error || data?.state} · {data?.devices?.join(', ') || 'No joystick detected'}
      </p>
      <FieldEditor
        values={{ device: config.device, deadmanButton: config.deadmanButton }}
        change={(x: any) => {
          const next = { ...config, ...x };
          if (x.device !== config.device)
            for (const key of ['roll', 'pitch', 'yaw', 'throttle'])
              next[key] = { ...next[key], calibration: undefined };
          set(next);
        }}
      />
      {['roll', 'pitch', 'throttle', 'yaw'].map((name) => (
        <div key={name}>
          <strong>{name}</strong>
          <FieldEditor
            values={{
              axis: config[name].axis,
              reverse: config[name].reverse,
              deadband: config[name].deadband,
            }}
            change={(x: any) =>
              set({
                ...config,
                [name]: {
                  ...x,
                  calibration: x.axis === config[name].axis ? config[name].calibration : undefined,
                },
              })
            }
          />
        </div>
      ))}
      <GamepadInput id={id} mapping={config as Mapping} />
      <h3>Linux joystick device</h3>
      <StickCalibration
        key={config.device}
        id={id}
        config={config}
        set={set}
        available={data?.state === 'stopped' && data?.devices?.includes(config.device)}
      />
      <p className="warning">
        Verify mapping and loss-of-input failsafe first. Axis and button numbers start at zero. Release then
        press the deadman with low throttle and centered axes. Releasing it stops transmission without
        disarming. Input continues if you leave this view.
      </p>
      <div className="tool-row">
        <button
          disabled={!data?.devices?.includes(config.device)}
          onClick={() =>
            run(() =>
              confirm('Enable live manual control for ' + id + '?')
                ? vehicle(id, 'joystick/start', { auth, config, confirmLive: true })
                : null,
            )
          }
        >
          Enable live input
        </button>
        <button onClick={() => run(() => vehicle(id, 'joystick/stop', {}))}>Stop input</button>
      </div>
      {feedback}
    </Section>
  );
}
function Ntrip({ id, settings }: { id: string; settings: Fields }) {
  const { data } = useRead(endpoint(id, 'ntrip'), 2000),
    { run, feedback } = useTask();
  const [form, set] = useState({
    url: settings.host ? 'https://' + settings.host + ':' + settings.port + '/' + settings.mountpoint : '',
    revision: 2,
    username: '',
    password: '',
    gga: '',
  });
  return (
    <Section title="Caster connection">
      <p>
        Credentials stay in this session and require HTTPS. GGA shares the receiver location with the selected
        caster.
      </p>
      <FieldEditor values={form} change={set} options={{ revision: [1, 2] }} />
      <div className="tool-row">
        <button
          onClick={() =>
            run(() => {
              const config = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''));
              if (confirm('Connect and forward corrections to ' + id + '?'))
                return vehicle(id, 'ntrip/start', { auth, config });
            })
          }
        >
          Start
        </button>
        <button onClick={() => run(() => vehicle(id, 'ntrip/stop', {}))}>Stop</button>
        <button onClick={() => run(() => vehicle(id, 'ntrip/gga', { auth, gga: form.gga }))}>Send GGA</button>
      </div>
      <pre>{JSON.stringify(data, null, 2)}</pre>
      {feedback}
    </Section>
  );
}
function Receiver() {
  const [sentence, set] = useState(''),
    { run, feedback } = useTask();
  return (
    <Section title="Check NMEA fix">
      <input
        value={sentence}
        onChange={(e) => set(e.target.value)}
        placeholder="GGA sentence with checksum"
      />
      <button onClick={() => run(() => station('gnss/parse', { sentence }))}>Parse fix</button>
      {feedback}
    </Section>
  );
}
function Identity({ id }: { id: string }) {
  const { data } = useRead(endpoint(id, 'remote-id'), 2000),
    { run, feedback } = useTask();
  const [form, set] = useState({ targetComponent: 236, operatorId: '', description: '' });
  return (
    <Section title="Remote ID messages">
      <Broadcast id={id} form={form} />
      <FieldEditor values={form} change={set} />
      <p>
        Use a fresh browser location with ellipsoid altitude. Each send is one transmission. Over-air
        reception and regulatory compliance are unverified.
      </p>
      <button
        onClick={() =>
          run(async () => {
            if (
              !confirm('Send operator ID and current browser position to the Remote ID module on ' + id + '?')
            )
              return;
            const fix = await new Promise<GeolocationPosition>((resolve, reject) =>
              navigator.geolocation.getCurrentPosition(resolve, reject, {
                maximumAge: 0,
                timeout: 10000,
                enableHighAccuracy: true,
              }),
            );
            const { latitude, longitude, altitude } = fix.coords;
            if (!Number.isFinite(altitude)) throw Error('No geodetic altitude supplied');
            return vehicle(id, 'remote-id/send', {
              ...form,
              description: form.description || undefined,
              auth,
              confirmBroadcast: true,
              locationType: 1,
              latitude,
              longitude,
              altitudeGeoM: altitude,
              fixMs: Math.floor(fix.timestamp),
            });
          })
        }
      >
        Send identity and location once
      </button>
      {feedback}
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </Section>
  );
}
function Rates({ id }: { id: string }) {
  const { data } = useRead(endpoint(id, 'telemetry/rates'), 2000),
    [values, set] = useState({ msgId: 30, hz: 4 }),
    { run, feedback } = useTask();
  return (
    <Section title="Stream rates">
      <FieldEditor values={values} change={set} />
      <button onClick={() => run(() => vehicle(id, 'telemetry/rate', values))}>Request interval</button>
      {feedback}
      <table>
        <thead>
          <tr>
            <th>Message</th>
            <th>Requested Hz</th>
            <th>Observed Hz</th>
          </tr>
        </thead>
        <tbody>
          {data?.rates.map((r: any) => (
            <tr key={r.msgId}>
              <td>
                {r.msgName} · {r.msgId}
              </td>
              <td>{r.requestedHz}</td>
              <td>{r.observedHz?.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
interface StationProps {
  logFolder: any;
  selectLogFolder: any;
  transferStatus: any;
  family: string;
  id: string | null;
  prefs: Fields;
  setPrefs: (settings: Fields, section?: string) => void;
  pack: string;
  change: any;
  source: string;
  setSource: (value: string) => void;
  links: any;
}

export default function Station({
  logFolder,
  selectLogFolder,
  transferStatus,
  family,
  id,
  prefs,
  setPrefs,
  pack,
  change,
  source,
  setSource,
  links,
}: StationProps) {
  return (
    <ToolPage title="Station settings" tabs={tabs}>
      {(tab: string) => {
        const settings = prefs[tab] ?? defaults[tab];
        return (
          <>
            <Preferences tab={tab} prefs={prefs} setPrefs={setPrefs} />
            {tab === 'px4Logs' && (
              <Section title="Automatic PX4 log transfer">
                <p>
                  Enable auto download and save preferences. Select a local folder to copy missing logs now
                  and after disarm. Folder access applies to this vehicle in this tab. Existing logs are
                  retained.
                </p>
                <button
                  disabled={!id || family !== 'px4'}
                  onClick={async () => {
                    try {
                      selectLogFolder({
                        id,
                        handle: await window.showDirectoryPicker!({ mode: 'readwrite' }),
                      });
                    } catch (cause) {
                      const e = cause instanceof Error ? cause : new Error(String(cause));

                      if (e.name !== 'AbortError') alert(e.message);
                    }
                  }}
                >
                  Choose transfer folder
                </button>
                {logFolder && (
                  <button onClick={() => selectLogFolder(null)}>Stop transfers to {logFolder.name}</button>
                )}
                {transferStatus}
              </Section>
            )}
            {tab === 'links' && <button onClick={links}>Manage links</button>}
            {['gnss', 'rtk', 'adsb', 'telemetry'].includes(tab) && (
              <StationDevices tab={tab} settings={settings} id={id} />
            )}
            {tab === 'gnss' && <Receiver />}
            {tab === 'video' && <Video {...{ settings, source, setSource }} />}
            {tab === 'maps' && <AreaMap />}
            {tab === 'maps' && <Maps {...{ pack, change }} />}
            {!id && ['telemetry', 'joystick', 'remoteId', 'rtk'].includes(tab) && (
              <p>Connect a controller for live operations.</p>
            )}
            {id && tab === 'telemetry' && <Rates id={id} />}
            {id && tab === 'joystick' && <Stick id={id} settings={settings} />}
            {id && tab === 'remoteId' && <Identity id={id} />}
            {id && tab === 'rtk' && <Ntrip id={id} settings={settings} />}
          </>
        );
      }}
    </ToolPage>
  );
}
