import { applyRegionalFormat } from './api/locale.ts';
import { MotorTestStatus, useControlStatus } from './components/MotorTestStatus.tsx';
import MapCompass from './components/MapCompass.tsx';
import MapInstrument from './components/MapInstrument.tsx';
import type { Fields, StatusText } from './contracts.ts';
import { transferLogs } from './api/logTransfer.ts';
import { retainLocalPolicy } from './planning/logRetention.ts';
import { Landscape } from './components/Landscape.tsx';
import { empty as emptyPlan } from './planning/mission.ts';
import { isLive } from './api/controllers.ts';
import Analyze from './components/Analyze.tsx';
import ReplayPage from './components/ReplayPage.tsx';
import Station from './components/Station.tsx';
import FlightPanel from './components/FlightPanel.tsx';
import { station } from './components/Tools.tsx';
import { cancelRates, current, useFlightData } from './api/useFlightData.ts';
import { joystickService } from './api/joystickService.ts';
import { remoteIdService } from './api/remoteIdService.ts';
import { partitionWarnings, acknowledgeWarnings } from './planning/alertState.ts';
import { unhealthyEnabledSensors } from './planning/flightReadiness.ts';
import {
  vehicleSessionKey,
  appendHistoryPoint,
  appendTrailPoint,
  type HistoryPoint,
  type TrailPoint,
} from './planning/vehicleSession.ts';
import React, { useCallback, useEffect, useState } from 'react';
import TopNavbar from './components/TopNavbar.tsx';
import DockingSidebar from './components/DockingSidebar.tsx';
import MapCanvas from './components/MapCanvas.tsx';
import TelemetryHudCard from './components/TelemetryHudCard.tsx';
import SpeedAltitudeChart from './components/SpeedAltitudeChart.tsx';
import MapControls from './components/MapControls.tsx';
import ConnectionDrawer from './components/ConnectionDrawer.tsx';
import SecondaryViews from './components/SecondaryViews.tsx';

import LoginModal, { loadOperatorSession } from './components/LoginModal.tsx';
import { useBackend } from './api/useBackend.ts';
import { gcsApi } from './api/gcsClient.ts';
const Planner = React.lazy(() => import('./components/Planner.tsx'));
const CalibrationDashboard = React.lazy(() => import('./components/CalibrationDashboard.tsx'));
const AntennaTracker = React.lazy(() => import('./components/AntennaTracker.tsx'));

