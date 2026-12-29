import type { Snapshot } from '../contracts.ts';
import { VideoFrames } from './StationExtras.tsx';
import { current } from '../api/useFlightData.ts';
import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Flag,
  Gauge,
  MapPin,
  Minus,
  Wind,
} from 'lucide-react';

interface TelemetryHudCardProps {
  snapshot: Snapshot | null;
  source: string;
  imperial: boolean;
  videoStream: any;
}

export default function TelemetryHudCard({ snapshot, source, imperial, videoStream }: TelemetryHudCardProps) {
  const [cameraOpen, setCameraOpen] = useState(true);
  const [infoOpen, setInfoOpen] = useState(true);

  const hud = current(snapshot?.flight.vfrHud);
  const display = (value: any, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
  const length = (v: any) => display(imperial && Number.isFinite(v) ? v * 3.28084 : v) + (imperial ? ' ft' : ' m');
  const speed = (v: any) =>
    display(imperial && Number.isFinite(v) ? v * 2.23694 : v) + (imperial ? ' mph' : ' m/s');

  const bearingText = `${display(hud?.headingDeg, 0)}° N`;
  const distText = length(snapshot?.flight.distanceFromHomeM);
  const groundSpeedText = speed(hud?.groundspeedMS);
  const airSpeedText = speed(hud?.airspeedMS);

  return (
    <div className="hud-bottom-left-dock tabular" aria-label="Live Flight Telemetry & Camera HUD">
      {cameraOpen ? (
        <div className="glass-panel hud-telemetry-card hud-dock-card">
          <div className="camera-feed-box" style={{ display: 'grid', placeItems: 'center' }}>
            <button
              type="button"
              className="cam-minimize-btn"
              onClick={() => setCameraOpen(false)}
              title="Minimize camera feed"
              aria-label="Minimize camera feed"
            >
              <Minus size={13} />
            </button>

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

          {infoOpen ? (
            <div className="hud-info-section">
              <button
                type="button"
                className="hud-info-toggle"
                onClick={() => setInfoOpen(false)}
                aria-expanded="true"
                title="Collapse telemetry info"
              >
                <span>Telemetry</span>
                <ChevronDown size={13} />
              </button>

              <div className="hud-tile">
                <Crosshair size={14} />
                <span className="hud-tile-label">Bearing</span>
                <span className="hud-tile-val">{bearingText}</span>
              </div>

              <div className="hud-pair">
                <div className="hud-tile">
                  <div className="hud-tile-icon">
                    <MapPin size={13} />
                  </div>
                  <div>
                    <div className="hud-tile-label">Ground Distance</div>
                    <div className="hud-tile-val">{distText}</div>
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
                    <div className="hud-tile-val">{groundSpeedText}</div>
                  </div>
                </div>

                <div className="hud-tile">
                  <div className="hud-tile-icon">
                    <Wind size={13} />
                  </div>
                  <div>
                    <div className="hud-tile-label">Air speed</div>
                    <div className="hud-tile-val">{airSpeedText}</div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="hud-info-bar"
              onClick={() => setInfoOpen(true)}
              aria-expanded="false"
              title="Expand telemetry info"
            >
              <span className="hud-bar-metrics">
                <span>
                  <Crosshair size={11} /> {bearingText}
                </span>
                <span>
                  <MapPin size={11} /> {distText}
                </span>
                <span>
                  <Gauge size={11} /> {groundSpeedText}
                </span>
              </span>
              <ChevronUp size={13} />
            </button>
          )}
        </div>
      ) : (
        <div className="hud-minimized-row">
          <button
            type="button"
            className="glass-panel hud-camera-pill-btn"
            onClick={() => setCameraOpen(true)}
            title="Show camera feed"
            aria-label="Show camera feed"
          >
            <Camera size={16} />
          </button>

          {infoOpen ? (
            <div className="glass-panel hud-telemetry-card hud-dock-card">
              <div className="hud-info-section">
                <button
                  type="button"
                  className="hud-info-toggle"
                  onClick={() => setInfoOpen(false)}
                  aria-expanded="true"
                  title="Collapse telemetry info"
                >
                  <span>Telemetry</span>
                  <ChevronDown size={13} />
                </button>

                <div className="hud-tile">
                  <Crosshair size={14} />
                  <span className="hud-tile-label">Bearing</span>
                  <span className="hud-tile-val">{bearingText}</span>
                </div>

                <div className="hud-pair">
                  <div className="hud-tile">
                    <div className="hud-tile-icon">
                      <MapPin size={13} />
                    </div>
                    <div>
                      <div className="hud-tile-label">Ground Distance</div>
                      <div className="hud-tile-val">{distText}</div>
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
                      <div className="hud-tile-val">{groundSpeedText}</div>
                    </div>
                  </div>

                  <div className="hud-tile">
                    <div className="hud-tile-icon">
                      <Wind size={13} />
                    </div>
                    <div>
                      <div className="hud-tile-label">Air speed</div>
                      <div className="hud-tile-val">{airSpeedText}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="glass-panel hud-info-bar hud-info-bar-floating"
              onClick={() => setInfoOpen(true)}
              aria-expanded="false"
              title="Expand telemetry info"
            >
              <span className="hud-bar-metrics">
                <span>
                  <Crosshair size={11} /> {bearingText}
                </span>
                <span>
                  <MapPin size={11} /> {distText}
                </span>
                <span>
                  <Gauge size={11} /> {groundSpeedText}
                </span>
              </span>
              <ChevronUp size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
