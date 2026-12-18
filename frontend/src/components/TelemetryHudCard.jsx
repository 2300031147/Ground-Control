import { current } from '../api/useFlightData.js';
import React from 'react';
import { Mountain, Crosshair, MapPin, Flag, Gauge, Wind } from 'lucide-react';
import DroneCameraFeed from './DroneCameraFeed.jsx';

export default function TelemetryHudCard({
  drone,
  live,
  snapshot,
  source,
  imperial,
  videoStream,
  missionRunning,
  onCapturePhoto,
}) {
  const hud = current(snapshot?.flight.vfrHud);
  const pos = current(snapshot?.flight.globalPosition);
  const display = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
  const length = (v) => display(imperial ? v * 3.28084 : v) + (imperial ? ' ft' : ' m');
  const speed = (v) => display(imperial ? v * 2.23694 : v) + (imperial ? ' mph' : ' m/s');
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
            <div className="hud-tile-val">
              {live ? length(pos?.relativeAltM) : Math.round(drone.altitudeAtoM) + 'm'}
            </div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Crosshair size={14} />
          </div>
          <div>
            <div className="hud-tile-label">Bearing</div>
            <div className="hud-tile-val">
              {live ? display(hud?.headingDeg, 0) : Math.round(drone.bearingDeg)}° N
            </div>
          </div>
        </div>
      </div>

      {/* Center Live Drone Camera Feed */}
      {live ? (
        <div className="camera-feed-box" style={{ display: 'grid', placeItems: 'center' }}>
          {source && /^https?:/i.test(source) ? (
            /mjpeg|mjpg/i.test(source) ? (
              <img
                src={source}
                alt="Live camera"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            ) : (
              <video style={{ width: '100%', height: '100%' }} src={source} muted autoPlay controls />
            )
          ) : source ? (
            'Use Video settings for UDP / RTSP snapshots'
          ) : videoStream?.uri ? (
            'Video stream detected'
          ) : (
            'No camera stream'
          )}
        </div>
      ) : (
        <DroneCameraFeed
          drone={drone}
          videoStream={videoStream}
          missionRunning={missionRunning}
          onCapturePhoto={onCapturePhoto}
        />
      )}

      {/* Bottom 2x2 Metrics */}
      <div className="hud-pair">
        <div className="hud-tile">
          <div className="hud-tile-icon">
            <MapPin size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Ground Distance</div>
            <div className="hud-tile-val">
              {live ? length(snapshot?.flight.distanceFromHomeM) : drone.groundDistanceM.toFixed(1) + ' m'}
            </div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Flag size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Wind speed</div>
            <div className="hud-tile-val">{live ? '—' : drone.windSpeedMS.toFixed(1)} m/s</div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Gauge size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Ground speed</div>
            <div className="hud-tile-val">
              {live ? speed(hud?.groundspeedMS) : Math.round(drone.groundSpeedMS) + ' m/s'}
            </div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Wind size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Air speed</div>
            <div className="hud-tile-val">
              {live ? speed(hud?.airspeedMS) : Math.round(drone.airSpeedMS) + ' m/s'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
