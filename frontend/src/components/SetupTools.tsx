import type { Fields, Vehicle, Snapshot } from '../contracts.ts';

import { onboardFrames } from '../planning/firmware.ts';

import React, { useState } from 'react';
import {
  Cpu,
  Satellite,
  SlidersHorizontal,
  Shield,
  Plane,
  Radio,
  Camera,
  Code,
  Activity,
  Database,
  HardDrive,
  Usb,
} from 'lucide-react';
import { Section, fmt, vehicle, useTask } from './Tools.tsx';
import { current } from '../api/useFlightData.ts';
export const extraSections = (
  [
    ['overview', 'Vehicle Overview', 'Identity & sensor health', Activity],
    ['firmware', 'Firmware', 'USB recovery', HardDrive],
    ['airframe', 'Airframe', 'Frame & orientation', Plane, /^(FRAME_|AHRS_ORIENTATION|SYS_AUTO|CA_)/],
    ['gps', 'GPS & navigation', 'Receivers & EKF', Satellite, /^(GPS|EK[23]|EKF2|AHRS_|NAV_|RNGFND|FLOW_|SENS_)/],
    [
      'outputs',
      'Servo Outputs',
      'Functions, trim & limits',
      SlidersHorizontal,
      /^(SERVO|PWM_|CA_|MOT_|RELAY|DSHOT)/,
    ],
    [
      'failsafes',
      'Failsafes',
      'Battery, radio & GCS',
      Shield,
      /^(FS_|BATT\d*_(FS|LOW|CRT)|COM_(RC|DL|LOW|OBL)|NAV_(RC|DL)|BAT_(LOW|CRIT|EMERGEN))/,
    ],
    [
      'safety',
      'Flight Safety',
      'Link loss, battery, fence and return',
      Shield,
      /^(ARM|DISARM|FENCE|AVOID|OA_|PRX|CHUTE|COM_ARM|GF_|CBRK)/,
    ],
    [
      'return',
      'Return & Land',
      'Altitude, descent & landing',
      Plane,
      /^(RTL|SRTL|LAND|LND_|MPC_LAND|PILOT_SPEED_DN)/,
    ],
    [
      'pid',
      'PID Tuning',
      'Attitude, rate & position',
      SlidersHorizontal,
      /^(ATC|PSC|RATE_|MC_|MPC_|FW_|TUNE|ACRO_|INS_.*FILT|INS_HNTCH|Q_ATC|Q_PSC|RLL_RATE|PTCH_RATE|YAW_RATE|TECS_|IMU_GYRO)/,
    ],
    ['autotune', 'AutoTune', 'Axes & configuration', Activity, /^(AUTOTUNE|MC_AT_|FW_AT_|ATUN_)/],
    ['ports', 'Serial Ports', 'Protocols & baud rates', Usb, /^(SERIAL|MAV|SR\d|CAN_|GPS_.*CONFIG)/],
    ['payload', 'Camera & Gimbal', 'Mounts & triggers', Camera, /^(CAM|MNT|GMB|TRIG|VTX)/],
    ['logging', 'Logging', 'Onboard log options', Database, /^(LOG|SDLOG|BRD_SD)/],
    ['scripting', 'Scripting', 'Runtime settings', Code, /^SCR_/],
    ['receiver', 'RC Mapping', 'Channels & switches', Radio, /^(RC|RSSI|FLTMODE|COM_FLTMODE|SIMPLE|SUPER_SIMPLE)/],
    ['sensorParams', 'Sensor Settings', 'Offsets & priorities', Cpu, /^(INS_|COMPASS|BARO|CAL_|TCAL|SENS_)/],
    ['battery', 'Battery Monitors', 'Voltage, current & scaling', Cpu, /^(BATT|BAT\d|ESC_|BAT_)/],
  ] as const
).map(([id, label, sub, icon, scope]) => ({ id, label, sub, icon, scope }));

