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
  streamOptions?: Array<{ streamId: string; name: string; uri: string }>;
  selectedStreamId?: string | null;
  onSelectStream?: (streamId: string) => void;
  secondaryStreamId?: string | null;
  onSelectSecondaryStream?: (streamId: string | null) => void;
  lowLatency?: boolean;
}

function StreamView({ uri, lowLatency }: { uri: string; lowLatency?: boolean }) {
  if (/^https?:/i.test(uri)) {
    return /mjpeg|mjpg/i.test(uri) ? (
      <img src={uri} alt="Live camera" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
    ) : (
      <video style={{ width: '100%', height: '100%' }} src={uri} muted autoPlay controls />
    );
  }
  return <VideoFrames key={uri} uri={uri} lowLatency={lowLatency} />;
}

export default function TelemetryHudCard({ snapshot, source, imperial, videoStream, streamOptions, selectedStreamId, onSelectStream, secondaryStreamId, onSelectSecondaryStream, lowLatency }: TelemetryHudCardProps) {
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
          {streamOptions && streamOptions.length > 1 && (
              <label>
                Camera stream
                <select
                  aria-label="Camera stream"
                  value={selectedStreamId ?? ''}
                  onChange={(e) => onSelectStream?.(e.target.value)}
                >
                  {streamOptions.map((o) => (
                    <option key={o.streamId} value={o.streamId}>
                      {o.name || 'Stream ' + o.streamId}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {streamOptions && streamOptions.length > 1 && onSelectSecondaryStream && (
              <label>
                Secondary (PiP)
                <select
                  aria-label="Secondary camera stream"
                  value={secondaryStreamId ?? ''}
                  onChange={(e) => onSelectSecondaryStream(e.target.value === '' ? null : e.target.value)}
                >
                  <option value="">Off</option>
                  {streamOptions
                    .filter((o) => o.streamId !== selectedStreamId)
                    .map((o) => (
                      <option key={o.streamId} value={o.streamId}>
                        {o.name || 'Stream ' + o.streamId}
                      </option>
                    ))}
                </select>
              </label>
            )}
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

            <div style={{ position: 'relative', width: '100%', height: '100%' }}>
            {source ? (
              <StreamView uri={source} lowLatency={lowLatency} />
            ) : videoStream?.uri ? (
              <StreamView uri={videoStream.uri} lowLatency={lowLatency} />
            ) : (
              'No camera stream'
            )}
            {secondaryStreamId != null &&
              secondaryStreamId !== selectedStreamId &&
              (() => {
                const sec = streamOptions?.find((o) => o.streamId === secondaryStreamId);
                if (!sec?.uri) return null;
                return (
                  <div
                    aria-label="Secondary camera picture-in-picture"
                    style={{
                      position: 'absolute', right: 6, bottom: 6, width: '34%', aspectRatio: '16 / 9',
                      border: '1px solid #ffffff55', background: '#10141b', overflow: 'hidden', zIndex: 2,
                    }}
                  >
                    <StreamView uri={sec.uri} lowLatency={lowLatency} />
                    <span style={{ position: 'absolute', left: 4, top: 2, fontSize: 10, background: '#000a', padding: '0 4px' }}>
                      {sec.name || 'Secondary'}
                    </span>
                  </div>
                );
              })()}
            </div>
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
        <button
          type="button"
          className="glass-panel hud-camera-pill-btn"
          onClick={() => setCameraOpen(true)}
          title="Show camera & telemetry"
          aria-label="Show camera and telemetry"
        >
          <Camera size={16} />
        </button>
      )}
    </div>
  );
}
