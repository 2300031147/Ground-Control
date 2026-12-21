import { transferLogs } from './api/logTransfer.js';
import { Landscape } from './components/Landscape.jsx';
import Planner, { emptyPlan } from './components/Planner.jsx';
import Analyze from './components/Analyze.jsx';
import ReplayPage from './components/ReplayPage.jsx';
import Station from './components/Station.jsx';
import FlightPanel from './components/FlightPanel.jsx';
import { station } from './components/Tools.jsx';
import { cancelRates, controllers, current, useFlightData } from './api/useFlightData.js';
import React, { useCallback, useEffect, useState } from 'react';
import TopNavbar from './components/TopNavbar.jsx';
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
// Initial map viewport only. Aircraft positions require a live GPS fix.
const activeSite={lat:21.1702,lon:72.8311};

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
  const [operatorSession, setOperatorSession] = useState(() => loadOperatorSession());
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Map view state
  const [zoom, setZoom] = useState(17);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [mapStyle, setMapStyle] = useState('satellite');
  const [showSurveyOverlay, setShowSurveyOverlay] = useState(false);

  const [history,setHistory]=useState([]);
  // Backend connectivity & real MAVLink state
  const [backendStatus, setBackendStatus] = useState('disconnected');
  const [backendError, setBackendError] = useState('');
  const [drawerMode, setDrawerMode] = useState(null); // null | 'connection' | 'alerts'
  const [links, setLinks] = useState([]);
  const [liveVehicles, setLiveVehicles] = useState([]);
  const [activeVehicleKey, setActiveVehicleKey] = useState(null);
  const [recordings, setRecordings] = useState([]);
  const [diagnostics, setDiagnostics] = useState([]);
  const activeVehicle = liveVehicles.find((v) => v.identity.vehicleKey === activeVehicleKey);
  const online =
    backendStatus === 'connected' &&
    activeVehicle?.connectionStatus === 'connected' &&
    activeVehicle.heartbeatAgeMs < 4000;
  const liveTelemetry = useFlightData(activeVehicleKey, online,
    links.some(link => link.linkId === activeVehicle?.identity.linkId && link.type === 'serial'));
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
    config: { obstacleBufferM:5,padHeightM:0,homeM: NaN, toleranceM: 0, transitM: 50, clearanceM: 30, intervalM: 25, climbMS: 3, descentMS: 2 },
  });
  const [draft, setDraft] = useState(emptyPlan);
  const id = online ? activeVehicleKey : null;
  const [logFolder, selectLogFolder] = useState(null);
  const [transferStatus, reportTransfer] = useState('');
  useEffect(() => {
    if (
      !id ||
      activeVehicle?.identity.firmwareFamily !== 'px4' ||
      activeVehicle.armed !== false ||
      !prefs.px4Logs?.autoDownload ||
      logFolder?.id !== id
    )
      return;
    let cancelled = false;
    const start = setTimeout(async () => {
      try {
        reportTransfer('Checking onboard logs…');
        const { logs } = await station('vehicles/' + encodeURIComponent(id) + '/logs');
        const saved = await transferLogs(id, logFolder.handle, logs, () => cancelled);
        if (!cancelled) reportTransfer(saved + ' new logs saved');
      } catch (e) {
        if (!cancelled) reportTransfer(e.message);
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(start);
      reportTransfer('');
    };
  }, [id, activeVehicle?.identity.firmwareFamily, activeVehicle?.armed, prefs.px4Logs?.autoDownload, logFolder]);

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
      setActiveVehicleKey((prev) =>
        list.some(
          (v) => v.identity.vehicleKey === prev && v.connectionStatus === 'connected' && v.heartbeatAgeMs < 4000,
        )
          ? prev
          : key,
      );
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
  }, [activeVehicleKey]);

  const videoStream=current(Object.values(liveTelemetry?.videoStreams??{})[0]);
  const gps = current(liveTelemetry?.gps?.[0]);
  const pos = current(liveTelemetry?.flight.globalPosition);
  const hud = current(liveTelemetry?.flight.vfrHud);
  const heading = hud?.headingDeg ?? current(liveTelemetry?.flight.attitude)?.yawDeg;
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
                (liveTelemetry.flight.armed===true ? 'ARMED' : liveTelemetry.flight.armed===false?'Disarmed':'Arm state unknown') +
                ' · ' +
                (fix ? 'GPS fix' : 'No GPS fix')
              : 'Telemetry unavailable'
            : backendStatus==='connected'?'No flight controller':'GCS offline'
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
          logFolder={logFolder?.id === id ? logFolder?.handle : null}
          selectLogFolder={selectLogFolder}
          transferStatus={transferStatus}
          family={activeVehicle?.identity.firmwareFamily}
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
          controller={activeVehicle}
          snapshot={liveTelemetry}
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
      ) : activeTab === 'replay' ? (
        <ReplayPage records={recordings} />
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
                <section className="station-card tools" style={{cursor:'default',padding:16}}>
                 <strong>{backendStatus==='connected'?'Waiting for a flight controller':'GCS offline'}</strong>
                 <p>Connect a controller by USB or power on a paired telemetry radio.</p>
                 <button className="btn-primary" onClick={()=>setDrawerMode('connection')}>Manage connections</button>
                </section>
              )}
            </div>
            <DockingSidebar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              liveVehicles={backendStatus==='connected'?liveVehicles:[]}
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
              legs={[trail.filter((p) => p.id === id).map((p) => p.coords)]}
              pack={pack}
              traffic={Object.values(liveTelemetry?.adsbTraffic ?? {})
                .map(current)
                .filter(Boolean)}
              points={showSurveyOverlay ? draft.mission.items : []}
              centerLat={fix ? pos.latDeg : activeSite.lat}
              centerLon={fix ? pos.lonDeg : activeSite.lon}
              zoom={zoom}
              onZoomChange={setZoom}
              mapStyle={mapStyle}
              dronePosition={fix?{lat:pos.latDeg,lon:pos.lonDeg}:null}
              headingDeg={heading}
              panOffset={panOffset}
              onPanChange={setPanOffset}
            />

            {prefs.fly?.showTelemetry !== false && (
              <TelemetryHudCard
                source={source}
                imperial={prefs.general?.units === 'imperial'}
                snapshot={liveTelemetry}
                videoStream={videoStream}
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
                  showToast(draft.mission.items.length ? 'Showing local draft mission' : 'No draft waypoints');
                setShowSurveyOverlay((v) => !v);
              }}
              headingDeg={heading}
            />

            <SpeedAltitudeChart series={online ? history.filter(p=>p.key===id) : []} />
          </main>
        </div>
      ) : activeTab === 'calibration' ? (
        <CalibrationDashboard
          section={setupSection}
          setSection={setSetupSection}
          key={(activeVehicleKey || 'offline') + ':' + activeVehicle?.firstSeenAtMs}
          joystickSettings={prefs.joystick}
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
            online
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
              if (activeVehicle?.identity.linkId === id) cancelRates(activeVehicleKey);
              await gcsApi.disconnectLink(id);
              await bootstrapBackend();
            } catch (err) {
              showToast(err.message);
            }
          }}
          onRemoveLink={async (id) => {
            try {
              if (activeVehicle?.identity.linkId === id) cancelRates(activeVehicleKey);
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
