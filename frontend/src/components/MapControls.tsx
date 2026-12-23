import React from 'react';
import { Maximize2, Scan, Plus, Minus, Navigation, Waves, Wifi } from 'lucide-react';

interface MapControlsProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetCenter: () => void;
  onToggleMapStyle: () => void;
  showSurveyOverlay: boolean;
  onToggleSurveyOverlay: () => void;

}

export default function MapControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onResetCenter,
  onToggleMapStyle,
  showSurveyOverlay,
  onToggleSurveyOverlay,

}: MapControlsProps) {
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
    </div>
  );
}
