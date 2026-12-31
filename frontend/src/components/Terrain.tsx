import type { Fields } from '../contracts.ts';
import { Landscape, OnlineTiles, BuildingImport } from './Landscape.tsx';
import { simplify } from '../planning/advanced.ts';
import React, { useState } from 'react';
import { Fields as FieldEditor, Section, fmt, download } from './Tools.tsx';
import { elevation, loadTiles, followTerrain, tileKey } from '../planning/terrain.ts';
interface TerrainProps {
  homeCoords: any;
  controllerHome: any;
  state: Fields;
  change: any;
  profile: any;
  items: Fields[];
  apply: any;
  speed: number;
}

export function Terrain({
  homeCoords,
  controllerHome,
  state,
  change,
  profile,
  items,
  apply,
  speed,
}: TerrainProps) {
  const { tiles, config, enabled } = state;
  const [error, report] = useState(''),
    [busy, wait] = useState(false);
  const savedCtx = state.savedContext as
    | {
        datasetRefs?: string[];
        obstacleSources?: string[];
        coverageSummary?: string;
        homeElevationMslM?: number | null;
      }
    | undefined;
  const missingSavedTiles = savedCtx?.datasetRefs?.filter((k) => !(tiles instanceof Map && tiles.has(k))) ?? [];
  const savedObstaclesMissing = Boolean(savedCtx?.obstacleSources?.length && !state.buildings);
  const hasTerrainItems = items.some((p) => p.frame === 10 || p.frame === 11);
  const canConfirmRevalidate =
    Boolean(state.needsRevalidation) &&
    !missingSavedTiles.length &&
    !savedObstaclesMissing &&
    Boolean(profile.pass) &&
    Number.isFinite(controllerHome?.altM);
  const samples = profile.samples || [];
  const low = Math.min(...samples.flatMap((s: any) => [s.ground, s.planned, s.target])),
    high = Math.max(...samples.flatMap((s: any) => [s.ground, s.planned, s.target]));
  const line = (field: any) =>
    samples
      .map((s: any) =>
        [10 + (340 * s.d) / profile.distance, 132 - (115 * (s[field] - low)) / Math.max(1, high - low)].join(','),
      )
      .join(' ');
  return (
    <Section title="Terrain profile">
      <OnlineTiles {...{ items, homeCoords, tiles, change }} />
      <details>
        <summary>3D terrain and waypoints</summary>
        <BuildingImport items={items} layer={state.buildings} change={change} />
        <Landscape buildings={state.buildings} tiles={tiles} items={items} homeM={config.homeM} />
      </details>
      <label>
        <span>
          <input
            type="checkbox"
            disabled={!!state.buildings || hasTerrainItems}
            checked={enabled || !!state.buildings || hasTerrainItems}
            onChange={(e) => change({ ...state, enabled: e.target.checked })}
          />{' '}
          Require terrain checks for mission upload
          {hasTerrainItems ? ' (required for terrain-frame waypoints)' : ''}
        </span>
      </label>
      {savedCtx && (
        <div className={state.needsRevalidation ? 'warning' : ''} style={{ fontSize: 11, margin: '6px 0' }}>
          <strong>
            Saved terrain context {state.needsRevalidation ? '— revalidation required' : '— revalidated'}
          </strong>
          <div>
            Saved tiles: {savedCtx.datasetRefs?.join(', ') || 'None'}
            {missingSavedTiles.length > 0 && ` · Missing: ${missingSavedTiles.join(', ')}`}
          </div>
          <div>
            Saved home: {savedCtx.homeElevationMslM != null ? `${fmt(savedCtx.homeElevationMslM)} m AMSL` : 'Not set'} ·
            Saved obstacles: {savedCtx.coverageSummary || 'None'}
            {savedObstaclesMissing ? ' (reload obstacle dataset to revalidate)' : ''}
          </div>
          {state.needsRevalidation && (
            <button
              type="button"
              disabled={!canConfirmRevalidate}
              onClick={() => change({ ...state, needsRevalidation: false, enabled: true })}
              style={{ marginTop: 4 }}
            >
              Confirm terrain revalidated
            </button>
          )}
        </div>
      )}
      <p>
        Load local SRTM .hgt tiles. Use the same vertical datum for planned home. Mixed heights convert to
        relative-home metres when applying. Checks sample straight legs and the planned landing orbit. They exclude
        actual turn paths, launch, return, unmapped obstacles and elevation uncertainty. Fixed-wing clearance
        tapers on final. VTOL checks the level approach to the pad and excludes vertical takeoff and descent.
        Surveyed pad elevation must match terrain within 0.5 m. It is used for screening only. Direct QuadPlane
        commands retain zero altitude.
      </p>
      <input
        disabled={busy}
        type="file"
        multiple
        accept=".hgt"
        aria-label="Elevation tiles"
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          wait(true);
          report('');
          try {
            const loaded = await loadTiles(files, tiles);
            change((old: any) => ({ ...old, tiles: loaded, enabled: true }));
          } catch (cause) {
            const e = cause instanceof Error ? cause : new Error(String(cause));

            report(e.message);
          } finally {
            wait(false);
          }
        }}
      />
      <small>
        Loaded · {[...tiles.keys()].join(', ') || 'None'} ·{' '}
        {items.length ? 'Start tile ' + tileKey(items[0]!.latDeg, items[0]!.lonDeg) : 'Choose a start point'}
      </small>
      {!!tiles.size && (
        <button disabled={busy} onClick={() => change({ ...state, tiles: new Map() })}>
          Clear tiles
        </button>
      )}
      <p>
        Planned home · {fmt(homeCoords[0], 6)}, {fmt(homeCoords[1], 6)}. These choices only change the draft.
      </p>
      <div className="tool-row">
        <button
          disabled={!tiles.size}
          onClick={() => {
            try {
              const homeM = elevation(tiles, homeCoords[0], homeCoords[1]);
              change({ ...state, origin: homeCoords, enabled: true, config: { ...config, homeM } });
              report('');
            } catch (cause) {
              const e = cause instanceof Error ? cause : new Error(String(cause));

              report(e.message);
            }
          }}
        >
          Sample home elevation
        </button>
        {controllerHome && Number.isFinite(controllerHome.altM) && (
          <button
            onClick={() =>
              change({
                ...state,
                enabled: true,
                origin: [controllerHome.latDeg, controllerHome.lonDeg, controllerHome.altM],
                config: { ...config, homeM: controllerHome.altM },
              })
            }
          >
            Use controller home · {fmt(controllerHome.altM)} m
          </button>
        )}
      </div>
      <FieldEditor
        values={config}
        titles={{
          homeM: 'Home AMSL (m)',
          obstacleBufferM: 'Obstacle buffer (m)',
          turnRadiusM: 'Waypoint turn radius (m)',
          padHeightM: 'Surveyed VTOL pad elevation relative to home (m)',
          clearanceM: 'Minimum clearance (m)',
          intervalM: 'Sample spacing (m)',
          climbMS: 'Max climb (m/s)',
          descentMS: 'Max descent (m/s)',
        }}
        change={(config: Fields) => change({ ...state, config, enabled: true })}
      />
      <p>Assumed speed {fmt(speed)} m/s · Adjust in Geometry preview</p>
      {error && <p role="alert">{error}</p>}
      {state.buildings && (
        <p className="warning">
          {state.buildings.buildings.length} with heights · {state.buildings.unknown?.length ?? 0} unknown ·{' '}
          {state.buildings.skipped} skipped ·{' '}
          {profile.hits ? profile.hits.length + ' clearance conflicts' : 'Check incomplete'}. Checks include the
          horizontal buffer and {state.buildings.obstacles?.length ?? 0} point or line obstacles.
        </p>
      )}
      {profile.error ? (
        <p className="warning">{profile.error}</p>
      ) : (
        <>
          <svg
            viewBox="0 0 360 157"
            aria-label="Elevation by distance"
            style={{ background: '#101826', borderRadius: 10 }}
          >
            {Object.entries({ ground: '#dfa051', planned: '#5fb2ff', target: '#54daa4' }).map(([field, color]) => (
              <polyline key={field} fill="none" stroke={color} strokeWidth="2" points={line(field)} />
            ))}
            <g fill="white" fontSize="10">
              <text x="8" y="12">
                {fmt(high, 1)} m AMSL
              </text>
              <text x="8" y="148">
                {fmt(low, 1)} m AMSL
              </text>
              <text x="350" y="148" textAnchor="end">
                {fmt(profile.distance, 0)} m
              </text>
            </g>
          </svg>
          <p>Orange ground · Blue draft · Green {profile.landing ? 'minimum on final' : 'proposed'}</p>
          <strong className={profile.pass ? '' : 'warning'}>
            Minimum sampled clearance {fmt(profile.min)} m · {profile.excess} rate violations
          </strong>
          {profile.obstacleNote && <p className="warning">{profile.obstacleNote}</p>}
          <button
            onClick={() =>
              download(
                'terrain.csv',
                [
                  'distance_m,latitude,longitude,ground_amsl,draft_amsl,proposed_amsl',
                  ...samples.map((s: any) => [s.d, s.latDeg, s.lonDeg, s.ground, s.planned, s.target].join(',')),
                ].join('\n'),
              )
            }
          >
            Export profile CSV
          </button>
          <button
            disabled={busy || profile.landing}
            onClick={() => {
              try {
                const next = followTerrain(
                  { ...profile, samples: simplify(samples, config.toleranceM ?? 0) },
                  config.homeM,
                );
                if (
                  confirm(
                    'Replace draft altitudes with ' +
                      next.length +
                      ' terrain-following points? Heights can decrease. Check transit legs and vehicle limits before upload.',
                  )
                ) {
                  apply(next);
                  report('');
                }
              } catch (cause) {
                const e = cause instanceof Error ? cause : new Error(String(cause));

                report(e.message);
              }
            }}
          >
            Apply terrain profile to draft
          </button>
        </>
      )}
    </Section>
  );
}
