import type { Fields } from '../contracts.ts';
import type { Vehicle, Snapshot } from '../contracts.ts';
import { gcsApi } from '../api/gcsClient.ts';
import React, { useState } from 'react';
import { current } from '../api/useFlightData.ts';
import { auth, fmt, vehicle, useTask, Fields as FieldEditor } from './Tools.tsx';

interface FlightPanelProps {
  flightCommands?: boolean;
  controller: Vehicle | null | undefined;
  snap: Snapshot | null;
  online: boolean;
  warnings: any;
  prefs: Fields;
  fix: any;
}

export default function FlightPanel({ flightCommands, controller, snap, online, warnings, prefs, fix }: FlightPanelProps) {
  const { run, busy, feedback } = useTask();
  const [camera, setCamera] = useState({ intervalS: 2, totalImages: 5 });
  const [lens, setLens] = useState<Record<string, number>>({ zoom: 50, focus: 50 });
  const [cameraTarget, selectCamera] = useState(1);
  const [manager, selectManager] = useState(1);
  React.useEffect(() => {
    selectCamera(1);
    selectManager(1);
  }, [controller?.identity.vehicleKey]);
  const shortcuts: Record<string, [string, object]> = {
    Pause: ['flight/pause', {}],
    Resume: ['flight/resume', {}],
    RTL: ['flight/rtl', {}],
    Photo: ['camera/capture', { totalImages: 1 }],
    'Start video': ['camera/video/start', {}],
    'Stop video': ['camera/video/stop', {}],
  };
  const [pinned, pin] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('flight.shortcuts') || '[]').filter((x: number) =>
        Object.hasOwn(shortcuts, x),
      );
    } catch {
      return [];
    }
  });
  const [mission, setMission] = useState<Fields[]>([]);
  const [selected, setSelected] = useState(0);
  React.useEffect(() => { setMission([]); setSelected(0); }, [controller?.firstSeenAtMs, controller?.identity.vehicleKey]);
  const [mode, setMode] = useState('');
  const [target, setTarget] = useState({ latDeg: NaN, lonDeg: NaN, altM: NaN });
  const [angles, setAngles] = useState({ pitchDeg: 0, yawDeg: 0 });
  const gps = current(snap?.gps?.[0]),
    bat = current(snap?.batteries?.[0]),
    hud = current(snap?.flight.vfrHud),
    v = current(snap?.vibration);
  const id = controller?.identity.vehicleKey;
  const ready = online && controller?.identity.trusted && snap && controller.heartbeatAgeMs < 3000;
  const armed = controller?.armed;
  const pxQuad = controller?.identity.firmwareFamily === 'px4' && controller.identity.mavType === 2;
  function action(label: string, path: string, body = {}, valid = true) {
    if (path.startsWith('camera/')) body = { ...body, targetCompId: cameraTarget };
    if (path.startsWith('gimbal/')) body = { ...body, targetCompId: manager };
    return (
      <button
        key={path + label}
        disabled={!ready || busy || !valid || (path.startsWith('flight/') && flightCommands !== true)}
        onClick={() =>
          run(async () => {
            const detail = path === 'flight/mission/select' ? mission[selected] : body;
            if (!confirm(label + ' · ' + id + '\n' + JSON.stringify(detail) + '\nSend this command to the vehicle?'))
              return;
            const latest = (await gcsApi.vehicles()).vehicles.find((v) => v.identity.vehicleKey === id);
            if (
              !controller ||
              !latest?.identity.trusted ||
              latest.connectionStatus !== 'connected' ||
              !(latest.heartbeatAgeMs < 3000) ||
              latest.firstSeenAtMs !== controller.firstSeenAtMs ||
              latest.armed !== armed
            )
              throw Error('Vehicle state changed. Review before sending.');
            return vehicle(id, path, { ...body, auth });
          })
        }
      >
        {label}
      </button>
    );
  }
  return (
    <div className="tools flight-panel">
      <strong>
        {id} · {online ? (armed ? 'Armed' : 'Disarmed') : 'Link offline'}
      </strong>
      {prefs.fly?.showCompass !== false && (
        <div>
          Heading {fmt(hud?.headingDeg, 0)}° · Climb {fmt(hud?.climbMS, 1)} m/s
        </div>
      )}
      <div>
        {fix ? '3D fix' : 'No position fix'} · {gps?.satellitesVisible ?? '—'} satellites · HDOP {fmt(gps?.hdop)}
      </div>
      <div>
        Battery {fmt(bat?.voltageV)} V · {fmt(bat?.currentA, 1)} A
      </div>
      {prefs.telemetry?.showLinkStats !== false && (
        <div>
          Link loss {fmt(controller?.packetLossPct, 1)}% · Heartbeat {controller?.heartbeatAgeMs ?? '—'} ms
        </div>
      )}
      {warnings.slice(-3).map((w: any) => (
        <p key={w.text} className="warning">
          {w.text}
        </p>
      ))}
      <details>
        <summary>Vehicle checks</summary>
        <p>EKF flags {current(snap?.estimator)?.flags ?? '—'}</p>
        <p>Vibration XYZ · {[v?.vibrationX, v?.vibrationY, v?.vibrationZ].map((x) => fmt(x)).join(' / ')}</p>
        {['Airframe inspected', 'Battery checked', 'Radio verified', 'Flight area clear'].map((t) => (
          <label key={t}>
            <span>
              <input type="checkbox" /> {t}
            </span>
          </label>
        ))}
      </details>
      {flightCommands !== true && <p role="status">{flightCommands === false
        ? 'Flight commands are disabled by station policy.'
        : 'Waiting for flight command permissions.'}</p>}
      {!ready && <p>Commands require a trusted controller and fresh telemetry.</p>}
      <div className="tool-row">
        {pinned.map((name: string) =>
          action(name, ...shortcuts[name]!, !shortcuts[name]![0].startsWith('flight/') || armed === true),
        )}
      </div>
      <details>
        <summary>Configure shortcuts</summary>
        {Object.keys(shortcuts).map((name) => (
          <label key={name}>
            <span>
              <input
                type="checkbox"
                checked={pinned.includes(name)}
                onChange={(e) => {
                  const next = e.target.checked ? [...pinned, name] : pinned.filter((x: string) => x !== name);
                  pin(next);
                  localStorage.setItem('flight.shortcuts', JSON.stringify(next));
                }}
              />{' '}
              {name}
            </span>
          </label>
        ))}
      </details>
      <details>
        <summary>Flight controls</summary>
        <div className="tool-row">
          {action(
            armed ? 'Disarm' : 'Arm',
            'flight/arm',
            { arm: !armed },
            typeof armed === 'boolean' && (armed || !warnings.length),
          )}
          {['rtl', 'land', 'pause', 'resume', 'mission/start'].map((x) =>
            action(
              x === 'mission/start' ? 'Start onboard mission' : x.toUpperCase(),
              'flight/' + x,
              {},
              armed === true,
            ),
          )}
        </div>
        <details>
          <summary>Onboard mission actions</summary>
          <button disabled={!ready || busy} onClick={() => run(async () => {
            setMission([]);
            setSelected(0);
            setMission((await gcsApi.downloadMission(id!)).plan.items);
          })}>Read actions</button>
          {mission.length > 0 && <>
            <select aria-label="Current mission action" value={selected} onChange={e => setSelected(Number(e.target.value))}>
              {mission.map((p, i) => <option key={i} value={i}>{i + 1} · Command {p.command} · {p.altM} m</option>)}
            </select>
            {action('Set action ' + (selected + 1), 'flight/mission/select',
              {action:selected, firstSeen:controller?.firstSeenAtMs, items:mission})}
          </>}
        </details>
        <input
          placeholder="Flight mode"
          aria-label="Flight mode"
          value={mode}
          onChange={(e) => setMode(e.target.value.toUpperCase())}
        />
        {action('Set mode', 'flight/mode', { mode }, !!mode.trim())}
        <FieldEditor values={target} change={setTarget} />
        {action(
          pxQuad ? 'Take off · metres above launch' : 'Take off · firmware altitude',
          'flight/takeoff',
          { altitudeM: target.altM, ...(pxQuad ? { reference: 'above-launch' } : {}) },
          armed === true && !!fix && target.altM > 0 && (!pxQuad || snap?.flight?.landedState === 1),
        )}
        {action(
          'Go to',
          'flight/goto',
          target,
          armed === true &&
            !!fix &&
            target.altM > 0 &&
            Math.abs(target.latDeg) <= 90 &&
            Math.abs(target.lonDeg) <= 180,
        )}
      </details>
      <details>
        <summary>Camera &amp; gimbal</summary>
        <label>
          Camera component
          <select value={cameraTarget} onChange={(e) => selectCamera(+e.target.value)}>
            <option value={1}>Autopilot · attached cameras</option>
            {[100, 101, 102, 103, 104, 105].map((v, i) => (
              <option key={v} value={v}>
                Camera {i + 1} · {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Gimbal manager
          <select value={manager} onChange={(e) => selectManager(+e.target.value)}>
            <option value={1}>Autopilot</option>
            {[154, 171, 172, 173, 174, 175].map((v) => (
              <option key={v} value={v}>
                Component {v}
              </option>
            ))}
          </select>
        </label>
        <p>
          Choose the assigned components. Unsupported targets may time out. Autopilot lens commands can affect all
          attached cameras.
        </p>
        {['zoom', 'focus'].map((setting) => (
          <div key={setting}>
            <label>
              {setting} · {lens[setting]}%{' '}
              <input
                type="range"
                min={0}
                max={100}
                value={lens[setting]}
                onChange={(e) => setLens({ ...lens, [setting]: +e.target.value })}
              />
            </label>
            {action('Set ' + setting, 'camera/lens', { setting, percent: lens[setting] })}
          </div>
        ))}
        {action('Autofocus', 'camera/lens', { setting: 'autofocus', percent: 0 })}
        <div className="tool-row">
          {action('Photo', 'camera/capture', { totalImages: 1 })}
          {action('Record', 'camera/video/start')}
          {action('Stop', 'camera/video/stop')}
        </div>
        <FieldEditor values={camera} change={setCamera} />
        {action(
          'Image sequence',
          'camera/capture',
          camera,
          Number.isInteger(camera.totalImages) &&
            camera.totalImages > 0 &&
            camera.totalImages <= 1000 &&
            camera.intervalS > 0,
        )}
        {action('Stop photos', 'camera/stop')}
        <div className="tool-row">
          {['camera', 'gimbal', 'storage', 'video'].map((info) => (
            <button
              key={info}
              disabled={busy || !online}
              onClick={() =>
                run(() =>
                  vehicle(id, 'camera/request', {
                    info,
                    targetCompId: info === 'gimbal' ? manager : cameraTarget,
                  }),
                )
              }
            >
              Read {info}
            </button>
          ))}
        </div>
        <pre>
          {JSON.stringify(
            {
              camera: current(snap?.cameraInformation),
              settings: current(snap?.cameraSettings),
              capture: current(snap?.cameraCaptureStatus),
              gimbal: current(snap?.gimbalDeviceInfo),
            },
            null,
            2,
          )}
        </pre>
        <FieldEditor values={angles} change={setAngles} />
        {action(
          'Aim gimbal',
          'gimbal/pitch-yaw',
          angles,
          Math.abs(angles.pitchDeg) <= 90 && Math.abs(angles.yawDeg) <= 180,
        )}
      </details>
      {feedback}
    </div>
  );
}
