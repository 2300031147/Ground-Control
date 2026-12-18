import {Landscape} from './components/Landscape.jsx';
import Planner, { emptyPlan } from './components/Planner.jsx';
import Analyze from './components/Analyze.jsx';
import Station from './components/Station.jsx';
import FlightPanel from './components/FlightPanel.jsx';
import { station } from './components/Tools.jsx';
import { controllers, current, useFlightData } from './api/useFlightData.js';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import TopNavbar from './components/TopNavbar.jsx';
import MissionStrip from './components/MissionStrip.jsx';
import DockingSidebar from './components/DockingSidebar.jsx';
import MapCanvas from './components/MapCanvas.jsx';
import TelemetryHudCard from './components/TelemetryHudCard.jsx';
import SpeedAltitudeChart from './components/SpeedAltitudeChart.jsx';
import MapControls from './components/MapControls.jsx';
import ConnectionDrawer from './components/ConnectionDrawer.jsx';
import SecondaryViews from './components/SecondaryViews.jsx';
import CalibrationDashboard from './components/CalibrationDashboard.jsx';
import LoginModal, { loadOperatorSession } from './components/LoginModal.jsx';
import { connectGcsEvents, gcsApi } from './api/gcsClient.js';
import {
  INITIAL_GRAPH_SERIES,
  INITIAL_ROUTES,
  INITIAL_STATIONS,
  SITES,
  computeDerivedMissionMetrics,
} from './data/mockMissionData.js';

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('aerovhyn_theme') || 'dark');
  const [activeTab, setActiveTab] = useState(window.location.hash === '#parameters' ? 'calibration' : 'mission');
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
  const [activeSiteId] = useState('surat');
  const [operatorSession, setOperatorSession] = useState(() => loadOperatorSession());
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [routes, setRoutes] = useState(INITIAL_ROUTES);
  const [activeRouteId, setActiveRouteId] = useState(INITIAL_ROUTES[0].id);

  const [stations, setStations] = useState(INITIAL_STATIONS);
  const [selectedStationId, setSelectedStationId] = useState('dock-1');
  const [searchQuery, setSearchQuery] = useState('');

  // Map view state
  const [zoom, setZoom] = useState(17);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [mapStyle, setMapStyle] = useState('satellite');
  const [showSurveyOverlay, setShowSurveyOverlay] = useState(false);

  // Mission flight execution state
  const [missionState, setMissionState] = useState({
    armed: false,
    running: false,
    paused: false,
    rtlActive: false,
    progress: 0.65,
  });

  // Live telemetry graph series
  const [history, setHistory] = useState([]);
  const [graphSeries, setGraphSeries] = useState(INITIAL_GRAPH_SERIES);

  // Backend connectivity & real MAVLink state
  const [backendStatus, setBackendStatus] = useState('disconnected');
  const [backendError, setBackendError] = useState('');
  const [drawerMode, setDrawerMode] = useState(null); // null | 'connection' | 'alerts'
  const [links, setLinks] = useState([]);
  const [liveVehicles, setLiveVehicles] = useState([]);
  const [activeVehicleKey, setActiveVehicleKey] = useState(null);
  const [recordings, setRecordings] = useState([]);
  const [diagnostics, setDiagnostics] = useState([]);
  const [videoStream, setVideoStream] = useState(null);
  const activeVehicle = liveVehicles.find((v) => v.identity.vehicleKey === activeVehicleKey);
  const online =
    backendStatus === 'connected' &&
    activeVehicle?.connectionStatus === 'connected' &&
    activeVehicle.heartbeatAgeMs < 4000;
  const liveTelemetry = useFlightData(activeVehicleKey, online);
  const [connectionVersion, reconnect] = useState(0);
  const [prefs, setPrefs] = useState({});
  const [pack, selectPack] = useState(() => localStorage.getItem('offlinePack') || '');
  function setPack(value) {
    localStorage.setItem('offlinePack', value);
    selectPack(value);
  }
  const [trail, setTrail] = useState([]);
  const [source, setSource] = useState('');
  const [terrain, setTerrain] = useState({
    tiles: new Map(),
    enabled: false,
    config: { homeM: NaN, toleranceM:0,transitM:50, clearanceM: 30, intervalM: 25, climbMS: 3, descentMS: 2 },
  });
  const [draft, setDraft] = useState(emptyPlan);
  const id = online ? activeVehicleKey : null;
  function updatePrefs(values, section) {
    setPrefs(values);
    if (values.plan && (!section || section === 'plan'))
      setTerrain((old) => ({
        ...old,
        enabled: section === 'plan' ? values.plan.terrainFollowing : old.enabled || values.plan.terrainFollowing,
        speed: values.plan.speedMps,
      }));
    const chosen = values.general?.theme;
    if (chosen && (!section || section === 'general'))
      setTheme(
        chosen === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : chosen,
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

  const [alerts, setAlerts] = useState([]);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.className = theme;
    localStorage.setItem('aerovhyn_theme', theme);
  }, [theme]);

  const activeSite = useMemo(() => SITES.find((s) => s.id === activeSiteId) || SITES[0], [activeSiteId]);
  const activeRoute = useMemo(
    () => routes.find((r) => r.id === activeRouteId) || routes[0],
    [routes, activeRouteId],
  );
  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) || stations[0],
    [stations, selectedStationId],
  );

  // Sync with GCS-Engine HTTP + WebSocket when running
  const bootstrapBackend = useCallback(async () => {
    try {
      await gcsApi.health();
      const [linksRes, vehiclesRes, recRes] = await Promise.all([
        gcsApi.links().catch(() => ({ links: [] })),
        gcsApi.vehicles(),
        gcsApi.recordings().catch(() => ({ recordings: [] })),
      ]);
      setLinks(linksRes.links || []);
      const { list, key } = controllers(vehiclesRes);
      setLiveVehicles(list);
      setActiveVehicleKey((prev) => (list.some((v) => v.identity.vehicleKey === prev) ? prev : key));
      setRecordings(recRes.recordings || []);
      setBackendStatus('connected');
      setBackendError('');
    } catch (err) {
      setBackendStatus('disconnected');
      setLiveVehicles([]);
      setBackendError(err?.message || 'Unable to reach GCS-Engine');
    }
  }, []);

  useEffect(() => {
    bootstrapBackend();
    const disconnectWs = connectGcsEvents(
      (evt) => {
        if (!evt?.type) return;
        if (evt.type === 'VehicleDiscovered' || evt.type === 'VehicleDisconnected') {
          bootstrapBackend();
        } else if (evt.type === 'DiagnosticRaised') {
          setAlerts((prev) => [
            {
              title: evt.payload?.code || 'Diagnostic Alert',
              message: evt.payload?.message || 'Check vehicle state',
              level: 'warn',
              time: new Date().toLocaleTimeString(),
            },
            ...prev.slice(0, 19),
          ]);
        }
      },
      (status, msg) => {
        if (status === 'connected') {
          setBackendStatus('connected');
          setBackendError('');
          bootstrapBackend();
        } else if (status === 'error' || status === 'disconnected') {
          setBackendStatus('disconnected');
          if (msg) setBackendError(msg);
        }
      },
    );

    const timer = setInterval(bootstrapBackend, 2000);
    return () => {
      clearInterval(timer);
      disconnectWs();
    };
  }, [activeVehicleKey, bootstrapBackend, connectionVersion]);

  useEffect(() => {
    setDiagnostics([]);
    setHistory([]);
    setAlerts([]);
    setVideoStream(null);
  }, [activeVehicleKey]);

  useEffect(() => {
    if (!liveTelemetry) {
      setVideoStream(null);
      return;
    }
    setVideoStream(current(Object.values(liveTelemetry.videoStreams || {})[0]));
    setMissionState((m) =>
      m.armed === liveTelemetry.flight.armed ? m : { ...m, armed: liveTelemetry.flight.armed },
    );
  }, [liveTelemetry]);

  // Smooth telemetry simulation loop when mission is running in standalone mode
  useEffect(() => {
    if (activeVehicleKey || !missionState.running || missionState.paused) return undefined;
    const timer = setInterval(() => {
      setMissionState((m) => ({
        ...m,
        progress: (m.progress + 0.015) % 1,
      }));
      setStations((prev) =>
        prev.map((st) => {
          if (st.id !== selectedStationId) return st;
          const nextAlt = Math.max(1, Math.min(120, st.drone.altitudeAtoM + (Math.random() - 0.42) * 1.8));
          const nextGnd = Math.max(0, Math.min(22, 14 + (Math.random() - 0.5) * 3));
          const nextAir = nextGnd + st.drone.windSpeedMS;
          const nextBearing = (st.drone.bearingDeg + 3) % 360;
          return {
            ...st,
            drone: {
              ...st.drone,
              flightTimeSec: st.drone.flightTimeSec + 1,
              groundDistanceM: Number((st.drone.groundDistanceM + nextGnd * 0.25).toFixed(1)),
              groundSpeedMS: Math.round(nextGnd),
              airSpeedMS: Math.round(nextAir),
              altitudeAtoM: Math.round(nextAlt),
              bearingDeg: nextBearing,
              headingDeg: nextBearing,
            },
          };
        }),
      );
      setGraphSeries((prev) => {
        const last = prev[prev.length - 1];
        const nextAlt = Math.max(1, Math.min(11.8, last.alt + (Math.random() - 0.48) * 0.35));
        const nextSpeed = Math.max(120, Math.min(820, last.speed + (Math.random() - 0.5) * 28));
        return [...prev.slice(1, -1), { ...last, t: '20:05' }, { t: 'Now', alt: nextAlt, speed: nextSpeed }];
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [missionState.running, missionState.paused, selectedStationId, activeVehicleKey]);

  const handleUpdateRoute = (patch) => {
    setRoutes((prev) =>
      prev.map((r) => {
        if (r.id !== activeRouteId) return r;
        const merged = { ...r, ...patch };
        return computeDerivedMissionMetrics(merged);
      }),
    );
  };

  const handleChangeFrameLine = (stationId, frameLine) => {
    setStations((prev) =>
      prev.map((st) => (st.id === stationId ? { ...st, drone: { ...st.drone, frameLine } } : st)),
    );
  };

  const handleToggleArm = async () => {
    if (activeVehicleKey && !liveTelemetry) return showToast('Waiting for fresh telemetry');
    const nextArm = !(liveTelemetry?.flight.armed ?? missionState.armed);
    if (backendStatus === 'connected' && activeVehicleKey) {
      try {
        await gcsApi.arm(activeVehicleKey, nextArm);
        setMissionState((m) => ({ ...m, armed: nextArm }));
        showToast(nextArm ? 'Vehicle ARMED via GCS-Engine' : 'Vehicle DISARMED');
      } catch (err) {
        showToast(`Arm rejected: ${err.message}`);
      }
      return;
    }
    setMissionState((m) => ({ ...m, armed: nextArm }));
    showToast(nextArm ? 'Drone Armed (Simulation)' : 'Drone Disarmed (Simulation)');
  };

  const handleToggleMissionPlay = (action) => {
    if (activeVehicleKey) return showToast('Demo mission controls are disabled on live links');
    if (action === 'pause') {
      setMissionState((m) => ({ ...m, paused: !m.paused, running: m.running && m.paused }));
      showToast('Mission Hold engaged');
    } else {
      setMissionState((m) => ({
        ...m,
        armed: true,
        running: !m.running,
        paused: false,
        rtlActive: false,
      }));
      showToast(missionState.running ? 'Mission Paused' : 'Autonomous Survey Started');
    }
  };

  const handleTriggerRtl = async () => {
    if (activeVehicleKey && !liveTelemetry) return showToast('Waiting for fresh telemetry');
    if (backendStatus === 'connected' && activeVehicleKey) {
      try {
        await gcsApi.rtl(activeVehicleKey);
      } catch (err) {
        showToast(`RTL failed: ${err.message}`);
        return;
      }
    }
    setMissionState((m) => ({ ...m, rtlActive: !m.rtlActive, running: false }));
    showToast('Return To Launch (RTL) triggered');
  };

  const gps = current(liveTelemetry?.gps?.[0]);
  const pos = current(liveTelemetry?.flight.globalPosition);
  const hud = current(liveTelemetry?.flight.vfrHud);
  const heading = activeVehicleKey
    ? (hud?.headingDeg ?? current(liveTelemetry?.flight.attitude)?.yawDeg)
    : selectedStation.drone.headingDeg;
  const fix = gps?.fixType >= 3 && pos && (pos.latDeg !== 0 || pos.lonDeg !== 0);

  useEffect(() => {
    const seconds = prefs.fly?.trailSeconds;
    if (!seconds || !fix) {
      setTrail([]);
      return;
    }
    const time = liveTelemetry.capturedAtMs;
    setTrail((old) => [
      ...old.filter((p) => p.id === id && p.time > time - seconds * 1000).slice(-4999),
      { id, time, coords: [pos.latDeg, pos.lonDeg] },
    ]);
  }, [id, liveTelemetry, prefs.fly?.trailSeconds]);
  const warnings = [
    ...new Map(
      (liveTelemetry?.recentStatusTexts || [])
        .filter((w) => w.severity <= 4 || /prearm/i.test(w.text))
        .map((w) => [w.text, w]),
    ).values(),
  ];
  const latestWarning = warnings.at(-1)?.text;
  useEffect(() => {
    if (!prefs.general?.audio || !latestWarning || !id || !window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance(latestWarning);
    window.speechSynthesis.speak(speech);
  }, [latestWarning, id, prefs.general?.audio]);
  const messages = [
    ...warnings.map((w) => ({
      title: activeVehicleKey,
      message: w.text,
      level: 'warn',
      time: new Date(w.receivedAtMs).toLocaleTimeString(),
    })),
    ...alerts,
  ];
  useEffect(() => {
    if (!online || !hud || !pos) {
      setHistory([]);
      return;
    }
    setHistory((h) => [
      ...(h.at(-1)?.key === activeVehicleKey ? h.slice(-99) : []),
      { key: activeVehicleKey, alt: pos.relativeAltM, speed: hud.groundspeedMS, time: liveTelemetry.capturedAtMs },
    ]);
  }, [online, liveTelemetry]);
  useEffect(() => {
    let cancelled = false;
    if (!online) {
      setDiagnostics([]);
      return;
    }
    const refresh = () =>
      gcsApi
        .diagnostics(activeVehicleKey)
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
  }, [online, activeVehicleKey, activeTab, showToast]);
  const dronePos = useMemo(() => {
    const offsetLat = Math.sin(missionState.progress * Math.PI * 2) * 0.0008;
    const offsetLon = Math.cos(missionState.progress * Math.PI * 2) * 0.0009;
    return {
      lat: activeSite.lat + offsetLat,
      lon: activeSite.lon + offsetLon,
    };
  }, [activeSite, missionState.progress]);

  return (
    <div className="app-shell">
      <TopNavbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        backendStatus={backendStatus}
        onOpenConnectionDrawer={() => setDrawerMode('connection')}
        onOpenAlertsDrawer={() => setDrawerMode('alerts')}
        alertCount={messages.length}
        liveLabel={
          activeVehicleKey
            ? liveTelemetry
              ? liveTelemetry.flight.modeName +
                ' · ' +
                (liveTelemetry.flight.armed ? 'ARMED' : 'Disarmed') +
                ' · ' +
                (fix ? 'GPS fix' : 'No GPS fix')
              : 'Telemetry unavailable'
            : 'Demo · No flight controller'
        }
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        operatorSession={operatorSession}
        onOpenLoginModal={() => setShowLoginModal(true)}
      />

      {activeTab === 'routes' ? (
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
      ) : activeTab === 'station' ? (
        <Station
          key={id}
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
          key={id}
          id={id}
          records={recordings}
          start={async () => {
            try {
              await gcsApi.startRecording({ vehicleKey: activeVehicleKey || undefined });
              const res = await gcsApi.recordings();
              setRecordings(res.recordings || []);
              showToast('Telemetry recording started');
            } catch (err) {
              showToast(err.message);
            }
          }}
          stop={async () => {
            try {
              await gcsApi.stopRecording();
              const res = await gcsApi.recordings();
              setRecordings(res.recordings || []);
              showToast('Recording stopped');
            } catch (err) {
              showToast(err.message);
            }
          }}
        />
      ) : activeTab === 'mission' ? (
        <div className="main-workspace">
          <div className="left-control-column">
            <div className="left-route-wrap">
              {activeVehicleKey ? (
                <FlightPanel
                  key={activeVehicleKey}
                  controller={activeVehicle}
                  snap={liveTelemetry}
                  online={online}
                  warnings={warnings}
                  prefs={prefs}
                  fix={fix}
                />
              ) : (
                <MissionStrip
                  live={!!activeVehicleKey}
                  battery={current(liveTelemetry?.batteries?.[0])}
                  route={activeRoute}
                  routes={routes}
                  onSelectRoute={setActiveRouteId}
                  drone={selectedStation.drone}
                  missionState={missionState}
                  onToggleArm={handleToggleArm}
                  onToggleMissionPlay={handleToggleMissionPlay}
                  onTriggerRtl={handleTriggerRtl}
                />
              )}
            </div>

            <DockingSidebar
              stations={activeVehicleKey ? [] : stations}
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onChangeFrameLine={handleChangeFrameLine}
              liveVehicles={liveVehicles}
              activeVehicleKey={activeVehicleKey}
              onSelectLiveVehicle={async (key) => {
                try {
                  await gcsApi.selectVehicle(key);
                  setActiveVehicleKey(key);
                  showToast(`Selected live vehicle ${key}`);
                } catch (error) {
                  showToast(error.message);
                }
              }}
            />
          </div>

          <main className="map-viewport" aria-label="Aerial Mission Map">
            <details className="tools terrain-overlay"><summary>3D view</summary>
              <Landscape tiles={terrain.tiles} items={draft.mission.items} homeM={terrain.config.homeM} vehicle={fix?pos:null}/>
            </details>
            <MapCanvas
              legs={[trail.filter((p) => p.id === id).map((p) => p.coords)]}
              pack={pack}
              traffic={Object.values(liveTelemetry?.adsbTraffic ?? {})
                .map(current)
                .filter(Boolean)}
              points={activeVehicleKey && showSurveyOverlay ? draft.mission.items : []}
              centerLat={fix ? pos.latDeg : activeSite.lat}
              centerLon={fix ? pos.lonDeg : activeSite.lon}
              zoom={zoom}
              onZoomChange={setZoom}
              mapStyle={mapStyle}
              showSurveyOverlay={!activeVehicleKey && showSurveyOverlay}
              route={activeRoute}
              dronePosition={activeVehicleKey ? (fix ? { lat: pos.latDeg, lon: pos.lonDeg } : null) : dronePos}
              headingDeg={heading}
              missionRunning={missionState.running}
              panOffset={panOffset}
              onPanChange={setPanOffset}
            />

            {(!activeVehicleKey || prefs.fly?.showTelemetry !== false) && (
              <TelemetryHudCard
                source={source}
                imperial={prefs.general?.units === 'imperial'}
                live={Boolean(activeVehicleKey)}
                snapshot={liveTelemetry}
                drone={selectedStation.drone}
                videoStream={videoStream}
                missionRunning={missionState.running && !missionState.paused}
                onCapturePhoto={async () => {
                  if (backendStatus === 'connected' && activeVehicleKey) {
                    try {
                      await gcsApi.captureImage(activeVehicleKey);
                      showToast('Camera capture triggered via GCS-Engine');
                    } catch (err) {
                      showToast(`Capture failed: ${err.message}`);
                    }
                  } else {
                    showToast(`Captured frame (${selectedStation.drone.frameLine})`);
                  }
                }}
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
                if (activeVehicleKey && !showSurveyOverlay)
                  showToast(draft.mission.items.length ? 'Showing local draft mission' : 'No draft waypoints');
                setShowSurveyOverlay((v) => !v);
              }}
              headingDeg={heading}
            />

            <SpeedAltitudeChart live={!!activeVehicleKey} series={activeVehicleKey ? history : graphSeries} />
          </main>
        </div>
      ) : activeTab === 'calibration' ? (
        <CalibrationDashboard
          section={setupSection}
          setSection={setSetupSection}
          key={activeVehicleKey || 'offline'}
          vehicle={activeVehicle}
          onRefresh={bootstrapBackend}
          activeVehicleKey={activeVehicleKey}
          liveTelemetry={liveTelemetry}
          onShowToast={showToast}
          onBackToMission={() => setActiveTab('mission')}
        />
      ) : (
        <SecondaryViews
          tab={activeTab}
          stations={
            activeVehicleKey
              ? [
                  {
                    id: activeVehicleKey,
                    name: activeVehicleKey,
                    status: liveTelemetry?.flight.modeName ?? 'Offline',
                    batteryPct: warnings.some((w) => /battery/i.test(w.text))
                      ? '—'
                      : (current(liveTelemetry?.batteries?.[0])?.remainingPct ?? '—'),
                    drone: {
                      name: activeVehicle?.identity.firmwareFamily,
                      speedMS: hud?.groundspeedMS?.toFixed(1) ?? '—',
                      heightM: pos?.relativeAltM?.toFixed(1) ?? '—',
                    },
                  },
                ]
              : stations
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
          backendError={backendError}
          links={links}
          alerts={messages}
          onReconnect={() => reconnect((n) => n + 1)}
          onAddLink={async (payload) => {
            try {
              await gcsApi.addLink(payload);
              await bootstrapBackend();
              showToast(`Link ${payload.id} added`);
            } catch (err) {
              showToast(err.message);
            }
          }}
          onConnectLink={async (id) => {
            try {
              await gcsApi.connectLink(id);
              await bootstrapBackend();
            } catch (err) {
              showToast(err.message);
            }
          }}
          onDisconnectLink={async (id) => {
            try {
              await gcsApi.disconnectLink(id);
              await bootstrapBackend();
            } catch (err) {
              showToast(err.message);
            }
          }}
          onRemoveLink={async (id) => {
            try {
              await gcsApi.removeLink(id);
              await bootstrapBackend();
            } catch (err) {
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
          onLogin={(nextSession) => {
            setOperatorSession(nextSession);
            reconnect((n) => n + 1);
            showToast(`Signed in as ${nextSession.name} (${nextSession.role})`);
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
