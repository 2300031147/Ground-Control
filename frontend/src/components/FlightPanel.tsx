import type { Fields } from '../contracts.ts';
import type { Vehicle, Snapshot } from '../contracts.ts';
import { gcsApi } from '../api/gcsClient.ts';
import React, { useState } from 'react';
import { current } from '../api/useFlightData.ts';
import { joystickService } from '../api/joystickService.ts';
import { auth, fmt, vehicle, useTask, Fields as FieldEditor } from './Tools.tsx';
import { evaluateFlightReadiness } from '../planning/flightReadiness.ts';
import { flightModeOptions, flightModeAvailabilityReason } from '../planning/flightModeOptions.ts';
import { bearingBetween, distance } from '../planning/mission.ts';
import {
  evaluateFollowMe,
  startOperatorPositionWatch,
  type OperatorFix,
  type OperatorWatchHandle,
} from '../planning/followMe.ts';
import {
  DEFAULT_CHECKLIST_CONFIG,
  evaluateChecklist,
  automatedChecks,
  computeConfigFingerprint,
  normalizeChecklistConfig,
  type ChecklistConfig,
  type ManualConfirmation,
} from '../planning/preflightChecklist.ts';
import { vehicleSessionKey } from '../planning/vehicleSession.ts';
import { resolveBatterySelection } from '../planning/multiBattery.ts';
import {
  acknowledgeRule,
  evaluateWarningRules,
  evaluateMessageRules,
  isMandatoryRule,
  validateWarningRules,
  type TelemetrySample,
  type WarningComparator,
  type WarningRule,
  type WarningSeverity,
} from '../planning/checklistWarnings.ts';
import MissionRecoveryPanel from './flight/MissionRecoveryPanel.tsx';
import CameraPoiPanel from './flight/CameraPoiPanel.tsx';
import OrbitControlPanel from './flight/OrbitControlPanel.tsx';

const WARNING_RULES_KEY = 'aerovhyn.warningRules.v1';
const checklistSettingsStorageName = 'aerovhyn.checklistConfig.v1';
const batterySelectionStorage = 'aerovhyn.batterySelection.v1';
function loadBatterySelection(): number | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(batterySelectionStorage) ?? 'null');
    return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : null;
  } catch {
    return null;
  }
}
function loadChecklistConfig(): ChecklistConfig {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(checklistSettingsStorageName) ?? 'null');
    return normalizeChecklistConfig(raw);
  } catch {
    return DEFAULT_CHECKLIST_CONFIG;
  }
}
function loadWarningRules(): WarningRule[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(WARNING_RULES_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is WarningRule =>
        !!r &&
        typeof r === 'object' &&
        typeof (r as WarningRule).id === 'string' &&
        typeof (r as WarningRule).metric === 'string' &&
        typeof (r as WarningRule).message === 'string' &&
        Number.isFinite((r as WarningRule).threshold),
    );
  } catch {
    return [];
  }
}

// Track the last seen vehicle session across FlightPanel remounts so a
// map pick left over in App.tsx from a previous aircraft is ignored until
// a new pick arrives for the active controller session (Task 051).
let lastGotoSessionKey: string | null = null;
let ignoredGotoPickAtMs: number | null = null;

interface ModeRequestState {
  requestedMode: string;
  previousMode: string | null;
  requestedAtMs: number;
  status: 'pending' | 'confirmed' | 'unconfirmed' | 'rejected';
  detail: string;
  sessionKey: string;
}

const MODE_CONFIRM_TIMEOUT_MS = 5_000;

interface FlightPanelProps {
  flightCommands?: boolean;
  controller: Vehicle | null | undefined;
  snap: Snapshot | null;
  online: boolean;
  warnings: any;
  prefs: Fields;
  fix: any;
  gotoPick?: { latDeg: number; lonDeg: number; atMs: number } | null;
}

