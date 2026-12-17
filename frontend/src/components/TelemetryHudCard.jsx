import React from 'react';
import { Mountain, Crosshair, MapPin, Flag, Gauge, Wind } from 'lucide-react';
import DroneCameraFeed from './DroneCameraFeed.jsx';

export default function TelemetryHudCard({
  drone,
  videoStream,
  missionRunning,
  onCapturePhoto,
}) {
  return (
    <div className="glass-panel hud-telemetry-card tabular" aria-label="Live Flight Telemetry & Camera HUD">
      {/* Top Row: Altitude ATO & Bearing */}
      <div className="hud-pair">
        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Mountain size={14} />
          </div>
          <div>
            <div className="hud-tile-label">Altitude ATO</div>
            <div className="hud-tile-val">{Math.round(drone.altitudeAtoM)}m</div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Crosshair size={14} />
          </div>
          <div>
            <div className="hud-tile-label">Bearing</div>
            <div className="hud-tile-val">{Math.round(drone.bearingDeg)}° N</div>
          </div>
        </div>
      </div>

      {/* Center Live Drone Camera Feed */}
      <DroneCameraFeed
        drone={drone}
        videoStream={videoStream}
        missionRunning={missionRunning}
        onCapturePhoto={onCapturePhoto}
      />

      {/* Bottom 2x2 Metrics */}
      <div className="hud-pair">
        <div className="hud-tile">
          <div className="hud-tile-icon">
            <MapPin size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Ground Distance</div>
            <div className="hud-tile-val">{drone.groundDistanceM.toFixed(1)} m</div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Flag size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Wind speed</div>
            <div className="hud-tile-val">{drone.windSpeedMS.toFixed(1)} m/s</div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Gauge size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Ground speed</div>
            <div className="hud-tile-val">{Math.round(drone.groundSpeedMS)} m/s</div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Wind size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Air speed</div>
            <div className="hud-tile-val">{Math.round(drone.airSpeedMS)} m/s</div>
          </div>
        </div>
      </div>
    </div>
  );
}
