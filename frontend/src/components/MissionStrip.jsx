import React from 'react';
import {
  GitCommitHorizontal,
  Lock,
  Unlock,
  Flag,
  Pause,
  Play,
  SkipForward,
} from 'lucide-react';
import { formatDurationMs } from '../data/mockMissionData.js';

export default function MissionStrip({
  route,
  routes,
  onSelectRoute,
  drone, live, battery,
  missionState,
  onToggleArm,
  onToggleMissionPlay,
  onTriggerRtl,
}) {
  const estMmSs = formatDurationMs(route.estFlightTimeSec);
  const gsdCmPx = ((route.resolutionCmPx / 75) * 2.5).toFixed(1);
  const voltageText = `${drone.voltageV.toFixed(1).replace('.', ',')} Volt ${drone.tempC} C`;

  return (
    <div className="strip-card route-control-card" aria-label="Active Route & Flight Controls">
      <div className="route-card-top">
        <button
          type="button"
          className="route-badge-btn"
          onClick={() => {
            const idx = routes.findIndex((r) => r.id === route.id);
            const next = routes[(idx + 1) % routes.length];
            onSelectRoute(next.id);
          }}
          title="Click to cycle active mission route"
        >
          <GitCommitHorizontal size={16} style={{ flexShrink: 0, color: 'var(--text-secondary)' }} />
          <div style={{ minWidth: 0 }}>
            <div className="route-badge-title">{route.title}</div>
            <div className="route-badge-sub">{live?'Planning preview':route.subtitle}</div>
          </div>
        </button>

        <div className="battery-summary-pill tabular">
          <div>{live ? (battery?.voltageV?.toFixed(2)??'—')+' V · '+(battery?.remainingPct??'—')+'%' : voltageText}</div>
          <div className="sub">
            {live ? (battery?.consumedMah??'—')+' mAh used' : drone.packUsedMah+' / '+drone.packTotalMah+' mAh'}
          </div>
        </div>
      </div>

      <div className="route-card-bottom">
        <div className="route-stats-col tabular">
          <div className="route-stat-row">{estMmSs}</div>
          <div className="route-stat-row">{gsdCmPx} cm / px</div>
          <div className="route-stat-row">{route.areaHa.toFixed(1)} ha</div>
        </div>

        <div className="route-actions-grid">
          <button
            type="button"
            className={`tactical-btn ${missionState.armed ? 'active-green' : ''}`}
            onClick={onToggleArm}
            title={missionState.armed ? 'Vehicle Armed — Click to Disarm' : 'Vehicle Disarmed — Click to Arm'}
          >
            {missionState.armed ? <Unlock size={14} /> : <Lock size={14} />}
          </button>
          <button
            type="button"
            className={`tactical-btn ${missionState.rtlActive ? 'active-amber' : ''}`}
            onClick={onTriggerRtl}
            title="Return To Launch (RTL) / Flag Home"
          >
            <Flag size={14} />
          </button>
          <button
            type="button"
            className={`tactical-btn ${missionState.paused ? 'active-amber' : ''}`}
            onClick={() => onToggleMissionPlay('pause')}
            title="Hold / Pause Mission"
          >
            <Pause size={14} />
          </button>
          <button
            type="button"
            className={`tactical-btn ${missionState.running ? 'active-blue' : ''}`}
            onClick={() => onToggleMissionPlay('play')}
            title={missionState.running ? 'Mission Running' : 'Start / Resume Mission'}
          >
            {missionState.running ? <Play size={14} /> : <SkipForward size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
}
