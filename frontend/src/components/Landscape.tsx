import type { Tiles } from '../planning/terrain.ts';
import type { ObstacleLayer } from '../planning/obstacles.ts';
type Vertex = [x: number, y: number];
type Wire = (Vertex | null)[];
import type { Fields } from '../contracts.ts';
import { routeBounds, obstacleCoverage } from '../planning/obstacles.ts';
import { buildingsFrom } from '../planning/buildings.ts';
import React, { useState } from 'react';
import { station, useTask } from './Tools.tsx';
import { tileKey, elevation, loadTiles } from '../planning/terrain.ts';
export async function routeTiles(items: Fields[], home: any, tiles: Tiles) {
  const coords = [...items.map((p: Fields) => [p.latDeg, p.lonDeg]), home];
  if (coords.some(([a, b]) => !Number.isFinite(a + b) || Math.abs(a) > 85 || Math.abs(b) > 180))
    throw Error('Invalid route bounds');
  const bounds = [coords.map((p) => Math.floor(p[0])), coords.map((p) => Math.floor(p[1]))] as const;
  const keys = [];
  for (let y = Math.min(...bounds[0]); y <= Math.max(...bounds[0]); y++)
    for (let x = Math.min(...bounds[1]); x <= Math.max(...bounds[1]); x++) {
      keys.push(tileKey(y, x));
      if (keys.length > 8) throw Error('Split the area into at most eight tiles');
    }
  let next = tiles;
  const cache = await caches.open('gcs-skadi-v1');
  for (const key of keys) {
    if (next.has(key)) continue;
    const path = '/local-elevation/' + key;
    let response = await cache.match(path);
    const fresh = !response;
    if (!response) {
      const r = await station('elevation', { key });
      response = new Response(Uint8Array.fromBase64(r.base64));
    }
    const bytes = await new Response(response.clone().body!.pipeThrough(new DecompressionStream('gzip'))).blob();
    next = await loadTiles([new File([bytes], key + '.hgt')], next);
    if (fresh) await cache.put(path, response);
  }
  return next;
}
interface OnlineTilesProps {
  items: Fields[];
  homeCoords: any;
  tiles: Tiles;
  change: any;
}

export function OnlineTiles({ items, homeCoords, tiles, change }: OnlineTilesProps) {
  const { busy, feedback, run } = useTask();
  return (
    <>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            if (
              !confirm(
                'Load cached elevation and request missing one-degree tiles from AWS? This reveals the approximate area to the provider.',
              )
            )
              return;
            const next = await routeTiles(items, homeCoords, tiles);
            change((prev: Fields) => ({ ...prev, tiles: next, enabled: true }));
            return next.size + ' elevation tiles in memory';
          })
        }
      >
        Load elevation for route
      </button>
      <small>
        Terrain Tiles ·{' '}
        <a
          style={{ color: 'inherit' }}
          href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
          target="_blank"
          rel="noreferrer"
        >
          Mapzen and contributors
        </a>{' '}
        · cached in this browser
      </small>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            await caches.delete('gcs-skadi-v1');
            return 'Cleared browser terrain cache';
          })
        }
      >
        Clear elevation cache
      </button>
      {feedback}
    </>
  );
}
export function BuildingImport({ layer, change, items }: { layer: any; change: any; items: Fields[] }) {
  const [error, report] = useState('');
  const { run, busy, feedback } = useTask();
  return (
    <div>
      <button
        disabled={!items.length || busy}
        onClick={() =>
          run(async () => {
            const bounds = routeBounds(items.map(({ latDeg, lonDeg }) => ({ latDeg, lonDeg })));
            const data = await station('buildings', bounds);
            const buildings = { ...buildingsFrom(data), bounds, source: 'overpass' as const, loadedAtMs: Date.now() };
            change((prev: Fields) => ({ ...prev, buildings, enabled: true }));
            report('');
          })
        }
      >
        Fetch route buildings
      </button>
      <p>
        Sends route bounds to Overpass. ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>
        . Crossing a supported footprint with unknown height blocks upload. Unmapped obstacles remain unchecked.
      </p>
      {feedback}
      <label>
        Building footprints · GeoJSON
        <input
          aria-label="Building footprints"
          type="file"
          accept=".geojson,.json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              if (file.size > 8000000) throw Error('Choose a file up to 8 MB.');
              const buildings = {
                ...buildingsFrom(JSON.parse(await file.text())),
                source: 'file' as const,
                loadedAtMs: Date.now(),
              };
              change((prev: Fields) => ({ ...prev, buildings, enabled: true }));
              report('');
            } catch (cause) {
              const err = cause instanceof Error ? cause : new Error(String(cause));
              report(err.message);
            }
          }}
        />
      </label>
      <p>
        Use closed WGS84 polygons with height in metres or building:levels. Level heights are estimated at 3 m
        each. Towers and wires can use Point or LineString with height and optional radius in metres. Pink lines
        show known heights. Dashed ground traces indicate unknown heights. Courtyards are screened at roof height. Unsupported shapes block clearance verification. Loaded
        footprints require terrain and roof clearance checks for upload.
      </p>
      {error && <p role="alert">{error}</p>}
      {layer && (
        <>
          <small>
            {layer.buildings.length} rendered · {layer.obstacles?.length ?? 0} point or line obstacles ·{' '}
            {layer.unknown?.length ?? 0} unknown heights · {layer.skipped} skipped · coverage{' '}
            {obstacleCoverage(layer, items.map((p: Fields) => ({ latDeg: p.latDeg, lonDeg: p.lonDeg }))).status}
          </small>
          {obstacleCoverage(layer, items.map((p: Fields) => ({ latDeg: p.latDeg, lonDeg: p.lonDeg }))).problems.map((p) => (
            <p key={p} className="warning">
              {p}
            </p>
          ))}
          <button onClick={() => change((prev: Fields) => ({ ...prev, buildings: null }))}>Clear buildings</button>
        </>
      )}
    </div>
  );
}
interface LandscapeProps {
  tiles: Tiles;
  items: Fields[];
  homeM: number;
  vehicle?: Fields | null;
  buildings: ObstacleLayer | null;
}

