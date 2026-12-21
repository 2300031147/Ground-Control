import DfuRecovery from './DfuRecovery.jsx';
import {onboardFrames} from '../planning/firmware.js';
import {FirmwareLibrary} from './VehicleLab.jsx';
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
import { auth, Section, Fields, fmt, vehicle, station, useTask, useRead, base64 } from './Tools.jsx';
import { current } from '../api/useFlightData.js';
export const extraSections = [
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
    'Arming, fence & avoidance',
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
].map(([id, label, sub, icon, scope]) => ({ id, label, sub, icon, scope }));

export function Overview({ snap, vehicle: v, setup }) {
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
            {Object.values(snap.imu).map((m) => (
              <tr key={m.instance}>
                <td>
                  {m.sourceMessage} · {m.units}
                </td>
                <td>
                  {current(m)
                    ?.accelMS2.map((n) => fmt(n, 3))
                    .join(' / ') ?? '—'}
                </td>
                <td>
                  {current(m)
                    ?.gyroRadS.map((n) => fmt(n, 4))
                    .join(' / ') ?? '—'}
                </td>
                <td>{fmt(current(m)?.temperatureC)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Compass priority</h3>
        {setup?.compassPriority.map((c) => (
          <div key={c.name}>
            {c.name} · {c.deviceId} · {c.state}
          </div>
        ))}
        <div className="tool-row">
          <button onClick={() => run(() => vehicle(id, 'version', {}))}>Request firmware version</button>
          {['accelerometer', 'gyroscope', 'compass', 'barometer','airspeed','level_horizon','radio'].map((group) => (
            <button
              key={group}
              onClick={() => run(async () => (await vehicle(id, 'calibration/readback', { group })).readings)}
            >
              Read {group}
            </button>
          ))}
        </div>
        {feedback}
      </Section>
    </div>
  );
}

export function Firmware() {
  const { run, busy, feedback } = useTask(),
    { data } = useRead('recovery/devices', 4000),
    status = useRead('recovery/status', 1000);
  const [form, set] = useState({ port: '', boardId: 0, sha256: '', confirmBench: false }),
    [file, pick] = useState(),
    [ticket, review] = useState();
  return (
    <div className="tools">
      <FirmwareLibrary boardId={form.boardId}/>
      <DfuRecovery/>
      <Section title="USB bootloader recovery">
        <p>
          Back up parameters, remove propellers, disconnect flight links and use a direct USB bootloader
          connection. The engine rechecks board revision and flash capacity before erase. Supply the board ID and independently verified SHA-256 of the firmware file. Inspection does
          not erase flash. Use the separate DfuSe panel for supported application images. Clear the serial board ID before inspecting a DFU package.
        </p>
        <fieldset disabled={busy}>
          <Fields
            values={form}
            options={{ port: ['', ...(data?.devices ?? []).map((d) => d.path)] }}
            titles={{ confirmBench: 'Bench secured and stable power confirmed', sha256: 'Expected SHA-256' }}
            change={(next) => {
              review(null);
              set(next);
            }}
          />
          <input
            type="file"
            accept=".px4,.apj,.dfu"
            onChange={(e) => {
              review(null);
              pick(e.target.files[0]);
            }}
          />
        </fieldset>
        <div className="tool-row">
          <button disabled={!file||busy} onClick={()=>run(async()=>{
            review(null);
            if(file.size>8*1024*1024)throw Error('Choose an APJ, PX4 or DFU file under 8 MB.');
            const report=await station('firmware/inspect',{base64:await base64(file),boardId:form.boardId||undefined,sha256:form.sha256||undefined});
            return {file:file.name,...report,notice:'Offline inspection only. Compare the SHA-256 independently before recovery.'};
          })}>Inspect package offline</button>
          <button
            disabled={busy || !form.port || !file || /[.]dfu$/i.test(file.name) || !form.confirmBench}
            onClick={() =>
              run(async () => {
                review(null);
                const r = await station('recovery/inspect', { ...form, base64: await base64(file) });
                review(r.ticket);
                return {
                  board: r.boardId,
                  revision: r.boardRev,
                  flashCapacityBytes: r.flashSize,
                  description: r.description,
                  bytes: r.imageSize,
                  sha256: r.sha256,
                };
              })
            }
          >
            Inspect firmware and board
          </button>
          <button disabled={busy||!form.port||!file||!form.confirmBench||!form.sha256} onClick={()=>run(async()=>{
            review(null);
            const result=await station('recovery/inspect',{...form,verifyInstalled:true,base64:await base64(file)});
            if(result.ticket)throw Error('Update the recovery service before comparing flash.');
            return result.crcVerified?'Installed flash matches the selected image CRC. No erase or reboot.':'Installed CRC differs. Verify the image and board before considering recovery.';
          })}>Compare installed flash CRC</button>
          {ticket && (
            <>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (
                      !window.confirm(
                        'Erase board ' +
                          form.boardId +
                          ' on ' +
                          form.port +
                          ' and flash the reviewed image? Confirm the backup is complete.',
                      )
                    )
                      return;
                    review(null);
                    return station('recovery/execute', { ticket, auth, confirmErase: true, confirmBackup: true });
                  })
                }
              >
                Erase and flash
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  run(() => {
                    review(null);
                    return station('recovery/cancel', {});
                  })
                }
              >
                Discard review
              </button>
            </>
          )}
        </div>
        <p>
          {status.error || status.data?.state} · {status.data?.progress?.message}
        </p>
        {feedback}
      </Section>
    </div>
  );
}