export default function FlightPanel({ flightCommands, controller, snap, online, warnings, prefs, fix, gotoPick }: FlightPanelProps) {
  const { run, busy, feedback } = useTask();
  const id = controller?.identity.vehicleKey;
  const sessionKey = vehicleSessionKey(id, controller?.firstSeenAtMs);
  if (sessionKey && lastGotoSessionKey !== sessionKey) {
    if (lastGotoSessionKey !== null && gotoPick) {
      ignoredGotoPickAtMs = gotoPick.atMs;
    }
    lastGotoSessionKey = sessionKey;
  }
  const freshGotoPick =
    gotoPick &&
    gotoPick.atMs !== ignoredGotoPickAtMs &&
    (typeof controller?.firstSeenAtMs !== 'number' || gotoPick.atMs >= controller.firstSeenAtMs)
      ? gotoPick
      : null;

  const [cameraTarget, selectCamera] = useState(1);
  const [manager, selectManager] = useState(1);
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
  const [jsState, setJsState] = useState(() => joystickService.getState());
  React.useEffect(() => joystickService.subscribe(setJsState), []);
  const liveModeName =
    typeof snap?.flight?.modeName === 'string' && snap.flight.modeName.trim()
      ? snap.flight.modeName.trim()
      : null;
  const liveModeNameRef = React.useRef<string | null>(liveModeName);
  liveModeNameRef.current = liveModeName;
  const [mode, setMode] = useState('');
  const [speedMs, setSpeedMs] = useState('5');
  const [headingDeg, setHeadingDeg] = useState('0');
  const [headingSpeed, setHeadingSpeed] = useState('45');
  const [headingDir, setHeadingDir] = useState<'1' | '-1'>('1');
  const [headingRelative, setHeadingRelative] = useState(false);
  const [gimbalPitch, setGimbalPitch] = useState('-90');
  const [gimbalYaw, setGimbalYaw] = useState('0');
  const [modeRequest, setModeRequest] = useState<ModeRequestState | null>(null);
  const [target, setTarget] = useState({ latDeg: NaN, lonDeg: NaN, altM: NaN });
  const lastAppliedGotoAtRef = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (freshGotoPick && freshGotoPick.atMs !== lastAppliedGotoAtRef.current) {
      lastAppliedGotoAtRef.current = freshGotoPick.atMs;
      setTarget((t) => ({ ...t, latDeg: freshGotoPick.latDeg, lonDeg: freshGotoPick.lonDeg }));
    }
  }, [freshGotoPick]);
  const [operatorFix, setOperatorFix] = useState<OperatorFix | null>(null);
  const [followWatching, setFollowWatching] = useState(false);
  const [followWatchError, setFollowWatchError] = useState('');
  const [followStreaming, setFollowStreaming] = useState(false);
  const [followNote, setFollowNote] = useState('');
  const [followStopError, setFollowStopError] = useState('');
  const followWatchRef = React.useRef<OperatorWatchHandle | null>(null);
  const stopOperatorWatch = React.useCallback(() => {
    if (followWatchRef.current) {
      followWatchRef.current.stop();
      followWatchRef.current = null;
    }
    setFollowWatching(false);
  }, []);
  React.useEffect(() => () => stopOperatorWatch(), [stopOperatorWatch]);
  const followFixRef = React.useRef<OperatorFix | null>(null);
  followFixRef.current = operatorFix;
  const followAltRef = React.useRef<number | null>(null);
  const [warningRules, setWarningRules] = useState<WarningRule[]>(loadWarningRules);
  const [warningAcks, setWarningAcks] = useState<Set<string>>(new Set());
  const [warningSamples, setWarningSamples] = useState<TelemetrySample[]>([]);
  const lastWarningSampleAt = React.useRef<number | null>(null);
  const [confirmations, setConfirmations] = useState<Record<string, ManualConfirmation>>({});
  const [checklistConfig, setChecklistConfig] = useState<ChecklistConfig>(loadChecklistConfig);
  const [batteryChoice, setBatteryChoice] = useState<number | null>(loadBatterySelection);
  const [wmMetric, setWmMetric] = useState('battery.voltageV');
  const [wmComparator, setWmComparator] = useState<WarningComparator>('<');
  const [wmThreshold, setWmThreshold] = useState('');
  const [wmSeverity, setWmSeverity] = useState<WarningSeverity>('warning');
  const [wmDurationS, setWmDurationS] = useState('');
  const [wmMessage, setWmMessage] = useState('');
  const [wmSource, setWmSource] = useState<'telemetry' | 'message'>('telemetry');
  const [wmPattern, setWmPattern] = useState('');
  const aircraftPos = current(snap?.flight.globalPosition);
  followAltRef.current = typeof aircraftPos?.altMslM === 'number' ? aircraftPos.altMslM : null;
  const followVehicleKey = id;
  React.useEffect(() => {
    if (!followStreaming || !followVehicleKey) return;
    let stopped = false;
    const tick = async () => {
      const fixNow = followFixRef.current;
      const ev = evaluateFollowMe({ fix: fixNow, nowMs: Date.now() });
      const altNow =
        fixNow && typeof fixNow.altitudeM === 'number' && Number.isFinite(fixNow.altitudeM)
          ? fixNow.altitudeM
          : followAltRef.current;
      if (!ev.canStart || !fixNow || altNow == null) {
        if (!stopped) {
          stopped = true;
          setFollowStreaming(false);
          setFollowNote(
            'Follow streaming stopped: ' +
              (ev.reasons.join(' ') || 'aircraft altitude unavailable for the follow target.'),
          );
        }
        return;
      }
      try {
        await vehicle(followVehicleKey, 'flight/follow-target', {
          latDeg: fixNow.latDeg,
          lonDeg: fixNow.lonDeg,
          altM: altNow,
          timestampMs: fixNow.timestampMs ?? Date.now(),
          auth,
        });
      } catch (err) {
        if (!stopped) {
          stopped = true;
          setFollowStreaming(false);
          setFollowNote('Follow streaming stopped: ' + (err instanceof Error ? err.message : 'send failed'));
        }
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 1000);
    return () => clearInterval(timer);
  }, [followStreaming, followVehicleKey, sessionKey]);
  const gps = current(snap?.gps?.[0]),
    hud = current(snap?.flight.vfrHud),
    v = current(snap?.vibration);
  const batteryReadings = snap?.batteries as Record<number, Record<string, any>> | undefined;
  const batterySelection = resolveBatterySelection(batteryReadings, batteryChoice);
  const bat = current(batterySelection.measurement);
  const primaryBat = current(batteryReadings?.[0]) ?? current(batterySelection.measurement);
  const warningMetricValues: { id: string; label: string; value: number | null }[] = [
    { id: 'battery.voltageV', label: 'Battery voltage (V)', value: typeof bat?.voltageV === 'number' ? bat.voltageV : null },
    { id: 'battery.currentA', label: 'Battery current (A)', value: typeof bat?.currentA === 'number' ? bat.currentA : null },
    { id: 'gps.satellitesVisible', label: 'GPS satellites visible', value: typeof gps?.satellitesVisible === 'number' ? gps.satellitesVisible : null },
    { id: 'gps.hdop', label: 'GPS HDOP', value: typeof gps?.hdop === 'number' ? gps.hdop : null },
    { id: 'flight.climbMS', label: 'Vertical speed (m/s)', value: typeof hud?.climbMS === 'number' ? hud.climbMS : null },
    { id: 'flight.altitudeMslM', label: 'Altitude MSL (m)', value: typeof aircraftPos?.altMslM === 'number' ? aircraftPos.altMslM : null },
    { id: 'link.heartbeatAgeMs', label: 'Link heartbeat age (ms)', value: typeof controller?.heartbeatAgeMs === 'number' ? controller.heartbeatAgeMs : null },
    { id: 'link.packetLossPct', label: 'Link packet loss (%)', value: typeof controller?.packetLossPct === 'number' ? controller.packetLossPct : null },
    {
      id: 'vibration.max',
      label: 'Vibration max axis',
      value: (() => {
        const axes = [v?.vibrationX, v?.vibrationY, v?.vibrationZ].filter(
          (x): x is number => typeof x === 'number' && Number.isFinite(x),
        );
        return axes.length ? Math.max(...axes) : null;
      })(),
    },
  ];
  const prevSessionKeyRef = React.useRef<string | null>(sessionKey);
  React.useEffect(() => {
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey;
      // Isolate all per-aircraft drafts and state strictly by full vehicleSessionKey (Task 064).
      stopOperatorWatch();
      lastAppliedGotoAtRef.current = null;
      lastWarningSampleAt.current = null;
      announcedWarnings.current = new Set();
      setMission([]);
      setSelected(0);
      setMode('');
      setModeRequest(null);
      setTarget({ latDeg: NaN, lonDeg: NaN, altM: NaN });
      setOperatorFix(null);
      setFollowStreaming(false);
      setFollowNote('');
      setFollowWatchError('');
      setFollowStopError('');
      selectCamera(1);
      selectManager(1);
      setConfirmations({});
      setWarningSamples([]);
      setWarningAcks(new Set());
    }
  }, [sessionKey, stopOperatorWatch]);
  // Reconcile pending flight mode request against live heartbeat telemetry (Task 056).
  React.useEffect(() => {
    if (!modeRequest) return;
    if (modeRequest.sessionKey !== sessionKey) {
      setModeRequest(null);
      return;
    }
    if (modeRequest.status !== 'pending') return;
    if (liveModeName && liveModeName.toUpperCase() === modeRequest.requestedMode.toUpperCase()) {
      setModeRequest((cur) =>
        cur && cur.requestedAtMs === modeRequest.requestedAtMs && cur.status === 'pending'
          ? { ...cur, status: 'confirmed', detail: `Confirmed by telemetry: ${liveModeName}` }
          : cur,
      );
      return;
    }
    const elapsed = Date.now() - modeRequest.requestedAtMs;
    const waitMs = Math.max(0, MODE_CONFIRM_TIMEOUT_MS - elapsed);
    const timer = setTimeout(() => {
      const observed = liveModeNameRef.current;
      setModeRequest((cur) => {
        if (!cur || cur.requestedAtMs !== modeRequest.requestedAtMs || cur.status !== 'pending') return cur;
        if (observed && observed.toUpperCase() === cur.requestedMode.toUpperCase()) {
          return { ...cur, status: 'confirmed', detail: `Confirmed by telemetry: ${observed}` };
        }
        return {
          ...cur,
          status: 'unconfirmed',
          detail: `Requested ${cur.requestedMode}, but telemetry still reports ${observed ?? 'unknown'} after ${Math.round(MODE_CONFIRM_TIMEOUT_MS / 1000)} s.`,
        };
      });
    }, waitMs);
    return () => clearTimeout(timer);
  }, [modeRequest, liveModeName, sessionKey]);
  React.useEffect(() => {
    const at = snap?.capturedAtMs;
    if (typeof at !== 'number' || lastWarningSampleAt.current === at) return;
    lastWarningSampleAt.current = at;
    const fresh = warningMetricValues.flatMap((m) =>
      m.value != null && Number.isFinite(m.value) ? [{ metric: m.id, value: m.value, timestampMs: at }] : [],
    );
    if (fresh.length) setWarningSamples((prev) => [...prev, ...fresh].slice(-600));
    // warningMetricValues is rebuilt each render from the latest snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap?.capturedAtMs]);
  const warningInstances = [
    ...evaluateWarningRules(warningRules, warningSamples, warningAcks),
    ...evaluateMessageRules(
      warningRules,
      (snap?.recentStatusTexts ?? []).map((m) => ({ text: m.text, timestampMs: m.receivedAtMs })),
      warningAcks,
    ),
  ];
  const [warningAudio, setWarningAudio] = useState(() => {
    try { return localStorage.getItem('aerovhyn.warningAudio.v1') !== 'off'; } catch { return true; }
  });
  const announcedWarnings = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    if (!warningAudio) return;
    const fresh = warningInstances.filter(
      (i) => i.state === 'active' && !announcedWarnings.current.has(`${i.ruleId}@${i.sinceMs ?? ''}`) &&
        warningRules.find((r) => r.id === i.ruleId)?.audio !== false,
    );
    if (!fresh.length) return;
    for (const i of fresh) announcedWarnings.current.add(`${i.ruleId}@${i.sinceMs ?? ''}`);
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      if (ctx.state === 'suspended') void ctx.resume();
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = fresh.some((i) => i.severity === 'critical') ? 880 : 660;
      const gain = ctx.createGain();
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
      osc.onended = () => void ctx.close().catch(() => undefined);
    } catch { /* audio is best-effort; visual warnings remain authoritative */ }
    // warningInstances is rebuilt each render from latest samples/messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warningInstances, warningAudio]);
  const saveWarningRules = (next: WarningRule[]) => {
    setWarningRules(next);
    try {
      localStorage.setItem(WARNING_RULES_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable; rules remain for this session */
    }
  };
  const ready = online && controller?.identity.trusted && snap && controller.heartbeatAgeMs < 3000;
  const armed = controller?.armed;
  const configFingerprint = computeConfigFingerprint(snap?.parameters);
  const readiness = evaluateFlightReadiness({
    armed,
    systemHealth: snap?.systemHealth,
    recentStatusTexts: snap?.recentStatusTexts ?? [],
    nowMs: snap?.capturedAtMs ?? Date.now(),
    estimator: snap?.estimator,
    rcChannels: snap?.rcChannels,
    parameters: snap?.parameters,
    firmwareFamily: controller?.identity.firmwareFamily,
    mavType: controller?.identity.mavType,
  });
  const checklistIdentity = controller
    ? { vehicleKey: controller.identity.vehicleKey, firstSeenAtMs: controller.firstSeenAtMs }
    : null;
  const allAutomated = automatedChecks({
    ready: !!ready,
    readiness,
    gps: gps ?? null,
    battery: primaryBat ?? null,
    evidenceAtMs: snap?.capturedAtMs ?? null,
    systemHealth: snap?.systemHealth,
    estimator: snap?.estimator,
    rcChannels: snap?.rcChannels,
    parameters: snap?.parameters,
    recentStatusTexts: snap?.recentStatusTexts ?? [],
    nowMs: snap?.capturedAtMs ?? Date.now(),
    firmwareFamily: controller?.identity.firmwareFamily,
    mavType: controller?.identity.mavType,
  });
  const checklist = evaluateChecklist({
    identity: checklistIdentity,
    confirmations,
    heartbeatAgeMs: controller?.heartbeatAgeMs,
    armed,
    nowMs: Date.now(),
    configFingerprint,
    automated: allAutomated,
    manualItems: checklistConfig.manualItems,
    automatedCheckIds: checklistConfig.automatedCheckIds,
  });
  React.useEffect(() => {
    if (checklist.confirmations !== confirmations) setConfirmations(checklist.confirmations);
  }, [checklist.confirmations, confirmations]);
  const updateChecklistConfig = (next: ChecklistConfig) => {
    const normalized = normalizeChecklistConfig(next);
    setChecklistConfig(normalized);
    try {
      localStorage.setItem(checklistSettingsStorageName, JSON.stringify(normalized));
    } catch {
      /* storage unavailable; configuration remains for this session */
    }
  };
  const toggleCheck = (itemId: string, checked: boolean) => {
    setConfirmations((old) => {
      const next = { ...old };
      if (checked && checklistIdentity)
        next[itemId] = {
          itemId,
          confirmedAtMs: Date.now(),
          identity: checklistIdentity,
          wasArmed: armed === true,
          evidenceAtMs: snap?.capturedAtMs ?? Date.now(),
          configFingerprint,
        };
      else delete next[itemId];
      return next;
    });
  };
  const pxQuad = controller?.identity.firmwareFamily === 'px4' && controller.identity.mavType === 2;
  const requestModeChange = async (requestedMode: string) => {
    const requestedAtMs = Date.now();
    const activeSession = sessionKey ?? '';
    const previousMode = liveModeNameRef.current;
    setModeRequest({
      requestedMode,
      previousMode,
      requestedAtMs,
      status: 'pending',
      detail: `Requested ${requestedMode}; awaiting heartbeat telemetry confirmation (currently ${previousMode ?? 'unknown'}).`,
      sessionKey: activeSession,
    });
    try {
      const resp = await vehicle(id, 'flight/mode', { mode: requestedMode, auth });
      if (resp && typeof resp === 'object' && 'accepted' in resp && resp.accepted === false) {
        const msg =
          ('message' in resp && String(resp.message)) ||
          ('resultName' in resp && String(resp.resultName)) ||
          'Controller rejected mode request';
        setModeRequest({
          requestedMode,
          previousMode,
          requestedAtMs,
          status: 'rejected',
          detail: `Mode ${requestedMode} rejected: ${msg}`,
          sessionKey: activeSession,
        });
        throw Error(msg);
      }
      const observed = liveModeNameRef.current;
      if (observed && observed.toUpperCase() === requestedMode.toUpperCase()) {
        setModeRequest({
          requestedMode,
          previousMode,
          requestedAtMs,
          status: 'confirmed',
          detail: `Confirmed by telemetry: ${observed}`,
          sessionKey: activeSession,
        });
        return `Mode confirmed by telemetry: ${observed}`;
      }
      return `Mode ${requestedMode} requested (awaiting telemetry confirmation; currently ${observed ?? 'unknown'})`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'mode request failed';
      setModeRequest((cur) =>
        cur && cur.requestedAtMs === requestedAtMs
          ? { ...cur, status: 'rejected', detail: `Mode ${requestedMode} failed: ${msg}` }
          : cur,
      );
      throw err;
    }
  };
  const verifyFreshController = async () => {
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
  };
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
      {(jsState.running || (jsState.stopReason && jsState.stopReason !== 'operator')) && (
        <div role="status" className={jsState.running ? 'warning' : undefined}>
          <span>
            Joystick:{' '}
            {jsState.running
              ? `Live (${jsState.vehicleKey}${jsState.deviceId ? ` · ${jsState.deviceId}` : ''})`
              : `Stopped (${jsState.stopReason}${jsState.lastError ? `: ${jsState.lastError}` : ''})`}
          </span>
          {jsState.running && (
            <>
              {' '}
              <button onClick={() => joystickService.stop('operator')}>Stop joystick</button>
            </>
          )}
        </div>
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
        {batterySelection.ids.length > 1 && (
          <label>
            Displayed battery{' '}
            <select
              aria-label="Displayed battery"
              value={batterySelection.selectedId ?? ''}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (!Number.isInteger(next) || next < 0) return;
                setBatteryChoice(next);
                try {
                  localStorage.setItem(batterySelectionStorage, JSON.stringify(next));
                } catch {
                  /* preference storage unavailable */
                }
              }}
            >
              {batterySelection.ids.map((batteryId) => (
                <option key={batteryId} value={batteryId}>
                  Battery {batteryId + 1}
                </option>
              ))}
            </select>{' '}
          </label>
        )}
        {batterySelection.selectedId !== null ? `Battery ${batterySelection.selectedId + 1}` : 'Battery'}{' '}
        {fmt(bat?.voltageV)} V · {fmt(bat?.currentA, 1)} A
        {typeof bat?.remainingPct === 'number' ? ` · ${fmt(bat.remainingPct, 0)}%` : ''}
        {batterySelection.ids.length > 1 && !bat ? ' · selected battery has no current data' : ''}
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
        <p>
          Pre-arm {readiness.state}
          {readiness.reasons.length ? ' · ' + readiness.reasons.join(' ') : ''}
        </p>
        <p>Vibration XYZ · {[v?.vibrationX, v?.vibrationY, v?.vibrationZ].map((x) => fmt(x)).join(' / ')}</p>
        {checklist.automated.map((c) => (
          <p key={c.id}>
            {c.label}: {c.state}
            {c.detail ? ' · ' + c.detail : ''}
          </p>
        ))}
        {checklist.manual.map((item) => (
          <label key={item.id}>
            <span>
              <input
                type="checkbox"
                checked={item.state.status === 'confirmed'}
                disabled={!ready || armed === true}
                onChange={(e) => toggleCheck(item.id, e.target.checked)}
              />{' '}
              {item.label}
              {item.state.status === 'confirmed'
                ? ' · confirmed ' + new Date(item.state.confirmedAtMs).toLocaleTimeString()
                : item.state.status === 'invalidated'
                  ? ' · invalidated (' + item.state.reason + ')'
                  : ''}
            </span>
          </label>
        ))}
        <details>
          <summary>Configure checklist</summary>
          {allAutomated.map((c) => (
            <label key={'cfg-auto-' + c.id}>
              <span>
                <input
                  type="checkbox"
                  checked={checklistConfig.automatedCheckIds.includes(c.id)}
                  onChange={(e) =>
                    updateChecklistConfig({
                      ...checklistConfig,
                      automatedCheckIds: e.target.checked
                        ? [...checklistConfig.automatedCheckIds, c.id]
                        : checklistConfig.automatedCheckIds.filter((id) => id !== c.id),
                    })
                  }
                />{' '}
                {c.label}
              </span>
            </label>
          ))}
          {DEFAULT_CHECKLIST_CONFIG.manualItems.map((item) => (
            <label key={'cfg-manual-' + item.id}>
              <span>
                <input
                  type="checkbox"
                  checked={checklistConfig.manualItems.some((m) => m.id === item.id)}
                  onChange={(e) =>
                    updateChecklistConfig({
                      ...checklistConfig,
                      manualItems: e.target.checked
                        ? [...checklistConfig.manualItems, item]
                        : checklistConfig.manualItems.filter((m) => m.id !== item.id),
                    })
                  }
                />{' '}
                {item.label}
              </span>
            </label>
          ))}
          <button type="button" onClick={() => updateChecklistConfig(DEFAULT_CHECKLIST_CONFIG)}>
            Reset checklist
          </button>
        </details>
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
            typeof armed === 'boolean' && (armed || readiness.canArm),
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
            <MissionRecoveryPanel
              id={id}
              controller={controller}
              snap={snap}
              mission={mission}
              selected={selected}
              armed={armed}
              ready={!!ready}
              busy={busy}
              flightCommands={flightCommands}
              run={run}
            />
          </>}
        </details>
        {(() => {
          const currentMode = liveModeName;
          const options = flightModeOptions({
            firmwareFamily: controller?.identity.firmwareFamily,
            mavType: controller?.identity.mavType,
            currentMode,
          });
          const unavailable = flightModeAvailabilityReason({
            firmwareFamily: controller?.identity.firmwareFamily,
            mavType: controller?.identity.mavType,
          });
          return (
            <>
              <label>
                Flight mode{currentMode ? ' · current: ' + currentMode : ''}
                <select
                  aria-label="Flight mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  disabled={options.length === 0}
                >
                  <option value="">Select a mode…</option>
                  {options.map((o) => (
                    <option key={o.name} value={o.name}>
                      {o.name}
                      {o.name === currentMode ? ' (current)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {unavailable && <small>{unavailable}</small>}
              <button
                disabled={!ready || busy || !mode || flightCommands !== true}
                onClick={() =>
                  run(async () => {
                    if (!confirm(`Set mode · ${id}\n${JSON.stringify({ mode })}\nSend this command to the vehicle?`))
                      return;
                    await verifyFreshController();
                    return requestModeChange(mode);
                  })
                }
              >
                Set mode
              </button>
              {modeRequest && (
                <p
                  role={modeRequest.status === 'rejected' || modeRequest.status === 'unconfirmed' ? 'alert' : 'status'}
                  className={modeRequest.status === 'unconfirmed' || modeRequest.status === 'rejected' ? 'warning' : undefined}
                >
                  {modeRequest.status === 'confirmed'
                    ? `Mode confirmed: ${modeRequest.detail}`
                    : modeRequest.status === 'pending'
                      ? `Mode pending: ${modeRequest.detail}`
                      : modeRequest.status === 'unconfirmed'
                        ? `Mode unconfirmed: ${modeRequest.detail}`
                        : modeRequest.detail}
                </p>
              )}
            </>
          );
        })()}
        <details>
          <summary>Warning rules</summary>
          <p>
            Operator-configured warnings for this vehicle: telemetry thresholds, controller-message patterns and
            link conditions (heartbeat age, packet loss). Critical rules are mandatory: they cannot be disabled or
            acknowledged away. Rules persist in this browser only.
          </p>
          <label>
            <input
              type="checkbox"
              checked={warningAudio}
              onChange={(e) => {
                setWarningAudio(e.target.checked);
                try { localStorage.setItem('aerovhyn.warningAudio.v1', e.target.checked ? 'on' : 'off'); } catch { /* storage unavailable */ }
              }}
            />{' '}
            Audio alert on new active warnings
          </label>
          {warningInstances.map((inst) => {
            const rule = warningRules.find((r) => r.id === inst.ruleId);
            return (
              <div className="tool-row" key={inst.ruleId + '@' + String(inst.sinceMs)}>
                <span>
                  [{inst.state}] {inst.message} ({inst.metric} = {inst.value ?? '—'}, {inst.severity})
                </span>
                {inst.canAcknowledge && rule && (
                  <button onClick={() => setWarningAcks((prev) => acknowledgeRule(prev, rule, inst.sinceMs))}>
                    Acknowledge
                  </button>
                )}
              </div>
            );
          })}
          {warningRules.map((r) => {
            const mandatory = isMandatoryRule(r);
            return (
              <div className="tool-row" key={r.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={r.enabled !== false}
                    disabled={mandatory}
                    onChange={(e) =>
                      saveWarningRules(warningRules.map((x) => (x.id === r.id ? { ...x, enabled: e.target.checked } : x)))
                    }
                  />{' '}
                  {r.source === 'message' ? `message contains "${r.pattern ?? ''}"` : `${r.metric} ${r.comparator} ${r.threshold}`}
                  {r.durationMs ? ` for ${r.durationMs} ms` : ''} · {r.severity}
                  {mandatory ? ' · mandatory' : ''} — {r.message}
                </label>
                <button onClick={() => saveWarningRules(warningRules.filter((x) => x.id !== r.id))}>Delete</button>
              </div>
            );
          })}
          <div className="tool-row">
            <select aria-label="Warning source" value={wmSource} onChange={(e) => setWmSource(e.target.value as 'telemetry' | 'message')}>
              <option value="telemetry">Telemetry / link metric</option>
              <option value="message">Controller message</option>
            </select>
            {wmSource === 'message' ? (
              <input
                aria-label="Warning message pattern"
                type="text"
                placeholder="Message contains…"
                value={wmPattern}
                onChange={(e) => setWmPattern(e.target.value)}
              />
            ) : (
            <select aria-label="Warning metric" value={wmMetric} onChange={(e) => setWmMetric(e.target.value)}>
              {warningMetricValues.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            )}
            <select
              aria-label="Warning comparator"
              value={wmComparator}
              onChange={(e) => setWmComparator(e.target.value as WarningComparator)}
            >
              {(['<', '<=', '>', '>=', '==', '!='] as WarningComparator[]).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              aria-label="Warning threshold"
              type="number"
              placeholder="Threshold"
              value={wmThreshold}
              onChange={(e) => setWmThreshold(e.target.value)}
            />
            <select
              aria-label="Warning severity"
              value={wmSeverity}
              onChange={(e) => setWmSeverity(e.target.value as WarningSeverity)}
            >
              {(['info', 'warning', 'critical'] as WarningSeverity[]).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              aria-label="Warning duration seconds"
              type="number"
              placeholder="Duration s (optional)"
              value={wmDurationS}
              onChange={(e) => setWmDurationS(e.target.value)}
            />
            <input
              aria-label="Warning message"
              type="text"
              placeholder="Message"
              value={wmMessage}
              onChange={(e) => setWmMessage(e.target.value)}
            />
            <button
              disabled={!wmMessage.trim() || (wmSource === 'message' ? !wmPattern.trim() : !Number.isFinite(Number(wmThreshold)) || wmThreshold === '')}
              onClick={() =>
                run(async () => {
                  const durationS = wmDurationS === '' ? undefined : Number(wmDurationS);
                  if (durationS !== undefined && (!Number.isFinite(durationS) || durationS < 0))
                    throw Error('Duration must be a non-negative number of seconds');
                  const rule: WarningRule = wmSource === 'message'
                    ? {
                        id: `wm-${Date.now()}`, source: 'message', pattern: wmPattern.trim(),
                        metric: 'message', comparator: '==', threshold: 0,
                        severity: wmSeverity,
                        ...(durationS ? { durationMs: Math.round(durationS * 1000) } : {}),
                        message: wmMessage.trim(),
                      }
                    : {
                        id: `wm-${Date.now()}`,
                        metric: wmMetric,
                        comparator: wmComparator,
                        threshold: Number(wmThreshold),
                        severity: wmSeverity,
                        ...(durationS ? { durationMs: Math.round(durationS * 1000) } : {}),
                        message: wmMessage.trim(),
                      };
                  const verdict = validateWarningRules([...warningRules, rule]);
                  if (verdict.errors.length) throw Error(verdict.errors.join(' '));
                  saveWarningRules([...warningRules, rule]);
                  return 'Warning rule added';
                })
              }
            >
              Add rule
            </button>
          </div>
        </details>
        <FieldEditor values={target} change={setTarget} />
        {action(
          pxQuad ? 'Take off · metres above launch' : 'Take off · firmware altitude',
          'flight/takeoff',
          { altitudeM: target.altM, ...(pxQuad ? { reference: 'above-launch' } : {}) },
          armed === true && !!fix && target.altM > 0 && (!pxQuad || snap?.flight?.landedState === 1),
        )}
        {aircraftPos && Number.isFinite(target.latDeg) && Number.isFinite(target.lonDeg) && (
          <p>
            Go To preview: {distance(aircraftPos, target).toFixed(0)} m away, bearing{' '}
            {bearingBetween(aircraftPos, target).toFixed(0)}°. Altitude is sent in the firmware frame
            used by the existing Go To action; confirm coordinates before sending.
          </p>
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
        {action(
          'Point at target · ROI',
          'flight/roi',
          target,
          armed === true &&
            !!fix &&
            Number.isFinite(target.altM) &&
            target.altM >= -500 &&
            target.altM <= 20000 &&
            Math.abs(target.latDeg) <= 90 &&
            Math.abs(target.lonDeg) <= 180,
        )}
        {action('Clear ROI', 'flight/roi/clear', {}, armed === true)}
        <div className="tool-row">
          <label>
            Speed (m/s){' '}
            <input
              aria-label="Target speed"
              type="number"
              min={0.1}
              max={100}
              step={0.5}
              value={speedMs}
              onChange={(e) => setSpeedMs(e.target.value)}
            />
          </label>
          {action(
            'Change speed',
            'flight/speed',
            { speedMs: Number(speedMs) },
            armed === true && Number.isFinite(Number(speedMs)) && Number(speedMs) >= 0.1 && Number(speedMs) <= 100,
          )}
        </div>
        <div className="tool-row">
          <label>
            Heading (°){' '}
            <input
              aria-label="Target heading"
              type="number"
              min={0}
              max={360}
              step={1}
              value={headingDeg}
              onChange={(e) => setHeadingDeg(e.target.value)}
            />
          </label>
          <label>
            Turn rate (°/s){' '}
            <input
              aria-label="Heading turn rate"
              type="number"
              min={1}
              max={360}
              step={1}
              value={headingSpeed}
              onChange={(e) => setHeadingSpeed(e.target.value)}
            />
          </label>
          <label>
            Direction{' '}
            <select aria-label="Heading direction" value={headingDir} onChange={(e) => setHeadingDir(e.target.value as '1' | '-1')}>
              <option value="1">Clockwise</option>
              <option value="-1">Counter-clockwise</option>
            </select>
          </label>
          <label>
            <input type="checkbox" checked={headingRelative} onChange={(e) => setHeadingRelative(e.target.checked)} /> Relative
          </label>
          {action(
            'Set heading',
            'flight/heading',
            { angleDeg: Number(headingDeg), speedDps: Number(headingSpeed), direction: Number(headingDir), relative: headingRelative },
            armed === true &&
              Number.isFinite(Number(headingDeg)) && Number(headingDeg) >= 0 && Number(headingDeg) <= 360 &&
              Number.isFinite(Number(headingSpeed)) && Number(headingSpeed) >= 1 && Number(headingSpeed) <= 360,
          )}
        </div>
        <div className="tool-row">
          {action('Home · vehicle position', 'flight/set-home', { useCurrent: true }, !!fix)}
          {action(
            'Home · map target',
            'flight/set-home',
            { useCurrent: false, latDeg: target.latDeg, lonDeg: target.lonDeg, altM: 0 },
            !!fix &&
              Number.isFinite(target.latDeg) &&
              Number.isFinite(target.lonDeg) &&
              Math.abs(target.latDeg) <= 90 &&
              Math.abs(target.lonDeg) <= 180,
          )}
        </div>
        <div className="tool-row">
          {action('Enable fence', 'flight/fence', { enabled: true })}
          {action('Disable fence', 'flight/fence', { enabled: false })}
        </div>
        <div className="tool-row">
          <label>
            Gimbal pitch (°){' '}
            <input
              aria-label="Gimbal pitch"
              type="number"
              min={-180}
              max={180}
              step={1}
              value={gimbalPitch}
              onChange={(e) => setGimbalPitch(e.target.value)}
            />
          </label>
          <label>
            Yaw (°){' '}
            <input
              aria-label="Gimbal yaw"
              type="number"
              min={-180}
              max={180}
              step={1}
              value={gimbalYaw}
              onChange={(e) => setGimbalYaw(e.target.value)}
            />
          </label>
          {action(
            'Point gimbal',
            'flight/gimbal',
            { pitchDeg: Number(gimbalPitch), rollDeg: 0, yawDeg: Number(gimbalYaw) },
            Number.isFinite(Number(gimbalPitch)) &&
              Number(gimbalPitch) >= -180 &&
              Number(gimbalPitch) <= 180 &&
              Number.isFinite(Number(gimbalYaw)) &&
              Number(gimbalYaw) >= -180 &&
              Number(gimbalYaw) <= 180,
          )}
        </div>
        <div className="tool-row">
          {action('VTOL → Multicopter', 'flight/vtol', { state: 'mc' }, armed === true)}
          {action('VTOL → Fixed wing', 'flight/vtol', { state: 'fw' }, armed === true)}
        </div>
      </details>
      <CameraPoiPanel
        id={id}
        sessionKey={sessionKey}
        snap={snap}
        online={online}
        busy={busy}
        cameraTarget={cameraTarget}
        onSelectCamera={selectCamera}
        manager={manager}
        onSelectManager={selectManager}
        aircraftPos={aircraftPos}
        freshGotoPick={freshGotoPick}
        action={action}
        run={run}
      >
        <OrbitControlPanel
          id={id}
          sessionKey={sessionKey}
          controller={controller}
          snap={snap}
          liveModeName={liveModeName}
          aircraftPos={aircraftPos}
          freshGotoPick={freshGotoPick}
          armed={armed}
          fix={fix}
          ready={!!ready}
          busy={busy}
          flightCommands={flightCommands}
          run={run}
          verifyFreshController={verifyFreshController}
          requestModeChange={requestModeChange}
        />
        <div className="tool-row">
            <button
              disabled={!online || followWatching}
              onClick={() => {
                stopOperatorWatch();
                setFollowWatchError('');
                setFollowStopError('');
                setFollowNote('Starting continuous operator position watch…');
                const handle = startOperatorPositionWatch(
                  typeof navigator !== 'undefined' ? navigator.geolocation : null,
                  {
                    onFix: (nextFix) => {
                      setOperatorFix(nextFix);
                      setFollowWatchError('');
                    },
                    onError: (msg) => {
                      followWatchRef.current = null;
                      setFollowWatching(false);
                      setFollowWatchError(msg);
                      setFollowNote('Operator GPS watch stopped: ' + msg);
                    },
                  },
                );
                if (handle.isActive()) {
                  followWatchRef.current = handle;
                  setFollowWatching(true);
                  setFollowNote('Watching operator position continuously.');
                }
              }}
            >
              Start operator GPS
            </button>
            <button
              disabled={!followWatching}
              onClick={() => {
                stopOperatorWatch();
                setFollowNote('Operator GPS watch stopped by operator.');
              }}
            >
              Stop operator GPS
            </button>
          </div>
          {followWatchError && <p role="alert" className="warning">{followWatchError}</p>}
          {(() => {
            const evaluation = evaluateFollowMe({ fix: operatorFix, nowMs: Date.now() });
            const ardu = controller?.identity.firmwareFamily === 'ardupilot';
            const px4 = controller?.identity.firmwareFamily === 'px4';
            const followModeAvail = flightModeOptions({
              firmwareFamily: controller?.identity.firmwareFamily,
              mavType: controller?.identity.mavType,
              currentMode: liveModeName,
            }).some((o) => o.name === 'AUTO.FOLLOW_TARGET');
            const stopArduFollow = () =>
              run(async () => {
                // Always clear local watcher and streaming immediately before sending exit mode.
                stopOperatorWatch();
                setFollowStreaming(false);
                setFollowStopError('');
                try {
                  await verifyFreshController();
                  const msg = await requestModeChange('LOITER');
                  setFollowNote('Follow Me stop requested: ' + msg);
                  return msg;
                } catch (err) {
                  const reason = err instanceof Error ? err.message : 'mode exit failed';
                  const warning = `Operator GPS watch stopped, but failed to exit FOLLOW to LOITER: ${reason}. Aircraft may still be in FOLLOW mode — switch mode manually.`;
                  setFollowStopError(warning);
                  setFollowNote(warning);
                  throw Error(warning);
                }
              });
            return (
              <>
                <p>
                  Follow Me ({followWatching ? 'GPS watching' : 'GPS stopped'}):{' '}
                  {evaluation.canStart ? 'ready' : 'blocked'} —{' '}
                  {evaluation.reasons.join(' ') || 'fresh operator fix available.'}
                  {operatorFix
                    ? ` (acc ${fmt(operatorFix.accuracyM, 1)} m, age ${evaluation.ageMs != null ? Math.round(evaluation.ageMs) + ' ms' : '—'})`
                    : ''}
                  {ardu
                  ? ' ArduPilot: Start requests FOLLOW mode, then streams FOLLOW_TARGET position-only updates at the aircraft current altitude; streaming stops automatically when the operator fix goes stale.'
                  : px4
                      ? followModeAvail
                        ? ' PX4: Start requests AUTO.FOLLOW_TARGET mode, then streams FOLLOW_TARGET position-only updates at the aircraft current altitude; streaming stops automatically when the operator fix goes stale.'
                        : ' PX4 AUTO.FOLLOW_TARGET is not available for this vehicle profile.'
                      : ' Follow Me requires a known ArduPilot or PX4 vehicle.'}
                </p>
                {followStopError && <p role="alert" className="warning">{followStopError}</p>}
                {followNote && <p role="status">{followNote}</p>}
                {followStreaming && <p>Streaming FOLLOW_TARGET updates (1 s interval) while the operator fix stays fresh.</p>}
                {ardu && (
                  <div className="tool-row">
                    <button
                      disabled={!ready || busy || flightCommands !== true || !evaluation.canStart || armed !== true}
                      onClick={() =>
                        run(async () => {
                          if (!confirm(`Start Follow · ${id}\nRequest FOLLOW mode and stream operator position as FOLLOW_TARGET at the aircraft altitude?`)) return;
                          await verifyFreshController();
                          setFollowStopError('');
                          const msg = await requestModeChange('FOLLOW');
                          setFollowStreaming(true);
                          setFollowNote(msg + '; FOLLOW_TARGET streaming started.');
                          return 'ArduPilot Follow requested; streaming started';
                        })
                      }
                    >
                      Start Follow
                    </button>
                    <button
                      disabled={!ready || busy || flightCommands !== true || armed !== true}
                      onClick={() => {
                        if (!confirm(`Stop Follow · ${id}\nStop operator GPS watch and request LOITER mode?`)) {
                          stopOperatorWatch();
                          setFollowStreaming(false);
                          setFollowStopError('Operator GPS watch stopped locally; LOITER command was cancelled so the aircraft may still be in FOLLOW mode.');
                          return;
                        }
                        stopArduFollow();
                      }}
                    >
                      Stop Follow (Loiter)
                    </button>
                  </div>
                )}
                {px4 && (
                  <div className="tool-row">
                    <button
                      disabled={
                        !ready || busy || flightCommands !== true || !followModeAvail || !evaluation.canStart || armed !== true || !aircraftPos || followStreaming
                      }
                      onClick={() =>
                        run(async () => {
                          if (
                            !confirm(
                              `Start PX4 Follow Me · ${id}\nStreams your fresh operator position as FOLLOW_TARGET at the aircraft altitude.\nRequest AUTO.FOLLOW_TARGET mode on this vehicle?`,
                            )
                          )
                            return;
                          await verifyFreshController();
                          setFollowStopError('');
                          const msg = await requestModeChange('AUTO.FOLLOW_TARGET');
                          setFollowStreaming(true);
                          setFollowNote(msg + '; FOLLOW_TARGET streaming started.');
                          return 'PX4 Follow Me requested; streaming started';
                        })
                      }
                    >
                      Start Follow (PX4 stream)
                    </button>
                    <button
                      disabled={!followStreaming && !followWatching}
                      onClick={() => {
                        stopOperatorWatch();
                        setFollowStreaming(false);
                        setFollowNote(
                          'Follow streaming and operator GPS watch stopped by operator. The vehicle keeps its last target until you exit AUTO.FOLLOW_TARGET.',
                        );
                      }}
                    >
                      Stop Follow (stop stream)
                    </button>
                    <button
                      disabled={!ready || busy || flightCommands !== true || armed !== true || liveModeName !== 'AUTO.FOLLOW_TARGET'}
                      onClick={() =>
                        run(async () => {
                          stopOperatorWatch();
                          setFollowStreaming(false);
                          setFollowStopError('');
                          try {
                            await verifyFreshController();
                            const msg = await requestModeChange('AUTO.LOITER');
                            setFollowNote('Follow stream stopped; ' + msg);
                            return msg;
                          } catch (err) {
                            const reason = err instanceof Error ? err.message : 'mode exit failed';
                            const warning = `Follow stream stopped locally, but failed to exit AUTO.FOLLOW_TARGET to AUTO.LOITER: ${reason}.`;
                            setFollowStopError(warning);
                            setFollowNote(warning);
                            throw Error(warning);
                          }
                        })
                      }
                    >
                      Exit to AUTO.LOITER
                    </button>
                  </div>
                )}
              </>
            );
          })()}
      </CameraPoiPanel>
      {feedback}
    </div>
  );
}
