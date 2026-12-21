const Bench = React.lazy(()=>import('./Bench.jsx').then(m=>({default:m.Bench})));
import {RadioMapping, MotorMapper, SensorChecks} from './Commissioning.jsx';
import {rotations as orientations} from '../planning/rotations.js';
import {Maintenance} from './VehicleLab.jsx';
import { CalibrationChoices } from './FirmwareSetup.jsx';
import { copter } from '../planning/firmware.js';
import { extraSections, Overview, Firmware } from './SetupTools.jsx';
import React, { useEffect, useState } from 'react';
import {
  Compass,
  Cpu,
  BatteryCharging,
  Fan,
  Radio,
  Layers,
  ListFilter,
  Gauge,
  CheckCircle2,
  AlertTriangle,
  Play,
  Save,
  ShieldAlert,
  ArrowLeft,
} from 'lucide-react';
const ParameterWorkspace = React.lazy(() => import('./ParameterWorkspace.jsx'));
import { current } from '../api/useFlightData.js';
import { gcsApi, vehicleRequest, loadSetup } from '../api/gcsClient.js';

const CALIBRATION_SECTIONS = [
  ...extraSections.slice(0, 3),
  { id: 'firmwareSetup', label: 'Firmware Setup', sub: 'Mode, output & tuning groups', icon: Cpu, scope: /.*/ },
  {id:'maintenance',label:'Maintenance',sub:'Bind, monitor, reboot & reset',icon:Cpu},
  { id:'bench', label:'Bench Setup', sub:'Battery meter, switches & ESCs', icon:Gauge },
  { id: 'calibrationOptions', label: 'Calibration Options', sub: 'Firmware procedures', icon: Gauge },
  { id: 'accelerometer', label: 'Accelerometer', sub: '6-axis & level horizon', icon: Layers },
  { id: 'flight_modes', label: 'Flight Modes', sub: '6-slot PWM switch map', icon: Cpu },
  { id: 'compass', label: 'Compass', sub: 'Magnetometer & declination', icon: Compass },
  { id: 'gyro', label: 'Gyro', sub: 'Stationary zero-bias', icon: Gauge },
  { id: 'power', label: 'Power Setup', sub: 'Battery & ESC calibration', icon: BatteryCharging },
  { id: 'motors', label: 'Motors Setup', sub: 'Frame & spin test', icon: Fan },
  { id: 'radio', label: 'Radio (RC)', sub: 'Sticks & channel bounds', icon: Radio },
  ...extraSections.slice(3),
  { id: 'parameters', label: 'Parameters', sub: 'List, history & backups', icon: ListFilter },
];

const ACCEL_POSITIONS = [
  { id: 'LEVEL', title: '1. Level', desc: 'Place vehicle flat on level surface' },
  { id: 'LEFT', title: '2. Left Side', desc: 'Rotate 90° onto left side' },
  { id: 'RIGHT', title: '3. Right Side', desc: 'Rotate 90° onto right side' },
  { id: 'NOSEDOWN', title: '4. Nose Down', desc: 'Point nose straight down 90°' },
  { id: 'NOSEUP', title: '5. Nose Up', desc: 'Point nose straight up 90°' },
  { id: 'BACK', title: '6. Upside Down', desc: 'Hold inverted level on back' },
];

const FLIGHT_MODE_OPTIONS = [
  ...Object.entries({
    7: 'Circle',
    11: 'Drift',
    13: 'Sport',
    14: 'Flip',
    15: 'AutoTune',
    17: 'Brake',
    18: 'Throw',
    19: 'Avoid ADSB',
    20: 'Guided NoGPS',
    21: 'Smart RTL',
    22: 'FlowHold',
    23: 'Follow',
    24: 'ZigZag',
    25: 'System ID',
    26: 'Autorotate',
    27: 'Auto RTL',
  }).map(([code, name]) => ({ code: Number(code), name })),
  { code: 0, name: 'Stabilize' },
  { code: 2, name: 'AltHold' },
  { code: 3, name: 'Auto' },
  { code: 4, name: 'Guided' },
  { code: 5, name: 'Loiter' },
  { code: 6, name: 'RTL' },
  { code: 9, name: 'Land' },
  { code: 16, name: 'PosHold' },
  { code: 1, name: 'Acro' },
];

const MODE_SLOTS = [
  { slot: 1, range: '0 – 1230 µs', param: 'FLTMODE1', defaultMode: 0 },
  { slot: 2, range: '1231 – 1360 µs', param: 'FLTMODE2', defaultMode: 2 },
  { slot: 3, range: '1361 – 1490 µs', param: 'FLTMODE3', defaultMode: 5 },
  { slot: 4, range: '1491 – 1620 µs', param: 'FLTMODE4', defaultMode: 16 },
  { slot: 5, range: '1621 – 1749 µs', param: 'FLTMODE5', defaultMode: 3 },
  { slot: 6, range: '1750 – 2100 µs', param: 'FLTMODE6', defaultMode: 6 },
];

const auth = { authorized: true, actor: 'operator' };
const fmt = (n, digits = 2) => (Number.isFinite(n) ? n.toFixed(digits) : '—');


