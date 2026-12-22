import React from 'react';
import { ShieldCheck, Activity } from 'lucide-react';

interface SecondaryViewsProps {
  tab: string;
  stations: any;
  diagnostics: any;
  onOpenMissionTab: () => void;
}

export default function SecondaryViews({ tab, stations, diagnostics, onOpenMissionTab }: SecondaryViewsProps) {
  if (tab === 'home') {
    return (
      <div className="view-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600 }}>Fleet Overview</h2>
            <p style={{ color: '#9CA3AF', fontSize: 12, marginTop: 2 }}>
              {stations.length ? 'Connected controller telemetry' : 'No controller selected'}
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={onOpenMissionTab}>
            Return to Mission Map
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {stations.map((s: any) => (
            <div key={s.id} className="strip-card" style={{ padding: 16, gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{s.name}</div>
                  <div style={{ fontSize: 11, color: '#9CA3AF' }}>{s.drone.name}</div>
                </div>
                <span className="status-chip" style={{ color: '#4ADE80' }}>
                  {s.status}
                </span>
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

  return (
    <div className="view-panel">
      <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>Diagnostics &amp; GCS-Engine Integration</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div className="strip-card" style={{ padding: 16, gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <ShieldCheck size={16} color="#4ADE80" /> Pre-Flight Diagnostics
          </div>
          {diagnostics.length === 0 ? (
            <div style={{ color: '#9CA3AF', fontSize: 12 }}>No diagnostic reports available.</div>
          ) : (
            diagnostics.map((d: any, idx: number) => (
              <div key={idx} className="station-card">
                <div style={{ fontWeight: 600 }}>{d.code || d.title}</div>
                <div style={{ color: '#9CA3AF', fontSize: 11 }}>{d.message}</div>
              </div>
            ))
          )}
        </div>

        <div className="strip-card" style={{ padding: 16, gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Activity size={16} color="#3B82F6" /> Backend startup with GCS_API_TOKEN configured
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
          >{`cd GCS-Engine\nnpm run build\nnpm run start:server`}</pre>
        </div>
      </div>
    </div>
  );
}