export function FramePicker({ apply, enabled, parameters }) {
  const layouts = ['quad','hexa','octa','octaQuad'];
  const [preset,set]=useState('');
  const family=layouts[parameters.FRAME_CLASS?.value-1];
  const shape=['Plus','X'][parameters.FRAME_TYPE?.value];
  const current=family&&shape?family+shape:null;
  return <div className="frame-options">
    {layouts.map((key,i)=><div className="setup-line" key={key}>
      <strong>{['Quad','Hexa','Octa','Octa Quad'][i]}</strong>
      {['X','Plus'].map(type=>{
        const code=key+type;
        return <button className="btn-ghost" key={code} disabled={!enabled}
          aria-pressed={(preset||current)===code} onClick={()=>set(code)}>
          {type}{current===code?' · Current':''}
        </button>
      })}
    </div>)}
    {!current&&<p>Current layout is outside these presets or unavailable.</p>}
    {preset&&preset!==current&&<button className="btn-primary" disabled={!enabled}
      onClick={()=>apply({kind:'airframe',preset})}>Review frame</button>}
  </div>;
}

export function Px4FramePicker({id,parameters,enabled,apply}){
 const [frames,setFrames]=useState([]),[selected,select]=useState('');
 const {run,busy,feedback}=useTask();
 const active=parameters.SYS_AUTOSTART?.value;
 return <div className="tools">
 <button disabled={!enabled||busy} onClick={()=>run(async()=>{
 select('');setFrames([]);
 const {entries}=await vehicle(id,'files?path='+encodeURIComponent('/etc/init.d/airframes'));
 const list=onboardFrames(entries);
 if(!list.length)throw Error('No unambiguous airframe profiles reported.');
 if(!list.some(([n])=>n===active))throw Error('Current airframe is outside the onboard hardware catalog. Check firmware variant.');
 setFrames(list);
 })}>Read PX4 airframes</button>
 {feedback}
 {frames.length>0&&<>
 <select value={selected} aria-label="Onboard PX4 airframe" onChange={e=>select(e.target.value)}>
 <option value="">Choose an onboard airframe</option>
 {frames.map(([n,label])=><option key={n} value={n} disabled={active===n}>{label} · {n}{active===n?' (current)':''}</option>)}
 </select>
 <button disabled={!enabled||!selected||!parameters.SYS_AUTOCONFIG} onClick={()=>apply({kind:'px4Airframe',autostart:Number(selected)})}>Review airframe reset</button>
 <p>Changing airframe requests default settings on restart. Back up the controller and verify all outputs and calibration afterward.</p>
 </>}
 </div>
}
