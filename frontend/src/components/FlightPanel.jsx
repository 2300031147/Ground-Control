import { gcsApi } from '../api/gcsClient.js';
import React, { useState } from 'react';
import { current } from '../api/useFlightData.js';
import { auth, fmt, vehicle, useTask, Fields } from './Tools.jsx';

export default function FlightPanel({ controller, snap, online, warnings, prefs, fix }) {
  const { run, busy, feedback } = useTask();
  const [mode, setMode] = useState('');
  const [target, setTarget] = useState({ latDeg: NaN, lonDeg: NaN, altM: NaN });
  const [angles, setAngles] = useState({ pitchDeg: 0, yawDeg: 0 });
  const attitude = current(snap?.flight.attitude),
    gps = current(snap?.gps?.[0]),
    bat = current(snap?.batteries?.[0]),
    hud = current(snap?.flight.vfrHud),
    v = current(snap?.vibration);
  const id = controller?.identity.vehicleKey;
  const ready = online && controller?.identity.trusted && snap && controller.heartbeatAgeMs < 3000;
  const armed = controller?.armed;
  function action(label, path, body = {}, valid = true) {
    return (
      <button
        key={path}
        disabled={!ready || busy || !valid}
        onClick={() =>
          run(async () => {
            if (!confirm(label + ' · ' + id + '\n' + JSON.stringify(body) + '\nSend this command to the vehicle?'))
              return;
            const latest = (await gcsApi.vehicles()).vehicles.find((v) => v.identity.vehicleKey === id);
            if (
              !latest?.identity.trusted ||
              latest.connectionStatus !== 'connected' ||
              !(latest.heartbeatAgeMs < 3000) ||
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
      {attitude ? (
        <svg viewBox="0 0 250 94" role="img" aria-label="Artificial horizon">
          <g
            transform={
              'translate(125 47) rotate(' + -attitude.rollDeg + ') translate(0 ' + attitude.pitchDeg * 2 + ')'
            }
          >
            <rect x="-360" y="-360" width="720" height="360" fill="#316996" />
            <rect x="-360" width="720" height="360" fill="#80573a" />
            <path d="M-250 0H250 M-22 -20H22 M-22 20H22 M-14 -40H14 M-14 40H14" stroke="white" />
          </g>
          <path d="M70 47H110L125 54L140 47H180" fill="none" stroke="#ffdf64" strokeWidth="3" />
          <text x="8" y="85" fill="white">
            Roll {fmt(attitude.rollDeg, 1)}° · Pitch {fmt(attitude.pitchDeg, 1)}°
          </text>
        </svg>
      ) : (
        <p>Attitude unavailable</p>
      )}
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
      {warnings.slice(-3).map((w) => (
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
      {!ready && <p>Commands require a trusted controller and fresh telemetry.</p>}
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
        <input
          placeholder="Flight mode"
          aria-label="Flight mode"
          value={mode}
          onChange={(e) => setMode(e.target.value.toUpperCase())}
        />
        {action('Set mode', 'flight/mode', { mode }, !!mode.trim())}
        <Fields values={target} change={setTarget} />
        {action(
          'Take off',
          'flight/takeoff',
          { altitudeM: target.altM },
          armed === true && !!fix && target.altM > 0,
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
        <div className="tool-row">
          {action('Photo', 'camera/capture', { totalImages: 1 })}
          {action('Record', 'camera/video/start')}
          {action('Stop', 'camera/video/stop')}
        </div>
        <Fields values={angles} change={setAngles} />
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
