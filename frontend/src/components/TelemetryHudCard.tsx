import type { Snapshot } from '../contracts.ts';
import { VideoFrames } from './StationExtras.tsx';
import { current } from '../api/useFlightData.ts';
import React from 'react';
import { Crosshair, MapPin, Flag, Gauge, Wind } from 'lucide-react';
interface TelemetryHudCardProps {
  snapshot: Snapshot | null;
  source: string;
  imperial: boolean;
  videoStream: any;
}

export default function TelemetryHudCard({ snapshot, source, imperial, videoStream }: TelemetryHudCardProps) {
  const hud = current(snapshot?.flight.vfrHud);
  const display = (value: any, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
  const length = (v: any) => display(imperial && Number.isFinite(v) ? v * 3.28084 : v) + (imperial ? ' ft' : ' m');
  const speed = (v: any) =>
    display(imperial && Number.isFinite(v) ? v * 2.23694 : v) + (imperial ? ' mph' : ' m/s');
  return (
    <div className="glass-panel hud-telemetry-card tabular" aria-label="Live Flight Telemetry & Camera HUD">
      {/* Center Live Drone Camera Feed */}
      <div className="camera-feed-box" style={{ display: 'grid', placeItems: 'center' }}>
        {source && /^https?:/i.test(source) ? (
          /mjpeg|mjpg/i.test(source) ? (
            <img src={source} alt="Live camera" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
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
      <div className="hud-tile">
        <Crosshair size={14} />
        <span className="hud-tile-label">Bearing</span>
        <span className="hud-tile-val">{display(hud?.headingDeg, 0)}° N</span>
      </div>
      <div className="hud-pair">
        <div className="hud-tile">
          <div className="hud-tile-icon">
            <MapPin size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Ground Distance</div>
            <div className="hud-tile-val">{length(snapshot?.flight.distanceFromHomeM)}</div>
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
            <div className="hud-tile-val">{speed(hud?.groundspeedMS)}</div>
          </div>
        </div>

        <div className="hud-tile">
          <div className="hud-tile-icon">
            <Wind size={13} />
          </div>
          <div>
            <div className="hud-tile-label">Air speed</div>
            <div className="hud-tile-val">{speed(hud?.airspeedMS)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