// Initial map viewport only. Aircraft positions require a live GPS fix.
const activeSite = { lat: 21.1702, lon: 72.8311 };

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('aerovhyn_theme') || 'dark');
  const [activeTab, setActiveTab] = useState(
    window.location.hash === '#parameters' ? 'calibration' : 'mission',
  );
  const [setupSection, setSetupSection] = useState(
    window.location.hash === '#parameters' ? 'parameters' : 'accelerometer',
  );
  useEffect(() => {
    const showParams = activeTab === 'calibration' && setupSection === 'parameters';
    if (showParams || window.location.hash === '#parameters') {
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search + (showParams ? '#parameters' : ''),
      );
    }
  }, [activeTab, setupSection]);
  const [operatorSession, setOperatorSession] = useState(() => loadOperatorSession());
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Map view state
  const [zoom, setZoom] = useState(17);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [mapStyle, setMapStyle] = useState('satellite');
  const [showSurveyOverlay, setShowSurveyOverlay] = useState(false);

  const [history, setHistory] = useState<Fields[]>([]);
  // Backend connectivity & real MAVLink state
  const {
    backendStatus,
    links,
    liveVehicles,
    activeVehicleKey,
    setActiveVehicleKey,
    recordings,
    setRecordings,
    connectionVersion,
    reconnect,
    alerts,
    setAlerts,
    bootstrapBackend,
  } = useBackend();
  const [drawerMode, setDrawerMode] = useState<string | null>(null); // null | 'connection' | 'alerts'
  const [diagnostics, setDiagnostics] = useState<Fields[]>([]);
  const activeVehicle = liveVehicles.find((v) => v.identity.vehicleKey === activeVehicleKey);
  const controls = useControlStatus(
    backendStatus === 'connected',
    activeTab === 'calibration' && setupSection === 'motors',
  );
  const online = backendStatus === 'connected' && isLive(activeVehicle);
  const [prefs, setPrefs] = useState<Fields>({});
  const liveTelemetry = useFlightData(
    activeVehicleKey,
    online,
    links.some((link) => link.linkId === activeVehicle?.identity.linkId && link.type === 'serial'),
    prefs.telemetry?.displayHz,
  );
  const [pack, selectPack] = useState(() => localStorage.getItem('offlinePack') || '');
  function setPack(value: string) {
    localStorage.setItem('offlinePack', value);
    selectPack(value);
  }
  const [trail, setTrail] = useState<Fields[]>([]);
  const [source, setSource] = useState('');
  const [terrain, setTerrain] = useState<Fields>({
    tiles: new Map(),
    enabled: false,
    config: {
      obstacleBufferM: 5,
      turnRadiusM: 30,
      padHeightM: 0,
      homeM: NaN,
      toleranceM: 0,
      transitM: 50,
      clearanceM: 30,
      intervalM: 25,
      climbMS: 3,
      descentMS: 2,
    },
  });
  const [draftsByVehicle, setDraftsByVehicle] = useState<Record<string, ReturnType<typeof emptyPlan>>>({});
  const id = online ? activeVehicleKey : null;
  const draftKey = id ?? '__offline__';
  const draft = draftsByVehicle[draftKey] ?? emptyPlan();
  const setDraft = useCallback(
    (next: ReturnType<typeof emptyPlan> | ((prev: ReturnType<typeof emptyPlan>) => ReturnType<typeof emptyPlan>)) => {
      setDraftsByVehicle((prev) => {
        const currentDraft = prev[draftKey] ?? emptyPlan();
        const resolved = typeof next === 'function' ? next(currentDraft) : next;
        return { ...prev, [draftKey]: resolved };
      });
    },
    [draftKey],
  );
  const sessionKey = vehicleSessionKey(id, activeVehicle?.firstSeenAtMs);
  const [logFolder, selectLogFolder] = useState<{
    id: string;
    sessionKey: string | null;
    handle: FileSystemDirectoryHandle;
  } | null>(null);
  const chooseLogFolder = (v: { id: string; handle: FileSystemDirectoryHandle } | null) =>
    selectLogFolder(v ? { ...v, sessionKey } : null);
  const [transferStatus, reportTransfer] = useState('');
  useEffect(() => {
    if (
      !id ||
      !sessionKey ||
      activeVehicle?.identity.firmwareFamily !== 'px4' ||
      activeVehicle.armed !== false ||
      !prefs.px4Logs?.autoDownload ||
      logFolder?.sessionKey !== sessionKey
    )
      return;
    let cancelled = false;
    const retainLocal = prefs.px4Logs?.retainLocal;
    const start = setTimeout(async () => {
      try {
        reportTransfer('Checking onboard logs…');
        const { logs } = await station('vehicles/' + encodeURIComponent(id) + '/logs');
        const saved = await transferLogs(
          { vehicleKey: id, firstSeenAtMs: activeVehicle!.firstSeenAtMs },
          logFolder.handle,
          logs,
          () => cancelled,
        );
        if (!cancelled) {
          // transferLogs size-verifies every saved/skipped copy, so a saved
          // count here means the local copies are verified. With
          // retainLocal off there is still no verified onboard-deletion
          // path, so the onboard copies are retained and reported as such.
          const policy = retainLocalPolicy(retainLocal, true);
          reportTransfer(
            retainLocal === false
              ? saved + ' new logs saved. ' + policy.message
              : saved + ' new logs saved',
          );
        }
      } catch (cause) {
        const e = cause instanceof Error ? cause : new Error(String(cause));

        if (!cancelled) reportTransfer(e.message);
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(start);
      reportTransfer('');
    };
  }, [
    id,
    sessionKey,
    activeVehicle?.identity.firmwareFamily,
    activeVehicle?.armed,
    prefs.px4Logs?.autoDownload,
    prefs.px4Logs?.retainLocal,
    logFolder,
  ]);

  function updatePrefs(values: Fields, section?: string) {
    applyRegionalFormat(values.general?.language);
    setPrefs(values);
    if (values.plan && (!section || section === 'plan'))
      setTerrain((old) => ({
        ...old,
        enabled:
          section === 'plan' ? values.plan.terrainFollowing : old.enabled || values.plan.terrainFollowing,
        speed: values.plan.speedMps,
      }));
    const chosen = values.general?.theme;
    if (chosen && (!section || section === 'general'))
      setTheme(
        chosen === 'system'
          ? matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
          : chosen,
      );
    if (values.maps && (!section || section === 'maps')) {
      setMapStyle(values.maps.style);
      setPack(values.maps.offline ? values.maps.provider : '');
    }
  }
  useEffect(() => {
    let ignore = false;
    station('settings')
      .then((r) => {
        if (!ignore) updatePrefs(r.values);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [connectionVersion]);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.className = theme;
    localStorage.setItem('aerovhyn_theme', theme);
  }, [theme]);

  const [acknowledgedWarnings, setAcknowledgedWarnings] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    setDiagnostics([]);
    setHistory([]);
    setTrail([]);
    setAcknowledgedWarnings(new Set());
    setGotoPick(null);
    // Task 059/112: enforce joystick target lifetime at the app level even
    // when Settings / GamepadInput is not mounted.
    joystickService.setTarget(activeVehicleKey, activeVehicle?.firstSeenAtMs);
    // Task 083/108: invalidate persistent Remote ID broadcast on vehicle/session switch.
    remoteIdService.invalidateForSession(activeVehicleKey, sessionKey ?? null);
  }, [activeVehicleKey, activeVehicle?.firstSeenAtMs, sessionKey]);

  // Task 063/094: composite camera+stream selection ("compId:streamId") so
  // two cameras reporting the same MAVLink stream_id never collide.
  const [selectedVideoStreamId, setSelectedVideoStreamId] = useState<string | null>(null);
  const [secondaryVideoStreamId, setSecondaryVideoStreamId] = useState<string | null>(null);
  // Fly-view map picking for Go To (Task 051): a click without drag sets
  // the target; nothing is sent until the operator uses Go to in FlightPanel.
  const [gotoPick, setGotoPick] = useState<{ latDeg: number; lonDeg: number; atMs: number } | null>(null);
  const videoStreamEntries = Object.entries<Fields>(liveTelemetry?.videoStreams ?? {});
  const selectedVideoEntry =
    videoStreamEntries.find(([streamKey]) => streamKey === selectedVideoStreamId) ??
    videoStreamEntries[0];
  const videoStream = current(selectedVideoEntry?.[1]);
  useEffect(() => {
    if (selectedVideoStreamId !== null && !videoStreamEntries.some(([id]) => id === selectedVideoStreamId))
      setSelectedVideoStreamId(null);
  }, [selectedVideoStreamId, liveTelemetry?.videoStreams]);
  useEffect(() => {
    if (
      secondaryVideoStreamId !== null &&
      (secondaryVideoStreamId === selectedVideoStreamId ||
        !videoStreamEntries.some(([id]) => id === secondaryVideoStreamId))
    )
      setSecondaryVideoStreamId(null);
  }, [secondaryVideoStreamId, selectedVideoStreamId, liveTelemetry?.videoStreams]);
  const gps = current(liveTelemetry?.gps?.[0]);
  const pos = current(liveTelemetry?.flight.globalPosition);
  const hud = current(liveTelemetry?.flight.vfrHud);
  const heading = hud?.headingDeg ?? current(liveTelemetry?.flight.attitude)?.yawDeg;
  const fix = gps?.fixType >= 3 && pos && (pos.latDeg !== 0 || pos.lonDeg !== 0);

  useEffect(() => {
    const seconds = prefs.fly?.trailSeconds;
    if (!seconds || !fix || !liveTelemetry || !sessionKey) {
      setTrail([]);
      return;
    }
    const time = liveTelemetry.capturedAtMs;
    setTrail((old) =>
      appendTrailPoint(old as TrailPoint[], sessionKey, { id: sessionKey, time, coords: [pos.latDeg, pos.lonDeg] }, seconds * 1000),
    );
  }, [sessionKey, liveTelemetry, prefs.fly?.trailSeconds]);
  const warnings = [
    ...new Map<string, Fields>(
      (liveTelemetry?.recentStatusTexts || [])
        .filter((w) => w.severity <= 4 || /prearm/i.test(w.text))
        .map((w) => [w.text, w] as const),
    ).values(),
  ];
  const latestWarning = warnings.at(-1)?.text;
  useEffect(() => {
    if (!prefs.general?.audio || !latestWarning || !id || !window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance(latestWarning);
    window.speechSynthesis.speak(speech);
  }, [latestWarning, id, prefs.general?.audio]);
  const alertNowMs = liveTelemetry?.capturedAtMs ?? Date.now();
  const alertPartition = partitionWarnings(warnings as StatusText[], acknowledgedWarnings, alertNowMs);
  const sensorFaultWarnings = (() => {
    const health = current(liveTelemetry?.systemHealth);
    return health
      ? unhealthyEnabledSensors(health).map((name) => ({
          text: 'Controller reports unhealthy enabled sensor: ' + name,
          severity: 2,
          receivedAtMs: alertNowMs,
        }))
      : [];
  })();
  const activeFaultWarnings = [...alertPartition.activeFaults, ...sensorFaultWarnings];
  const messages = [
    ...alertPartition.notifications.map((w) => ({
      title: activeVehicleKey,
      message: w.text,
      level: 'warn',
      time: new Date(w.receivedAtMs).toLocaleTimeString(),
    })),
    ...alerts,
  ];
  const handleClearAlerts = () => {
    // Acknowledge exactly the displayed instances. Active faults stay
    // visible in fault surfaces until fresh evidence clears them.
    setAcknowledgedWarnings(acknowledgeWarnings(warnings as StatusText[]));
    setAlerts([]);
  };

  const resolveAlertTarget = (
    alert: Fields,
  ): { tab?: string; section?: string; drawer?: string; label: string } => {
    const text = `${alert.title ?? ''} ${alert.message ?? ''}`.toLowerCase();
    if (/mag|compass|declination|heading\s*variance/.test(text))
      return { tab: 'calibration', section: 'compass', label: 'Compass' };
    if (/accel|level\s*horizon|ins\s*not\s*calib/.test(text))
      return { tab: 'calibration', section: 'accelerometer', label: 'Accelerometer' };
    if (/gyro/.test(text)) return { tab: 'calibration', section: 'gyro', label: 'Gyro' };
    if (/battery|volt|current|power|\besc\b|batt/.test(text))
      return { tab: 'calibration', section: 'power', label: 'Power Setup' };
    if (/\brc\b|radio|transmitter|stick|throttle/.test(text))
      return { tab: 'calibration', section: 'radio', label: 'Radio (RC)' };
    if (/motor|prop|servo|rpm|actuator|frame/.test(text))
      return { tab: 'calibration', section: 'motors', label: 'Motors Setup' };
    if (/flight\s*mode|mode\s*switch/.test(text))
      return { tab: 'calibration', section: 'flight_modes', label: 'Flight Modes' };
    if (/param|eeprom|mismatch/.test(text))
      return { tab: 'calibration', section: 'parameters', label: 'Parameters' };
    if (/mission|waypoint|fence|geofence|rally|route|survey/.test(text))
      return { tab: 'routes', label: 'Flight Routes' };
    if (/record|dataflash|\blog\b|sd\s*card/.test(text))
      return { tab: 'recordings', label: 'Recordings & Logs' };
    if (/replay/.test(text)) return { tab: 'replay', label: 'Replay' };
    if (/disconnect|heartbeat|serial|udp|tcp|socket|backend|port\b/.test(text))
      return { drawer: 'connection', label: 'Connections & Links' };
    if (/firmware|diagnostic|sensor|health|ekf|prearm|\barm\b|gps|ahrs|imu|baro|calibrat/.test(text))
      return { tab: 'help', label: 'Diagnostics & Guide' };
    if (/setting|station|policy|storage|map\s*pack/.test(text))
      return { tab: 'station', label: 'Settings' };
    return { tab: 'mission', label: 'Mission Control' };
  };

  const handleAlertClick = (alert: Fields) => {
    const target = resolveAlertTarget(alert);
    if (target.drawer) {
      setDrawerMode(target.drawer);
      return;
    }
    if (target.section) setSetupSection(target.section);
    if (target.tab) setActiveTab(target.tab);
    setDrawerMode(null);
  };
  useEffect(() => {
    if (!online || !hud || !pos || !liveTelemetry || !sessionKey) {
      setHistory([]);
      return;
    }
    setHistory((h) =>
      appendHistoryPoint(h as HistoryPoint[], sessionKey, {
        key: sessionKey,
        alt: pos.relativeAltM,
        speed: hud.groundspeedMS,
        time: liveTelemetry.capturedAtMs,
      }),
    );
  }, [online, liveTelemetry, sessionKey]);
  useEffect(() => {
    let cancelled = false;
    if (!online) {
      setDiagnostics([]);
      return;
    }
    const refresh = () =>
      gcsApi
        .diagnostics(activeVehicleKey!)
        .then((r) => {
          if (!cancelled) setDiagnostics(r.diagnostics);
        })
        .catch(() => {
          if (!cancelled) setDiagnostics([]);
        });
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [online, activeVehicleKey, activeVehicle?.firstSeenAtMs, activeTab, showToast]);
  const hasConnections =
    backendStatus === 'connected' &&
    (links.some((link) => link.state === 'connected') || liveVehicles.some((v) => isLive(v)));

  return (
    <div className="app-shell">
      {controls.motorTests.length > 0 && (
        <div className="motor-test-stack">
          {controls.motorTests.map((test) => (
            <MotorTestStatus
              key={test.id}
              test={test}
              unavailable={controls.unavailable}
              notify={showToast}
            />
          ))}
        </div>
      )}
      <TopNavbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        hasConnections={hasConnections}
        onOpenConnectionDrawer={() => setDrawerMode('connection')}
        onOpenAlertsDrawer={() => setDrawerMode('alerts')}
        alertCount={messages.length}
        liveLabel={
          activeVehicleKey
            ? liveTelemetry
              ? liveTelemetry.flight.modeName +
                ' · ' +
                (liveTelemetry.flight.armed === true
                  ? 'ARMED'
                  : liveTelemetry.flight.armed === false
                    ? 'Disarmed'
                    : 'Arm state unknown') +
                ' · ' +
                (fix ? 'GPS fix' : 'No GPS fix')
              : 'Telemetry unavailable'
            : backendStatus === 'connected'
              ? 'No flight controller'
              : 'GCS offline'
        }
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        operatorSession={operatorSession}
        onOpenLoginModal={() => setShowLoginModal(true)}
      />

      {activeTab === 'routes' ? (
        <React.Suspense fallback={<div role="status">Loading planner…</div>}>
          <Planner
            controllerHome={current(liveTelemetry?.homePosition)}
            site={activeSite}
            location={fix ? pos : null}
            controller={online ? activeVehicle : null}
            preferences={prefs}
            pack={pack}
            terrain={terrain}
            setTerrain={setTerrain}
            draft={draft}
            setDraft={setDraft}
          />
        </React.Suspense>
      ) : activeTab === 'station' ? (
        <Station
          logFolder={sessionKey && logFolder?.sessionKey === sessionKey ? logFolder.handle : null}
          logFolderStale={!!logFolder && logFolder.sessionKey !== sessionKey}
          selectLogFolder={chooseLogFolder}
          transferStatus={transferStatus}
          family={activeVehicle?.identity.firmwareFamily}
          sessionKey={sessionKey}
          key={String(id) + ':' + activeVehicle?.firstSeenAtMs}
          id={id}
          prefs={prefs}
          setPrefs={updatePrefs}
          pack={pack}
          change={setPack}
          source={source}
          setSource={setSource}
          links={() => setDrawerMode('connection')}
        />
      ) : activeTab === 'recordings' ? (
        <Analyze
          controller={activeVehicle}
          snapshot={liveTelemetry}
          retainLocal={prefs.px4Logs?.retainLocal}
          key={String(id) + ':' + activeVehicle?.firstSeenAtMs}
          id={id}
          records={recordings}
          start={async () => {
            try {
              await gcsApi.startRecording({ vehicleKey: activeVehicleKey || undefined });
              const res = await gcsApi.recordings();
              setRecordings(res.recordings || []);
              showToast('Telemetry recording started');
            } catch (cause) {
              const err = cause instanceof Error ? cause : new Error(String(cause));

              showToast(err.message);
            }
          }}
          stop={async () => {
            try {
              await gcsApi.stopRecording();
              const res = await gcsApi.recordings();
              setRecordings(res.recordings || []);
              showToast('Recording stopped');
            } catch (cause) {
              const err = cause instanceof Error ? cause : new Error(String(cause));

              showToast(err.message);
            }
          }}
        />
      ) : activeTab === 'replay' ? (
        <ReplayPage records={recordings} />
      ) : activeTab === 'mission' ? (
        <div className="main-workspace">
          <div className="left-control-column">
            <header className="left-column-header">
              <h1>Mission Control</h1>
            </header>
            <div className="left-route-wrap">
              {activeVehicleKey ? (
                <FlightPanel
                  flightCommands={controls.flightCommands}
                  key={activeVehicleKey + ':' + activeVehicle?.firstSeenAtMs}
                  controller={activeVehicle}
                  snap={liveTelemetry}
                  online={online}
                  warnings={activeFaultWarnings}
                  prefs={prefs}
                  fix={fix}
                  gotoPick={gotoPick}
                />
              ) : (
                <section className="station-card tools" style={{ cursor: 'default', padding: 16 }}>
                  <strong>
                    {backendStatus === 'connected' ? 'Waiting for a flight controller' : 'GCS offline'}
                  </strong>
                  <p>Connect a controller by USB or power on a paired telemetry radio.</p>
                  <button className="btn-primary" onClick={() => setDrawerMode('connection')}>
                    Manage connections
                  </button>
                </section>
              )}
            </div>
            <DockingSidebar
              backendConnected={backendStatus === 'connected'}
              openConnections={() => setDrawerMode('connection')}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              liveVehicles={backendStatus === 'connected' ? liveVehicles : []}
              activeVehicleKey={activeVehicleKey}
              onSelectLiveVehicle={async (key: string) => {
                try {
                  await gcsApi.selectVehicle(key);
                  setActiveVehicleKey(key);
                  showToast(`Selected live vehicle ${key}`);
                } catch (cause) {
                  const error = cause instanceof Error ? cause : new Error(String(cause));

                  showToast(error.message);
                }
              }}
            />
          </div>

          <main className="map-viewport" aria-label="Aerial Mission Map">
            {liveVehicles.length > 1 && activeVehicle && (
              <div
                role="status"
                style={{
                  position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 5,
                  background: '#111c', color: '#fff', padding: '4px 10px', borderRadius: 6, fontSize: 12,
                }}
              >
                Operating aircraft: <strong>{activeVehicleKey}</strong> (Sys {activeVehicle.identity.systemId}:
                {activeVehicle.identity.componentId} via {activeVehicle.identity.linkId ?? '—'}
                {activeVehicle.armed ? ' · ARMED' : ''}) — all commands go to this aircraft only
              </div>
            )}
            <details className="tools terrain-overlay">
              <summary>3D view</summary>
              <Landscape
                buildings={terrain.buildings}
                tiles={terrain.tiles}
                items={draft.mission.items}
                homeM={terrain.config.homeM}
                vehicle={fix ? pos : null}
              />
            </details>
            <MapCanvas
              legs={[sessionKey ? trail.filter((p) => p.id === sessionKey).map((p) => p.coords) : []]}
              pack={pack}
              traffic={Object.values<Fields>(liveTelemetry?.adsbTraffic ?? {})
                .map(current)
                .filter(Boolean)}
              points={showSurveyOverlay ? draft.mission.items : []}
              centerLat={fix ? pos.latDeg : activeSite.lat}
              centerLon={fix ? pos.lonDeg : activeSite.lon}
              zoom={zoom}
              onZoomChange={setZoom}
              mapStyle={mapStyle}
              dronePosition={fix ? { lat: pos.latDeg, lon: pos.lonDeg } : null}
              headingDeg={heading}
              panOffset={panOffset}
              onPanChange={setPanOffset}
              onPick={(latDeg, lonDeg) => setGotoPick({ latDeg, lonDeg, atMs: Date.now() })}
            />

            {prefs.fly?.showTelemetry !== false && (
              <TelemetryHudCard
                source={source}
                imperial={prefs.general?.units === 'imperial'}
                snapshot={liveTelemetry}
                videoStream={videoStream}
                streamOptions={videoStreamEntries.map(([streamKey, m]) => ({
                  streamId: streamKey,
                  name: String(current(m)?.name ?? ''),
                  uri: String(current(m)?.uri ?? ''),
                }))}
                selectedStreamId={selectedVideoEntry ? selectedVideoEntry[0] : null}
                onSelectStream={setSelectedVideoStreamId}
                secondaryStreamId={secondaryVideoStreamId}
                onSelectSecondaryStream={setSecondaryVideoStreamId}
                lowLatency={prefs.video?.lowLatency === true}
              />
            )}

            <MapControls
              zoom={zoom}
              onZoomIn={() => setZoom((z) => Math.min(19, z + 1))}
              onZoomOut={() => setZoom((z) => Math.max(13, z - 1))}
              onResetCenter={() => {
                setPanOffset({ x: 0, y: 0 });
                setZoom(17);
              }}
              onToggleMapStyle={() => setMapStyle((s) => (s === 'satellite' ? 'dark' : 'satellite'))}
              showSurveyOverlay={showSurveyOverlay}
              onToggleSurveyOverlay={() => {
                if (!showSurveyOverlay)
                  showToast(
                    draft.mission.items.length ? 'Showing local draft mission' : 'No draft waypoints',
                  );
                setShowSurveyOverlay((v) => !v);
              }}
            />

            {prefs.fly?.showCompass !== false && (
              <MapCompass
                heading={online && liveTelemetry?.vehicleKey === id ? heading : null}
                onResetCenter={() => {
                  setPanOffset({ x: 0, y: 0 });
                  setZoom(17);
                }}
              />
            )}
            {prefs.fly?.showTelemetry !== false && (
              <MapInstrument
                snapshot={online && liveTelemetry?.vehicleKey === id ? liveTelemetry : null}
                imperial={prefs.general?.units === 'imperial'}
              />
            )}
            <SpeedAltitudeChart series={online && sessionKey ? history.filter((p) => p.key === sessionKey) : []} />
          </main>
        </div>
      ) : activeTab === 'calibration' ? (
        <React.Suspense fallback={<div role="status">Loading setup…</div>}>
          <CalibrationDashboard
            activeMotors={controls.motorTests
              .filter((t) => t.vehicleKey === activeVehicleKey)
              .map((t) => t.motor)}
            flightMap={{
              lat: fix ? pos.latDeg : activeSite.lat,
              lon: fix ? pos.lonDeg : activeSite.lon,
              zoom,
              panOffset,
              mapStyle,
              pack,
              defaultSite: !fix && !panOffset.x && !panOffset.y,
            }}
            section={setupSection}
            setSection={setSetupSection}
            key={
              setupSection === 'firmware'
                ? 'firmware'
                : (activeVehicleKey || 'offline') + ':' + activeVehicle?.firstSeenAtMs
            }
            joystickSettings={prefs.joystick}
            vehicle={activeVehicle}
            onRefresh={bootstrapBackend}
            activeVehicleKey={activeVehicleKey}
            liveTelemetry={liveTelemetry}
            onShowToast={showToast}
            onBackToMission={() => setActiveTab('mission')}
          />
        </React.Suspense>
      ) : activeTab === 'tracker' ? (
        <React.Suspense fallback={<div role="status">Loading tracker…</div>}>
          <AntennaTracker
            vehicles={backendStatus === 'connected' ? liveVehicles : []}
          />
        </React.Suspense>
      ) : (
        <SecondaryViews
          tab={activeTab}
          stations={
            online
              ? [
                  {
                    id: activeVehicleKey,
                    name: activeVehicleKey,
                    status: liveTelemetry?.flight.modeName ?? 'Offline',
                    batteryPct: activeFaultWarnings.some((w) => /battery/i.test(w.text))
                      ? '—'
                      : (current(liveTelemetry?.batteries?.[0])?.remainingPct ?? '—'),
                    drone: {
                      name: activeVehicle?.identity.firmwareFamily,
                      speedMS: hud?.groundspeedMS?.toFixed(1) ?? '—',
                      heightM: pos?.relativeAltM?.toFixed(1) ?? '—',
                    },
                  },
                ]
              : []
          }
          diagnostics={diagnostics}
          onOpenMissionTab={() => setActiveTab('mission')}
        />
      )}

      {drawerMode && (
        <ConnectionDrawer
          mode={drawerMode}
          onClose={() => setDrawerMode(null)}
          backendStatus={backendStatus}
          links={links}
          alerts={messages}
          onClearAlerts={handleClearAlerts}
          onAlertClick={handleAlertClick}
          getAlertLabel={(a) => resolveAlertTarget(a).label}
          onAddLink={async (payload: Fields) => {
            try {
              await gcsApi.addLink(payload);
              await bootstrapBackend();
              showToast(`Link ${payload.id} added`);
            } catch (cause) {
              const err = cause instanceof Error ? cause : new Error(String(cause));

              showToast(err.message);
            }
          }}
          onConnectLink={async (id: string) => {
            try {
              await gcsApi.connectLink(id);
              await bootstrapBackend();
            } catch (cause) {
              const err = cause instanceof Error ? cause : new Error(String(cause));

              showToast(err.message);
            }
          }}
          onDisconnectLink={async (id: string) => {
            try {
              if (activeVehicle?.identity.linkId === id) cancelRates(activeVehicleKey!);
              await gcsApi.disconnectLink(id);
              await bootstrapBackend();
            } catch (cause) {
              const err = cause instanceof Error ? cause : new Error(String(cause));

              showToast(err.message);
            }
          }}
          onRemoveLink={async (id: string) => {
            try {
              if (activeVehicle?.identity.linkId === id) cancelRates(activeVehicleKey!);
              await gcsApi.removeLink(id);
              await bootstrapBackend();
            } catch (cause) {
              const err = cause instanceof Error ? cause : new Error(String(cause));

              showToast(err.message);
            }
          }}
        />
      )}

      {showLoginModal && (
        <LoginModal
          session={operatorSession}
          backendStatus={backendStatus}
          onClose={() => setShowLoginModal(false)}
          onOpenConnectionDrawer={() => setDrawerMode('connection')}
          onLogin={(nextSession: Fields) => {
            setOperatorSession(nextSession);
            reconnect((n) => n + 1);
            showToast(`Signed in as ${nextSession.name} (${nextSession.role})`);
          }}
          onUpdateSession={(nextSession: Fields, notice?: string) => {
            setOperatorSession(nextSession);
            if (notice) showToast(notice);
          }}
          onLogout={() => {
            setOperatorSession(null);
            showToast('Logged out of operator session');
          }}
        />
      )}

      {toast && (
        <div
          className="glass-panel"
          style={{
            position: 'fixed',
            top: 62,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '7px 14px',
            borderRadius: 9,
            fontSize: 11.5,
            fontWeight: 500,
            zIndex: 80,
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
