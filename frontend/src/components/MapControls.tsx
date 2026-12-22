import React from 'react';
import { Maximize2, Scan, Plus, Minus, Navigation, Waves, Wifi } from 'lucide-react';

function getCardinal(deg: any) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

interface MapControlsProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetCenter: () => void;
  onToggleMapStyle: () => void;
  showSurveyOverlay: boolean;
  onToggleSurveyOverlay: () => void;
  headingDeg: number;
}

export default function MapControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onResetCenter,
  onToggleMapStyle,
  showSurveyOverlay,
  onToggleSurveyOverlay,
  headingDeg,
}: MapControlsProps) {
  const normalized = Number.isFinite(headingDeg) ? Math.round(((headingDeg % 360) + 360) % 360) % 360 : 0;
  const cardinal = getCardinal(normalized);

  return (
    <div className="map-controls-stack" aria-label="Map Zoom and Orientation Controls">
      <div className="map-top-pills">
        <button
          type="button"
          className="glass-panel map-pill-btn"
          onClick={onResetCenter}
          title="Recenter & Fit Map"
        >
          <Maximize2 size={14} />
        </button>
        <button
          type="button"
          className="glass-panel map-pill-btn"
          onClick={onToggleSurveyOverlay}
          title={showSurveyOverlay ? 'Hide Survey Boundary' : 'Show Survey Boundary'}
          style={{
            borderColor: showSurveyOverlay ? 'rgba(96, 165, 250, 0.5)' : undefined,
          }}
        >
          <Scan size={14} />
        </button>
      </div>

      <div className="glass-panel map-toolbar-vertical">
        <button type="button" className="map-tool-btn" onClick={onZoomIn} title={`Zoom In (${zoom})`}>
          <Plus size={14} />
        </button>
        <button type="button" className="map-tool-btn" onClick={onZoomOut} title={`Zoom Out (${zoom})`}>
          <Minus size={14} />
        </button>
        <button type="button" className="map-tool-btn" onClick={onResetCenter} title="Align North / Center Drone">
          <Navigation size={13} />
        </button>
        <button
          type="button"
          className="map-tool-btn"
          onClick={onToggleMapStyle}
          title="Toggle Satellite / Dark Vector Map"
        >
          <Waves size={13} />
        </button>
        <button type="button" className="map-tool-btn" onClick={onResetCenter} title="Telemetry Link Active">
          <Wifi size={13} />
        </button>
      </div>

      <div
        className="glass-panel compass-widget tabular"
        title={`Heading ${normalized}° ${cardinal}`}
        onClick={onResetCenter}
        style={{ cursor: 'pointer', visibility: !Number.isFinite(headingDeg) ? 'hidden' : 'visible' }}
      >
        <svg width="54" height="54" viewBox="0 0 54 54" style={{ position: 'absolute', inset: 0 }}>
          <circle
            cx="27"
            cy="27"
            r="23"
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="2 3"
          />
          <g transform={`rotate(${normalized} 27 27)`}>
            <polygon points="27,4 29.5,10 24.5,10" fill="#D94E28" />
          </g>
        </svg>
        <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.1 }}>
          {normalized}°
        </span>
        <span style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--text-secondary)', lineHeight: 1.1 }}>
          {cardinal}
        </span>
      </div>
    </div>
  );
}
