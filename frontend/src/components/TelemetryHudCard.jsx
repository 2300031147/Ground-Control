import { VideoFrames } from './StationExtras.jsx';
import { current } from '../api/useFlightData.js';
import React from 'react';
import { Mountain, Crosshair, MapPin, Flag, Gauge, Wind } from 'lucide-react';
export default function TelemetryHudCard({
  snapshot,
  source,
  imperial,
  videoStream,
}) {
  const hud = current(snapshot?.flight.vfrHud);
  const pos = current(snapshot?.flight.globalPosition);
  const display = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
  const length = (v) => display(imperial && Number.isFinite(v) ? v * 3.28084 : v) + (imperial ? ' ft' : ' m');
  const speed = (v) => display(imperial && Number.isFinite(v) ? v * 2.23694 : v) + (imperial ? ' mph' : ' m/s');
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
              {length(pos?.relativeAltM)}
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
              {display(hud?.headingDeg, 0)}° N
            </div>
          </div>
        </div>
      </div>

      {/* Center Live Drone Camera Feed */}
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
            <VideoFrames key={source} uri={source} />
          ) : videoStream?.uri ? (
            'Video stream detected'
          ) : (
            'No camera stream'
          )}
        </div>
      {/* Bottom 2x2 Metrics */}
      <div className="hud-pair">
        <div className="hud-tile">
          <div className="hud-tile-icon">
            <MapPin size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Ground Distance</div>
            <div className="hud-tile-val">
              {length(snapshot?.flight.distanceFromHomeM)}
            </div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Flag size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Wind speed</div>
            <div className="hud-tile-val">{'—'} m/s</div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Gauge size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Ground speed</div>
            <div className="hud-tile-val">
              {speed(hud?.groundspeedMS)}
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
              {speed(hud?.airspeedMS)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
