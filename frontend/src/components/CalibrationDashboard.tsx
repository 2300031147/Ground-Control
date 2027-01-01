import {useRead,endpoint} from './Tools.tsx';
import { MotorSetupPanel } from './MotorSetupPanel';
import { setupFields } from '../planning/setupFields.ts';
import { useCalibration } from '../api/useCalibration.ts';
import type { FlightMap } from '../planning/quickCompass.ts';
import type { Fields, Vehicle, Snapshot, Setup } from '../contracts.ts';
import { FlightModes } from './FlightModes.tsx';
import { flightModeChanges, readFlightModes, type FlightMode } from '../planning/flightModes.ts';
import { ACCEL_POSITIONS } from '../planning/setupOptions.ts';
import { CompassControls, CompassGraph } from './CompassCalibration.tsx';
import {
  checkCompassMotPrerequisites,
  detectCompassMotCapability,
  evaluateCompassMotStatus,
} from '../planning/compassMot.ts';
import React, { useCallback, useState } from 'react';
import { SetupSummary, setupGroups, warningGroup } from './SetupSummary.tsx';
import { Stick } from './Station.tsx';
import './setup-navigation.css';
import { RadioMapping, MotorMapper, SensorChecks } from './Commissioning.tsx';
import { rotations as orientations } from '../planning/rotations.ts';
import { Maintenance } from './VehicleLab.tsx';
import { CalibrationChoices } from './FirmwareSetup.tsx';
import { copter } from '../planning/firmware.ts';
import { VehicleSetupPanels } from './VehicleSetupPanels.tsx';
import { extraSections, Overview } from './SetupTools.tsx';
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
  ArrowLeft,
} from 'lucide-react';
const Firmware = React.lazy(() => import('./Firmware.tsx'));
const Bench = React.lazy(() => import('./Bench.tsx').then((m) => ({ default: m.Bench })));
const ParameterWorkspace = React.lazy(() => import('./ParameterWorkspace.tsx'));
import { current } from '../api/useFlightData.ts';
import { gcsApi, vehicleRequest, loadSetup } from '../api/gcsClient.ts';

const CALIBRATION_SECTIONS = [
  ...extraSections.slice(0, 3),
  { id: 'joystick', label: 'Joystick', icon: Radio },
  { id: 'diagnostics', label: 'Diagnostics', icon: Gauge },
  { id: 'firmwareSetup', label: 'Firmware Setup', sub: 'Mode, output & tuning groups', icon: Cpu, scope: /.*/ },
  { id: 'maintenance', label: 'Maintenance', sub: 'Bind, monitor, reboot & reset', icon: Cpu },
  { id: 'bench', label: 'Bench Setup', sub: 'Battery meter, switches & ESCs', icon: Gauge },
  { id: 'calibrationOptions', label: 'Calibration Options', sub: 'Firmware procedures', icon: Gauge },
  { id: 'accelerometer', label: 'Accelerometer', sub: '6-axis & level horizon', icon: Layers },
  { id: 'flight_modes', label: 'Flight Modes', sub: '6-slot PWM switch map', icon: Cpu },
  { id: 'compass', label: 'Compass', sub: 'Magnetometer & declination', icon: Compass },
  { id: 'gyro', label: 'Gyro', sub: 'Stationary zero-bias', icon: Gauge },
  { id: 'power', label: 'Power Setup', sub: 'Battery & ESC calibration', icon: BatteryCharging },
  { id: 'motors', label: 'Motors Setup', sub: 'Frame & spin test', icon: Fan },
  { id: 'helicopter', label: 'Helicopter Setup', sub: 'Swashplate, collective & RSC', icon: Fan },
  { id: 'submarine', label: 'Submarine Setup', sub: 'Thrusters, depth & leak safety', icon: Compass },
  { id: 'radio', label: 'Radio (RC)', sub: 'Sticks & channel bounds', icon: Radio },
  ...extraSections.slice(3),
  { id: 'parameters', label: 'Parameters', sub: 'List, history & backups', icon: ListFilter },
];

const auth = { authorized: true, actor: 'operator' };
const fmt = (n: any, digits = 2) => (Number.isFinite(n) ? n.toFixed(digits) : '—');

interface CalibrationDashboardProps {
  activeMotors: number[];
  section: string;
  flightMap: FlightMap;
  joystickSettings: Fields;
  setSection: (value: string) => void;
  activeVehicleKey: string | null;
  vehicle: Vehicle | null | undefined;
  liveTelemetry: Snapshot | null;
  onRefresh: () => void;
  onShowToast: (value: string) => void;
  onBackToMission: () => void;
}

