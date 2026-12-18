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
  const [activeTab, setActiveTab] = useState('mission');
  const [activeSiteId, setActiveSiteId] = useState('surat');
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
  const [graphSeries, setGraphSeries] = useState(INITIAL_GRAPH_SERIES);

  // Backend connectivity & real MAVLink state
  const [backendStatus, setBackendStatus] = useState('disconnected');
  const [backendError, setBackendError] = useState('');
  const [drawerMode, setDrawerMode] = useState(null); // null | 'connection' | 'alerts'
  const [links, setLinks] = useState([]);
  const [liveVehicles, setLiveVehicles] = useState([]);
  const [activeVehicleKey, setActiveVehicleKey] = useState(null);
  const [parameters, setParameters] = useState([]);
  const [recordings, setRecordings] = useState([]);
  const [diagnostics, setDiagnostics] = useState([]);
  const [videoStream, setVideoStream] = useState(null);
  const [liveTelemetry, setLiveTelemetry] = useState(null);
  const [calibrationEvent, setCalibrationEvent] = useState(null);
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

  const activeSite = useMemo(
    () => SITES.find((s) => s.id === activeSiteId) || SITES[0],
    [activeSiteId],
  );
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
        gcsApi.vehicles().catch(() => ({ activeVehicleKey: null, vehicles: [] })),
        gcsApi.recordings().catch(() => ({ recordings: [] })),
      ]);
      setLinks(linksRes.links || []);
      setLiveVehicles(vehiclesRes.vehicles || []);
      setActiveVehicleKey(vehiclesRes.activeVehicleKey || null);
      setRecordings(recRes.recordings || []);
      setBackendStatus('connected');
      setBackendError('');
    } catch (err) {
      setBackendStatus('disconnected');
      setBackendError(err?.message || 'Unable to reach GCS-Engine');
    }
  }, []);

  useEffect(() => {
    bootstrapBackend();
    const disconnectWs = connectGcsEvents(
      (evt) => {
        if (!evt?.type) return;
        if (evt.type === 'TelemetryUpdated' && evt.payload?.snapshot) {
          const snap = evt.payload.snapshot;
          if (snap.vehicleKey === activeVehicleKey || !activeVehicleKey) {
            setLiveTelemetry(snap);
            const gPos = snap.flight?.globalPosition?.value;
            const hud = snap.flight?.vfrHud?.value;
            const bat = Object.values(snap.batteries || {})[0]?.value;
            const att = snap.flight?.attitude?.value;
            const firstStream = Object.values(snap.videoStreams || {})[0]?.value;
            if (firstStream) {
              setVideoStream(firstStream);
            }

            setStations((prev) =>
              prev.map((st, i) =>
                i !== 0
                  ? st
                  : {
                      ...st,
                      batteryPct: bat?.remainingPct ?? st.batteryPct,
                      drone: {
                        ...st.drone,
                        voltageV: bat?.voltageV ?? st.drone.voltageV,
                        tempC: bat?.temperatureC ?? st.drone.tempC,
                        batteryPct: bat?.remainingPct ?? st.drone.batteryPct,
                        groundSpeedMS: hud?.groundspeedMS ?? st.drone.groundSpeedMS,
                        airSpeedMS: hud?.airspeedMS ?? st.drone.airSpeedMS,
                        altitudeAtoM: gPos?.relativeAltM ?? st.drone.altitudeAtoM,
                        bearingDeg: hud?.headingDeg ?? st.drone.bearingDeg,
                        headingDeg: hud?.headingDeg ?? att?.yawDeg ?? st.drone.headingDeg,
                      },
                    },
              ),
            );
          }
        } else if (evt.type === 'VehicleDiscovered' || evt.type === 'VehicleDisconnected') {
          gcsApi.vehicles().then((v) => {
            setLiveVehicles(v.vehicles || []);
            setActiveVehicleKey(v.activeVehicleKey || null);
          }).catch(() => {});
        } else if (
          evt.type === 'CalibrationProgress' ||
          evt.type === 'CalibrationCompleted' ||
          evt.type === 'CalibrationFailed'
        ) {
          if (evt.payload?.session) {
            setCalibrationEvent(evt.payload.session);
          } else if (evt.payload) {
            setCalibrationEvent(evt.payload);
          }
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

    return () => disconnectWs();
  }, [activeVehicleKey, bootstrapBackend]);

  // Smooth telemetry simulation loop when mission is running in standalone mode
  useEffect(() => {
    if (!missionState.running || missionState.paused) return undefined;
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
  }, [missionState.running, missionState.paused, selectedStationId]);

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
      prev.map((st) =>
        st.id === stationId ? { ...st, drone: { ...st.drone, frameLine } } : st,
      ),
    );
  };

  const handleToggleArm = async () => {
    const nextArm = !missionState.armed;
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
        alertCount={alerts.length}
        sites={SITES}
        activeSiteId={activeSiteId}
        onSelectSite={(id) => {
          setActiveSiteId(id);
          setPanOffset({ x: 0, y: 0 });
        }}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {activeTab === 'mission' ? (
        <div className="main-workspace">
          <div className="left-control-column">
            <div className="left-route-wrap">
              <MissionStrip
                route={activeRoute}
                routes={routes}
                onSelectRoute={setActiveRouteId}
                drone={selectedStation.drone}
                missionState={missionState}
                onToggleArm={handleToggleArm}
                onToggleMissionPlay={handleToggleMissionPlay}
                onTriggerRtl={handleTriggerRtl}
              />
            </div>

            <DockingSidebar
              stations={stations}
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onChangeFrameLine={handleChangeFrameLine}
              liveVehicles={liveVehicles}
              activeVehicleKey={activeVehicleKey}
              onSelectLiveVehicle={async (key) => {
                setActiveVehicleKey(key);
                try {
                  await gcsApi.selectVehicle(key);
                  showToast(`Selected live vehicle ${key}`);
                } catch {
                  // ignore
                }
              }}
            />
          </div>

          <main className="map-viewport" aria-label="Aerial Mission Map">
              <MapCanvas
                centerLat={activeSite.lat}
                centerLon={activeSite.lon}
                zoom={zoom}
                onZoomChange={setZoom}
                mapStyle={mapStyle}
                showSurveyOverlay={showSurveyOverlay}
                route={activeRoute}
                dronePosition={dronePos}
                headingDeg={selectedStation.drone.headingDeg}
                missionRunning={missionState.running}
                panOffset={panOffset}
                onPanChange={setPanOffset}
              />

              <TelemetryHudCard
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

              <MapControls
                zoom={zoom}
                onZoomIn={() => setZoom((z) => Math.min(19, z + 1))}
                onZoomOut={() => setZoom((z) => Math.max(13, z - 1))}
                onResetCenter={() => {
                  setPanOffset({ x: 0, y: 0 });
                  setZoom(17);
                }}
                onToggleMapStyle={() =>
                  setMapStyle((s) => (s === 'satellite' ? 'dark' : 'satellite'))
                }
                showSurveyOverlay={showSurveyOverlay}
                onToggleSurveyOverlay={() => setShowSurveyOverlay((v) => !v)}
                headingDeg={selectedStation.drone.headingDeg}
              />

            <SpeedAltitudeChart series={graphSeries} />
          </main>
        </div>
      ) : activeTab === 'calibration' ? (
        <CalibrationDashboard
          backendStatus={backendStatus}
          activeVehicleKey={activeVehicleKey}
          drone={selectedStation.drone}
          liveTelemetry={liveTelemetry}
          calibrationEvent={calibrationEvent}
          onShowToast={showToast}
          onBackToMission={() => setActiveTab('mission')}
          onUpdateBatteryCapacity={(cap) => {
            setStations((prev) =>
              prev.map((st) =>
                st.id === selectedStationId
                  ? { ...st, drone: { ...st.drone, mahTotal: cap, packTotalMah: cap } }
                  : st,
              ),
            );
          }}
        />
      ) : (
        <SecondaryViews
          tab={activeTab}
          stations={stations}
          route={activeRoute}
          backendStatus={backendStatus}
          activeVehicleKey={activeVehicleKey}
          parameters={parameters}
          recordings={recordings}
          diagnostics={diagnostics}
          onOpenMissionTab={() => setActiveTab('mission')}
          onSyncParameters={async () => {
            if (!activeVehicleKey) {
              showToast('Connect a vehicle to GCS-Engine first');
              return;
            }
            try {
              await gcsApi.syncParameters(activeVehicleKey);
              const res = await gcsApi.parameters(activeVehicleKey);
              setParameters(res.parameters || []);
              showToast(`Synced ${(res.parameters || []).length} parameters`);
            } catch (err) {
              showToast(err.message);
            }
          }}
          onStartRecording={async () => {
            try {
              await gcsApi.startRecording({ vehicleKey: activeVehicleKey || undefined });
              const res = await gcsApi.recordings();
              setRecordings(res.recordings || []);
              showToast('Telemetry recording started');
            } catch (err) {
              showToast(err.message);
            }
          }}
          onStopRecording={async () => {
            try {
              await gcsApi.stopRecording();
              const res = await gcsApi.recordings();
              setRecordings(res.recordings || []);
              showToast('Recording stopped');
            } catch (err) {
              showToast(err.message);
            }
          }}
          onUploadMission={async (wps) => {
            if (!activeVehicleKey) {
              showToast(`Mission "${activeRoute.name}" validated (${wps.length} WPs)`);
              return;
            }
            try {
              await gcsApi.uploadMission(activeVehicleKey, {
                type: 'mission',
                items: wps,
              });
              showToast('Mission uploaded to autopilot');
            } catch (err) {
              showToast(err.message);
            }
          }}
        />
      )}

      {drawerMode && (
        <ConnectionDrawer
          mode={drawerMode}
          onClose={() => setDrawerMode(null)}
          backendStatus={backendStatus}
          backendError={backendError}
          links={links}
          alerts={alerts}
          onReconnect={bootstrapBackend}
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