export default function CalibrationDashboard({
  section,
  setSection,
  activeVehicleKey: key,
  vehicle,
  liveTelemetry: snap,
  onRefresh,
  onShowToast,
  onBackToMission,
}) {
  const px4 = vehicle?.identity.firmwareFamily === 'px4';
  const specific = {
    flight_modes: !copter(vehicle?.identity) && /^(COM_FLTMODE|RC_MAP_FLTMODE|MODE[1-6]|MODE_CH|FLTMODE)/,
    motors: !copter(vehicle?.identity) && /^(CA_|PWM_|MOT_|SERVO|Q_M_)/,
    power: px4 && /^(BAT|ESC_|PWM_)/,
  };
  const sections = CALIBRATION_SECTIONS.map((c) =>
    specific[c.id] ? { ...c, scope: specific[c.id], sub: 'Firmware parameters' } : c,
  );
  const category = sections.find((c) => c.id === section && c.scope);
  const parametersOpen = section === 'parameters' || Boolean(category?.scope) || section === 'firmware';
  const [setup, setSetup] = useState(null);
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [flightModes, setFlightModes] = useState([]);
  const [modeChannel, setModeChannel] = useState('');
  const [declinationDeg, setDeclinationDeg] = useState('');
  const [compassOrientation, setCompassOrientation] = useState('');
  const [battCapacityMah, setBattCapacityMah] = useState('');
  const [lowVoltWarn, setLowVoltWarn] = useState('');
  const [critVoltFail, setCritVoltFail] = useState('');
  const [motorPropsRemoved, setMotorPropsRemoved] = useState(false);
  const [motorThrottlePct, setMotorThrottlePct] = useState(5);
  const [activeMotors, setActiveMotors] = useState([]);
  const [escMode,setEscMode]=useState(3);
  const [escPropsRemoved, setEscPropsRemoved] = useState(false);
  const isLive = Boolean(key && snap?.vehicleKey === key && vehicle?.connectionStatus === 'connected');
  const trusted = vehicle?.identity.trusted;
  const active = session?.endedAtMs === null;
  const ready =
    isLive &&
    setup?.vehicle.identity.vehicleKey === key &&
    !busy &&
    !syncing &&
    trusted &&
    vehicle.armed === false &&
    snap.flight.armed === false;
  const request = (path, body) => vehicleRequest(key, path, body);
  const p = (name) => setup?.parameters[name]?.value;
  const readSetup = (data) => {
    setSetup(data);
    const value = (n) => data.parameters[n]?.value;
    setFlightModes(
      MODE_SLOTS.map((slot, i) => ({
        ...slot,
        modeCode: value(slot.param) ?? '',
        simple: Boolean(value('SIMPLE') & (1 << i)),
      })),
    );
    setModeChannel(value('FLTMODE_CH') ?? '');
    setCompassOrientation(value('COMPASS_ORIENT') ?? '');
    setDeclinationDeg(value('COMPASS_DEC') == null ? '' : String((value('COMPASS_DEC') * 180) / Math.PI));
    setBattCapacityMah(value('BATT_CAPACITY') ?? '');
    setLowVoltWarn(value('BATT_LOW_VOLT') ?? '');
    setCritVoltFail(value('BATT_CRT_VOLT') ?? '');
    setSession(data.sessions.at(-1) ?? null);
  };
  useEffect(() => {
    if (parametersOpen) return;
    let stale = false;
    if (!isLive) {
      setSetup(null);
      setSession(null);
      setMotorPropsRemoved(false);
      setEscPropsRemoved(false);
      return;
    }
    setSyncing(true);
    setError('');
    loadSetup(key)
      .then((data) => {
        if (!stale) readSetup(data);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      })
      .finally(() => {
        if (!stale) setSyncing(false);
      });
    return () => {
      stale = true;
    };
  }, [key, isLive, parametersOpen]);
  useEffect(() => {
    if (!isLive || busy || !active) return;
    let cancelled = false,
      timer;
    async function poll() {
      try {
        const s = await gcsApi.getCalibrationSession(session.sessionId);
        if (!cancelled && s.vehicleKey === key) setSession(s);
      } catch (e) {
        if (!cancelled) setError(e.message);
      }
      if (!cancelled) timer = setTimeout(poll, 500);
    }
    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isLive, key, busy, session?.sessionId, active]);
  const run = async (fn) => {
    if (busy || !isLive) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
      onShowToast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const write = (fn) =>
    run(async () => {
      if (vehicle.identity.firmwareFamily !== 'ardupilot') throw Error('These setup editors require ArduPilot');
      if (!ready || active || !setup?.indexed)
        throw Error(
          'A trusted, disarmed controller with synced parameters and no active calibration is required.',
        );
      await fn();
    });
  const apply = async (plan) => {
    if (plan.errors.length) throw Error(plan.errors.join(' · '));
    if (plan.changes.some((c) => c.previous !== p(c.name)))
      throw Error('Settings changed. Sync and review again.');
    if (!plan.changes.length) return onShowToast('No changes');
    const review = plan.changes.map((c) => c.name + '  ' + c.previous + ' → ' + c.value).join('\n');
    if (!window.confirm('Apply to ' + key + '?\n' + review)) return;
    try {
      await request('parameters/apply', { text: plan.text, revision: plan.revision, auth });
      onShowToast('Changes verified by readback');
    } finally {
      readSetup(await request('setup'));
    }
  };
  const save = (values) =>
    write(async () => {
      if (Object.values(values).some((v) => String(v).trim() === '' || !Number.isFinite(Number(v))))
        throw Error('Enter valid values');
      await apply(
        await request('settings/preview', {
          values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])),
        }),
      );
    });
  const handleSaveFlightModes = () =>
    save({
      FLTMODE_CH: modeChannel,
      ...Object.fromEntries(flightModes.map((m) => [m.param, m.modeCode])),
      ...(p('SIMPLE') == null
        ? {}
        : { SIMPLE: flightModes.reduce((bits, m, i) => bits | (Number(m.simple) << i), p('SIMPLE') & ~63) }),
    });
  const handleSavePowerSetup = () => {
    if (
      +battCapacityMah <= 0 ||
      +lowVoltWarn < 0 ||
      +critVoltFail < 0 ||
      (+lowVoltWarn > 0 && +critVoltFail > +lowVoltWarn)
    )
      return onShowToast('Check capacity and voltage thresholds');
    save({ BATT_CAPACITY: battCapacityMah, BATT_LOW_VOLT: lowVoltWarn, BATT_CRT_VOLT: critVoltFail });
  };
  const startCalibrationWorkflow = (type, options = {}) =>
    run(async () => {
      if (!ready || active || !setup?.calibrations.some((c) => c.type === type && c.supported))
        throw Error('Check trust, disarmed state and supported calibrations');
      if (
        !window.confirm(
          'Start ' + type + ' calibration on ' + key + '? Remove propellers and secure the vehicle first.',
        )
      )
        return;
      setSession(
        await request('calibration/start', {
          type,
          auth,
          timeoutMs: 300000,
          ...options,
          ...(type === 'compass' && !px4 ? { reviewCompass: true } : {}),
        }),
      );
    });
  const confirmCalibrationStep = () =>
    run(async () => {
      if (!ready || !session.pendingOperatorAction) throw Error('Waiting for a trusted disarmed controller');
      setSession(await gcsApi.confirmCalibration(session.sessionId, session.pendingOperatorAction));
    });
  const cancelCalibrationSession = () =>
    run(async () => setSession(await gcsApi.cancelCalibration(session.sessionId)));
  const handleEscStep = () =>
    write(async () => {
      if (
        !escPropsRemoved ||
        !window.confirm(
          'Schedule ESC calibration mode '+escMode+' on the next power-up? Outputs can activate. Confirm compatible PWM ESCs, propellers removed and aircraft secured.',
        )
      )
        return;
      await request('setup/esc-next-boot', { auth, mode: escMode, propellersRemoved: true, confirmNextBoot: true });
      setEscPropsRemoved(false);
      readSetup(await request('setup'));
    });
  const quad = vehicle?.identity.firmwareFamily === 'ardupilot' && p('FRAME_CLASS') === 1 && p('FRAME_TYPE') === 1;
  const triggerMotorTest = ([motor]) =>
    write(async () => {
      if (
        !quad ||
        !motorPropsRemoved ||
        activeMotors.length ||
        !window.confirm('Pulse test position ' + motor + ' at ' + motorThrottlePct + '% for 1 second?')
      )
        return;
      await request('setup/motor-test', {
        auth,
        motor,
        percent: motorThrottlePct,
        durationMs: 1000,
        propellersRemoved: true,
      });
      setActiveMotors([motor]);
      setTimeout(() => setActiveMotors([]), 1000);
    });
  const targetIndex = ACCEL_POSITIONS.findIndex(
    (pos) => session?.pendingOperatorAction === 'confirm_accel_pos_' + pos.id,
  );
  const imu = Object.values(snap?.imu ?? {}).find((m) => current(m) && m.units === 'm/s^2,rad/s,gauss');
  const accelDisplay = imu?.value.accelMS2 ?? [],
    gyroDisplay = imu?.value.gyroRadS ?? [];
  const mag = current(snap?.imu?.[0])?.magGauss;
  const heading = current(snap?.flight.attitude)?.yawDeg;
  const battery = current(snap?.batteries?.[0]);
  const rc = current(snap?.rcChannels);
  const rcChannels = Array.from({ length: 18 }, (_, i) => {
    const ch = i + 1,
      v = rc?.channels[i],
      prefix = 'RC' + ch + '_';
    const name =
      setup?.axes.find((a) => a.channel === ch)?.name.replace(/^RC_?MAP_/, '') ??
      (ch === modeChannel ? 'Mode' : 'Aux');
    const capture = session?.type === 'radio' ? session.radioEndpoints?.[ch] : null;
    return {
      ch,
      name,
      pwm: i < rc?.chancount && v > 0 && v < 65535 ? v : null,
      min: capture?.min ?? p(prefix + 'MIN') ?? '—',
      max: capture?.max ?? p(prefix + 'MAX') ?? '—',
    };
  });
  const modePwm = rcChannels[modeChannel - 1]?.pwm;
  const activeModeSlot =
    modePwm == null ? '—' : 1 + [1230, 1360, 1490, 1620, 1749].filter((n) => modePwm > n).length;
  const stick = (axis) => rcChannels.find((c) => c.name === axis)?.pwm;
  const mapped = ['ROLL', 'PITCH', 'YAW', 'THROTTLE'].every((axis) => stick(axis));
  const warnings = [
    ...new Set(
      (snap?.recentStatusTexts ?? []).filter((w) => w.severity <= 4 || /prearm/i.test(w.text)).map((w) => w.text),
    ),
  ].slice(-4);
  return (
    <div className="cal-dashboard">
      {/* Left Calibration Menu Sidebar */}
      <aside className="cal-sidebar" aria-label="Calibration Sections">
        <div className="cal-sidebar-header">
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Calibration &amp; Setup</div>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
              {isLive ? key : 'No live controller'}
            </div>
          </div>
          <button
            type="button"
            className="btn-ghost"
            style={{ padding: '4px 8px' }}
            onClick={onBackToMission}
            title="Back to Mission Map"
          >
            <ArrowLeft size={13} />
          </button>
        </div>

        <div className="cal-nav-list">
          {sections.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`cal-nav-item ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => setSection(item.id)}
              >
                <div className="cal-nav-icon">
                  <Icon size={15} />
                </div>
                <div style={{ textAlign: 'left', minWidth: 0 }}>
                  <div className="cal-nav-title">{item.label}</div>
                  <div className="cal-nav-sub">{item.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {section === 'firmware' ? (
        <main className="cal-workspace">
          <Firmware />
        </main>
      ) : parametersOpen ? (
        <React.Suspense fallback={<main className="cal-workspace">Loading parameter controls…</main>}>
        <ParameterWorkspace
          key={section}
          category={category}
          vehicleKey={key}
          online={isLive}
          trusted={Boolean(trusted)}
          disarmed={!active && isLive && vehicle.armed === false && snap.flight.armed === false}
          onRefresh={onRefresh}
        />
        </React.Suspense>
      ) : (
        <main className="cal-workspace">
          <div className="strip-card" style={{ padding: 14, gap: 9, flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <strong>
                {isLive
                  ? vehicle.identity.firmwareFamily +
                    ' · ' +
                    snap.flight.modeName +
                    ' · ' +
                    (snap.flight.armed ? 'ARMED' : 'Disarmed')
                  : 'Connect a flight controller to view live readings'}
              </strong>
              <span>
                {syncing ? 'Downloading parameters…' : setup?.indexed ? setup.total + ' parameters' : 'Not synced'}
              </span>
              <span>{imu?.sourceMessage ?? 'Waiting for scaled IMU'}</span>
              <button
                className="btn-ghost"
                disabled={!isLive || busy || syncing || active}
                onClick={() => run(async () => readSetup(await loadSetup(key, true)))}
              >
                Sync
              </button>
              <button
                className="btn-ghost"
                disabled={!isLive || busy || active}
                onClick={() =>
                  run(async () => {
                    if (!trusted && !window.confirm('Trust ' + key + ' for configuration changes?')) return;
                    await request('trust', { trusted: !trusted });
                    await onRefresh();
                  })
                }
              >
                {trusted ? 'Revoke trust' : 'Trust controller'}
              </button>
            </div>
            {!trusted && isLive && (
              <small>Read only · Trust the controller to enable calibration and configuration.</small>
            )}
            {warnings.map((w) => (
              <div key={w} style={{ color: '#F59E0B' }}>
                {w}
              </div>
            ))}
            {error && (
              <div role="alert" style={{ color: '#ef6666' }}>
                {error}
              </div>
            )}
          </div>
          {isLive && (
            <>
              {session && (
                <div className="strip-card cal-session-banner">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {session.state === 'Completed' ? (
                        <CheckCircle2 size={18} color="#4ADE80" />
                      ) : (
                        <AlertTriangle size={18} color="#F59E0B" />
                      )}
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                          {session.type.toUpperCase()} — {session.state} ({session.progressPct}%)
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {session.failureReason ||
                            session.operatorPrompt ||
                            (active ? 'Waiting for firmware' : session.state)}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      {session.state === 'WaitingForOperatorConfirmation' && (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={!ready}
                          onClick={confirmCalibrationStep}
                        >
                          {session.pendingOperatorAction === 'accept_compass'
                            ? 'Accept compass offsets'
                            : session.type === 'radio'
                              ? 'Finish capture'
                              : 'Confirm current position'}
                        </button>
                      )}
                      {active && session.cancellable && (
                        <button type="button" className="btn-ghost" onClick={cancelCalibrationSession}>
                          Cancel
                        </button>
                      )}
                      {!active && (
                        <button type="button" className="btn-ghost" onClick={() => setSession(null)}>
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>

                  {session.firmwareMessages?.length>0&&<details><summary>Firmware calibration messages</summary>
                    {session.firmwareMessages.map((m,i)=><p key={i}>{m}</p>)}
                  </details>}
                  {Object.entries(session.compassReports ?? {}).map(([id, report]) => (
                    <div key={id}>
                      Compass {Number(id) + 1} · Fitness {fmt(report.fitness)} · Offsets{' '}
                      {report.offsets.map((n) => fmt(n)).join(', ')} · {report.saved ? 'Saved' : 'Pending'}
                    </div>
                  ))}
                  <div className="cal-progress-track">
                    <div className="cal-progress-fill" style={{ width: `${session.progressPct}%` }} />
                  </div>
                </div>
              )}

              {/* 1. ACCELEROMETER */}
              {section==='bench'&&isLive&&setup?.vehicle.identity.vehicleKey===key&&<React.Suspense fallback={<p>Loading bench controls…</p>}><Bench key={key+vehicle.firstSeenAtMs} id={key} setup={setup} snap={snap} enabled={ready&&!active&&setup.indexed} apply={apply}/></React.Suspense>}
              {section==='radio'&&<RadioMapping id={key} enabled={ready&&!active&&setup?.indexed} apply={apply}/>}
              {section==='motors'&&setup&&<MotorMapper id={key} data={setup} enabled={ready&&!active&&setup.indexed} review={apply}/>}
              {['overview','calibrationOptions'].includes(section)&&<SensorChecks id={key} setup={setup} snap={snap} enabled={ready&&!active&&setup?.indexed} apply={apply}/>}
              {section==='maintenance'&&<Maintenance controller={vehicle} snap={snap} ready={ready&&!active} setup={setup}/>}
              {section === 'calibrationOptions' && (
                <CalibrationChoices key={key+vehicle.firstSeenAtMs} setup={setup} disabled={!ready || active} start={startCalibrationWorkflow} />
              )}
              {section === 'overview' && <Overview snap={snap} vehicle={vehicle} setup={setup} />}
              {section === 'accelerometer' && (
                <div className="cal-panel-stack">
                  <div className="cal-header-row">
                    <div>
                      <h2 className="cal-title">Accelerometer Calibration</h2>
                      <p className="cal-desc">
                        6-axis orientation capture (`MAV_CMD_PREFLIGHT_CALIBRATION`) and quick level horizon trim.
                        Ensure the vehicle is disarmed before calibrating.
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={!ready || active}
                        onClick={() => startCalibrationWorkflow('level_horizon')}
                      >
                        Calibrate Level Horizon
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={!ready || active}
                        onClick={() => startCalibrationWorkflow('accelerometer')}
                      >
                        <Play size={13} /> Start 6-Axis Calibration
                      </button>
                    </div>
                  </div>

                  <div className="cal-grid-3 tabular">
                    <div className="strip-card cal-metric-box">
                      <span className="spec-label">ACCEL X</span>
                      <span className="cal-metric-val">{fmt(accelDisplay[0], 2)} m/s²</span>
                    </div>
                    <div className="strip-card cal-metric-box">
                      <span className="spec-label">ACCEL Y</span>
                      <span className="cal-metric-val">{fmt(accelDisplay[1], 2)} m/s²</span>
                    </div>
                    <div className="strip-card cal-metric-box">
                      <span className="spec-label">ACCEL Z</span>
                      <span className="cal-metric-val">{fmt(accelDisplay[2], 2)} m/s²</span>
                    </div>
                  </div>

                  <div className="cal-grid-3">
                    {ACCEL_POSITIONS.map((pos, idx) => {
                      const isTarget = session?.type === 'accelerometer' && targetIndex === idx;
                      const isDone =
                        session?.type === 'accelerometer' && (session.state === 'Completed' || idx < targetIndex);
                      return (
                        <div
                          key={pos.id}
                          className="strip-card"
                          style={{
                            padding: 14,
                            borderColor: isTarget
                              ? 'var(--accent-blue)'
                              : isDone
                                ? 'rgba(74, 222, 128, 0.55)'
                                : undefined,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontWeight: 600, fontSize: 12.5 }}>{pos.title}</span>
                            {isDone && <CheckCircle2 size={14} color="#4ADE80" />}
                            {isTarget && (
                              <span className="status-chip" style={{ color: '#60A5FA' }}>
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 6 }}>
                            {pos.desc}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. FLIGHT MODES */}
              {section === 'flight_modes' && (
                <div className="cal-panel-stack">
                  <div className="cal-header-row">
                    <div>
                      <h2 className="cal-title">Flight Modes Configuration</h2>
                      <p className="cal-desc">
                        Map RC transmitter switch PWM bands on `FLTMODE_CH` to 6 autopilot flight modes
                        (`FLTMODE1`–`FLTMODE6`).
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!ready || active || !setup?.indexed}
                      onClick={handleSaveFlightModes}
                    >
                      <Save size={13} /> Save Flight Modes
                    </button>
                  </div>

                  <div
                    className="strip-card"
                    style={{
                      padding: 14,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 16,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ fontWeight: 600 }}>Mode Switch Channel</span>
                      <select
                        className="site-select"
                        value={modeChannel}
                        onChange={(e) => setModeChannel(Number(e.target.value))}
                      >
                        <option value="">—</option>
                        <option value={0}>Disabled</option>
                        {Array.from({ length: 14 }, (_, i) => i + 5).map((ch) => (
                          <option key={ch} value={ch}>
                            Channel {ch}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Live PWM:</span>
                      <span className="status-chip tabular" style={{ fontWeight: 600 }}>
                        {modePwm ?? '—'} µs → Slot {activeModeSlot}
                      </span>
                    </div>
                  </div>

                  <div className="cal-grid-2">
                    {flightModes.map((slot) => {
                      const isActive = slot.slot === activeModeSlot;
                      return (
                        <div
                          key={slot.slot}
                          className="strip-card"
                          style={{
                            padding: 13,
                            borderColor: isActive ? 'var(--accent-blue)' : undefined,
                            gap: 10,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <span style={{ fontWeight: 600, fontSize: 12.5 }}>Flight Mode {slot.slot}</span>
                              <span
                                style={{ marginLeft: 8, fontSize: 10.5, color: 'var(--text-muted)' }}
                                className="tabular"
                              >
                                ({slot.range})
                              </span>
                            </div>
                            {isActive && (
                              <span className="status-chip" style={{ color: '#60A5FA', fontWeight: 600 }}>
                                CURRENT
                              </span>
                            )}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <select
                              className="site-select"
                              style={{ flex: 1 }}
                              value={slot.modeCode}
                              onChange={(e) => {
                                const code = Number(e.target.value);
                                setFlightModes((prev) =>
                                  prev.map((m) => (m.slot === slot.slot ? { ...m, modeCode: code } : m)),
                                );
                              }}
                            >
                              {!FLIGHT_MODE_OPTIONS.some((m) => m.code === slot.modeCode) && (
                                <option value={slot.modeCode}>Mode {slot.modeCode}</option>
                              )}
                              {FLIGHT_MODE_OPTIONS.map((opt) => (
                                <option key={opt.code} value={opt.code}>
                                  {opt.name}
                                </option>
                              ))}
                            </select>

                            <label
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: 11,
                                color: 'var(--text-secondary)',
                                cursor: 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                disabled={p('SIMPLE') == null}
                                checked={slot.simple}
                                onChange={(e) =>
                                  setFlightModes((prev) =>
                                    prev.map((m) =>
                                      m.slot === slot.slot ? { ...m, simple: e.target.checked } : m,
                                    ),
                                  )
                                }
                              />
                              Simple
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. COMPASS */}
              {section === 'compass' && (
                <div className="cal-panel-stack">
                  <div className="cal-header-row">
                    <div>
                      <h2 className="cal-title">Compass (Magnetometer) Calibration</h2>
                      <p className="cal-desc">
                        Onboard magnetometer calibration (`MAV_CMD_DO_START_MAG_CAL`) and orientation/declination
                        setup away from ferrous interference.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!ready || active}
                      onClick={() => startCalibrationWorkflow('compass')}
                    >
                      <Compass size={13} /> Start Compass Calibration
                    </button>
                  </div>

                  <div className="cal-grid-2">
                    <div className="strip-card" style={{ padding: 16, gap: 12 }}>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>Sensor Orientation &amp; Declination</div>
                      <div className="param-row wide-label">
                        <span className="param-label">Orientation</span>
                        <select
                          className="site-select"
                          style={{ width: '100%' }}
                          value={compassOrientation}
                          onChange={(e) => setCompassOrientation(e.target.value)}
                        >
                          <option value="">—</option>
                          {Object.entries(orientations).map(([id, label]) => (
                            <option key={id} value={id}>
                              {label}
                            </option>
                          ))}
                          {compassOrientation !== '' && !orientations[compassOrientation] && (
                            <option value={compassOrientation}>Rotation {compassOrientation}</option>
                          )}
                        </select>
                      </div>

                      <div className="param-row wide-label">
                        <span className="param-label">Declination (°)</span>
                        <div className="param-pill">
                          <input
                            className="param-input tabular"
                            value={declinationDeg}
                            onChange={(e) => setDeclinationDeg(e.target.value)}
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={
                          !ready ||
                          active ||
                          declinationDeg === '' ||
                          compassOrientation === '' ||
                          Math.abs(Number(declinationDeg)) > 180
                        }
                        onClick={() =>
                          save({
                            COMPASS_DEC: Math.fround((Number(declinationDeg) * Math.PI) / 180),
                            COMPASS_ORIENT: compassOrientation,
                          })
                        }
                      >
                        <Save size={13} /> Save Compass Settings
                      </button>
                    </div>

                    <div
                      className="strip-card"
                      style={{ padding: 16, alignItems: 'center', justifyContent: 'center', gap: 10 }}
                    >
                      <div
                        style={{
                          width: 84,
                          height: 84,
                          borderRadius: '50%',
                          border: '2px solid var(--border-strong)',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <span style={{ fontSize: 18, fontWeight: 700 }} className="tabular">
                          {heading == null ? '—' : Math.round((heading + 360) % 360)}°
                        </span>
                        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>HEADING</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', textAlign: 'center' }}>
                        Primary magnetic field · {mag ? fmt(Math.hypot(...mag), 0) : '—'}{' '}
                        {snap.imu?.[0]?.units === 'raw_counts' ? 'counts' : 'G'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 4. GYRO */}
              {section === 'gyro' && (
                <div className="cal-panel-stack">
                  <div className="cal-header-row">
                    <div>
                      <h2 className="cal-title">Gyroscope Calibration</h2>
                      <p className="cal-desc">
                        Zero-bias stationary calibration (`MAV_CMD_PREFLIGHT_CALIBRATION(p1=1)`). Keep the aircraft
                        completely still during sampling.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!ready || active}
                      onClick={() => startCalibrationWorkflow('gyroscope')}
                    >
                      <Play size={13} /> Calibrate Gyroscope
                    </button>
                  </div>

                  <div className="cal-grid-3 tabular">
                    <div className="strip-card cal-metric-box">
                      <span className="spec-label">GYRO X (ROLL RATE)</span>
                      <span className="cal-metric-val">{fmt(gyroDisplay[0], 4)} rad/s</span>
                    </div>
                    <div className="strip-card cal-metric-box">
                      <span className="spec-label">GYRO Y (PITCH RATE)</span>
                      <span className="cal-metric-val">{fmt(gyroDisplay[1], 4)} rad/s</span>
                    </div>
                    <div className="strip-card cal-metric-box">
                      <span className="spec-label">GYRO Z (YAW RATE)</span>
                      <span className="cal-metric-val">{fmt(gyroDisplay[2], 4)} rad/s</span>
                    </div>
                  </div>

                  <div
                    className="strip-card"
                    style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                  >
                    <CheckCircle2 size={16} color="#4ADE80" />
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Place airframe on stable surface away from wind gusts before pressing Calibrate Gyroscope.
                    </span>
                  </div>
                </div>
              )}

              {/* 5. POWER SETUP (Battery Capacity + ESC Calibration) */}
              {section === 'power' && (
                <div className="cal-panel-stack">
                  <div className="cal-header-row">
                    <div>
                      <h2 className="cal-title">Power Setup &amp; ESC Calibration</h2>
                      <p className="cal-desc">
                        Configure battery capacity (`BATT_CAPACITY`), voltage failsafe thresholds, and perform ESC
                        throttle-range calibration.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!ready || active || !setup?.indexed}
                      onClick={handleSavePowerSetup}
                    >
                      <Save size={13} /> Save Power Setup
                    </button>
                  </div>

                  <div className="cal-grid-2">
                    <div className="strip-card" style={{ padding: 16, gap: 10 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>Battery Capacity &amp; Failsafe</div>
                      <div className="param-row wide-label">
                        <span className="param-label">Capacity (mAh)</span>
                        <div className="param-pill">
                          <input
                            type="number"
                            className="param-input tabular"
                            value={battCapacityMah}
                            onChange={(e) => setBattCapacityMah(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="param-row wide-label">
                        <span className="param-label">Cell Count</span>
                        <span>
                          {battery?.cellVoltagesV?.length > 1 ? battery.cellVoltagesV.length : 'Not reported'}
                        </span>
                      </div>
                      <div className="param-row wide-label">
                        <span className="param-label">Low Warning (V)</span>
                        <div className="param-pill">
                          <input
                            className="param-input tabular"
                            value={lowVoltWarn}
                            onChange={(e) => setLowVoltWarn(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="param-row wide-label">
                        <span className="param-label">Critical threshold (V)</span>
                        <div className="param-pill">
                          <input
                            className="param-input tabular"
                            value={critVoltFail}
                            onChange={(e) => setCritVoltFail(e.target.value)}
                          />
                        </div>
                      </div>
                      <div
                        style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}
                        className="tabular"
                      >
                        Live Pack: <strong>{fmt(battery?.voltageV, 1)} V</strong> · {battery?.consumedMah ?? '—'}/
                        {battCapacityMah} mAh · {battery?.remainingPct ?? '—'}%
                      </div>
                    </div>

                    <div className="strip-card" style={{ padding: 16, gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontWeight: 600, fontSize: 13.5 }}>ESC Calibration</span>
                        <span className="status-chip">
                          {p('ESC_CALIBRATION') == null ? 'Unavailable' : 'Mode ' + p('ESC_CALIBRATION')}
                        </span>
                      </div>

                      <div style={{ color: '#EF4444', fontWeight: 600, fontSize: 12 }}>
                        WARNING: Remove props prior to calibration!
                      </div>

                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
                          <button
                            className="btn-primary"
                            disabled={!ready || active || !escPropsRemoved || p('ESC_CALIBRATION') !== 0}
                            onClick={handleEscStep}
                          >
                            Schedule next boot
                          </button>
                          <span>
                            <select aria-label="ESC startup procedure" value={escMode} onChange={e=>{setEscMode(Number(e.target.value));setEscPropsRemoved(false)}}>
                          <option value={3}>Automatic PWM calibration</option>
                          <option value={2}>Passthrough on next startup</option>
                          <option value={1}>Passthrough if throttle high</option>
                          </select>Requires a power cycle. No output verification.
                          </span>
                        </div>
                      </div>

                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 11.5,
                          cursor: 'pointer',
                          paddingTop: 4,
                          borderTop: '1px solid var(--border-subtle)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={escPropsRemoved}
                          onChange={(e) => setEscPropsRemoved(e.target.checked)}
                        />
                        I confirm all propellers are removed
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* 6. MOTORS SETUP */}
              {section === 'motors' && (
                <div className="cal-panel-stack">
                  <div className="cal-header-row">
                    <div>
                      <h2 className="cal-title">Motors Setup &amp; Spin Test</h2>
                      <p className="cal-desc">
                        Verify motor order, spin direction, and ESC response (`MAV_CMD_DO_MOTOR_TEST`). Never test
                        motors with propellers attached.
                      </p>
                    </div>
                    <span>
                      Frame class {p('FRAME_CLASS') ?? '—'} · Type {p('FRAME_TYPE') ?? '—'}
                    </span>
                  </div>

                  <div className="cal-grid-2">
                    <div
                      className="strip-card"
                      style={{ padding: 18, alignItems: 'center', justifyContent: 'center', gap: 12 }}
                    >
                      <svg width="320" height="264" viewBox="0 0 320 264">
                        {/* Quad-X Arms */}
                        <line
                          x1="80"
                          y1="58"
                          x2="240"
                          y2="206"
                          stroke="var(--border-strong)"
                          strokeWidth="6"
                          strokeLinecap="round"
                        />
                        <line
                          x1="240"
                          y1="58"
                          x2="80"
                          y2="206"
                          stroke="var(--border-strong)"
                          strokeWidth="6"
                          strokeLinecap="round"
                        />

                        {/* Center Frame Body + Forward Nose Marker */}
                        <rect
                          x="134"
                          y="106"
                          width="52"
                          height="52"
                          rx="11"
                          fill="var(--bg-control)"
                          stroke="var(--border-strong)"
                          strokeWidth="2"
                        />
                        <polygon points="160,84 169,100 151,100" fill="var(--accent-blue)" />
                        <text
                          x="160"
                          y="136"
                          textAnchor="middle"
                          fill="var(--text-muted)"
                          fontSize="9.5"
                          fontWeight="600"
                        >
                          FRONT ↑
                        </text>

                        {/* Clockwise Motor Arrangement: M1 (Top-Right) -> M2 (Bottom-Right) -> M3 (Bottom-Left) -> M4 (Top-Left) */}
                        {[
                          { idx: 1, x: 240, y: 58, dir: 'CCW', cw: false, armDeg: 137 },
                          { idx: 2, x: 240, y: 206, dir: 'CW', cw: true, armDeg: 223 },
                          { idx: 3, x: 80, y: 206, dir: 'CCW', cw: false, armDeg: 317 },
                          { idx: 4, x: 80, y: 58, dir: 'CW', cw: true, armDeg: 43 },
                        ].map((m) => {
                          const spinning = activeMotors.includes(m.idx);
                          const arcR = 38;
                          const clearanceDeg = 60;
                          const startDeg = m.cw ? m.armDeg + clearanceDeg : m.armDeg - clearanceDeg;
                          const endDeg = m.cw ? m.armDeg - clearanceDeg : m.armDeg + clearanceDeg;
                          const sRad = (startDeg * Math.PI) / 180;
                          const eRad = (endDeg * Math.PI) / 180;
                          const sx = m.x + arcR * Math.cos(sRad);
                          const sy = m.y + arcR * Math.sin(sRad);
                          const ex = m.x + arcR * Math.cos(eRad);
                          const ey = m.y + arcR * Math.sin(eRad);
                          const tangentDeg = m.cw ? endDeg + 90 : endDeg - 90;
                          const strokeColor = spinning ? '#4ADE80' : m.cw ? '#60A5FA' : '#F59E0B';

                          return (
                            <g key={m.idx} onClick={() => triggerMotorTest([m.idx])} style={{ cursor: 'pointer' }}>
                              {/* Outer curved rotation arrow */}
                              <path
                                d={`M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${arcR} ${arcR} 0 1 ${m.cw ? 1 : 0} ${ex.toFixed(2)} ${ey.toFixed(2)}`}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                opacity={spinning ? 1 : 0.85}
                              />
                              <g transform={`translate(${ex.toFixed(2)}, ${ey.toFixed(2)}) rotate(${tangentDeg})`}>
                                <polygon points="5,0 -4,-4.2 -4,4.2" fill={strokeColor} />
                              </g>

                              {/* Motor node */}
                              <circle
                                cx={m.x}
                                cy={m.y}
                                r="29"
                                fill={spinning ? 'rgba(74, 222, 128, 0.24)' : 'var(--bg-control)'}
                                stroke={spinning ? '#4ADE80' : 'var(--border-strong)'}
                                strokeWidth="2.2"
                              />
                              <text
                                x={m.x}
                                y={m.y - 3}
                                textAnchor="middle"
                                fill="var(--text-primary)"
                                fontSize="13.5"
                                fontWeight="700"
                              >
                                Test {m.idx}
                              </text>
                              <text
                                x={m.x}
                                y={m.y + 13}
                                textAnchor="middle"
                                fill={spinning ? '#4ADE80' : 'var(--text-muted)'}
                                fontSize="10"
                                fontWeight="600"
                              >
                                {m.dir}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {quad
                          ? 'Quad X · Test positions in clockwise order · 1 second pulse'
                          : 'Quad X example only · tests unavailable'}
                      </div>
                    </div>

                    <div className="strip-card" style={{ padding: 16, gap: 12 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: 'rgba(245, 158, 11, 0.12)',
                          border: '1px solid rgba(245, 158, 11, 0.35)',
                        }}
                      >
                        <ShieldAlert size={16} color="#F59E0B" />
                        <span style={{ fontSize: 11 }}>
                          Safety interlock active: confirm propellers are removed to enable motor spin tests.
                        </span>
                      </div>

                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 12,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={motorPropsRemoved}
                          onChange={(e) => setMotorPropsRemoved(e.target.checked)}
                        />
                        Propellers are removed and aircraft is secured
                      </label>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Test Throttle:</span>
                        <input
                          type="range"
                          min={5}
                          max={10}
                          value={motorThrottlePct}
                          onChange={(e) => setMotorThrottlePct(Number(e.target.value))}
                          style={{ flex: 1 }}
                        />
                        <span className="status-chip tabular" style={{ fontWeight: 600 }}>
                          {motorThrottlePct}%
                        </span>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                        {[1, 2, 3, 4].map((idx) => (
                          <button
                            key={idx}
                            type="button"
                            className="btn-ghost"
                            disabled={!ready || active || !quad || !motorPropsRemoved || !!activeMotors.length}
                            onClick={() => triggerMotorTest([idx])}
                            style={{ opacity: motorPropsRemoved ? 1 : 0.45 }}
                          >
                            <Fan size={13} /> Test position {idx}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 7. RADIO (REMOTE CONTROL) */}
              {section === 'radio' && (
                <div className="cal-panel-stack">
                  <div className="cal-header-row">
                    <div>
                      <h2 className="cal-title">Radio (Remote Control) Calibration</h2>
                      <p className="cal-desc">
                        Inspect live RC stick/channel PWM values (`RC_CHANNELS`) and capture minimum and maximum
                        stick positions. Existing trims are preserved.
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {session?.type === 'radio' && session.state === 'Completed' && (
                        <button
                          className="btn-ghost"
                          onClick={() =>
                            write(async () =>
                              apply(
                                await request('calibration/radio/preview', {
                                  sessionId: session.sessionId,
                                  channels: Object.entries(session.radioEndpoints)
                                    .filter(([, v]) => v.max - v.min > 400)
                                    .map(([ch]) => ({ channel: Number(ch) })),
                                }),
                              ),
                            )
                          }
                        >
                          Review captured ranges
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={!ready || active}
                        onClick={() => startCalibrationWorkflow('radio')}
                      >
                        <Radio size={13} /> Calibrate Radio
                      </button>
                    </div>
                  </div>

                  {/* Primary Flight Stick Channels (CH1 - CH4) */}
                  <div className="cal-grid-2">
                    <div
                      className="strip-card"
                      style={{ padding: 16, gap: 14, borderColor: 'rgba(59, 130, 246, 0.35)' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 700, fontSize: 13 }}>Primary Controls (CH1 – CH4)</span>
                        <span className="status-chip" style={{ color: '#60A5FA', fontWeight: 600 }}>
                          {rc?.chancount ? rc.chancount + ' channels' : 'No RC signal'}
                        </span>
                      </div>

                      {rcChannels.slice(0, 4).map((ch) => {
                        const pct = Math.min(100, Math.max(0, ((ch.pwm - 900) / 1200) * 100));
                        return (
                          <div key={ch.ch} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                CH{ch.ch} · {ch.name}
                              </span>
                              <span className="tabular" style={{ color: 'var(--text-secondary)' }}>
                                {ch.min} /{' '}
                                <strong style={{ color: 'var(--text-primary)' }}>{ch.pwm ?? '—'}</strong> /{' '}
                                {ch.max} µs
                              </span>
                            </div>
                            <div className="cal-rc-track" style={{ height: 11 }}>
                              <div className="cal-rc-fill" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div
                      className="strip-card"
                      style={{ padding: 16, alignItems: 'center', justifyContent: 'center', gap: 16 }}
                    >
                      <div style={{ display: 'flex', gap: 22 }}>
                        {/* Left Gimbal: Throttle (CH3) & Yaw (CH4) */}
                        <div style={{ textAlign: 'center' }}>
                          <div className="cal-gimbal-box" style={{ visibility: mapped ? 'visible' : 'hidden' }}>
                            <div
                              className="cal-gimbal-dot"
                              style={{
                                left: `${Math.min(90, Math.max(10, ((stick('YAW') - 1000) / 1000) * 100))}%`,
                                top: `${Math.min(90, Math.max(10, (1 - (stick('THROTTLE') - 1000) / 1000) * 100))}%`,
                              }}
                            />
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                            Left Stick (Throttle / Yaw)
                          </div>
                        </div>

                        {/* Right Gimbal: Pitch (CH2) & Roll (CH1) */}
                        <div style={{ textAlign: 'center' }}>
                          <div className="cal-gimbal-box" style={{ visibility: mapped ? 'visible' : 'hidden' }}>
                            <div
                              className="cal-gimbal-dot"
                              style={{
                                left: `${Math.min(90, Math.max(10, ((stick('ROLL') - 1000) / 1000) * 100))}%`,
                                top: `${Math.min(90, Math.max(10, (1 - (stick('PITCH') - 1000) / 1000) * 100))}%`,
                              }}
                            />
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                            Right Stick (Pitch / Roll)
                          </div>
                        </div>
                      </div>

                      <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
                        Mode 2 Stick Map · Roll, Pitch, Throttle, Yaw
                      </div>
                    </div>
                  </div>

                  {/* Auxiliary Channels (CH5 - CH16) separated by gap & subdued */}
                  <div
                    className="strip-card"
                    style={{
                      marginTop: 14,
                      padding: '12px 14px',
                      gap: 10,
                      opacity: 0.72,
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: 'var(--text-muted)',
                        letterSpacing: '0.03em',
                      }}
                    >
                      AUXILIARY CHANNELS (CH5 – CH16)
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        gap: '8px 16px',
                      }}
                    >
                      {rcChannels.slice(4, 16).map((ch) => {
                        const pct = Math.min(100, Math.max(0, ((ch.pwm - 900) / 1200) * 100));
                        return (
                          <div key={ch.ch} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                fontSize: 10,
                                color: 'var(--text-muted)',
                              }}
                            >
                              <span>
                                CH{ch.ch} · {ch.name}
                              </span>
                              <span className="tabular">{ch.pwm ?? '—'} µs</span>
                            </div>
                            <div className="cal-rc-track" style={{ height: 4 }}>
                              <div
                                className="cal-rc-fill"
                                style={{
                                  width: `${pct}%`,
                                  background: 'var(--text-muted)',
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}
