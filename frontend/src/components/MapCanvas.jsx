import { station } from './Tools.jsx';
import React, { useEffect, useRef, useState } from 'react';

const TILE_SIZE = 256;

function lonLatToWorld(lon, lat, zoom) {
  const n = Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * n * TILE_SIZE;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * TILE_SIZE;
  return { x, y };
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
  points = [],
  legs = [],
  traffic = [],
  selected = -1,
  edit,
  pack,
  closed = false,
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

      ctx.fillStyle = '#121922';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#a8b2bc';
      ctx.textAlign = 'center';
      ctx.fillText('Map tiles unavailable', w / 2, h / 2);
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
          const key = `${pack ? 'offline:' + pack : mapStyle}:${zoom}:${wrappedTx}:${ty}`;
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
            if (pack)
              station('maps/read', { pack, z: zoom, x: wrappedTx, y: ty })
                .then((r) => {
                  if (!r.missing) img.src = 'data:' + r.mime + ';base64,' + r.base64;
                })
                .catch(() => {
                  entry.error = true;
                });
            else img.src = url;
            if (tileCacheRef.current.size > 400)
              tileCacheRef.current.delete(tileCacheRef.current.keys().next().value);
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
      const vig = ctx.createRadialGradient(
        w / 2,
        h / 2,
        Math.min(w, h) * 0.25,
        w / 2,
        h / 2,
        Math.max(w, h) * 0.72,
      );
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

      function pixel(lat, lon) {
        const p = lonLatToWorld(lon, lat, zoom);
        return [p.x - topLeftWorldX, p.y - topLeftWorldY];
      }
      function line(vertices, color) {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        vertices.forEach(([lat, lon], i) => ctx[i ? 'lineTo' : 'moveTo'](...pixel(lat, lon)));
        ctx.stroke();
      }
      const coords = points.map((p) => [p.latDeg, p.lonDeg]);
      if (closed && coords.length > 2) coords.push(coords[0]);
      line(coords, '#68b5ff');
      legs.forEach((l) => line(l, '#ffb95e'));
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      points.forEach((p, i) => {
        const [x, y] = pixel(p.latDeg, p.lonDeg);
        ctx.fillStyle = i === selected ? '#ffb95e' : '#9fcfff';
        ctx.beginPath();
        ctx.arc(x, y, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#09141e';
        ctx.fillText(String(i + 1), x, y + 4);
      });
      for (const a of traffic) {
        if (!(a.flags & 1)) continue;
        const [x, y] = pixel(a.latDeg, a.lonDeg);
        ctx.fillStyle = '#ffce70';
        ctx.fillText('▲ ' + (a.callsign || a.icaoAddress), x, y);
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = 'white';
      ctx.fillText(
        pack
          ? 'Offline · ' + pack
          : mapStyle === 'dark'
            ? '© OpenStreetMap contributors · CARTO'
            : 'Imagery © Esri',
        10,
        h - 10,
      );
      // 4. Live Drone Marker & Heading Cone
      if (!dronePosition || headingDeg == null) {
        ctx.restore();
        return;
      }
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
    points,
    legs,
    selected,
    closed,
    pack,
    traffic,
  ]);

  const local = (e) => {
    const r = e.currentTarget.getBoundingClientRect(),
      center = lonLatToWorld(centerLon, centerLat, zoom);
    return [
      e.clientX - r.left - r.width / 2 + center.x - panOffset.x,
      e.clientY - r.top - r.height / 2 + center.y - panOffset.y,
    ];
  };
  const coordinate = (e) => {
    const [x, y] = local(e),
      size = 256 * 2 ** zoom;
    return {
      latDeg: +((Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI).toFixed(7),
      lonDeg: +((((((x / size) * 360) % 360) + 360) % 360) - 180).toFixed(7),
    };
  };
  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    const [x, y] = local(e);
    const index = points.findIndex((p) => {
      const px = lonLatToWorld(p.lonDeg, p.latDeg, zoom);
      return Math.hypot(px.x - x, px.y - y) < 14;
    });
    dragRef.current = { x: e.clientX, y: e.clientY, origin: panOffset, index, moved: false };
  };
  const handleMouseMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (edit && d.index >= 0) edit(d.index, coordinate(e));
    else onPanChange({ x: d.origin.x + dx, y: d.origin.y + dy });
  };
  const handleMouseUp = (e) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (edit && d && !d.moved && e.type === 'mouseup') edit(d.index, d.index < 0 ? coordinate(e) : null);
  };
  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    onZoomChange(Math.min(19, Math.max(2, zoom + delta)));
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
