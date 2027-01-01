import { version as frontendVersion } from '../../package.json';
import { StationDevices } from './StationDevices.tsx';
import { GamepadInput } from './GamepadInput.tsx';
import {
  CRITICAL_BUTTON_ACTIONS, JOYSTICK_BUTTON_ACTIONS, type JoystickButtonAction, type Mapping,
} from '../planning/gamepad.ts';
import {
  parseJoystickProfiles,
  removeJoystickProfile,
  serializeJoystickProfiles,
  upsertJoystickProfile,
  validateJoystickMapping,
  type JoystickProfile,
} from '../planning/joystickProfiles.ts';
import { parseRtcmMessageTypes } from '../planning/rtcmFilter.ts';
import {
  validateSigningKey,
  validateSigningLinkId,
  type SigningKeyEncoding,
} from '../planning/signingKey.ts';
import {
  REMOTE_ID_REGION_HINTS,
  normalizeRemoteIdRegion,
  validateRemoteIdFields,
} from '../api/remoteIdService.ts';
import type { Fields } from '../contracts.ts';
import { AreaMap, Broadcast, StickCalibration, VideoFrames } from './StationExtras.tsx';
import { OfflineMaps } from './OfflineMaps.tsx';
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
  id,
  settings,
  source,
  setSource,
}: {
  id?: string | null;
  settings: Fields;
  source: string;
  setSource: (value: string) => void;
}) {
  const { run, feedback } = useTask(),
    { data } = useRead('video', 2000),
    deps = useRead('video/dependencies', 30000);
  const [uri, set] = useState(source || 'udp://0.0.0.0:' + settings.port),
    [componentId, setComponentId] = useState(100),
    [streamId, setStreamId] = useState(0),
    [image, show] = useState('');
  const ffmpegFound = deps.data?.ffmpeg?.found;
  const ffprobeFound = deps.data?.ffprobe?.found;
  return (
    <Section title="Stream controls">
      <p>
        UDP or RTSP for backend capture. Use a trusted HTTP(S) MP4, WebM or MJPEG source for browser playback.
        Never embed passwords.
      </p>
      {deps.data && (
        <p role="status">
          Media tools: FFmpeg {ffmpegFound ? 'available' : 'missing'} · FFprobe{' '}
          {ffprobeFound ? 'available' : 'missing'}
          {!ffmpegFound || !ffprobeFound ? ' (install FFmpeg/FFprobe on PATH for RTSP/UDP capture and recording).' : ''}
        </p>
      )}
      {/^(udp|rtsp):/.test(source) && <VideoFrames key={source} uri={source} lowLatency={settings.lowLatency === true} />}
      <input value={uri} onChange={(e) => set(e.target.value)} aria-label="Video URL" />
      <div className="tool-row">
        <label>
          Camera component
          <input type="number" min={1} max={255} value={componentId} onChange={(e) => setComponentId(+e.target.value)} />
        </label>
        <label>
          Stream ID
          <input type="number" min={0} max={255} value={streamId} onChange={(e) => setStreamId(+e.target.value)} />
        </label>
      </div>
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
        <button
          onClick={() =>
            run(() =>
              station('video/start', {
                uri,
                format: settings.format,
                ...(id ? { vehicleKey: id } : {}),
                componentId,
                streamId,
              }),
            )
          }
        >
          Record {settings.format}
        </button>
      </div>
      {image && <img width="400" src={image} alt="Captured frame" />}
      {data?.map((r: any) => (
        <button
          key={r.streamSessionId}
          onClick={() => run(() => station('video/stop', { id: r.streamSessionId }))}
        >
          Stop · {r.vehicleKey ? `${r.vehicleKey} ` : ''}
          {r.componentId !== undefined ? `(${r.componentId}:${r.streamId ?? 0}) ` : ''}
          {r.outputPath}
        </button>
      ))}
      {feedback}
    </Section>
  );
}
export function Stick({ id, settings = defaults.joystick! }: { id: string; settings?: Fields }) {
  const { data, error } = useRead(endpoint(id, 'joystick'), 1000),
    { run, feedback } = useTask();
  const [profiles, setProfiles] = useState<JoystickProfile[]>(() => {
    try {
      return parseJoystickProfiles(localStorage.getItem('aerovhyn.joystickProfiles.v1'));
    } catch {
      return [];
    }
  });
  const [profileName, setProfileName] = useState('');
  const [config, set] = useState<Fields>(() => ({
    device: settings.device,
    deadmanButton: 0,
    ...Object.fromEntries(
      ['roll', 'pitch', 'throttle', 'yaw'].map((name, axis) => [
        name,
        { axis, reverse: false, deadband: settings.deadband, curve: 1 },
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
              curve: config[name].curve ?? 1,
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
      <div>
        <strong>Button actions</strong> (executed only while the deadman is held)
        {Object.entries((config.buttons ?? {}) as Record<string, { action: string; confirmed?: boolean }>).map(([key, entry]) => (
          <div className="tool-row" key={key}>
            <span>Button {key}</span>
            <select
              aria-label={`Button ${key} action`}
              value={entry.action}
              onChange={(e) => {
                const action = e.target.value as JoystickButtonAction;
                set({
                  ...config,
                  buttons: {
                    ...config.buttons,
                    [key]: { action, confirmed: CRITICAL_BUTTON_ACTIONS.includes(action) ? entry.confirmed === true : entry.confirmed },
                  },
                });
              }}
            >
              {JOYSTICK_BUTTON_ACTIONS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            {CRITICAL_BUTTON_ACTIONS.includes(entry.action as JoystickButtonAction) && (
              <label>
                <input
                  type="checkbox"
                  checked={entry.confirmed === true}
                  onChange={(e) =>
                    set({ ...config, buttons: { ...config.buttons, [key]: { ...entry, confirmed: e.target.checked } } })
                  }
                />{' '}
                confirm critical action
              </label>
            )}
            <button
              onClick={() => {
                const next = { ...(config.buttons ?? {}) };
                delete next[key];
                set({ ...config, buttons: next });
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          onClick={() => {
            const used = new Set(Object.keys(config.buttons ?? {}).map(Number));
            let index = 0;
            while (used.has(index) || index === config.deadmanButton) index += 1;
            set({ ...config, buttons: { ...config.buttons, [index]: { action: 'loiter' } } });
          }}
        >
          Add button action
        </button>
      </div>
      {(() => {
        const conflicts = validateJoystickMapping(config as unknown as Mapping);
        return conflicts.length ? (
          <p className="warning">Mapping conflicts: {conflicts.join(' ')}</p>
        ) : null;
      })()}
      <div className="tool-row">
        <input
          aria-label="Joystick profile name"
          type="text"
          placeholder="Profile name"
          value={profileName}
          onChange={(e) => setProfileName(e.target.value)}
        />
        <button
          disabled={!profileName.trim()}
          onClick={() =>
            run(async () => {
              const next = upsertJoystickProfile(profiles, {
                name: profileName.trim(),
                deviceId: String(config.device ?? ''),
                mapping: config as unknown as Mapping,
              });
              setProfiles(next);
              try {
                localStorage.setItem('aerovhyn.joystickProfiles.v1', serializeJoystickProfiles(next));
              } catch {
                /* storage unavailable; profile remains for this session */
              }
              return 'Profile saved';
            })
          }
        >
          Save profile
        </button>
      </div>
      {profiles
        .filter((p) => p.deviceId === String(config.device ?? ''))
        .map((p) => (
          <div className="tool-row" key={p.name}>
            <span>{p.name}</span>
            <button
              onClick={() =>
                set((c) => ({
                  ...c,
                  deadmanButton: p.mapping.deadmanButton,
                  roll: p.mapping.roll,
                  pitch: p.mapping.pitch,
                  throttle: p.mapping.throttle,
                  yaw: p.mapping.yaw,
                  buttons: p.mapping.buttons ?? {},
                }))
              }
            >
              Load
            </button>
            <button
              onClick={() => {
                const next = removeJoystickProfile(profiles, p.deviceId, p.name);
                setProfiles(next);
                try {
                  localStorage.setItem('aerovhyn.joystickProfiles.v1', serializeJoystickProfiles(next));
                } catch {
                  /* storage unavailable */
                }
              }}
            >
              Delete
            </button>
          </div>
        ))}
      <p>
        Button actions execute only while the deadman is held and are edge-triggered with a per-button debounce.
        Critical actions (arm/disarm/RTL/land) stay disabled until the profile records explicit confirmation;
        the backend still enforces its own authorization and vehicle-state checks on every command.
      </p>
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
function Identity({ id, sessionKey, remoteIdPrefs }: { id: string; sessionKey?: string | null; remoteIdPrefs?: Fields }) {
  const { data } = useRead(endpoint(id, 'remote-id'), 2000),
    { run, feedback } = useTask();
  const [form, set] = useState({
    targetComponent: 236,
    operatorId: '',
    description: '',
    uasId: '',
    idType: 1,
    uaType: 2,
    categoryEu: 0,
    classEu: 0,
  });
  const [fixedPos, setFixedPos] = useState({ latitude: NaN, longitude: NaN, altitudeGeoM: NaN });
  // Task 084/108: the saved operator-location-source preference drives the
  // ODID operator location type (1 = live GNSS, 2 = fixed) and which
  // position workflow runs. There is no silent browser-location fallback
  // for the fixed source, and no hardcoded location type.
  const locationSource = remoteIdPrefs?.operatorLocationSource === 'fixed' ? 'fixed' : 'gnss';
  const locationType = locationSource === 'fixed' ? 2 : 1;
  const region = typeof remoteIdPrefs?.region === 'string' ? remoteIdPrefs.region : '';
  const regionKey = normalizeRemoteIdRegion(region);
  const validation = validateRemoteIdFields({
    region,
    operatorLocationSource: locationSource,
    fixedPosition: locationSource === 'fixed' ? fixedPos : undefined,
    form,
  });
  return (
    <Section title="Remote ID messages">
      <Broadcast
        id={id}
        sessionKey={sessionKey}
        form={form}
        locationSource={locationSource}
        fixedPosition={locationSource === 'fixed' ? fixedPos : undefined}
        region={region}
      />
      <FieldEditor values={form} change={set} />
      <p>
        Location source: {locationSource === 'fixed' ? 'fixed coordinates' : 'live GNSS (browser position)'}
        {' '}· operator location type {locationType}
        {region ? ' · region ' + region : ' · no region selected in Remote ID preferences'}
        {' · ' + REMOTE_ID_REGION_HINTS[regionKey]}
      </p>
      {validation.warnings.map((w) => (
        <p key={w} className="warning">{w}</p>
      ))}
      <p>
        {locationSource === 'fixed'
          ? 'Enter the fixed operator coordinates below; they are validated before sending.'
          : 'A fresh browser location with ellipsoid altitude is requested only when you send.'}{' '}
        Each send is one transmission submitted to the module; over-air reception and regulatory
        compliance are not verified by sending.
      </p>
      {locationSource === 'fixed' && <FieldEditor values={fixedPos} change={setFixedPos} />}
      <button
        onClick={() =>
          run(async () => {
            if (validation.errors.length) throw Error(validation.errors[0]!);
            if (
              !confirm(
                'Send operator ID and ' +
                  (locationSource === 'fixed' ? 'fixed operator position' : 'current browser position') +
                  ' to the Remote ID module on ' +
                  id +
                  '?',
              )
            )
              return;
            let latitude: number, longitude: number, altitudeGeoM: number, fixMs: number;
            if (locationSource === 'fixed') {
              ({ latitude, longitude, altitudeGeoM } = fixedPos);
              fixMs = Date.now();
            } else {
              const external = await selectedStationPosition();
              if (external) {
                latitude = Number(external.latitude);
                longitude = Number(external.longitude);
                altitudeGeoM = Number(external.altitudeGeoM);
                fixMs = Number(external.fixMs);
              } else {
                const fix = await new Promise<GeolocationPosition>((resolve, reject) =>
                  navigator.geolocation.getCurrentPosition(resolve, reject, {
                    maximumAge: 0,
                    timeout: 10000,
                    enableHighAccuracy: true,
                  }),
                );
                ({ latitude, longitude } = fix.coords);
                if (!Number.isFinite(fix.coords.altitude))
                  throw Error('No geodetic altitude supplied');
                altitudeGeoM = fix.coords.altitude!;
                fixMs = Math.floor(fix.timestamp);
              }
            }
            const uasId = form.uasId.trim();
            return vehicle(id, 'remote-id/send', {
              targetComponent: Number(form.targetComponent),
              operatorId: form.operatorId,
              description: form.description || undefined,
              ...(uasId ? { basic: { idType: Number(form.idType), uaType: Number(form.uaType), uasId } } : {}),
              categoryEu: Number(form.categoryEu) || 0,
              classEu: Number(form.classEu) || 0,
              auth,
              confirmBroadcast: true,
              locationType,
              latitude,
              longitude,
              altitudeGeoM,
              fixMs,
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
function Signing() {
  const { data, error } = useRead('security/signing', 5000),
    { run, feedback } = useTask();
  const [linkId, setLinkId] = useState(''),
    [keyText, setKeyText] = useState(''),
    [encoding, setEncoding] = useState<SigningKeyEncoding>('utf8');
  const links: Fields[] = data?.links ?? [];
  return (
    <Section title="MAVLink signing">
      <p>
        Signing keys are stored only in the backend security manager and are never shown back or
        included in configuration exports. Configuring a key requires the backend bearer token and
        explicit confirmation below.
      </p>
      {error ? (
        <p>Signing status unavailable: {error}</p>
      ) : links.length ? (
        <ul>
          {links.map((l) => (
            <li key={String(l.linkId)}>
              Link {String(l.linkId)}: signing key configured
            </li>
          ))}
        </ul>
      ) : (
        <p>No link has a signing key configured.</p>
      )}
      <input placeholder="Link ID" value={linkId} onChange={(e) => setLinkId(e.target.value)} />
      <select
        aria-label="Signing key encoding"
        value={encoding}
        onChange={(e) => setEncoding(e.target.value as SigningKeyEncoding)}
      >
        <option value="utf8">UTF-8 (32 bytes)</option>
        <option value="hex">Hex (64 chars)</option>
        <option value="base64">Base64 (32 bytes)</option>
      </select>
      <input
        type="password"
        placeholder={encoding === 'hex' ? '64 hex chars (32 bytes)' : encoding === 'base64' ? 'Base64 32-byte key' : '32-byte signing key'}
        autoComplete="off"
        value={keyText}
        onChange={(e) => setKeyText(e.target.value)}
      />
      <button
        disabled={!linkId.trim() || !keyText}
        onClick={() =>
          run(async () => {
            const validLinkId = validateSigningLinkId(linkId);
            const validated = validateSigningKey(keyText, encoding);
            if (!confirm('Set the MAVLink signing key for link ' + validLinkId + '? Existing key will be replaced.'))
              return;
            const result = await station('security/signing', {
              linkId: validLinkId,
              confirm: true,
              keyBase64: validated.base64,
            });
            setKeyText('');
            return 'Signing key stored for ' + result.links?.length + ' link(s); key material is not displayed.';
          })
        }
      >
        Set signing key
      </button>
      <button
        disabled={!linkId.trim()}
        onClick={() =>
          run(async () => {
            const validLinkId = validateSigningLinkId(linkId);
            if (!confirm('Remove the MAVLink signing key for link ' + validLinkId + '?')) return;
            await station('security/signing', { linkId: validLinkId, confirm: true, clear: true });
            return 'Signing key removed for link ' + validLinkId + '.';
          })
        }
      >
        Remove signing key
      </button>
      {feedback}
    </Section>
  );
}

function RemoteIdLifecycle({ id, remoteIdPrefs }: { id: string | null; remoteIdPrefs?: Fields }) {
  const { data, error } = useRead('remote-id/lifecycle', 3000),
    { run, feedback } = useTask();
  const savedRegion = normalizeRemoteIdRegion(
    typeof remoteIdPrefs?.remoteId?.region === 'string' ? remoteIdPrefs.remoteId.region : 'us',
  );
  const savedSource = remoteIdPrefs?.remoteId?.operatorLocationSource === 'fixed' ? 'fixed' : 'gnss';
  const [form, set] = useState({
    region: savedRegion,
    operatorLocationSource: savedSource,
    operatorId: '',
    uasId: '',
    targetComponent: 236,
    latitude: NaN,
    longitude: NaN,
    altitudeGeoM: NaN,
  });
  const locationSource = form.operatorLocationSource === 'fixed' ? 'fixed' : 'gnss';
  const validation = validateRemoteIdFields({
    region: form.region,
    operatorLocationSource: locationSource,
    fixedPosition:
      locationSource === 'fixed'
        ? { latitude: form.latitude, longitude: form.longitude, altitudeGeoM: form.altitudeGeoM }
        : undefined,
    form: {
      targetComponent: Number(form.targetComponent),
      operatorId: String(form.operatorId ?? ''),
      uasId: String(form.uasId ?? ''),
    },
    requireUasId: true,
  });
  return (
    <Section title="Remote ID backend lifecycle">
      <p>
        Backend-managed transmission state (survives navigation). Start requires explicit consent;
        each transmit submits once to the module — diagnostics never claim over-air broadcast.
        {error ? ' Status unavailable: ' + error : ''}
      </p>
      <p>{REMOTE_ID_REGION_HINTS[normalizeRemoteIdRegion(form.region)]}</p>
      {validation.warnings.map((w) => (
        <p key={w} className="warning">{w}</p>
      ))}
      {data && (
        <pre>{JSON.stringify(data, null, 2)}</pre>
      )}
      <FieldEditor values={form} change={set} options={{ region: ['us', 'eu', 'uk', 'other'], operatorLocationSource: ['gnss', 'fixed'] }} />
      <button
        disabled={!id}
        onClick={() =>
          run(async () => {
            if (validation.errors.length) throw Error(validation.errors[0]!);
            if (!confirm('Start backend Remote ID lifecycle for ' + id + ' with operator consent?')) return;
            const { latitude, longitude, altitudeGeoM, ...config } = form;
            const fixed =
              locationSource === 'fixed'
                ? { fixedPosition: { latitude, longitude, altitudeGeoM } }
                : {};
            return station('remote-id/lifecycle/start', {
              vehicleKey: id,
              operatorConsent: true,
              config: { ...config, ...fixed },
            });
          })
        }
      >
        Start lifecycle
      </button>
      <button
        disabled={!id}
        onClick={() =>
          run(async () => {
            if (validation.errors.length) throw Error(validation.errors[0]!);
            const externalPosition = locationSource === 'fixed' ? null : await selectedStationPosition();
            const position =
              locationSource === 'fixed'
                ? { latitude: form.latitude, longitude: form.longitude, altitudeGeoM: form.altitudeGeoM, fixMs: Date.now(), source: 'fixed' }
                : externalPosition
                  ? { ...externalPosition, source: 'gnss' }
                  : await new Promise<Fields>((resolve, reject) =>
                    navigator.geolocation.getCurrentPosition(
                      (fix) => {
                        if (!Number.isFinite(fix.coords.altitude)) {
                          reject(Error('No geodetic altitude supplied'));
                          return;
                        }
                        resolve({
                          latitude: fix.coords.latitude,
                          longitude: fix.coords.longitude,
                          altitudeGeoM: fix.coords.altitude,
                          fixMs: Math.floor(fix.timestamp),
                          source: 'gnss',
                        });
                      },
                      reject,
                      { maximumAge: 0, timeout: 10000, enableHighAccuracy: true },
                    ),
                  );
            await station('remote-id/lifecycle/position', { position });
            return station('remote-id/lifecycle/transmit', { auth });
          })
        }
      >
        Send position once via lifecycle
      </button>
      <button onClick={() => run(() => station('remote-id/lifecycle/stop', {}))}>Stop lifecycle</button>
      {feedback}
    </Section>
  );
}

async function selectedStationPosition(): Promise<Fields | null> {
  const data = (await station('station/position')) as Fields & { source?: string; fix?: Fields | null; problem?: string };
  if (!data || data.source === 'none') return null;
  const fix = data.fix;
  if (!fix) throw Error(`Selected ${String(data.source)} position source: ${String(data.problem ?? 'no fix')}`);
  const latitude = Number(fix.latitude);
  const longitude = Number(fix.longitude);
  const altitudeGeoM = Number(fix.altitudeMslM);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
    throw Error('Selected position source returned invalid coordinates');
  if (!Number.isFinite(altitudeGeoM)) throw Error('No geodetic altitude supplied by the selected position source');
  return { latitude, longitude, altitudeGeoM, fixMs: Number(fix.receivedAtMs) || Date.now(), source: String(data.source) };
}

function XplaneHil({ id }: { id?: string }) {
  const [hilForm, setHilForm] = useState({ listenPort: '49005', linkId: id ?? '', sysId: '1' });
  const { run, feedback } = useTask();
  return (
    <Section title="X-Plane HIL bridge (hardware-in-the-loop)">
      <p>
        Mission-Planner-style HIL: the backend listens for X-Plane UDP DATA datagrams, converts each frame
        to HIL_STATE + HIL_GPS and forwards them to the given link so a real autopilot flies the sim state.
        Configure X-Plane to export DATA to this station's IP, port 49005.
      </p>
      <FieldEditor values={hilForm} change={setHilForm} />
      <button
        onClick={() =>
          run(async () => {
            const linkId = String(hilForm.linkId ?? '').trim();
            if (!linkId) throw Error('Enter the telemetry link id to forward HIL frames on.');
            const port = Number(hilForm.listenPort);
            if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Listen port must be 1024–65535.');
            if (!confirm('Start X-Plane HIL bridge on UDP port ' + port + ', forwarding HIL_STATE/HIL_GPS on link ' + linkId + '?')) return;
            return station('hil/xplane/start', { listenPort: port, linkId, sysId: Number(hilForm.sysId) || 1, confirm: true });
          })
        }
      >
        Start HIL bridge
      </button>
      <button onClick={() => run(() => station('hil/xplane/stop', {}))}>Stop HIL bridge</button>
      <button onClick={() => run(() => station('hil/xplane/stats', {}))}>Refresh HIL stats</button>
      {feedback}
    </Section>
  );
}

function UdpServices({ id }: { id: string }) {
  const rtcm = useRead('rtcm/udp/stats', 3000),
    nmea = useRead('nmea/udp/status', 3000),
    runtime = useRead('station-runtime', 3000),
    { run, feedback } = useTask();
  const [rtcmForm, setRtcmForm] = useState({ port: 10120, allowedMessageTypes: '' });
  const [nmeaForm, setNmeaForm] = useState({ port: 10121 });
  const [positionSource, setPositionSource] = useState<'serial' | 'udp' | 'none'>('udp');
  const parseTypes = (text: string) => {
    const parsed = parseRtcmMessageTypes(text);
    if (parsed.invalid.length > 0) {
      throw Error(
        `Invalid RTCM message type(s): ${parsed.invalid.join(', ')}. Use positive integers from 1 to 4095 separated by commas or spaces.`,
      );
    }
    return parsed.types;
  };
  const selectedFix =
    positionSource === 'none'
      ? null
      : positionSource === 'udp'
        ? nmea.data?.fix ?? null
        : runtime.data?.fix ?? null;
  const selectedStale =
    selectedFix !== null &&
    (selectedFix.stale === true ||
      (typeof selectedFix.receivedAtMs === 'number' && Date.now() - selectedFix.receivedAtMs > 5000) ||
      (typeof selectedFix.updated === 'number' && Date.now() - selectedFix.updated > 5000));
  return (
    <>
      <Section title="UDP RTCM corrections">
        <p>
          Validated RTCM3 datagrams forwarded to {id}; loop tokens are dropped. Correction age and
          per-type counts come from the backend receiver.
        </p>
        {rtcm.data ? <pre>{JSON.stringify(rtcm.data, null, 2)}</pre> : <p>{rtcm.error ?? 'Loading…'}</p>}
        <FieldEditor values={rtcmForm} change={setRtcmForm} />
        <button
          onClick={() =>
            run(async () => {
              const allowed = parseTypes(String(rtcmForm.allowedMessageTypes ?? ''));
              if (!confirm('Start UDP RTCM receiver on port ' + rtcmForm.port + ' for ' + id + '?')) return;
              return station('rtcm/udp/start', {
                port: Number(rtcmForm.port),
                vehicleKey: id,
                confirm: true,
                ...(allowed.length ? { allowedMessageTypes: allowed } : {}),
              });
            })
          }
        >
          Start receiver
        </button>
        <button
          onClick={() =>
            run(() => station('rtcm/udp/filter', { allowedMessageTypes: parseTypes(String(rtcmForm.allowedMessageTypes ?? '')) }))
          }
        >
          Apply type filter (empty = all)
        </button>
        <button onClick={() => run(() => station('rtcm/udp/stop', {}))}>Stop receiver</button>
      </Section>
      <Section title="UDP NMEA receiver">
        <p>External GGA fixes over UDP with checksum validation and freshness reporting. Source selection never falls back silently.</p>
        <label>
          Active position source{' '}
          <select
            aria-label="Position source"
            value={positionSource}
            onChange={(e) => {
              const source = e.target.value as 'serial' | 'udp' | 'none';
              setPositionSource(source);
              void run(() => station('station/position-source', { source }));
            }}
          >
            <option value="udp">UDP NMEA</option>
            <option value="serial">Serial GNSS</option>
            <option value="none">None</option>
          </select>
        </label>
        <p>
          {positionSource === 'none'
            ? 'Position source disabled.'
            : !selectedFix
              ? `${positionSource} position source has no fix.`
              : selectedStale
                ? `${positionSource} position source is stale.`
                : `${positionSource} fix active: ${selectedFix.latitude}, ${selectedFix.longitude}`}
        </p>
        {nmea.data ? <pre>{JSON.stringify(nmea.data, null, 2)}</pre> : <p>{nmea.error ?? 'Loading…'}</p>}
        <FieldEditor values={nmeaForm} change={setNmeaForm} />
        <button
          onClick={() =>
            run(async () => {
              if (!confirm('Start UDP NMEA receiver on port ' + nmeaForm.port + '?')) return;
              return station('nmea/udp/start', { port: Number(nmeaForm.port), confirm: true });
            })
          }
        >
          Start receiver
        </button>
        <button onClick={() => run(() => station('nmea/udp/stop', {}))}>Stop receiver</button>
        {feedback}
      </Section>
    </>
  );
}

function SecurityEvents() {
  const { data, error } = useRead('security/events', 4000);
  const events: Fields[] = data?.events ?? [];
  return (
    <Section title="Security events">
      {error ? (
        <p>Security event log unavailable: {error}</p>
      ) : events.length ? (
        <ul>
          {events.slice(0, 20).map((ev, i) => (
            <li key={`${String(ev.timestampMs)}-${String(ev.category)}-${i}`}>
              [{String(ev.category)}] {String(ev.message)} ({String(ev.source)})
            </li>
          ))}
        </ul>
      ) : (
        <p>No security events recorded.</p>
      )}
    </Section>
  );
}

function ForwardingPanel() {
  const { data, error } = useRead('mavlink-forwarding', 4000),
    links = useRead('links/redundant', 4000),
    { run, feedback } = useTask();
  const [form, set] = useState({ id: '', host: '127.0.0.1', port: 14560, messageFilter: '' });
  return (
    <>
      <Section title="MAVLink forwarding (read-only)">
        <p>
          Destinations receive copies only with explicit authorization; command ingress from a
          forwarding destination is always rejected.
        </p>
        {error ? <p>{error}</p> : <pre>{JSON.stringify(data?.stats ?? {}, null, 2)}</pre>}
        <FieldEditor values={form} change={set} />
        <button
          disabled={!form.id}
          onClick={() =>
            run(async () => {
              if (!confirm('Authorize forwarding destination ' + form.id + ' at ' + form.host + ':' + form.port + '?')) return;
              return station('mavlink-forwarding/destination', {
                id: form.id,
                host: form.host,
                port: Number(form.port),
                confirm: true,
                messageFilter: String(form.messageFilter ?? '').split(',').map((t) => t.trim()).filter(Boolean),
              });
            })
          }
        >
          Add authorized destination
        </button>
        {(data?.destinations ?? []).map((d: Fields) => (
          <span key={String(d.id)}>
            {String(d.id)}{' '}
            <button onClick={() => run(() => station('mavlink-forwarding/control', { id: d.id, action: 'start' }))}>Start</button>
            <button onClick={() => run(() => station('mavlink-forwarding/control', { id: d.id, action: 'stop' }))}>Stop</button>
            <button onClick={() => run(() => station('mavlink-forwarding/control', { id: d.id, action: 'remove' }))}>Remove</button>
          </span>
        ))}
      </Section>
      <Section title="Redundant links">
        <p>Per-vehicle link health and preferred-link selection from the live transport. Failover decisions are management-plane: selecting a link records the preferred active link; vehicle sessions remain bound to their physical link (vehicleKey is link-scoped), so no session is silently merged.</p>
        {links.error ? <p>{links.error}</p> : (
          <>
            {(links.data?.physicalControllers ?? []).length > 0 && (
              <ul>
                {(links.data?.physicalControllers ?? []).map((pc: Fields) => (
                  <li key={String(pc.controllerIdentity)}>
                    Controller {String(pc.controllerIdentity)}: {Array.isArray(pc.links) ? pc.links.length : 0} link(s)
                  </li>
                ))}
              </ul>
            )}
            <pre>{JSON.stringify(links.data ?? {}, null, 2)}</pre>
          </>
        )}
        {(links.data?.vehicles ?? []).map((v: Fields) => (
          <span key={String(v.vehicleKey)}>
            {String(v.vehicleKey)}{' '}
            {v.decision ? `${String(v.decision.outcome)}: ${String(v.decision.reason)} ` : ''}
            {Array.isArray(v.failoverCandidates) && v.failoverCandidates.length > 0
              ? `(failover candidates: ${v.failoverCandidates.map((c: Fields) => String(c.linkId)).join(', ')}) `
              : ''}
            <button onClick={() => run(() => station('links/redundant/action', { vehicleKey: v.vehicleKey, action: 'evaluate' }))}>Evaluate failover</button>
            {v.preferred?.linkId && (
              <button onClick={() => run(async () => {
                if (!confirm('Select preferred link ' + v.preferred.linkId + ' for this vehicle?')) return;
                return station('links/redundant/action', { vehicleKey: v.vehicleKey, action: 'select', linkId: v.preferred.linkId });
              })}>Select preferred</button>
            )}
          </span>
        ))}
        {feedback}
      </Section>
    </>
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
  logFolderStale?: boolean;
  selectLogFolder: any;
  transferStatus: any;
  family: string;
  sessionKey?: string | null;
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
  logFolderStale,
  selectLogFolder,
  transferStatus,
  family,
  sessionKey,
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
                {logFolderStale && (
                  <p className="warning">
                    The previously selected folder belonged to an earlier session of this controller. Choose
                    the folder again to enable transfers for this session.
                  </p>
                )}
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
            {tab === 'video' && <Video {...{ id, settings, source, setSource }} />}
            {tab === 'maps' && <AreaMap />}
            {tab === 'maps' && <OfflineMaps pack={pack} />}
            {tab === 'maps' && <Maps {...{ pack, change }} />}
            {!id && ['telemetry', 'joystick', 'remoteId', 'rtk'].includes(tab) && (
              <p>Connect a controller for live operations.</p>
            )}
            {id && tab === 'telemetry' && <Rates id={id} />}
            {id && tab === 'joystick' && <Stick id={id} settings={settings} />}
            {id && tab === 'remoteId' && <Identity id={id} sessionKey={sessionKey} remoteIdPrefs={settings} />}
            {tab === 'remoteId' && <RemoteIdLifecycle id={id} remoteIdPrefs={settings} />}
            {tab === 'remoteId' && <Signing />}
            {tab === 'remoteId' && <SecurityEvents />}
            {tab === 'links' && <ForwardingPanel />}
            {id && tab === 'rtk' && <Ntrip id={id} settings={settings} />}
            {id && tab === 'rtk' && <UdpServices id={id} />}
            {tab === 'rtk' && <XplaneHil id={id ?? undefined} />}
          </>
        );
      }}
    </ToolPage>
  );
}