export default function CalibrationDashboard({
  section,
  flightMap,
  joystickSettings,
  setSection,
  activeVehicleKey: key,
  activeMotors,
  vehicle,
  liveTelemetry: snap,
  onRefresh,
  onShowToast,
  onBackToMission,
}: CalibrationDashboardProps) {
  const px4 = vehicle?.identity.firmwareFamily === 'px4';
  const specific: Record<string, RegExp | false> = {
    flight_modes: !copter(vehicle?.identity) && /^(COM_FLTMODE|RC_MAP_FLTMODE|MODE[1-6]|MODE_CH|FLTMODE)/,
    motors: !copter(vehicle?.identity) && /^(CA_|PWM_|MOT_|SERVO|Q_M_)/,
    power: px4 && /^(BAT|ESC_|PWM_)/,
  };
  const sections: Fields[] = CALIBRATION_SECTIONS.map((c) =>
    specific[c.id] ? { ...c, scope: specific[c.id], sub: 'Firmware parameters' } : c,
  );
  const groups = setupGroups(px4);
  const group =
    groups.find((g) => g.ids.includes(['return', 'failsafes'].includes(section) ? 'safety' : section)) ??
    groups[0]!;
  const byId = Object.fromEntries(sections.map((item) => [item.id, item]));
  const category = sections.find((c) => c.id === section && c.scope && section !== 'gps');
  const parametersOpen = section === 'parameters' || Boolean(category?.scope) || section === 'firmware';
  const isLive = !!key && !!snap && snap.vehicleKey === key && vehicle?.connectionStatus === 'connected';
  const trusted = vehicle?.identity.trusted;
  const [waitingQuick, setWaitingQuick] = useState(false);
  const [flightModes, setFlightModes] = useState<FlightMode[]>([]);
  const [modeChannel, setModeChannel] = useState<number | ''>('');
  const [motorThrottlePct, setMotorThrottlePct] = useState(5);
  const [escMode, setEscMode] = useState(3);
  const [editor, setEditor] = useState(() => setupFields({}));
  const { declinationDeg, compassOrientation, battCapacityMah, lowVoltWarn, critVoltFail } = editor;
  function editField(field: keyof typeof editor, value: string) {
    setEditor((previous) => ({ ...previous, [field]: value }));
  }
  const resetEditors = useCallback(({ parameters }: Setup) => {
    setFlightModes(readFlightModes(parameters));
    setModeChannel(parameters.FLTMODE_CH?.value ?? '');
    setEditor(setupFields(parameters));
  }, []);
  const {
    setup,
    session,
    setSession,
    error,
    busy,
    syncing,
    motorPropsRemoved,
    setMotorPropsRemoved,
    escPropsRemoved,
    setEscPropsRemoved,
    active,
    readSetup,
    run,
  } = useCalibration({ key, isLive, parametersOpen, onShowToast, resetEditors });
  const ready =
    isLive &&
    setup?.vehicle.identity.vehicleKey === key &&
    !busy &&
    !syncing &&
    trusted &&
    vehicle.armed === false &&
    snap.flight.armed === false;
  const request = <T extends string>(path: T, body?: unknown) =>
    vehicleRequest<T extends 'setup' ? Setup : Fields>(key, path, body);
  const p = (name: string) => setup?.parameters[name]?.value;
  const write = (fn: () => Promise<unknown>) =>
    run(async () => {
      if (vehicle?.identity.firmwareFamily !== 'ardupilot') throw Error('These setup editors require ArduPilot');
      if (!ready || active || !setup?.indexed)
        throw Error(
          'A trusted, disarmed controller with synced parameters and no active calibration is required.',
        );
      await fn();
    });
  const apply = async (plan: Fields) => {
    if (plan.errors.length) throw Error(plan.errors.join(' · '));
    if (plan.changes.some((c: any) => c.previous !== p(c.name)))
      throw Error('Settings changed. Sync and review again.');
    if (!plan.changes.length) return onShowToast('No changes');
    const review = plan.changes.map((c: any) => c.name + '  ' + c.previous + ' → ' + c.value).join('\n');
    if (!window.confirm('Apply to ' + key + '?\n' + review)) return;
    try {
      await request('parameters/apply', { text: plan.text, revision: plan.revision, auth });
      onShowToast('Changes verified by readback');
    } finally {
      readSetup(await request('setup'));
    }
  };
  const save = (values: Fields) =>
    write(async () => {
      if (Object.values(values).some((v) => String(v).trim() === '' || !Number.isFinite(Number(v))))
        throw Error('Enter valid values');
      await apply(
        await request('settings/preview', {
          values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])),
        }),
      );
    });
  const handleSaveFlightModes = () => save(flightModeChanges(modeChannel, flightModes, p('SIMPLE')));
  const handleSavePowerSetup = () => {
    if (
      +battCapacityMah <= 0 ||
      +lowVoltWarn < 0 ||
      +critVoltFail < 0 ||
      (+lowVoltWarn > 0 && +critVoltFail > +lowVoltWarn)
    )
      return onShowToast('Check capacity and voltage thresholds');
    if (vehicle?.identity.firmwareFamily === 'px4') {
      save({ BAT1_CAPACITY: battCapacityMah });
      return;
    }
    save({ BATT_CAPACITY: battCapacityMah, BATT_LOW_VOLT: lowVoltWarn, BATT_CRT_VOLT: critVoltFail });
  };
  const compassProps = {
    flightMap,
    receivers: [current(snap?.gps?.[0]), current(snap?.gps?.[1])],
    blocked: waitingQuick
      ? 'Waiting for the controller to acknowledge quick calibration…'
      : active
        ? 'Finish or cancel the current calibration first.'
        : !trusted
          ? 'Read only. Select Trust controller above to enable calibration.'
          : busy || syncing
            ? 'Waiting for setup to finish…'
            : !ready
              ? 'Check the connection and confirm the controller is disarmed.'
              : '',
  };
  const startCalibrationWorkflow = (type: string, options: Fields = {}) =>
    run(async () => {
      if (!ready || active || !setup?.calibrations.some((c) => c.type === type && c.supported))
        throw Error('Check trust, disarmed state and supported calibrations');
      if (
        !window.confirm(
          type === 'fixed_yaw_compass'
            ? 'Confirm the Cube points to true north (0°) and is level and still at ' +
                options.latitude +
                ', ' +
                options.longitude +
                '. Remove propellers before starting. Apply quick compass calibration to ' +
                key +
                '?'
            : 'Start ' + type + ' calibration on ' + key + '? Remove propellers and secure the vehicle first.',
        )
      )
        return;
      const quick = type === 'fixed_yaw_compass';
      if (quick) setWaitingQuick(true);
      try {
        const result = await request('calibration/start', {
          type,
          auth,
          timeoutMs: quick ? 15000 : 300000,
          ...options,
          ...(type === 'compass' && !px4 ? { reviewCompass: true } : {}),
        });
        setSession(result);
        if (quick)
          onShowToast(
            result.state === 'Completed'
              ? 'Controller accepted quick calibration'
              : result.failureReason || result.state,
          );
      } finally {
        if (quick) setWaitingQuick(false);
      }
    });
  const confirmCalibrationStep = () =>
    run(async () => {
      if (!ready || !session?.pendingOperatorAction) throw Error('Waiting for a trusted disarmed controller');
      setSession(await gcsApi.confirmCalibration(session.sessionId, session.pendingOperatorAction));
    });
  const cancelCalibrationSession = () =>
    session && run(async () => setSession(await gcsApi.cancelCalibration(session.sessionId)));
  const handleEscStep = () =>
    write(async () => {
      if (
        !escPropsRemoved ||
        !window.confirm(
          'Schedule ESC calibration mode ' +
            escMode +
            ' on the next power-up? Outputs can activate. Confirm compatible PWM ESCs, propellers removed and aircraft secured.',
        )
      )
        return;
      await request('setup/esc-next-boot', {
        auth,
        mode: escMode,
        propellersRemoved: true,
        confirmNextBoot: true,
      });
      setEscPropsRemoved(false);
      readSetup(await request('setup'));
    });
  const motorPlan = useRead(section==='motors' && ready ? endpoint(key,'setup/motor-identification') : null, 3000);
  const motorRows: { test:number; position:string; direction:string | null }[] =
    motorPlan.data && motorPlan.data.firstSeenAtMs === vehicle?.firstSeenAtMs ? motorPlan.data.rows : [];
  const pxMotor = vehicle?.identity.firmwareFamily === 'px4';
  const quad = vehicle?.identity.firmwareFamily === 'ardupilot' && p('FRAME_CLASS') === 1 && p('FRAME_TYPE') === 1;
  React.useEffect(() => {
    setMotorPropsRemoved(false);
    setMotorThrottlePct(5);
  }, [key, section, trusted, vehicle?.armed, quad, setMotorPropsRemoved]);
  const triggerMotorTest = (motor: number) =>
    write(async () => {
      if ((!quad && !motorRows.some(row=>row.test===motor)) || !motorPropsRemoved || activeMotors.length || !ready || active) return;
      const result = await request('setup/motor-test', {
        auth,
        motor,
        percent: motorThrottlePct,
        durationMs: pxMotor ? 1000 : 10000,
        ...(quad ? {} : {revision:motorPlan.data?.revision}),
        propellersRemoved: true,
      });
      if (!result.accepted) throw Error(result.message || 'Controller did not accept the motor test');
      onShowToast('Motor test accepted by the controller');
      setMotorPropsRemoved(false);
    });
  const targetIndex = ACCEL_POSITIONS.findIndex(
    (pos) => session?.pendingOperatorAction === 'confirm_accel_pos_' + pos.id,
  );
  const imu = Object.values<Fields>(snap?.imu ?? {}).find((m) => current(m) && m.units === 'm/s^2,rad/s,gauss');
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
      setup?.axes.find((a: any) => a.channel === ch)?.name.replace(/^RC_?MAP_/, '') ??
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
  const modePwm = rcChannels[Number(modeChannel) - 1]?.pwm;
  const stick = (axis: string) => rcChannels.find((c) => c.name === axis)?.pwm;
  const mapped = ['ROLL', 'PITCH', 'YAW', 'THROTTLE'].every((axis) => stick(axis));
  const warnings = [
    ...new Set<string>(
      (snap?.recentStatusTexts ?? []).filter((w) => w.severity <= 4 || /prearm/i.test(w.text)).map((w) => w.text),
    ),
  ].slice(-4);
  return (
    <div className="cal-dashboard setup-dashboard">
      {/* Left Calibration Menu Sidebar */}
      <aside className="cal-sidebar" aria-label="Calibration Sections">
        <div className="cal-sidebar-header">
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Calibration &amp; Setup</div>
            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              {isLive
                ? (px4
                    ? 'PX4'
                    : vehicle.identity.firmwareFamily === 'ardupilot'
                      ? 'ArduPilot'
                      : vehicle.identity.firmwareFamily) +
                  ' · System ' +
                  vehicle.identity.systemId
                : 'No live controller'}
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

        <nav className="cal-nav-list" aria-label="Vehicle setup">
          {groups.map((item) => {
            const id = item.ids[0]!,
              Icon = byId[id].icon;
            const selected = group === item;
            const issue = isLive && warnings.some((w) => warningGroup(w) === id);
            return (
              <button
                type="button"
                key={id}
                className={'cal-nav-item' + (selected ? ' active' : '')}
                aria-pressed={selected}
                onClick={() => setSection(id)}
              >
                <span className="cal-nav-icon">
                  <Icon size={15} />
                </span>
                <span className="cal-nav-title">{item.label}</span>
                {issue && <span className="setup-dot" aria-label="Check warnings" />}
              </button>
            );
          })}
        </nav>
      </aside>
      <div className={'setup-body' + (group.label === 'Sensors' ? ' sensor-workspace' : '')}>
        {group.ids.length > 1 && (
          <nav className="setup-choices" aria-label={group.label + ' options'}>
            {group.ids.map((id) => (
              <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)}>
                {byId[id].label}
              </button>
            ))}
          </nav>
        )}
        {section === 'firmware' ? (
          <main className="cal-workspace">
            <React.Suspense fallback={<p>Loading firmware tools…</p>}>
              <Firmware controller={isLive ? vehicle : null} />
            </React.Suspense>
          </main>
        ) : parametersOpen ? (
          <React.Suspense fallback={<main className="cal-workspace">Loading parameter controls…</main>}>
            <ParameterWorkspace
              key={section + ':' + vehicle?.firstSeenAtMs}
              category={category}
              openParameters={() => setSection('parameters')}
              vehicleKey={key}
              online={isLive}
              trusted={Boolean(trusted)}
              disarmed={!active && isLive && vehicle.armed === false && snap.flight.armed === false}
              onRefresh={onRefresh}
            />
          </React.Suspense>
        ) : (
          <main className="cal-workspace">
            <div className="setup-status">
              <div className="setup-actions">
                {section === 'overview' && <h2 className="cal-title">Summary</h2>}
                <span title={isLive ? key : undefined}>
                  {!isLive
                    ? 'Connect a flight controller'
                    : syncing
                      ? 'Syncing…'
                      : setup?.indexed
                        ? setup.total + ' parameters'
                        : 'Not synced'}
                </span>
                {isLive && !trusted && <span>Read only</span>}
                <button
                  className="btn-ghost"
                  disabled={!isLive || busy || syncing || active}
                  onClick={() => run(async () => readSetup(await loadSetup(key!, true)))}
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
              {isLive && warnings.length > 0 && (
                <div className="setup-warnings" role="status">
                  <AlertTriangle size={15} aria-label="Controller warnings" />
                  {warnings.map((w) => (
                    <span key={w}>{w.replace(/^PreArm:\s*/i, '')}</span>
                  ))}
                </div>
              )}
              {error && (
                <div role="alert" style={{ color: '#ef6666' }}>
                  {error}
                </div>
              )}
            </div>
            {isLive && setup && setup.vehicle.identity.vehicleKey === key && (
              <>
                {session && (active || section !== 'overview') && (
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
                            {session.type === 'fixed_yaw_compass'
                              ? 'Fast compass calibration'
                              : session.type.toUpperCase()}{' '}
                            — {session.state} ({session.progressPct}%)
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                            {session.failureReason ||
                              session.operatorPrompt ||
                              (active
                                ? 'Waiting for firmware'
                                : session.type === 'fixed_yaw_compass' && session.state === 'Completed'
                                  ? 'Controller accepted the north-facing calibration.'
                                  : session.state)}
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

                    {session.firmwareMessages?.length > 0 && (
                      <details open={active && group.label === 'Sensors'} className="sensor-log">
                        <summary>Calibration log</summary>
                        {session.firmwareMessages.map((m: any, i: number) => (
                          <p key={i}>{m}</p>
                        ))}
                      </details>
                    )}
                    <CompassGraph session={session} />
                    {Object.entries<Fields>(session.compassReports ?? {}).map(([id, report]) => (
                      <div key={id}>
                        Compass {Number(id) + 1} · Fitness {fmt(report.fitness)} · Offsets{' '}
                        {report.offsets.map((n: any) => fmt(n)).join(', ')} · {report.saved ? 'Saved' : 'Pending'}
                      </div>
                    ))}
                    <div className="cal-progress-track">
                      <div className="cal-progress-fill" style={{ width: `${session.progressPct}%` }} />
                    </div>
                  </div>
                )}

                {/* 1. ACCELEROMETER */}
                {section === 'bench' && isLive && setup?.vehicle.identity.vehicleKey === key && (
                  <React.Suspense fallback={<p>Loading bench controls…</p>}>
                    <Bench
                      key={key + vehicle.firstSeenAtMs}
                      id={key}
                      setup={setup}
                      snap={snap}
                      enabled={ready && !active && setup.indexed}
                      apply={apply}
                    />
                  </React.Suspense>
                )}
                {section === 'diagnostics' && (
                  <SensorChecks
                    id={key}
                    setup={setup}
                    snap={snap}
                    enabled={ready && !active && setup?.indexed}
                    apply={apply}
                  />
                )}
                {section === 'maintenance' && (
                  <Maintenance controller={vehicle} snap={snap} ready={ready && !active} setup={setup} />
                )}
                {section === 'calibrationOptions' && (
                  <CalibrationChoices
                    compassProps={compassProps}
                    key={key + vehicle.firstSeenAtMs}
                    setup={setup}
                    disabled={!ready || active}
                    start={startCalibrationWorkflow}
                  />
                )}
                {section === 'overview' && (
                  <SetupSummary
                    vehicle={vehicle}
                    snap={snap}
                    setup={setup}
                    px4={px4}
                    select={setSection}
                    warnings={warnings}
                  />
                )}
                {section === 'joystick' && (
                  <div className="tools">
                    <Stick id={key} settings={joystickSettings} />
                  </div>
                )}
                {section === 'diagnostics' && <Overview snap={snap} vehicle={vehicle} setup={setup} />}
                {section === 'accelerometer' && (
                  <div className="cal-panel-stack">
                    <div className="cal-header-row">
                      <div>
                        <h2 className="cal-title">Accelerometer</h2>
                        <p className="cal-desc">
                          Keep the vehicle disarmed. Follow each position prompt and hold still.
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

                    <div className="position-strip">
                      {ACCEL_POSITIONS.map((pos, i) => (
                        <span
                          key={pos.id}
                          title={pos.desc}
                          aria-current={
                            active && session?.type === 'accelerometer' && targetIndex === i ? 'step' : undefined
                          }
                        >
                          {pos.title}
                        </span>
                      ))}
                    </div>
                    <details>
                      <summary>Live acceleration</summary>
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
                    </details>
                  </div>
                )}

                {/* 2. FLIGHT MODES */}
                {section === 'flight_modes' && (
                  <FlightModes
                    modeChannel={modeChannel}
                    setModeChannel={setModeChannel}
                    flightModes={flightModes}
                    setFlightModes={setFlightModes}
                    modePwm={modePwm}
                    supportsSimple={p('SIMPLE') != null}
                    disabled={!ready || active || !setup.indexed}
                    handleSaveFlightModes={handleSaveFlightModes}
                  />
                )}

                {section === 'gps' && (
                  <CompassControls
                    gpsPage
                    key={'gps' + key + vehicle.firstSeenAtMs}
                    setup={setup}
                    {...compassProps}
                    disabled={!ready || active}
                    start={startCalibrationWorkflow}
                    save={save}
                  />
                )}
                {/* 3. COMPASS */}
                {section === 'compass' && (
                  <div className="cal-panel-stack">
                    <div className="cal-header-row">
                      <div>
                        <h2 className="cal-title">Compass</h2>
                        <p className="cal-desc">Calibrate away from metal and magnetic interference.</p>
                      </div>
                    </div>
                    <CompassControls
                      {...compassProps}
                      key={key + vehicle.firstSeenAtMs}
                      setup={setup}
                      disabled={!ready || active}
                      start={startCalibrationWorkflow}
                    />
                    <CompassMotPanel
                      params={Object.fromEntries(
                        Object.entries(setup?.parameters ?? {}).map(([name, row]) => [name, row.value]),
                      )}
                      armed={vehicle.armed === true}
                      parameterSetComplete={setup?.indexed === true}
                      session={session?.type === 'compassmot' ? (session as unknown as CompassMotSessionView) : null}
                      disabled={!ready || active}
                      onStart={(motorsAuthorized, propellersRemoved) =>
                        write(async () =>
                          setSession(
                            await gcsApi.startCalibration(key, 'compassmot', undefined, {
                              motorsAuthorized,
                              propellersRemoved,
                            }),
                          ),
                        )
                      }
                      onEnableCompensation={async (values) => {
                        await write(async () => {
                          for (const [name, value] of Object.entries(values)) {
                            const confirmed = await gcsApi.setParameter(key, name, value);
                            if (confirmed?.value !== value)
                              throw new Error(`${name} readback ${String(confirmed?.value)} does not match written ${value}`);
                          }
                          return values;
                        });
                      }}
                    />

                    <details>
                      <summary>Orientation and magnetic field</summary>
                      <div className="cal-grid-2">
                        <div className="strip-card" style={{ padding: 16, gap: 12 }}>
                          <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                            Sensor Orientation &amp; Declination
                          </div>
                          <div className="param-row wide-label">
                            <span className="param-label">Orientation</span>
                            <select
                              className="site-select"
                              style={{ width: '100%' }}
                              value={compassOrientation}
                              onChange={(e) => editField('compassOrientation', e.target.value)}
                            >
                              <option value="">—</option>
                              {Object.entries(orientations).map(([id, label]) => (
                                <option key={id} value={id}>
                                  {label}
                                </option>
                              ))}
                              {compassOrientation !== '' &&
                                !orientations[Number(compassOrientation) as keyof typeof orientations] && (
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
                                onChange={(e) => editField('declinationDeg', e.target.value)}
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
                    </details>
                  </div>
                )}

                {/* 4. GYRO */}
                {section === 'gyro' && (
                  <div className="cal-panel-stack">
                    <div className="cal-header-row">
                      <div>
                        <h2 className="cal-title">Gyroscope</h2>
                        <p className="cal-desc">Keep the vehicle completely still during calibration.</p>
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

                    <details>
                      <summary>Live rotation rates</summary>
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
                    </details>
                  </div>
                )}

                {/* 5. POWER SETUP (Battery Capacity + ESC Calibration) */}
                {section === 'power' && (
                  <div className="cal-panel-stack">
                    <div className="cal-header-row">
                      <div>
                        <h2 className="cal-title">Power Setup &amp; ESC Calibration</h2>
                        <p className="cal-desc">Set battery limits and calibrate the ESCs.</p>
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
                              onChange={(e) => editField('battCapacityMah', e.target.value)}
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
                              onChange={(e) => editField('lowVoltWarn', e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="param-row wide-label">
                          <span className="param-label">Critical threshold (V)</span>
                          <div className="param-pill">
                            <input
                              className="param-input tabular"
                              value={critVoltFail}
                              onChange={(e) => editField('critVoltFail', e.target.value)}
                            />
                          </div>
                        </div>
                        <div
                          style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}
                          className="tabular"
                        >
                          Live Pack: <strong>{fmt(battery?.voltageV, 1)} V</strong> · {battery?.consumedMah ?? '—'}
                          /{battCapacityMah} mAh · {battery?.remainingPct ?? '—'}%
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
                              <select
                                aria-label="ESC startup procedure"
                                value={escMode}
                                onChange={(e) => {
                                  setEscMode(Number(e.target.value));
                                  setEscPropsRemoved(false);
                                }}
                              >
                                <option value={3}>Automatic PWM calibration</option>
                                <option value={2}>Passthrough on next startup</option>
                                <option value={1}>Passthrough if throttle high</option>
                              </select>
                              Requires a power cycle. No output verification.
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
                  <>
                    {!trusted && <p role="status">Trust this controller to enable motor tests.</p>}
                    {trusted && !ready && <p role="status">Waiting for fresh disarmed telemetry and setup.</p>}
                    <MotorSetupPanel
                      p={p}
                      activeMotors={activeMotors}
                      triggerMotorTest={triggerMotorTest}
                      quad={quad}
                      rows={motorRows}
                      px={pxMotor}
                      layoutError={motorPlan.error}
                      motorPropsRemoved={motorPropsRemoved}
                      setMotorPropsRemoved={setMotorPropsRemoved}
                      motorThrottlePct={motorThrottlePct}
                      setMotorThrottlePct={setMotorThrottlePct}
                      ready={ready && !!setup.indexed}
                      active={active}
                    />

                    <VehicleSetupPanels
                      params={Object.fromEntries(Object.entries(setup?.parameters ?? {}).map(([n, r]) => [n, typeof r.value === 'number' ? r.value : undefined]))}
                      onSave={(values) => save(values)}
                      vehicleKey={key}
                      filesDisabled={!ready || active}
                    />
                    {setup && (
                      <MotorMapper
                        id={key}
                        data={setup}
                        enabled={ready && !active && setup.indexed}
                        review={apply}
                      />
                    )}
                  </>
                )}

                {(section === 'helicopter' || section === 'submarine') && (
                  <div className="cal-panel-stack">
                    <div className="cal-header-row">
                      <div>
                        <h2 className="cal-title">
                          {section === 'helicopter' ? 'Helicopter Setup' : 'Submarine Setup'}
                        </h2>
                        <p className="cal-desc">
                          {section === 'helicopter'
                            ? 'Dedicated helicopter swashplate, collective range, tail, and RSC configuration from reported parameters.'
                            : 'Dedicated ArduSub frame, thruster allocation, depth/leak sensors, and failsafe configuration from reported parameters.'}
                        </p>
                      </div>
                    </div>
                    <VehicleSetupPanels
                      params={Object.fromEntries(Object.entries(setup?.parameters ?? {}).map(([n, r]) => [n, typeof r.value === 'number' ? r.value : undefined]))}
                      onSave={(values) => save(values)}
                      vehicleKey={key}
                      filesDisabled={!ready || active}
                    />
                  </div>
                )}

                {/* 7. RADIO (REMOTE CONTROL) */}
                {section === 'radio' && (
                  <div className="cal-panel-stack">
                    <div className="cal-header-row">
                      <div>
                        <h2 className="cal-title">Radio</h2>
                      </div>
                    </div>
                    <RadioMapping
                      key={key}
                      id={key}
                      enabled={ready && !active && setup.indexed}
                      signal={rcChannels.filter((c) => c.pwm != null).length >= 4}
                      apply={apply}
                    />
                    <div className="setup-form">
                      {!rcChannels.some((c) => c.pwm != null) && <p className="cal-desc">No RC signal</p>}
                      {['ROLL', 'PITCH', 'THROTTLE', 'YAW'].map((axis) => {
                        const channel = rcChannels.find((c) => c.name === axis);
                        return (
                          <div className="setup-line" key={axis}>
                            <span>
                              {axis[0] + axis.slice(1).toLowerCase()} {channel && ' · CH' + channel.ch}
                            </span>
                            <div className="cal-rc-track">
                              {channel?.pwm != null && (
                                <div
                                  className="cal-rc-fill"
                                  style={{ width: Math.min(100, Math.max(0, (channel.pwm - 900) / 12)) + '%' }}
                                />
                              )}
                            </div>
                            <span>{channel?.pwm != null ? channel.pwm + ' µs' : channel ? '—' : 'Unmapped'}</span>
                          </div>
                        );
                      })}
                    </div>
                    {mapped && (
                      <details open>
                        <summary>Stick monitor</summary>
                        <div
                          className="strip-card"
                          style={{ padding: 16, alignItems: 'center', justifyContent: 'center', gap: 16 }}
                        >
                          <div style={{ display: 'flex', gap: 22 }}>
                            {/* Left Gimbal: Throttle (CH3) & Yaw (CH4) */}
                            <div style={{ textAlign: 'center' }}>
                              <div
                                className="cal-gimbal-box"
                                style={{ visibility: mapped ? 'visible' : 'hidden' }}
                              >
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
                              <div
                                className="cal-gimbal-box"
                                style={{ visibility: mapped ? 'visible' : 'hidden' }}
                              >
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
                      </details>
                    )}
                    <details open={!mapped}>
                      <summary>Receiver channels and captured ranges</summary>
                      {rcChannels.map((c) => (
                        <div className="setup-line" key={c.ch}>
                          <span>
                            CH{c.ch} · {c.name}
                          </span>
                          <span>{c.pwm ?? '—'} µs</span>
                          <span>
                            {c.min} – {c.max}
                          </span>
                        </div>
                      ))}
                    </details>
                    <details>
                      <summary>Advanced · Capture channel ranges only</summary>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {session?.type === 'radio' && session.state === 'Completed' && (
                          <button
                            className="btn-ghost"
                            onClick={() =>
                              write(async () =>
                                apply(
                                  await request('calibration/radio/preview', {
                                    sessionId: session.sessionId,
                                    channels: Object.entries<Fields>(session.radioEndpoints)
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
                          <Radio size={13} /> Capture endpoints
                        </button>
                      </div>
                    </details>
                  </div>
                )}
              </>
            )}
          </main>
        )}
      </div>
    </div>
  );
}

interface CompassMotSessionView {
  state: string;
  operatorPrompt?: string | null;
  pendingOperatorAction?: string | null;
  compassMotSamples?: number;
  compassMotLatest?: {
    current: number;
    compensationX: number;
    compensationY: number;
    compensationZ: number;
    throttle: number;
    interference: number;
    receivedAtMs: number;
  } | null;
}

function CompassMotPanel({
  params,
  armed,
  parameterSetComplete,
  session,
  disabled,
  onStart,
  onEnableCompensation,
}: {
  params: Record<string, number | undefined>;
  armed: boolean;
  parameterSetComplete: boolean;
  session?: CompassMotSessionView | null;
  disabled?: boolean;
  onStart?: (motorsAuthorized: boolean, propellersRemoved: boolean) => void;
  onEnableCompensation?: (values: Record<string, number>) => Promise<void>;
}) {
  const [motorsAuthorized, setMotorsAuthorized] = useState(false);
  const [propsRemoved, setPropsRemoved] = useState(false);
  const [compType, setCompType] = useState<'1' | '2'>(
    params['COMPASS_MOTCT'] === 2 ? '2' : '1',
  );
  const [enableNote, setEnableNote] = useState('');
  const pmotPresent = typeof params['COMPASS_PMOT_EN'] === 'number';
  const ctPresent = typeof params['COMPASS_MOTCT'] === 'number';
  const capability = detectCompassMotCapability(params, { parameterSetComplete });
  const prerequisites = checkCompassMotPrerequisites({
    params,
    armed,
    motorsAuthorized,
    propsRemovedConfirmed: propsRemoved,
  });
  const latest = session?.compassMotLatest ?? null;
  const status = evaluateCompassMotStatus(
    latest
      ? {
          current: latest.current,
          compensationX: latest.compensationX,
          compensationY: latest.compensationY,
          compensationZ: latest.compensationZ,
          throttle: latest.throttle,
          interference: latest.interference,
          receivedAtMs: latest.receivedAtMs,
          sampleCount: session?.compassMotSamples ?? 0,
          completeReported: session?.state === 'Completed',
        }
      : null,
    Date.now(),
  );
  const canStart =
    !!onStart && !disabled && capability.support === 'supported' && motorsAuthorized && propsRemoved && !armed && !session;
  return (
    <details>
      <summary>CompassMot (motor interference compensation)</summary>
      <p>
        Capability: {capability.support}
        {capability.presentParams.length ? ' \u2014 ' + capability.presentParams.join(', ') : ''}
      </p>
      <p>{capability.evidence.join(' ')}</p>
      <label>
        <input type="checkbox" checked={motorsAuthorized} onChange={(e) => setMotorsAuthorized(e.target.checked)} />{' '}
        I explicitly authorize motor operation for CompassMot
      </label>
      <label>
        <input type="checkbox" checked={propsRemoved} onChange={(e) => setPropsRemoved(e.target.checked)} /> Propellers
        removed and vehicle secured
      </label>
      <p>
        Prerequisites: {prerequisites.ready ? 'ready (motor activation is never automatic)' : 'blocked'}
        {prerequisites.blockers.map((b) => ' \u00b7 ' + b.message).join('')}
        {prerequisites.warnings.map((w) => ' \u00b7 ' + w.message).join('')}
      </p>
      {(pmotPresent || ctPresent) && onEnableCompensation && (
        <div>
          <p>
            Compensation enable (reported parameters only): COMPASS_PMOT_EN=
            {pmotPresent ? String(params['COMPASS_PMOT_EN']) : 'not reported'}, COMPASS_MOTCT=
            {ctPresent ? String(params['COMPASS_MOTCT']) : 'not reported'} (1=Use Throttle, 2=Use Current per bundled
            ArduCopter 4.7.3 metadata).
          </p>
          {ctPresent && (
            <label>
              Compensation type{' '}
              <select aria-label="CompassMot compensation type" value={compType} onChange={(e) => setCompType(e.target.value === '2' ? '2' : '1')}>
                <option value="1">Use Throttle</option>
                <option value="2">Use Current</option>
              </select>{' '}
            </label>
          )}
          <button
            type="button"
            disabled={disabled || !motorsAuthorized || !propsRemoved || armed}
            onClick={async () => {
              const values: Record<string, number> = {};
              if (pmotPresent) values['COMPASS_PMOT_EN'] = 1;
              if (ctPresent) values['COMPASS_MOTCT'] = Number(compType);
              if (
                !confirm(
                  `Enable CompassMot compensation on this vehicle? Writes ${JSON.stringify(values)} (backend readback-verifies each value).`,
                )
              )
                return;
              await onEnableCompensation(values);
              setEnableNote(
                'Compensation parameters written and readback-verified. Reboot the vehicle first if the firmware requires it, then start CompassMot vehicle-side.',
              );
            }}
          >
            Enable compensation parameters
          </button>
          {enableNote && <p>{enableNote}</p>}
        </div>
      )}
      <button type="button" disabled={!canStart} onClick={() => onStart?.(motorsAuthorized, propsRemoved)}>
        Start CompassMot session
      </button>
      <p>
        This GCS never sends a CompassMot motor-start command: after starting a session you start CompassMot
        vehicle-side with propellers off, and the session records COMPASSMOT_STATUS. The enable step above only
        writes the reported COMPASS_PMOT_EN/COMPASS_MOTCT parameters (bundled-metadata enums, readback-verified);
        it does not spin motors. Confirm progress/completion or cancel from the calibration session banner above.
        The standard compass calibration is not a substitute.
      </p>
      {session && (
        <p>
          Session: {session.state} · samples recorded: {session.compassMotSamples ?? 0} · status {status.phase} —{' '}
          {status.reason}
          {session.operatorPrompt ? ' ' + session.operatorPrompt : ''}
          {latest
            ? ` Current ${latest.current} A, throttle ${latest.throttle}, interference ${latest.interference}, compensation ${latest.compensationX}/${latest.compensationY}/${latest.compensationZ}.`
            : ' No COMPASSMOT_STATUS samples recorded yet.'}
        </p>
      )}
    </details>
  );
}