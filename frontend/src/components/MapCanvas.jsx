import React, { useEffect, useRef, useState } from 'react';

const TILE_SIZE = 256;

function lonLatToWorld(lon, lat, zoom) {
  const n = Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * n * TILE_SIZE;
  const latRad = (lat * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    n *
    TILE_SIZE;
  return { x, y };
}

// Deterministic pseudo-random for crisp offline aerial orthophoto fallback
function hash2d(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function drawAerialFallback(ctx, width, height, offsetX, offsetY, zoom) {
  // Base warm suburban ground
  ctx.fillStyle = '#3d4239';
  ctx.fillRect(0, 0, width, height);

  const scale = Math.pow(2, zoom - 17);
  ctx.save();
  ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
  ctx.scale(scale, scale);
  ctx.rotate(-0.52); // Diagonal aerial street orientation like the reference photo

  const span = 1800;
  // Green yards & foliage backdrop
  ctx.fillStyle = '#47553b';
  ctx.fillRect(-span, -span, span * 2, span * 2);

  // Suburban block grid
  const blockW = 240;
  const blockH = 190;

  for (let gx = -5; gx <= 5; gx++) {
    for (let gy = -5; gy <= 5; gy++) {
      const bx = gx * blockW;
      const by = gy * blockH;

      // Asphalt roads
      ctx.fillStyle = '#5f6368';
      ctx.fillRect(bx - 16, by - span, 26, span * 2);
      ctx.fillRect(bx - span, by - 14, span * 2, 22);

      // Sidewalks
      ctx.fillStyle = '#8b8e91';
      ctx.fillRect(bx - 18, by - 16, blockW - 12, 3);
      ctx.fillRect(bx - 18, by - 16, 3, blockH - 10);

      // Subdivide each block into 4 residential lots
      for (let lx = 0; lx < 2; lx++) {
        for (let ly = 0; ly < 2; ly++) {
          const seed = hash2d(gx * 7 + lx, gy * 11 + ly);
          const px = bx + 18 + lx * 102;
          const py = by + 16 + ly * 80;

          // Parcel lawn
          ctx.fillStyle = seed > 0.5 ? '#52653d' : '#4a5a38';
          ctx.fillRect(px, py, 94, 72);

          // Courtyard / patio
          ctx.fillStyle = '#9aa0a6';
          ctx.fillRect(px + 6, py + 8, 38, 28);

          // Building shadow
          ctx.fillStyle = 'rgba(15, 18, 20, 0.42)';
          ctx.fillRect(px + 20, py + 18, 56, 42);

          // Rooftop (terracotta, slate, or bright white commercial)
          const roofType = hash2d(gx + lx * 3, gy + ly * 5);
          if (roofType < 0.48) {
            ctx.fillStyle = '#b45338'; // Terracotta tile roof
          } else if (roofType < 0.78) {
            ctx.fillStyle = '#c8ccd0'; // Light concrete/slate roof
          } else {
            ctx.fillStyle = '#6c737b'; // Charcoal roof
          }
          ctx.fillRect(px + 14, py + 12, 54, 40);

          // Roof ridge line
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(px + 16, py + 32);
          ctx.lineTo(px + 66, py + 32);
          ctx.stroke();

          // Occasional backyard swimming pool
          if (seed > 0.76) {
            ctx.fillStyle = '#2dd4bf';
            ctx.fillRect(px + 6, py + 46, 22, 14);
            ctx.strokeStyle = '#d1d5db';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(px + 6, py + 46, 22, 14);
          }

          // Tree canopies
          if (seed > 0.28) {
            ctx.fillStyle = 'rgba(16, 22, 15, 0.35)';
            ctx.beginPath();
            ctx.arc(px + 78, py + 58, 15, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = seed > 0.6 ? '#2f5e34' : '#3d6f3c';
            ctx.beginPath();
            ctx.arc(px + 75, py + 55, 14, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  // Sunlit main diagonal avenue road markings
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(-3, -span);
  ctx.lineTo(-3, span);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();
}

export default function MapCanvas({
  centerLat,
  centerLon,
  zoom,
  onZoomChange,
  mapStyle,
  showSurveyOverlay,
  route,
  dronePosition,
  headingDeg,
  missionRunning,
  panOffset,
  onPanChange,
}) {
  const canvasRef = useRef(null);
  const tileCacheRef = useRef(new Map());
  const dragRef = useRef(null);
  const [tileTick, setTileTick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const ctx = canvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Crisp aerial orthophoto fallback base
      if (mapStyle === 'dark') {
        ctx.fillStyle = '#111419';
        ctx.fillRect(0, 0, w, h);
      } else {
        drawAerialFallback(ctx, w, h, panOffset.x, panOffset.y, zoom);
      }

      // 2. Async satellite / dark vector tiles layered cleanly when available
      const centerWorld = lonLatToWorld(centerLon, centerLat, zoom);
      const topLeftWorldX = centerWorld.x - w / 2 - panOffset.x;
      const topLeftWorldY = centerWorld.y - h / 2 - panOffset.y;

      const startTileX = Math.floor(topLeftWorldX / TILE_SIZE);
      const endTileX = Math.floor((topLeftWorldX + w) / TILE_SIZE);
      const startTileY = Math.floor(topLeftWorldY / TILE_SIZE);
      const endTileY = Math.floor((topLeftWorldY + h) / TILE_SIZE);
      const maxTile = Math.pow(2, zoom);

      for (let tx = startTileX; tx <= endTileX; tx++) {
        for (let ty = startTileY; ty <= endTileY; ty++) {
          if (ty < 0 || ty >= maxTile) continue;
          const wrappedTx = ((tx % maxTile) + maxTile) % maxTile;
          const key = `${mapStyle}:${zoom}:${wrappedTx}:${ty}`;
          let entry = tileCacheRef.current.get(key);

          if (!entry) {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            const url =
              mapStyle === 'dark'
                ? `https://basemaps.cartocdn.com/dark_all/${zoom}/${wrappedTx}/${ty}.png`
                : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${wrappedTx}`;
            entry = { img, loaded: false, error: false };
            img.onload = () => {
              entry.loaded = true;
              setTileTick((t) => t + 1);
            };
            img.onerror = () => {
              entry.error = true;
            };
            img.src = url;
            tileCacheRef.current.set(key, entry);
          }

          if (entry.loaded && !entry.error) {
            const drawX = tx * TILE_SIZE - topLeftWorldX;
            const drawY = ty * TILE_SIZE - topLeftWorldY;
            ctx.drawImage(entry.img, drawX, drawY, TILE_SIZE + 0.5, TILE_SIZE + 0.5);
          }
        }
      }

      // Subtle vignette for HUD readability
      const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(6,8,12,0.34)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // 3. Survey Polygon & Flight Corridor Overlay
      if (showSurveyOverlay && route?.polygon) {
        const polyScale = Math.min(w, h) * 0.52 * Math.pow(1.12, zoom - 17);
        const cx = w / 2 + panOffset.x * 0.85;
        const cy = h / 2 + panOffset.y * 0.85;

        const pts = route.polygon.map(([px, py]) => [cx + px * polyScale, cy + py * polyScale]);

        // Survey area fill
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Lawnmower scan lines inside bounding box
        const minX = Math.min(...pts.map((p) => p[0]));
        const maxX = Math.max(...pts.map((p) => p[0]));
        const minY = Math.min(...pts.map((p) => p[1]));
        const maxY = Math.max(...pts.map((p) => p[1]));
        const rows = Math.max(4, Math.min(14, Math.round(route.waypoints / 2)));

        ctx.beginPath();
        for (let i = 0; i < rows; i++) {
          const y = minY + ((maxY - minY) * (i + 0.5)) / rows;
          const xStart = minX + (maxX - minX) * 0.16;
          const xEnd = maxX - (maxX - minX) * 0.16;
          if (i % 2 === 0) {
            ctx.moveTo(xStart, y);
            ctx.lineTo(xEnd, y);
          } else {
            ctx.moveTo(xEnd, y);
            ctx.lineTo(xStart, y);
          }
        }
        ctx.strokeStyle = 'rgba(234, 88, 12, 0.78)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Waypoint markers
        pts.forEach(([x, y], idx) => {
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#111827';
          ctx.fill();
          ctx.strokeStyle = '#60A5FA';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.fillStyle = '#E5E7EB';
          ctx.font = '600 9px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`W${idx + 1}`, x, y - 9);
        });
      }

      // 4. Live Drone Marker & Heading Cone
      if (!dronePosition || headingDeg == null) { ctx.restore(); return; }
      const droneWorld = lonLatToWorld(dronePosition.lon, dronePosition.lat, zoom);
      const dx = droneWorld.x - topLeftWorldX;
      const dy = droneWorld.y - topLeftWorldY;

      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate((headingDeg * Math.PI) / 180);

      // Camera FOV / Heading beam
      const coneGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 52);
      coneGrad.addColorStop(0, missionRunning ? 'rgba(74, 222, 128, 0.42)' : 'rgba(59, 130, 246, 0.36)');
      coneGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 52, -Math.PI * 0.68, -Math.PI * 0.32);
      ctx.closePath();
      ctx.fill();

      // Drone shadow
      ctx.beginPath();
      ctx.arc(0, 2, 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fill();

      // Drone chevron craft
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(8, 7);
      ctx.lineTo(0, 3);
      ctx.lineTo(-8, 7);
      ctx.closePath();
      ctx.fillStyle = '#F9FAFB';
      ctx.fill();
      ctx.strokeStyle = missionRunning ? '#4ADE80' : '#3B82F6';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
      ctx.restore();
    };

    render();
    const onResize = () => render();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [
    centerLat,
    centerLon,
    zoom,
    mapStyle,
    showSurveyOverlay,
    route,
    dronePosition,
    headingDeg,
    missionRunning,
    panOffset,
    tileTick,
  ]);

  const handleMouseDown = (e) => {
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: panOffset.x, origY: panOffset.y };
  };

  const handleMouseMove = (e) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    onPanChange({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    onZoomChange(Math.min(19, Math.max(13, zoom + delta)));
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: '100%', display: 'block', cursor: dragRef.current ? 'grabbing' : 'grab' }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onWheel={handleWheel}
    />
  );
}
