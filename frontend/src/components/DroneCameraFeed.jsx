import React, { useEffect, useRef, useState } from 'react';
import { Camera, Maximize2, X, Video } from 'lucide-react';

function hash2d(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function drawDroneCameraFrame(ctx, w, h, offset, headingRad, rollRad, thermal, drone) {
  ctx.fillStyle = thermal ? '#120824' : '#2f372d';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(rollRad * 0.35 - headingRad * 0.15);

  const cell = 42;
  const cols = Math.ceil(w / cell) + 4;
  const rows = Math.ceil(h / cell) + 4;
  const scrollX = (offset * 14) % cell;
  const scrollY = (offset * 22) % cell;
  const tileBaseX = Math.floor((offset * 14) / cell);
  const tileBaseY = Math.floor((offset * 22) / cell);

  for (let gx = -cols; gx <= cols; gx++) {
    for (let gy = -rows; gy <= rows; gy++) {
      const wx = gx - tileBaseX;
      const wy = gy - tileBaseY;
      const x = gx * cell + scrollX;
      const y = gy * cell + scrollY;
      const s = hash2d(wx, wy);

      // Terrain / urban block base
      if (thermal) {
        ctx.fillStyle = s > 0.65 ? '#26124d' : '#1b0d38';
      } else {
        ctx.fillStyle = s > 0.55 ? '#405035' : '#36442d';
      }
      ctx.fillRect(x, y, cell - 1, cell - 1);

      // Roads every 3rd row/col
      if (Math.abs(wx) % 3 === 0) {
        ctx.fillStyle = thermal ? '#3b1c6e' : '#585d63';
        ctx.fillRect(x, y, 10, cell);
      }
      if (Math.abs(wy) % 3 === 0) {
        ctx.fillStyle = thermal ? '#3b1c6e' : '#585d63';
        ctx.fillRect(x, y, cell, 9);
      }

      // Structures / rooftops
      if (s > 0.28 && Math.abs(wx) % 3 !== 0 && Math.abs(wy) % 3 !== 0) {
        const rw = 16 + (s * 14);
        const rh = 13 + (hash2d(wx + 2, wy + 5) * 12);

        if (!thermal) {
          ctx.fillStyle = 'rgba(0,0,0,0.34)';
          ctx.fillRect(x + 12, y + 11, rw, rh);
        }

        if (thermal) {
          ctx.fillStyle = s > 0.72 ? '#f97316' : s > 0.48 ? '#c026d3' : '#7e22ce';
        } else {
          ctx.fillStyle = s > 0.7 ? '#b5563c' : s > 0.45 ? '#c4c8cc' : '#6f7780';
        }
        ctx.fillRect(x + 10, y + 9, rw, rh);
      }

      // Trees / heat signatures
      if (s < 0.36) {
        ctx.beginPath();
        ctx.arc(x + 28, y + 26, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = thermal ? '#164e63' : '#2c532e';
        ctx.fill();
      }
    }
  }

  ctx.restore();

  // Subtle camera lens vignette
  const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.48)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Subtle scanline / digital link texture
  ctx.fillStyle = 'rgba(255,255,255,0.02)';
  for (let sy = 0; sy < h; sy += 3) {
    ctx.fillRect(0, sy, w, 1);
  }

  // Center gimbal reticle + pitch/roll horizon
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.strokeStyle = thermal ? 'rgba(253, 224, 71, 0.75)' : 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = 1;

  // Crosshair brackets
  const g = 8;
  const arm = 6;
  ctx.beginPath();
  ctx.moveTo(-g - arm, 0); ctx.lineTo(-g, 0);
  ctx.moveTo(g, 0); ctx.lineTo(g + arm, 0);
  ctx.moveTo(0, -g - arm); ctx.lineTo(0, -g);
  ctx.moveTo(0, g); ctx.lineTo(0, g + arm);
  ctx.stroke();

  // Center dot
  ctx.fillStyle = thermal ? '#FDE047' : '#4ADE80';
  ctx.beginPath();
  ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function isPlayableBrowserUrl(uri) {
  return typeof uri === 'string' && /^https?:\/\//i.test(uri.trim());
}

function CameraSurface({ drone, videoStream, missionRunning, thermal, expanded }) {
  const canvasRef = useRef(null);
  const offsetRef = useRef(0);
  const [streamError, setStreamError] = useState(false);

  const streamUri = videoStream?.uri;
  const useLiveElement = isPlayableBrowserUrl(streamUri) && !streamError;

  useEffect(() => {
    setStreamError(false);
  }, [streamUri]);

  useEffect(() => {
    if (useLiveElement) return undefined;
    let rafId;
    let last = performance.now();

    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const speed = missionRunning ? Math.max(0.35, drone.groundSpeedMS * 0.08) : 0.14;
      offsetRef.current += dt * speed;

      const canvas = canvasRef.current;
      if (canvas && canvas.parentElement) {
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.parentElement.clientWidth || 286;
        const h = canvas.parentElement.clientHeight || 124;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.scale(dpr, dpr);
        const headingRad = ((drone.headingDeg || 0) * Math.PI) / 180;
        const rollRad = Math.sin(now * 0.0012) * (missionRunning ? 0.08 : 0.02);
        drawDroneCameraFrame(ctx, w, h, offsetRef.current, headingRad, rollRad, thermal, drone);
        ctx.restore();
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [useLiveElement, missionRunning, drone.groundSpeedMS, drone.headingDeg, thermal, expanded]);

  if (useLiveElement) {
    const isVideoFile = /\.(mp4|webm|ogg)(\?|$)/i.test(streamUri);
    return isVideoFile ? (
      <video
        src={streamUri}
        autoPlay
        muted
        loop
        playsInline
        onError={() => setStreamError(true)}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
    ) : (
      <img
        src={streamUri}
        alt="Live drone camera feed"
        onError={() => setStreamError(true)}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
    );
  }

  return <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />;
}

export default function DroneCameraFeed({
  drone,
  videoStream,
  missionRunning,
  onCapturePhoto,
}) {
  const [thermal, setThermal] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [customStreamUrl, setCustomStreamUrl] = useState('');
  const [showUrlBar, setShowUrlBar] = useState(false);

  const effectiveStream = customStreamUrl.trim()
    ? { uri: customStreamUrl.trim(), name: 'Custom Feed' }
    : videoStream;

  const triggerCapture = () => {
    setShutterFlash(true);
    setTimeout(() => setShutterFlash(false), 180);
    onCapturePhoto?.();
  };

  return (
    <>
      <div className="camera-feed-box" aria-label="Live Drone Camera Feed">
        <CameraSurface
          drone={drone}
          videoStream={effectiveStream}
          missionRunning={missionRunning}
          thermal={thermal}
          expanded={false}
        />

        {shutterFlash && <div className="camera-shutter-flash" />}

        {/* Top Overlay Bar */}
        <div className="cam-hud-top">
          <button
            type="button"
            className="cam-pill-btn"
            onClick={() => setThermal((t) => !t)}
            title="Switch EO / Thermal IR Camera Mode"
          >
            <span className={`cam-live-dot ${missionRunning ? 'rec' : ''}`} />
            <span>{thermal ? 'IR · FLIR' : 'LIVE · EO'}</span>
          </button>

          <span className="cam-meta-badge">
            {drone.frameLine} · {videoStream?.framerate ? `${Math.round(videoStream.framerate)}fps` : '30fps'}
          </span>
        </div>

        {/* Bottom Overlay Bar */}
        <div className="cam-hud-bottom">
          <span className="cam-meta-badge">
            ISO {drone.iso} · {drone.lensMm}mm
          </span>

          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className="cam-icon-btn"
              onClick={triggerCapture}
              title="Capture Photo"
            >
              <Camera size={11} />
            </button>
            <button
              type="button"
              className="cam-icon-btn"
              onClick={() => setShowUrlBar((v) => !v)}
              title="Set HTTP / MJPEG Stream URL"
            >
              <Video size={11} />
            </button>
            <button
              type="button"
              className="cam-icon-btn"
              onClick={() => setExpanded(true)}
              title="Expand Camera Feed"
            >
              <Maximize2 size={11} />
            </button>
          </div>
        </div>

        {showUrlBar && (
          <div className="cam-url-overlay" onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              value={customStreamUrl}
              onChange={(e) => setCustomStreamUrl(e.target.value)}
              placeholder="http://.../stream.mjpg (empty = sim)"
              aria-label="Camera Stream URL"
            />
            <button type="button" onClick={() => setShowUrlBar(false)}>
              OK
            </button>
          </div>
        )}
      </div>

      {expanded && (
        <div className="drawer-backdrop" style={{ alignItems: 'center', justifyContent: 'center' }} onClick={() => setExpanded(false)}>
          <div
            className="glass-panel"
            style={{
              width: 'min(820px, 90vw)',
              height: 'min(500px, 78vh)',
              borderRadius: 16,
              overflow: 'hidden',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <CameraSurface
              drone={drone}
              videoStream={effectiveStream}
              missionRunning={missionRunning}
              thermal={thermal}
              expanded
            />
            {shutterFlash && <div className="camera-shutter-flash" />}
            <div className="cam-hud-top" style={{ padding: 12 }}>
              <button
                type="button"
                className="cam-pill-btn"
                onClick={() => setThermal((t) => !t)}
              >
                <span className={`cam-live-dot ${missionRunning ? 'rec' : ''}`} />
                <span>{drone.name} — {thermal ? 'Thermal IR' : 'Optical EO'}</span>
              </button>
              <button type="button" className="cam-icon-btn" onClick={() => setExpanded(false)}>
                <X size={14} />
              </button>
            </div>
            <div className="cam-hud-bottom" style={{ padding: 12 }}>
              <span className="cam-meta-badge">
                {drone.frameLine} · ISO {drone.iso} · Shutter {drone.shutter} · {drone.lensMm}mm
              </span>
              <button type="button" className="btn-primary" onClick={triggerCapture}>
                <Camera size={13} /> Capture Frame
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
