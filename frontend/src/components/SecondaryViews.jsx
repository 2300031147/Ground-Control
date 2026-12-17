import React, { useState } from 'react';
import { Upload, Download, Play, Square, RefreshCw, ShieldCheck, Activity } from 'lucide-react';
import { formatDurationHms } from '../data/mockMissionData.js';

export default function SecondaryViews({
  tab,
  stations,
  route,
  backendStatus,
  activeVehicleKey,
  parameters,
  recordings,
  diagnostics,
  onSyncParameters,
  onStartRecording,
  onStopRecording,
  onUploadMission,
  onOpenMissionTab,
}) {
  const [paramFilter, setParamFilter] = useState('');

  if (tab === 'home') {
    return (
      <div className="view-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600 }}>Fleet &amp; Docking Overview</h2>
            <p style={{ color: '#9CA3AF', fontSize: 12, marginTop: 2 }}>
              Autonomous dock status, battery readiness, and active mission telemetry
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={onOpenMissionTab}>
            Return to Mission Map
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {stations.map((s) => (
            <div key={s.id} className="strip-card" style={{ padding: 16, gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{s.name}</div>
                  <div style={{ fontSize: 11, color: '#9CA3AF' }}>{s.drone.name}</div>
                </div>
                <span className="status-chip" style={{ color: '#4ADE80' }}>{s.status}</span>
              </div>
              <div className="drone-specs-grid tabular" style={{ marginTop: 6 }}>
                <div>
                  <div className="spec-label">BATTERY</div>
                  <div className="spec-val">{s.batteryPct}%</div>
                </div>
                <div>
                  <div className="spec-label">SPEED</div>
                  <div className="spec-val">{s.drone.speedMS} m/s</div>
                </div>
                <div>
                  <div className="spec-label">HEIGHT</div>
                  <div className="spec-val">{s.drone.heightM} m</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'routes') {
    const waypoints = route.polygon.map(([px, py], i) => ({
      seq: i + 1,
      cmd: i === 0 ? 'NAV_TAKEOFF' : 'NAV_WAYPOINT',
      lat: (21.1702 + py * 0.008).toFixed(6),
      lon: (72.8311 + px * 0.008).toFixed(6),
      altM: route.flightAltM,
      holdS: 0,
    }));

    return (
      <div className="view-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600 }}>Route Plan — {route.name}</h2>
            <p style={{ color: '#9CA3AF', fontSize: 12, marginTop: 2 }}>
              {route.waypoints} waypoints · {route.estFlightDistanceM} m · Est. {formatDurationHms(route.estFlightTimeSec)}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-ghost" onClick={onOpenMissionTab}>
              View on Map
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => onUploadMission(waypoints)}
            >
              <Upload size={13} /> Upload to Vehicle
            </button>
          </div>
        </div>

        <div className="strip-card" style={{ padding: 0, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', color: '#9CA3AF', fontSize: 11 }}>
                <th style={{ padding: '10px 14px' }}>Seq</th>
                <th style={{ padding: '10px 14px' }}>Command</th>
                <th style={{ padding: '10px 14px' }}>Latitude</th>
                <th style={{ padding: '10px 14px' }}>Longitude</th>
                <th style={{ padding: '10px 14px' }}>Altitude</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {waypoints.map((wp) => (
                <tr key={wp.seq} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>WP {wp.seq}</td>
                  <td style={{ padding: '10px 14px' }}>
                    <span className="status-chip">{wp.cmd}</span>
                  </td>
                  <td style={{ padding: '10px 14px' }}>{wp.lat}</td>
                  <td style={{ padding: '10px 14px' }}>{wp.lon}</td>
                  <td style={{ padding: '10px 14px' }}>{wp.altM} m</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'recordings') {
    return (
      <div className="view-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600 }}>Telemetry Recordings &amp; Replay</h2>
            <p style={{ color: '#9CA3AF', fontSize: 12, marginTop: 2 }}>
              Record live MAVLink streams via GCS-Engine or replay archived `.tlog` sessions
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-primary" onClick={onStartRecording}>
              <Play size={13} /> Start Recording
            </button>
            <button type="button" className="btn-ghost" onClick={onStopRecording}>
              <Square size={13} /> Stop Recording
            </button>
          </div>
        </div>

        <div className="strip-card" style={{ padding: 14 }}>
          {recordings.length === 0 ? (
            <div style={{ color: '#9CA3AF', fontSize: 12 }}>
              {backendStatus === 'connected'
                ? 'No telemetry recordings saved yet. Click Start Recording to capture.'
                : 'Connect to GCS-Engine to manage SQLite/JSONL telemetry recordings.'}
            </div>
          ) : (
            recordings.map((r) => (
              <div
                key={r.recordingId}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '8px 0',
                  borderBottom: '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>{r.fileName || r.recordingId}</div>
                  <div style={{ fontSize: 11, color: '#9CA3AF' }}>{r.status} · {r.messageCount ?? 0} frames</div>
                </div>
                <span className="status-chip">{r.vehicleKey || 'All Links'}</span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (tab === 'settings') {
    const filteredParams = parameters.filter(
      (p) => !paramFilter || p.name?.toLowerCase().includes(paramFilter.toLowerCase()),
    );

    return (
      <div className="view-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600 }}>Vehicle Parameters &amp; Engine Settings</h2>
            <p style={{ color: '#9CA3AF', fontSize: 12, marginTop: 2 }}>
              Active Vehicle: {activeVehicleKey || 'Simulated MJX Drone (connect GCS-Engine for live MAVLink params)'}
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={onSyncParameters}>
            <RefreshCw size={13} /> Sync Parameters
          </button>
        </div>

        <div className="search-box" style={{ maxWidth: 320, marginBottom: 12 }}>
          <input
            placeholder="Filter parameter name (e.g. RTL_ALT)..."
            value={paramFilter}
            onChange={(e) => setParamFilter(e.target.value)}
          />
        </div>

        <div className="strip-card" style={{ padding: 14 }}>
          {filteredParams.length === 0 ? (
            <div style={{ color: '#9CA3AF', fontSize: 12 }}>
              No live parameters loaded yet. Connect a MAVLink vehicle and click Sync Parameters.
            </div>
          ) : (
            filteredParams.slice(0, 80).map((p) => (
              <div
                key={p.name}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '6px 0',
                  borderBottom: '1px solid rgba(255,255,255,0.05)',
                }}
              >
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>{p.name}</span>
                <span className="tabular" style={{ fontWeight: 600 }}>{p.value}</span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="view-panel">
      <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>Diagnostics &amp; GCS-Engine Integration</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div className="strip-card" style={{ padding: 16, gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <ShieldCheck size={16} color="#4ADE80" /> Pre-Flight Diagnostics
          </div>
          {diagnostics.length === 0 ? (
            <div style={{ color: '#9CA3AF', fontSize: 12 }}>
              All monitored airframe, battery, and link checks nominal.
            </div>
          ) : (
            diagnostics.map((d, idx) => (
              <div key={idx} className="station-card">
                <div style={{ fontWeight: 600 }}>{d.code || d.title}</div>
                <div style={{ color: '#9CA3AF', fontSize: 11 }}>{d.message}</div>
              </div>
            ))
          )}
        </div>

        <div className="strip-card" style={{ padding: 16, gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Activity size={16} color="#3B82F6" /> Backend Startup Command
          </div>
          <pre
            style={{
              background: '#0C0D10',
              padding: 12,
              borderRadius: 8,
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: '#D1D5DB',
              overflowX: 'auto',
            }}
          >{`cd GCS-Engine\nnpm run build\nGCS_API_TOKEN=dev-local-secret-token-change-me npm run start:server`}</pre>
        </div>
      </div>
    </div>
  );
}