export function Landscape({ tiles, items, homeM, vehicle, buildings }: LandscapeProps) {
  const [visible, toggle] = useState(true);
  const [yaw, rotate] = useState(32),
    [pitch, tilt] = useState(48),
    [gain, scale] = useState(2);
  const points = items.filter((p: Fields) => [16, 21, 22, 31, 84, 85].includes(p.command));
  const center = vehicle ?? points[0];
  if (!center || !tiles.size) return <p>Load elevation for the route and choose a waypoint or a live position.</p>;
  const east = 111195 * Math.cos((center.latDeg * Math.PI) / 180);
  let radius = 200;
  if (!vehicle)
    for (const p of points)
      radius = Math.max(
        radius,
        Math.hypot((p.lonDeg - center.lonDeg) * east, (p.latDeg - center.latDeg) * 111195) * 1.1,
      );
  const angle = (yaw * Math.PI) / 180,
    t = (pitch * Math.PI) / 180;
  let ground: number;
  try {
    ground = elevation(tiles, center.latDeg, center.lonDeg);
  } catch (cause) {
    const e = cause instanceof Error ? cause : new Error(String(cause));
    return <p>{e.message}</p>;
  }
  function project(x: number, y: number, h: number): Vertex {
    const u = x * Math.cos(angle) - y * Math.sin(angle),
      v = x * Math.sin(angle) + y * Math.cos(angle);
    return [
      250 + (u * 153) / radius,
      170 - ((v * Math.sin(t) + (h - ground) * gain * Math.cos(t)) * 153) / radius,
    ];
  }
  const lines = [];
  for (let j = -18; j <= 18; j++) {
    const row: Wire = [],
      col: Wire = [];
    for (let i = -18; i <= 18; i++) {
      const x = (i * radius) / 18,
        y = (j * radius) / 18;
      for (const [u, v, line] of [
        [x, y, row],
        [y, x, col],
      ] as const) {
        try {
          line.push(project(u, v, elevation(tiles, center.latDeg + v / 111195, center.lonDeg + u / east)));
        } catch {
          line.push(null);
        }
      }
    }
    lines.push(row, col);
  }
  const path = (xs: Wire) => xs.map((p, i) => (p ? (xs[i - 1] ? 'L' : 'M') + p.join(',') : '')).join('');
  const blocks = [];
  let skippedBuildings = 0;
  if (visible && buildings)
    for (const b of buildings.buildings) {
      const xy = b.ring.map(
        ([lon, lat]): Vertex => [(lon - center.lonDeg) * east, (lat - center.latDeg) * 111195],
      );
      if (!xy.some(([x, y]) => Math.hypot(x, y) <= radius * 1.5)) continue;
      let base;
      try {
        base = Math.max(...b.ring.map(([lon, lat]) => elevation(tiles, lat, lon)));
      } catch {
        skippedBuildings++;
        continue;
      }
      const roof = xy.map(([x, y]) => project(x, y, base + b.height)),
        foot = xy.map(([x, y]) => project(x, y, base));
      const walls = roof
        .slice(1)
        .map((end, i): [Vertex, Vertex, Vertex, Vertex] => [foot[i]!, foot[i + 1]!, end, roof[i]!])
        .sort((a, b) => a[0][1] + a[1][1] - b[0][1] - b[1][1]);
      blocks.push({ roof, walls, estimated: b.estimated, depth: Math.max(...foot.map((p) => p[1])) });
    }
  blocks.sort((a, b) => a.depth - b.depth);
  const MAX_RENDERED_BUILDINGS = 400;
  const hiddenBuildings = Math.max(0, blocks.length - MAX_RENDERED_BUILDINGS);
  const renderedBlocks = blocks.slice(0, MAX_RENDERED_BUILDINGS);
  const wires = [];
  if (visible)
    for (const obstacle of buildings?.obstacles ?? []) {
      const base = [],
        top = [];
      for (const [lon, lat] of obstacle.ring) {
        const x = (lon - center.lonDeg) * east,
          y = (lat - center.latDeg) * 111195;
        try {
          const h = elevation(tiles, lat, lon);
          base.push(project(x, y, h));
          top.push(project(x, y, h + (obstacle.height ?? 0)));
        } catch {
          base.push(null);
          top.push(null);
        }
      }
      wires.push({ base, top, known: obstacle.height != null });
    }
  const route = points.map((p: Fields) => {
    if ([10, 11].includes(p.frame)) {
      try {
        return project(
          (p.lonDeg - center.lonDeg) * east,
          (p.latDeg - center.latDeg) * 111195,
          elevation(tiles, p.latDeg, p.lonDeg) + p.altM,
        );
      } catch {
        return null;
      }
    }
    const z = [0, 5].includes(p.frame) ? p.altM : [3, 6].includes(p.frame) ? homeM + p.altM : NaN;
    return Number.isFinite(z)
      ? project((p.lonDeg - center.lonDeg) * east, (p.latDeg - center.latDeg) * 111195, z)
      : null;
  });
  return (
    <div className="tools">
      <svg
        viewBox="0 0 500 340"
        style={{ width: '100%', maxHeight: '57vh', background: '#0c1822' }}
        aria-label="3D terrain wireframe"
      >
        {lines.map((l, i) => (
          <path key={i} d={path(l)} stroke="#397770" fill="none" />
        ))}
        {renderedBlocks.map((b, i) => (
          <g key={i} stroke="#23374a" strokeWidth=".6">
            {b.walls.map((w, j) => (
              <polygon key={j} points={w.join(' ')} fill={w[0][1] > w[1][1] ? '#496478' : '#688097'} />
            ))}
            <polygon points={b.roof.join(' ')} fill={b.estimated ? '#ae9cca' : '#bbd9ef'} />
          </g>
        ))}
        {wires.map(({ base, top, known }, i) => (
          <g key={'wire' + i} fill="#fb7185" stroke="#fb7185">
            <path d={path(top)} fill="none" strokeWidth="2" strokeDasharray={known ? undefined : '3 3'} />
            {top.map(
              (p, j) =>
                p && (
                  <g key={j}>
                    <path d={path([base[j] ?? null, p])} />
                    <circle cx={p[0]} cy={p[1]} r="2" />
                  </g>
                ),
            )}
          </g>
        ))}
        <path d={path(route)} stroke="#ffb45b" strokeWidth={3} fill="none" />
        {vehicle && Number.isFinite(vehicle.altMslM) && (
          <circle cx={250} cy={project(0, 0, vehicle.altMslM)[1]} r={6} fill="#50cbff" />
        )}
      </svg>
      <small>
        Ground {ground.toFixed(1)} m AMSL · orange draft · pink obstacles · blue live position · gaps indicate
        missing data
        {vehicle && !Number.isFinite(vehicle.altMslM) ? ' · live position shown without altitude (altitude not reported)' : ''}
        {route.filter((r) => r === null).length > 0
          ? ` · ${route.filter((r) => r === null).length} route point(s) not plottable (unsupported frame or missing elevation)`
          : ''}
      </small>
      {buildings && (
        <label>
          <input type="checkbox" checked={visible} onChange={(e) => toggle(e.target.checked)} /> Buildings ·{' '}
          {blocks.length} in view with terrain · purple roofs use estimated heights. See route clearance checks in
          Terrain.
        </label>
      )}
      {buildings && (
        <small>
          Source: {buildings.source ?? 'unknown'} · {buildings.buildings.length} loaded
          {buildings.loadedAtMs ? ` · loaded ${new Date(buildings.loadedAtMs).toLocaleTimeString()}` : ''}
          {typeof buildings.skipped === 'number' && buildings.skipped > 0 ? ` · ${buildings.skipped} skipped at import` : ''}
          {skippedBuildings > 0 ? ` · ${skippedBuildings} not drawn (missing elevation)` : ''}
          {hiddenBuildings > 0 ? ` · ${hiddenBuildings} nearest-limit exceeded, showing nearest ${MAX_RENDERED_BUILDINGS}` : ''}
          {buildings.bounds
            ? (() => {
                const outside = points.filter(
                  (pt) => pt.latDeg < buildings.bounds!.south || pt.latDeg > buildings.bounds!.north || pt.lonDeg < buildings.bounds!.west || pt.lonDeg > buildings.bounds!.east,
                ).length;
                return outside > 0 ? ` · ${outside} route point(s) outside building coverage bounds` : '';
              })()
            : ' · building coverage bounds unknown'}
        </small>
      )}
      {(
        [
          [yaw, rotate, 360, 'Rotation'],
          [pitch, tilt, 90, 'Tilt'],
          [gain, scale, 10, 'Vertical scale'],
        ] as const
      ).map(([v, set, max, label]) => (
        <label key={label}>
          {label} {v}
          <input type="range" min={1} max={max} value={v} onChange={(e) => set(+e.target.value)} />
        </label>
      ))}
    </div>
  );
}
