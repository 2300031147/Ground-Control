import type { Fields, Point } from '../contracts.ts';
import type { PatternOverlay } from '../planning/patternGrid.ts';
import { station } from './Tools.tsx';
import React, { useEffect, useRef, useState } from 'react';

const TILE_SIZE = 256;

function lonLatToWorld(lon: number, lat: number, zoom: number) {
  const n = Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * n * TILE_SIZE;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * TILE_SIZE;
  return { x, y };
}

interface MapCanvasProps {
  centerLat: number;
  centerLon: number;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  mapStyle: string;
  dronePosition?: any;
  headingDeg?: number;
  panOffset: Point;
  onPanChange: (offset: Point) => void;
  plannedHome?: Fields | null;
  points?: Fields[];
  legs?: any[][];
  traffic?: Fields[];
  selected?: any;
  edit?: any;
  pack?: string;
  closed?: any;
  patternOverlay?: PatternOverlay | null;
  /** Fly-view click picking (no drag): reports the clicked coordinate. */
  onPick?: (latDeg: number, lonDeg: number) => void;
  /** Persistent points of interest drawn as labelled diamond markers. */
  pois?: { latDeg: number; lonDeg: number; name: string; category: string }[];
}

export default function MapCanvas({
  centerLat,
  centerLon,
  zoom,
  onZoomChange,
  mapStyle,
  dronePosition,
  headingDeg,
  panOffset,
  onPanChange,
  plannedHome,
  points = [],
  legs = [],
  traffic = [],
  selected = -1,
  edit,
  pack,
  closed = false,
  patternOverlay = null,
  onPick,
  pois = [],
}: MapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tileCacheRef = useRef(new Map());
  const dragRef = useRef<Fields | null>(null);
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

      const context = canvas.getContext('2d');
      if (!context) return;
      const ctx = context;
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

      function pixel(lat: number, lon: number): [number, number] {
        const p = lonLatToWorld(lon, lat, zoom);
        return [p.x - topLeftWorldX, p.y - topLeftWorldY];
      }
      function line(vertices: any[][], color: any, width = 2, dash: number[] = []) {
        if (vertices.length < 2) return;
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash(dash);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        vertices.forEach(([lat, lon]: any[], i: number) => ctx[i ? 'lineTo' : 'moveTo'](...pixel(lat, lon)));
        ctx.stroke();
        ctx.restore();
      }
      function drawBadge(latLon: [number, number], label: string, bg: string, fg: string, border: string, offsetY = -22) {
        const [bx, byRaw] = pixel(latLon[0], latLon[1]);
        const by = byRaw + offsetY;
        ctx.save();
        ctx.font = 'bold 10px Inter, sans-serif';
        const tw = ctx.measureText(label).width;
        const pw = tw + 12;
        const ph = 18;
        const rx = bx - pw / 2;
        const ry = by - ph / 2;
        const r = ph / 2;
        ctx.beginPath();
        ctx.moveTo(rx + r, ry);
        ctx.lineTo(rx + pw - r, ry);
        ctx.arcTo(rx + pw, ry, rx + pw, ry + r, r);
        ctx.arcTo(rx + pw, ry + ph, rx + pw - r, ry + ph, r);
        ctx.lineTo(rx + r, ry + ph);
        ctx.arcTo(rx, ry + ph, rx, ry + ph - r, r);
        ctx.arcTo(rx, ry, rx + r, ry, r);
        ctx.closePath();
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx, by + 0.5);
        ctx.restore();
      }
      function drawPathArrow(a: [number, number], b: [number, number], color: string) {
        const [ax, ay] = pixel(a[0], a[1]);
        const [bx, by] = pixel(b[0], b[1]);
        const dx = bx - ax;
        const dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len < 44) return;
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        const ang = Math.atan2(dy, dx);
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(-4, -4);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-4, 4);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.restore();
      }

      // Live QGC-style Pattern Grid Overlay (renders under waypoint handles)
      const hasPatternFill = Boolean(patternOverlay && patternOverlay.fillPolygon.length >= 3);
      const hasPatternPath = Boolean(patternOverlay && patternOverlay.flightPath.length >= 2);
      if (patternOverlay) {
        if (patternOverlay.fillPolygon.length >= 3) {
          ctx.save();
          ctx.beginPath();
          patternOverlay.fillPolygon.forEach(([lat, lon], i) => {
            const [px, py] = pixel(lat, lon);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(34, 197, 94, 0.24)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(74, 222, 128, 0.92)';
          ctx.lineWidth = 2;
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        }
        if (patternOverlay.flightPath.length >= 2) {
          const isLanding = patternOverlay.kind === 'landing';
          line(patternOverlay.flightPath, 'rgba(0, 0, 0, 0.48)', 4.2, isLanding ? [7, 5] : []);
          line(
            patternOverlay.flightPath,
            'rgba(255, 255, 255, 0.96)',
            2.1,
            isLanding ? [7, 5] : [],
          );
          // Directional chevron arrowheads along flight path segments
          let lastArrowPx: [number, number] | null = null;
          for (let i = 1; i < patternOverlay.flightPath.length; i++) {
            const a = patternOverlay.flightPath[i - 1]!;
            const b = patternOverlay.flightPath[i]!;
            const [ax, ay] = pixel(a[0], a[1]);
            const [bx, by] = pixel(b[0], b[1]);
            const mx = (ax + bx) / 2;
            const my = (ay + by) / 2;
            if (!lastArrowPx || Math.hypot(mx - lastArrowPx[0], my - lastArrowPx[1]) > 56) {
              if (Math.hypot(bx - ax, by - ay) >= 44) {
                drawPathArrow(a, b, '#ffffff');
                lastArrowPx = [mx, my];
              }
            }
          }
        }
        // Camera trigger dots along transects
        if (patternOverlay.triggerPoints.length > 0) {
          ctx.save();
          ctx.fillStyle = '#38bdf8';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          for (const tp of patternOverlay.triggerPoints) {
            const [tx, ty] = pixel(tp[0], tp[1]);
            ctx.beginPath();
            ctx.arc(tx, ty, 2.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
        // Entry & Exit badges
        if (patternOverlay.entry) {
          drawBadge(
            patternOverlay.entry,
            patternOverlay.kind === 'landing' ? 'Start' : 'Entry',
            '#16a34a',
            '#ffffff',
            'rgba(255,255,255,0.85)',
            -22,
          );
        }
        if (
          patternOverlay.exit &&
          patternOverlay.kind !== 'structure' &&
          (!patternOverlay.entry ||
            Math.hypot(
              patternOverlay.exit[0] - patternOverlay.entry[0],
              patternOverlay.exit[1] - patternOverlay.entry[1],
            ) > 1e-6)
        ) {
          drawBadge(
            patternOverlay.exit,
            patternOverlay.kind === 'landing' ? 'TD' : 'Exit',
            'rgba(255,255,255,0.95)',
            '#0f172a',
            '#16a34a',
            22,
          );
        }
      }

      const coords = points.map((p) => [p.latDeg, p.lonDeg]);
      if (closed && coords.length > 2) coords.push(coords[0]!);
      if (!hasPatternFill) {
        line(coords, '#68b5ff');
      } else if (patternOverlay?.kind === 'corridor' && coords.length >= 2) {
        line(coords, 'rgba(96, 165, 250, 0.72)', 1.5, [5, 5]);
      }
      if (!hasPatternPath) {
        legs.forEach((l) => line(l, '#ffb95e'));
      }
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
      for (const poi of pois) {
        if (!Number.isFinite(poi.latDeg) || !Number.isFinite(poi.lonDeg)) continue;
        const [x, y] = pixel(poi.latDeg, poi.lonDeg);
        ctx.fillStyle = '#c084fc';
        ctx.beginPath();
        ctx.moveTo(x, y - 9);
        ctx.lineTo(x + 9, y);
        ctx.lineTo(x, y + 9);
        ctx.lineTo(x - 9, y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(240, 219, 255, 0.95)';
        ctx.textAlign = 'left';
        ctx.fillText(poi.name, x + 12, y + 4);
        ctx.textAlign = 'center';
      }
      if (plannedHome) {
        const [x, y] = pixel(plannedHome[0], plannedHome[1]);
        ctx.fillStyle = '#79edad';
        ctx.fillRect(x - 10, y - 10, 20, 20);
        ctx.fillStyle = '#152537';
        ctx.fillText('H', x, y + 4);
      }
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
      coneGrad.addColorStop(0, 'rgba(59, 130, 246, 0.36)');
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
      ctx.strokeStyle = '#3B82F6';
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
    dronePosition,
    headingDeg,
    panOffset,
    plannedHome,
    tileTick,
    points,
    legs,
    selected,
    closed,
    pack,
    traffic,
    patternOverlay,
    pois,
  ]);

  const local = (e: React.PointerEvent<HTMLElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect(),
      center = lonLatToWorld(centerLon, centerLat, zoom);
    return [
      e.clientX - r.left - r.width / 2 + center.x - panOffset.x,
      e.clientY - r.top - r.height / 2 + center.y - panOffset.y,
    ];
  };
  const coordinate = (e: any) => {
    const [x, y] = local(e),
      size = 256 * 2 ** zoom;
    return {
      latDeg: +((Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI).toFixed(7),
      lonDeg: +((((((x / size) * 360) % 360) + 360) % 360) - 180).toFixed(7),
    };
  };
  const handleMouseDown = (e: any) => {
    if (e.button !== 0) return;
    const [x, y] = local(e);
    const index = points.findIndex((p) => {
      const px = lonLatToWorld(p.lonDeg, p.latDeg, zoom);
      return Math.hypot(px.x - x, px.y - y) < 14;
    });
    dragRef.current = { x: e.clientX, y: e.clientY, origin: panOffset, index, moved: false };
  };
  const handleMouseMove = (e: any) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (edit && d.index >= 0) edit(d.index, coordinate(e));
    else onPanChange({ x: d.origin.x + dx, y: d.origin.y + dy });
  };
  const handleMouseUp = (e: any) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (edit && d && !d.moved && e.type === 'mouseup') edit(d.index, d.index < 0 ? coordinate(e) : null);
    else if (onPick && d && !d.moved && d.index < 0 && e.type === 'mouseup') {
      const picked = coordinate(e);
      onPick(picked.latDeg, picked.lonDeg);
    }
  };
  const handleWheel = (e: any) => {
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