export function Overview({ snap, vehicle: v, setup }: { snap: Snapshot; vehicle: Vehicle; setup: Fields }) {
  const { run, feedback } = useTask();
  const gps = current(snap.gps?.[0]),
    vib = current(snap.vibration),
    ekf = current(snap.estimator);
  const id = v.identity.vehicleKey;
  return (
    <div className="tools">
      <Section title="Vehicle overview">
        <div className="tool-grid">
          {Object.entries({
            Controller: id,
            Firmware: v.identity.firmwareVersion?.formatted ?? v.identity.firmwareFamily,
            'Frame class / type': [setup?.parameters.FRAME_CLASS?.value, setup?.parameters.FRAME_TYPE?.value]
              .map((n) => n ?? '—')
              .join(' / '),
            MAVLink: v.identity.mavlinkVersion,
            Heartbeat: v.heartbeatAgeMs + ' ms',
            'Packet loss': fmt(v.packetLossPct) + '%',
            'GPS fix type': gps?.fixType,
            Satellites: gps?.satellitesVisible,
            HDOP: gps?.hdop,
            'EKF flags': ekf?.flags,
            'Velocity ratio': fmt(ekf?.velRatio),
            'Vibration X / Y / Z': [vib?.vibrationX, vib?.vibrationY, vib?.vibrationZ]
              .map((x) => fmt(x))
              .join(' / '),
          }).map(([title, value]) => (
            <div key={title}>
              <small>{title}</small>
              <div className="tool-metric">{value ?? '—'}</div>
            </div>
          ))}
        </div>
        <h3>Inertial sensors</h3>
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th>Acceleration</th>
              <th>Gyroscope</th>
              <th>Temperature °C</th>
            </tr>
          </thead>
          <tbody>
            {Object.values<Fields>(snap.imu).map((m) => (
              <tr key={m.instance}>
                <td>
                  {m.sourceMessage} · {m.units}
                </td>
                <td>
                  {current(m)
                    ?.accelMS2.map((n: any) => fmt(n, 3))
                    .join(' / ') ?? '—'}
                </td>
                <td>
                  {current(m)
                    ?.gyroRadS.map((n: any) => fmt(n, 4))
                    .join(' / ') ?? '—'}
                </td>
                <td>{fmt(current(m)?.temperatureC)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Compass priority</h3>
        {setup?.compassPriority.map((c: any) => (
          <div key={c.name}>
            {c.name} · {c.deviceId} · {c.state}
          </div>
        ))}
        <div className="tool-row">
          <button onClick={() => run(() => vehicle(id, 'version', {}))}>Request firmware version</button>
          {['accelerometer', 'gyroscope', 'compass', 'barometer', 'airspeed', 'level_horizon', 'radio'].map(
            (group) => (
              <button
                key={group}
                onClick={() => run(async () => (await vehicle(id, 'calibration/readback', { group })).readings)}
              >
                Read {group}
              </button>
            ),
          )}
        </div>
        {feedback}
      </Section>
    </div>
  );
}

export function FramePicker({ apply, enabled, parameters }: { apply: any; enabled: boolean; parameters: Fields }) {
  const layouts = ['quad', 'hexa', 'octa', 'octaQuad'];
  const [preset, set] = useState('');
  const family = layouts[parameters.FRAME_CLASS?.value - 1];
  const shape = ['Plus', 'X'][parameters.FRAME_TYPE?.value];
  const current = family && shape ? family + shape : null;
  return (
    <div className="frame-options">
      {layouts.map((key, i) => (
        <div className="setup-line" key={key}>
          <strong>{['Quad', 'Hexa', 'Octa', 'Octa Quad'][i]}</strong>
          {['X', 'Plus'].map((type) => {
            const code = key + type;
            return (
              <button
                className="btn-ghost"
                key={code}
                disabled={!enabled}
                aria-pressed={(preset || current) === code}
                onClick={() => set(code)}
              >
                {type}
                {current === code ? ' · Current' : ''}
              </button>
            );
          })}
        </div>
      ))}
      {!current && <p>Current layout is outside these presets or unavailable.</p>}
      {preset && preset !== current && (
        <button className="btn-primary" disabled={!enabled} onClick={() => apply({ kind: 'airframe', preset })}>
          Review frame
        </button>
      )}
    </div>
  );
}

interface Px4FramePickerProps {
  id: string;
  parameters: Fields;
  enabled: boolean;
  apply: any;
}

export function Px4FramePicker({ id, parameters, enabled, apply }: Px4FramePickerProps) {
  const [frames, setFrames] = useState<[number, string][]>([]),
    [selected, select] = useState('');
  const { run, busy, feedback } = useTask();
  const active = parameters.SYS_AUTOSTART?.value;
  return (
    <div className="tools">
      <button
        disabled={!enabled || busy}
        onClick={() =>
          run(async () => {
            select('');
            setFrames([]);
            const { entries } = await vehicle(id, 'files?path=' + encodeURIComponent('/etc/init.d/airframes'));
            const list = onboardFrames(entries);
            if (!list.length) throw Error('No unambiguous airframe profiles reported.');
            if (!list.some(([n]) => n === active))
              throw Error('Current airframe is outside the onboard hardware catalog. Check firmware variant.');
            setFrames(list);
          })
        }
      >
        Read PX4 airframes
      </button>
      {feedback}
      {frames.length > 0 && (
        <>
          <select value={selected} aria-label="Onboard PX4 airframe" onChange={(e) => select(e.target.value)}>
            <option value="">Choose an onboard airframe</option>
            {frames.map(([n, label]) => (
              <option key={n} value={n} disabled={active === n}>
                {label} · {n}
                {active === n ? ' (current)' : ''}
              </option>
            ))}
          </select>
          <button
            disabled={!enabled || !selected || !parameters.SYS_AUTOCONFIG}
            onClick={() => apply({ kind: 'px4Airframe', autostart: Number(selected) })}
          >
            Review airframe reset
          </button>
          <p>
            Changing airframe requests default settings on restart. Back up the controller and verify all outputs
            and calibration afterward.
          </p>
        </>
      )}
    </div>
  );
}
