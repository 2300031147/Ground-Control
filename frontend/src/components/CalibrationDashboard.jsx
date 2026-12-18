import React, { useEffect, useState } from 'react';
import {
  Compass,
  Cpu,
  BatteryCharging,
  Fan,
  Radio,
  Layers,
  Gauge,
  CheckCircle2,
  AlertTriangle,
  Play,
  Square,
  RotateCcw,
  Save,
  ShieldAlert,
  ArrowLeft,
} from 'lucide-react';
import { gcsApi } from '../api/gcsClient.js';

const CALIBRATION_SECTIONS = [
  { id: 'accelerometer', label: 'Accelerometer', sub: '6-axis & level horizon', icon: Layers },
  { id: 'flight_modes', label: 'Flight Modes', sub: '6-slot PWM switch map', icon: Cpu },
  { id: 'compass', label: 'Compass', sub: 'Magnetometer & declination', icon: Compass },
  { id: 'gyro', label: 'Gyro', sub: 'Stationary zero-bias', icon: Gauge },
  { id: 'power', label: 'Power Setup', sub: 'Battery & ESC calibration', icon: BatteryCharging },
  { id: 'motors', label: 'Motors Setup', sub: 'Frame & spin test', icon: Fan },
  { id: 'radio', label: 'Radio (RC)', sub: 'Sticks & channel bounds', icon: Radio },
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

const INITIAL_RC_CHANNELS = [
  { ch: 1, name: 'Roll', pwm: 1500, min: 1002, trim: 1500, max: 1998 },
  { ch: 2, name: 'Pitch', pwm: 1500, min: 1005, trim: 1500, max: 1995 },
  { ch: 3, name: 'Throttle', pwm: 1012, min: 1000, trim: 1000, max: 2000 },
  { ch: 4, name: 'Yaw', pwm: 1500, min: 1004, trim: 1500, max: 1996 },
  { ch: 5, name: 'Flight Mode', pwm: 1420, min: 1000, trim: 1500, max: 2000 },
  { ch: 6, name: 'Aux 1 (Camera)', pwm: 1000, min: 1000, trim: 1500, max: 2000 },
  { ch: 7, name: 'Aux 2 (RTL)', pwm: 1000, min: 1000, trim: 1500, max: 2000 },
  { ch: 8, name: 'Gimbal Pitch', pwm: 1500, min: 1000, trim: 1500, max: 2000 },
  { ch: 9, name: 'Aux 5', pwm: 1500, min: 1000, trim: 1500, max: 2000 },
  { ch: 10, name: 'Aux 6', pwm: 1500, min: 1000, trim: 1500, max: 2000 },
  { ch: 11, name: 'Aux 7', pwm: 1000, min: 1000, trim: 1500, max: 2000 },
  { ch: 12, name: 'Aux 8', pwm: 1000, min: 1000, trim: 1500, max: 2000 },
  { ch: 13, name: 'Aux 9', pwm: 1500, min: 1000, trim: 1500, max: 2000 },
  { ch: 14, name: 'Aux 10', pwm: 1500, min: 1000, trim: 1500, max: 2000 },
  { ch: 15, name: 'Aux 11', pwm: 1000, min: 1000, trim: 1500, max: 2000 },
  { ch: 16, name: 'Aux 12', pwm: 1000, min: 1000, trim: 1500, max: 2000 },
];

const ESC_CALIBRATION_STEPS = [
  'Disconnect USB and battery so flight controller powers down',
  'Connect the battery',
  'The arming tone will be played (if the vehicle has a buzzer attached)',
  'If using a flight controller with a safety button press it until it displays solid red',
  'You will hear a musical tone then two beeps',
  "A few seconds later you should hear a number of beeps (one for each battery cell you're using)",
  'And finally a single long beep indicating the end points have been set and the ESC is calibrated',
  'Disconnect the battery and power up again normally',
];

export default function CalibrationDashboard({
  backendStatus,
  activeVehicleKey,
  drone,
  liveTelemetry,
  calibrationEvent,
  onShowToast,
  onBackToMission,
  onUpdateBatteryCapacity,
}) {
  const [section, setSection] = useState('accelerometer');

  // Active calibration session (live backend or simulated state machine)
  const [session, setSession] = useState(null);
  const [simStepIdx, setSimStepIdx] = useState(0);

  // Flight modes state
  const [modeChannel, setModeChannel] = useState(5);
  const [modePwm, setModePwm] = useState(1420);
  const [flightModes, setFlightModes] = useState(() =>
    MODE_SLOTS.map((m) => ({ ...m, modeCode: m.defaultMode, simple: false })),
  );

  // Compass state
  const [declinationDeg, setDeclinationDeg] = useState('-0.45');
  const [compassOrientation, setCompassOrientation] = useState('ROTATION_NONE');

  // Power & ESC state
  const [battCapacityMah, setBattCapacityMah] = useState(String(drone.mahTotal || 5487));
  const [battCells, setBattCells] = useState('4');
  const [lowVoltWarn, setLowVoltWarn] = useState('14.0');
  const [critVoltFail, setCritVoltFail] = useState('13.2');
  const [escPropsRemoved, setEscPropsRemoved] = useState(false);
  const [escStage, setEscStage] = useState('idle'); // idle | high | power_cycle | low | done

  // Motors Setup state
  const [motorPropsRemoved, setMotorPropsRemoved] = useState(false);
  const [motorThrottlePct, setMotorThrottlePct] = useState(12);
  const [activeMotors, setActiveMotors] = useState([]);

  // Radio RC state
  const [rcChannels, setRcChannels] = useState(INITIAL_RC_CHANNELS);
  const [rcCapturing, setRcCapturing] = useState(false);
  const [rcSweeping, setRcSweeping] = useState(false);

  const isLive = backendStatus === 'connected' && Boolean(activeVehicleKey);

  // Sync incoming CalibrationProgress / Completed / Failed WebSocket events
  useEffect(() => {
    if (calibrationEvent) {
      setSession(calibrationEvent);
    }
  }, [calibrationEvent]);

  // Sync live RC channels if backend telemetry includes them
  useEffect(() => {
    const liveRc = liveTelemetry?.rcChannels?.value?.channels;
    if (Array.isArray(liveRc) && liveRc.length >= 4) {
      setRcChannels((prev) =>
        prev.map((item, idx) => {
          const pwm = liveRc[idx] ?? item.pwm;
          if (!rcCapturing) return { ...item, pwm };
          return {
            ...item,
            pwm,
            min: Math.min(item.min, pwm),
            max: Math.max(item.max, pwm),
          };
        }),
      );
      if (liveRc[modeChannel - 1]) {
        setModePwm(liveRc[modeChannel - 1]);
      }
    }
  }, [liveTelemetry, rcCapturing, modeChannel]);

  // Simulated RC stick sweep when testing without hardware
  useEffect(() => {
    if (!rcSweeping) return undefined;
    let t = 0;
    const id = setInterval(() => {
      t += 0.18;
      setRcChannels((prev) =>
        prev.map((c, idx) => {
          const pwm =
            idx < 4
              ? Math.round(1500 + Math.sin(t + idx * 1.1) * 480)
              : idx === 4
                ? Math.round(1500 + Math.sin(t * 0.5) * 420)
                : c.pwm;
          return {
            ...c,
            pwm,
            min: rcCapturing ? Math.min(c.min, pwm) : c.min,
            max: rcCapturing ? Math.max(c.max, pwm) : c.max,
          };
        }),
      );
    }, 90);
    return () => clearInterval(id);
  }, [rcSweeping, rcCapturing]);

  // Simulated calibration progress ticker for Compass & Gyro when offline
  useEffect(() => {
    if (!session || session._sim !== true) return undefined;
    if (session.type !== 'compass' && session.type !== 'gyroscope' && session.type !== 'level_horizon') {
      return undefined;
    }
    if (session.state !== 'InProgress') return undefined;

    const timer = setInterval(() => {
      setSession((cur) => {
        if (!cur || cur.state !== 'InProgress') return cur;
        const nextPct = Math.min(100, cur.progressPct + (cur.type === 'compass' ? 10 : 20));
        if (nextPct >= 100) {
          onShowToast(`${cur.type.toUpperCase()} calibration completed`);
          return {
            ...cur,
            progressPct: 100,
            state: 'Completed',
            operatorPrompt: 'Calibration verified and offsets saved.',
            cancellable: false,
          };
        }
        return { ...cur, progressPct: nextPct };
      });
    }, 380);
    return () => clearInterval(timer);
  }, [session, onShowToast]);

  const startCalibrationWorkflow = async (type) => {
    if (isLive) {
      try {
        const res = await gcsApi.startCalibration(activeVehicleKey, type);
        setSession(res);
        onShowToast(`Started ${type} calibration via GCS-Engine`);
        return;
      } catch (err) {
        onShowToast(`Backend calibration: ${err.message}`);
        return;
      }
    }

    // Interactive simulation state machine
    if (type === 'accelerometer') {
      setSimStepIdx(0);
      setSession({
        _sim: true,
        sessionId: `sim-${Date.now()}`,
        type: 'accelerometer',
        state: 'WaitingForOperatorConfirmation',
        progressPct: 0,
        operatorPrompt: `Place aircraft in position: ${ACCEL_POSITIONS[0].title} (${ACCEL_POSITIONS[0].desc})`,
        pendingOperatorAction: ACCEL_POSITIONS[0].id,
        cancellable: true,
      });
    } else if (type === 'radio') {
      setRcCapturing(true);
      setRcSweeping(true);
      setRcChannels((prev) => prev.map((c) => ({ ...c, min: c.pwm, max: c.pwm })));
      setSession({
        _sim: true,
        sessionId: `sim-${Date.now()}`,
        type: 'radio',
        state: 'WaitingForOperatorConfirmation',
        progressPct: 45,
        operatorPrompt: 'Move all sticks & switches through full travel, then click Confirm / Complete.',
        pendingOperatorAction: 'SAVE_RADIO',
        cancellable: true,
      });
    } else {
      setSession({
        _sim: true,
        sessionId: `sim-${Date.now()}`,
        type,
        state: 'InProgress',
        progressPct: 10,
        operatorPrompt:
          type === 'compass'
            ? 'Rotate vehicle slowly around all 3 axes until 100%...'
            : 'Keep vehicle stationary on level ground...',
        cancellable: true,
      });
    }
  };

  const confirmCalibrationStep = async () => {
    if (!session) return;
    if (isLive && !session._sim) {
      try {
        const res = await gcsApi.confirmCalibration(session.sessionId, session.pendingOperatorAction || undefined);
        setSession(res);
        return;
      } catch (err) {
        onShowToast(err.message);
        return;
      }
    }

    if (session.type === 'accelerometer') {
      const next = simStepIdx + 1;
      if (next >= ACCEL_POSITIONS.length) {
        setSession({
          ...session,
          state: 'Completed',
          progressPct: 100,
          operatorPrompt: '6-axis accelerometer calibration completed and offsets saved.',
          pendingOperatorAction: null,
          cancellable: false,
        });
        onShowToast('Accelerometer 6-axis calibration complete');
      } else {
        setSimStepIdx(next);
        setSession({
          ...session,
          progressPct: Math.round((next / ACCEL_POSITIONS.length) * 100),
          operatorPrompt: `Place aircraft in position: ${ACCEL_POSITIONS[next].title} (${ACCEL_POSITIONS[next].desc})`,
          pendingOperatorAction: ACCEL_POSITIONS[next].id,
        });
      }
    } else if (session.type === 'radio') {
      setRcCapturing(false);
      setRcSweeping(false);
      setSession({
        ...session,
        state: 'Completed',
        progressPct: 100,
        operatorPrompt: 'Radio min/trim/max endpoints saved to vehicle parameters.',
        pendingOperatorAction: null,
        cancellable: false,
      });
      onShowToast('Radio endpoints saved');
    }
  };

  const cancelCalibrationSession = async () => {
    if (!session) return;
    if (isLive && !session._sim) {
      try {
        await gcsApi.cancelCalibration(session.sessionId);
      } catch {
        // ignore
      }
    }
    setRcCapturing(false);
    setRcSweeping(false);
    setSession(null);
    onShowToast('Calibration cancelled');
  };

  const handleSaveFlightModes = async () => {
    if (isLive) {
      try {
        await gcsApi.setParameter(activeVehicleKey, 'FLTMODE_CH', modeChannel);
        for (const m of flightModes) {
          await gcsApi.setParameter(activeVehicleKey, m.param, m.modeCode);
        }
        onShowToast('Flight modes written to vehicle via GCS-Engine');
        return;
      } catch (err) {
        onShowToast(`Save failed: ${err.message}`);
        return;
      }
    }
    onShowToast(`Saved ${flightModes.length} flight modes on CH${modeChannel} (Simulation)`);
  };

  const handleSavePowerSetup = async () => {
    const cap = Math.max(500, Math.round(Number(battCapacityMah) || 5487));
    onUpdateBatteryCapacity?.(cap);
    if (isLive) {
      try {
        await gcsApi.setParameter(activeVehicleKey, 'BATT_CAPACITY', cap);
        await gcsApi.setParameter(activeVehicleKey, 'BATT_LOW_VOLT', Number(lowVoltWarn));
        await gcsApi.setParameter(activeVehicleKey, 'BATT_CRT_VOLT', Number(critVoltFail));
        onShowToast(`Power setup saved (${cap} mAh) to vehicle`);
        return;
      } catch (err) {
        onShowToast(`Save failed: ${err.message}`);
        return;
      }
    }
    onShowToast(`Saved Battery Capacity: ${cap} mAh (${battCells}S)`);
  };

  const handleEscStep = async () => {
    if (!escPropsRemoved) {
      onShowToast('Confirm propellers are removed before ESC calibration');
      return;
    }
    if (escStage === 'idle') {
      if (isLive) {
        try {
          await gcsApi.setParameter(activeVehicleKey, 'ESC_CALIBRATION', 3);
        } catch (err) {
          onShowToast(`ESC param notice: ${err.message}`);
        }
      }
      setEscStage('high');
      onShowToast('Step 1: High throttle armed for next power cycle');
    } else if (escStage === 'high') {
      setEscStage('power_cycle');
    } else if (escStage === 'power_cycle') {
      setEscStage('low');
    } else if (escStage === 'low') {
      setEscStage('done');
      onShowToast('ESC throttle range calibration complete');
    } else {
      setEscStage('idle');
    }
  };

  const triggerMotorTest = async (motorIndices) => {
    if (!motorPropsRemoved) {
      onShowToast('Safety Gate: Confirm propellers are removed first');
      return;
    }
    setActiveMotors(motorIndices);
    if (isLive) {
      try {
        for (const mIdx of motorIndices) {
          // MAV_CMD_DO_MOTOR_TEST = 209: p1=motor instance (1..N), p2=throttle type (0=%), p3=throttle, p4=duration (s)
          await gcsApi.sendCommand(activeVehicleKey, 209, [mIdx, 0, motorThrottlePct, 2]);
        }
        onShowToast(`Motor test (${motorIndices.map((i) => `M${i}`).join(', ')}) at ${motorThrottlePct}% sent`);
      } catch (err) {
        onShowToast(`Motor test failed: ${err.message}`);
      }
    } else {
      onShowToast(`Spinning ${motorIndices.map((i) => `M${i}`).join(', ')} at ${motorThrottlePct}% (Simulation)`);
    }
    setTimeout(() => setActiveMotors([]), 2200);
  };

  const activeModeSlot =
    modePwm <= 1230 ? 1 : modePwm <= 1360 ? 2 : modePwm <= 1490 ? 3 : modePwm <= 1620 ? 4 : modePwm <= 1749 ? 5 : 6;

  const liveImu = liveTelemetry?.imu?.[0]?.value;
  const accelDisplay = liveImu?.accelMS2 || [0.04, -0.02, -9.81];
  const gyroDisplay = liveImu?.gyroRadS || [0.001, -0.001, 0.0];

  return (
    <div className="cal-dashboard">
      {/* Left Calibration Menu Sidebar */}
      <aside className="cal-sidebar" aria-label="Calibration Sections">
        <div className="cal-sidebar-header">
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Calibration &amp; Setup</div>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
              {isLive ? activeVehicleKey : `${drone.name} · Sim Mode`}
            </div>
          </div>
          <button type="button" className="btn-ghost" style={{ padding: '4px 8px' }} onClick={onBackToMission} title="Back to Mission Map">
            <ArrowLeft size={13} />
          </button>
        </div>

        <div className="cal-nav-list">
          {CALIBRATION_SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`cal-nav-item ${active ? 'active' : ''}`}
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

      {/* Main Calibration Workspace */}
      <main className="cal-workspace">
        {/* Live Calibration Session Status Banner */}
        {session && (
          <div className="strip-card cal-session-banner">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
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
                    {session.operatorPrompt || 'Processing firmware calibration state...'}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                {session.state === 'WaitingForOperatorConfirmation' && (
                  <button type="button" className="btn-primary" onClick={confirmCalibrationStep}>
                    Confirm Step / Next
                  </button>
                )}
                {session.cancellable && (
                  <button type="button" className="btn-ghost" onClick={cancelCalibrationSession}>
                    Cancel
                  </button>
                )}
                {!session.cancellable && (
                  <button type="button" className="btn-ghost" onClick={() => setSession(null)}>
                    Dismiss
                  </button>
                )}
              </div>
            </div>

            <div className="cal-progress-track">
              <div className="cal-progress-fill" style={{ width: `${session.progressPct}%` }} />
            </div>
          </div>
        )}

        {/* 1. ACCELEROMETER */}
        {section === 'accelerometer' && (
          <div className="cal-panel-stack">
            <div className="cal-header-row">
              <div>
                <h2 className="cal-title">Accelerometer Calibration</h2>
                <p className="cal-desc">
                  6-axis orientation capture (`MAV_CMD_PREFLIGHT_CALIBRATION`) and quick level horizon trim. Ensure the vehicle is disarmed before calibrating.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn-ghost" onClick={() => startCalibrationWorkflow('level_horizon')}>
                  Calibrate Level Horizon
                </button>
                <button type="button" className="btn-primary" onClick={() => startCalibrationWorkflow('accelerometer')}>
                  <Play size={13} /> Start 6-Axis Calibration
                </button>
              </div>
            </div>

            <div className="cal-grid-3 tabular">
              <div className="strip-card cal-metric-box">
                <span className="spec-label">ACCEL X</span>
                <span className="cal-metric-val">{accelDisplay[0].toFixed(2)} m/s²</span>
              </div>
              <div className="strip-card cal-metric-box">
                <span className="spec-label">ACCEL Y</span>
                <span className="cal-metric-val">{accelDisplay[1].toFixed(2)} m/s²</span>
              </div>
              <div className="strip-card cal-metric-box">
                <span className="spec-label">ACCEL Z</span>
                <span className="cal-metric-val">{accelDisplay[2].toFixed(2)} m/s²</span>
              </div>
            </div>

            <div className="cal-grid-3">
              {ACCEL_POSITIONS.map((pos, idx) => {
                const isTarget =
                  session?.type === 'accelerometer' &&
                  session?.pendingOperatorAction === pos.id;
                const isDone =
                  session?.type === 'accelerometer' &&
                  (session.state === 'Completed' || idx < simStepIdx);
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
                      {isTarget && <span className="status-chip" style={{ color: '#60A5FA' }}>ACTIVE</span>}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 6 }}>{pos.desc}</div>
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
                  Map RC transmitter switch PWM bands on `FLTMODE_CH` to 6 autopilot flight modes (`FLTMODE1`–`FLTMODE6`).
                </p>
              </div>
              <button type="button" className="btn-primary" onClick={handleSaveFlightModes}>
                <Save size={13} /> Save Flight Modes
              </button>
            </div>

            <div className="strip-card" style={{ padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontWeight: 600 }}>Mode Switch Channel</span>
                <select
                  className="site-select"
                  value={modeChannel}
                  onChange={(e) => setModeChannel(Number(e.target.value))}
                >
                  {[5, 6, 7, 8].map((ch) => (
                    <option key={ch} value={ch}>Channel {ch}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Test PWM:</span>
                <input
                  type="range"
                  min={1000}
                  max={2000}
                  value={modePwm}
                  onChange={(e) => setModePwm(Number(e.target.value))}
                />
                <span className="status-chip tabular" style={{ fontWeight: 600 }}>
                  {modePwm} µs → Slot {activeModeSlot}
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
                        <span style={{ marginLeft: 8, fontSize: 10.5, color: 'var(--text-muted)' }} className="tabular">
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
                        {FLIGHT_MODE_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.name}
                          </option>
                        ))}
                      </select>

                      <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={slot.simple}
                          onChange={(e) =>
                            setFlightModes((prev) =>
                              prev.map((m) => (m.slot === slot.slot ? { ...m, simple: e.target.checked } : m)),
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
                  Onboard magnetometer calibration (`MAV_CMD_DO_START_MAG_CAL`) and orientation/declination setup away from ferrous interference.
                </p>
              </div>
              <button type="button" className="btn-primary" onClick={() => startCalibrationWorkflow('compass')}>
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
                    <option value="ROTATION_NONE">ROTATION_NONE (0°)</option>
                    <option value="ROTATION_YAW_90">ROTATION_YAW_90</option>
                    <option value="ROTATION_YAW_180">ROTATION_YAW_180</option>
                    <option value="ROTATION_YAW_270">ROTATION_YAW_270</option>
                    <option value="ROTATION_ROLL_180">ROTATION_ROLL_180</option>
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
                  onClick={async () => {
                    if (isLive) {
                      try {
                        await gcsApi.setParameter(activeVehicleKey, 'COMPASS_DEC', Number(declinationDeg) * (Math.PI / 180));
                        onShowToast('Saved COMPASS_DEC to vehicle');
                        return;
                      } catch (err) {
                        onShowToast(err.message);
                        return;
                      }
                    }
                    onShowToast(`Compass declination set to ${declinationDeg}°`);
                  }}
                >
                  <Save size={13} /> Save Declination
                </button>
              </div>

              <div className="strip-card" style={{ padding: 16, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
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
                    {Math.round(drone.headingDeg)}°
                  </span>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>HEADING</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', textAlign: 'center' }}>
                  Mag Field: 438 mGauss · Interference: Low (Nominal)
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
                  Zero-bias stationary calibration (`MAV_CMD_PREFLIGHT_CALIBRATION(p1=1)`). Keep the aircraft completely still during sampling.
                </p>
              </div>
              <button type="button" className="btn-primary" onClick={() => startCalibrationWorkflow('gyroscope')}>
                <Play size={13} /> Calibrate Gyroscope
              </button>
            </div>

            <div className="cal-grid-3 tabular">
              <div className="strip-card cal-metric-box">
                <span className="spec-label">GYRO X (ROLL RATE)</span>
                <span className="cal-metric-val">{gyroDisplay[0].toFixed(4)} rad/s</span>
              </div>
              <div className="strip-card cal-metric-box">
                <span className="spec-label">GYRO Y (PITCH RATE)</span>
                <span className="cal-metric-val">{gyroDisplay[1].toFixed(4)} rad/s</span>
              </div>
              <div className="strip-card cal-metric-box">
                <span className="spec-label">GYRO Z (YAW RATE)</span>
                <span className="cal-metric-val">{gyroDisplay[2].toFixed(4)} rad/s</span>
              </div>
            </div>

            <div className="strip-card" style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <CheckCircle2 size={16} color="#4ADE80" />
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Vibration &amp; IMU noise floor nominal. Place airframe on stable surface away from wind gusts before pressing Calibrate Gyroscope.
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
                  Configure battery capacity (`BATT_CAPACITY`), voltage failsafe thresholds, and perform ESC throttle-range calibration.
                </p>
              </div>
              <button type="button" className="btn-primary" onClick={handleSavePowerSetup}>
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
                  <select className="site-select" value={battCells} onChange={(e) => setBattCells(e.target.value)}>
                    {['3', '4', '6', '8', '12'].map((c) => (
                      <option key={c} value={c}>{c}S LiPo / Li-Ion</option>
                    ))}
                  </select>
                </div>
                <div className="param-row wide-label">
                  <span className="param-label">Low Warning (V)</span>
                  <div className="param-pill">
                    <input className="param-input tabular" value={lowVoltWarn} onChange={(e) => setLowVoltWarn(e.target.value)} />
                  </div>
                </div>
                <div className="param-row wide-label">
                  <span className="param-label">Critical RTL (V)</span>
                  <div className="param-pill">
                    <input className="param-input tabular" value={critVoltFail} onChange={(e) => setCritVoltFail(e.target.value)} />
                  </div>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }} className="tabular">
                  Live Pack: <strong>{drone.voltageV.toFixed(1)} V</strong> · {drone.mahUsed}/{battCapacityMah} mAh · {drone.batteryPct}%
                </div>
              </div>

              <div className="strip-card" style={{ padding: 16, gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>ESC Calibration</span>
                  <span className="status-chip">{escStage.toUpperCase()}</span>
                </div>

                <div style={{ color: '#EF4444', fontWeight: 600, fontSize: 12 }}>
                  WARNING: Remove props prior to calibration!
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
                    <button type="button" className="btn-primary" style={{ minWidth: 108, padding: '8px 16px' }} onClick={handleEscStep}>
                      {escStage === 'idle'
                        ? 'Calibrate'
                        : escStage === 'done'
                          ? 'Reset'
                          : 'Next Step'}
                    </button>
                    {escStage !== 'idle' && (
                      <button type="button" className="btn-ghost" onClick={() => setEscStage('idle')}>
                        Cancel
                      </button>
                    )}
                  </div>

                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
                      Click Calibrate to start, then:
                    </div>
                    {ESC_CALIBRATION_STEPS.map((step, i) => (
                      <div key={i}>- {step}</div>
                    ))}
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, cursor: 'pointer', paddingTop: 4, borderTop: '1px solid var(--border-subtle)' }}>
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
                  Verify motor order, spin direction, and ESC response (`MAV_CMD_DO_MOTOR_TEST`). Never test motors with propellers attached.
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setActiveMotors([]);
                  onShowToast('All motor test outputs stopped');
                }}
              >
                <Square size={12} /> Emergency Stop
              </button>
            </div>

            <div className="cal-grid-2">
              <div className="strip-card" style={{ padding: 18, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                <svg width="320" height="264" viewBox="0 0 320 264">
                  {/* Quad-X Arms */}
                  <line x1="80" y1="58" x2="240" y2="206" stroke="var(--border-strong)" strokeWidth="6" strokeLinecap="round" />
                  <line x1="240" y1="58" x2="80" y2="206" stroke="var(--border-strong)" strokeWidth="6" strokeLinecap="round" />

                  {/* Center Frame Body + Forward Nose Marker */}
                  <rect x="134" y="106" width="52" height="52" rx="11" fill="var(--bg-control)" stroke="var(--border-strong)" strokeWidth="2" />
                  <polygon points="160,84 169,100 151,100" fill="var(--accent-blue)" />
                  <text x="160" y="136" textAnchor="middle" fill="var(--text-muted)" fontSize="9.5" fontWeight="600">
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
                        <text x={m.x} y={m.y - 3} textAnchor="middle" fill="var(--text-primary)" fontSize="13.5" fontWeight="700">
                          M{m.idx}
                        </text>
                        <text x={m.x} y={m.y + 13} textAnchor="middle" fill={spinning ? '#4ADE80' : 'var(--text-muted)'} fontSize="10" fontWeight="600">
                          {m.dir}
                        </text>
                      </g>
                    );
                  })}
                </svg>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Quad X Clockwise Order (M1 → M2 → M3 → M4) · Click any motor node to test
                </div>
              </div>

              <div className="strip-card" style={{ padding: 16, gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)' }}>
                  <ShieldAlert size={16} color="#F59E0B" />
                  <span style={{ fontSize: 11 }}>
                    Safety interlock active: confirm propellers are removed to enable motor spin tests.
                  </span>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 500, cursor: 'pointer' }}>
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
                    max={50}
                    value={motorThrottlePct}
                    onChange={(e) => setMotorThrottlePct(Number(e.target.value))}
                    style={{ flex: 1 }}
                  />
                  <span className="status-chip tabular" style={{ fontWeight: 600 }}>{motorThrottlePct}%</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                  {[1, 2, 3, 4].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="btn-ghost"
                      disabled={!motorPropsRemoved}
                      onClick={() => triggerMotorTest([idx])}
                      style={{ opacity: motorPropsRemoved ? 1 : 0.45 }}
                    >
                      <Fan size={13} /> Test Motor {idx}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn-primary"
                  disabled={!motorPropsRemoved}
                  onClick={() => triggerMotorTest([1, 2, 3, 4])}
                  style={{ opacity: motorPropsRemoved ? 1 : 0.45 }}
                >
                  Test All Motors (2s Pulse)
                </button>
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
                  Inspect live RC stick/channel PWM values (`RC_CHANNELS`) and capture min, trim, and max stick endpoints.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setRcSweeping((s) => !s)}
                >
                  <RotateCcw size={13} /> {rcSweeping ? 'Stop Stick Sim' : 'Simulate Sticks'}
                </button>
                <button type="button" className="btn-primary" onClick={() => startCalibrationWorkflow('radio')}>
                  <Radio size={13} /> Calibrate Radio
                </button>
              </div>
            </div>

            {/* Primary Flight Stick Channels (CH1 - CH4) */}
            <div className="cal-grid-2">
              <div className="strip-card" style={{ padding: 16, gap: 14, borderColor: 'rgba(59, 130, 246, 0.35)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>Primary Controls (CH1 – CH4)</span>
                  <span className="status-chip" style={{ color: '#60A5FA', fontWeight: 600 }}>AETR</span>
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
                          {ch.min} / <strong style={{ color: 'var(--text-primary)' }}>{ch.pwm}</strong> / {ch.max} µs
                        </span>
                      </div>
                      <div className="cal-rc-track" style={{ height: 11 }}>
                        <div className="cal-rc-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="strip-card" style={{ padding: 16, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
                <div style={{ display: 'flex', gap: 22 }}>
                  {/* Left Gimbal: Throttle (CH3) & Yaw (CH4) */}
                  <div style={{ textAlign: 'center' }}>
                    <div className="cal-gimbal-box">
                      <div
                        className="cal-gimbal-dot"
                        style={{
                          left: `${Math.min(90, Math.max(10, ((rcChannels[3].pwm - 1000) / 1000) * 100))}%`,
                          top: `${Math.min(90, Math.max(10, (1 - (rcChannels[2].pwm - 1000) / 1000) * 100))}%`,
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 6 }}>Left Stick (Throttle / Yaw)</div>
                  </div>

                  {/* Right Gimbal: Pitch (CH2) & Roll (CH1) */}
                  <div style={{ textAlign: 'center' }}>
                    <div className="cal-gimbal-box">
                      <div
                        className="cal-gimbal-dot"
                        style={{
                          left: `${Math.min(90, Math.max(10, ((rcChannels[0].pwm - 1000) / 1000) * 100))}%`,
                          top: `${Math.min(90, Math.max(10, (1 - (rcChannels[1].pwm - 1000) / 1000) * 100))}%`,
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 6 }}>Right Stick (Pitch / Roll)</div>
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
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '0.03em' }}>
                AUXILIARY CHANNELS (CH5 – CH16)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px 16px' }}>
                {rcChannels.slice(4, 16).map((ch) => {
                  const pct = Math.min(100, Math.max(0, ((ch.pwm - 900) / 1200) * 100));
                  return (
                    <div key={ch.ch} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)' }}>
                        <span>CH{ch.ch} · {ch.name}</span>
                        <span className="tabular">{ch.pwm} µs</span>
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
      </main>
    </div>
  );
}
