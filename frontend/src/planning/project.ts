import type { Fields } from '../contracts.ts';
// Keep the editable geometry separate from the executable mission.
const shapes = ['survey', 'corridor', 'structure', 'landing', 'circular'];
const keys: Record<string, string> = {
  options: 'altitudeM speedMps averageCurrentA spacingM headingDeg widthM bottomM',
  advanced: 'turnaroundM triggerM structureOffsetM radiusM glideDeg windMS windFromDeg bankDeg entryM',
  camera: 'sensorWidthMm sensorHeightMm focalLengthMm imageWidthPx sideOverlapPct frontOverlapPct',
};
function settings(source: any, group: any) {
  return Object.fromEntries(
    keys[group]!.split(' ').map((k) => {
      const n = source[group]?.[k];
      if (k === 'entryM' && n === undefined) return [k, 0];
      if (group === 'camera' && n == null) return [k, NaN];
      if (!Number.isFinite(n)) throw Error('Invalid pattern setting ' + k);
      return [k, n];
    }),
  );
}
/** Portable terrain/project context retained in saved projects (Task 079). */
export interface ProjectTerrainContext {
  config: Record<string, number>;
  datasetRefs: string[];
  coverageSummary: string;
  obstacleSources: string[];
  homeElevationMslM: number | null;
  fingerprint: string;
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function terrainFingerprint(ctx: Omit<ProjectTerrainContext, 'fingerprint'>): string {
  return fnv1a(JSON.stringify({
    config: ctx.config,
    datasetRefs: [...ctx.datasetRefs].sort(),
    coverageSummary: ctx.coverageSummary,
    obstacleSources: [...ctx.obstacleSources].sort(),
    homeElevationMslM: ctx.homeElevationMslM,
  }));
}

export function makeTerrainContext(input: Omit<ProjectTerrainContext, 'fingerprint'>): ProjectTerrainContext {
  return { ...input, fingerprint: terrainFingerprint(input) };
}

export function validateTerrainContext(raw: unknown): ProjectTerrainContext | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>;
  if (!t.config || typeof t.config !== 'object' || Array.isArray(t.config)) return undefined;
  const config: Record<string, number> = {};
  for (const [k, v] of Object.entries(t.config as Record<string, unknown>)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    config[k] = v;
  }
  const stringList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null;
  const datasetRefs = stringList(t.datasetRefs);
  const obstacleSources = stringList(t.obstacleSources);
  if (!datasetRefs || !obstacleSources || typeof t.coverageSummary !== 'string') return undefined;
  const homeElevationMslM =
    t.homeElevationMslM === null || t.homeElevationMslM === undefined
      ? null
      : typeof t.homeElevationMslM === 'number' && Number.isFinite(t.homeElevationMslM)
        ? t.homeElevationMslM
        : undefined;
  if (homeElevationMslM === undefined) return undefined;
  const base = { config, datasetRefs, coverageSummary: t.coverageSummary, obstacleSources, homeElevationMslM };
  return { ...base, fingerprint: typeof t.fingerprint === 'string' ? t.fingerprint : terrainFingerprint(base) };
}

/** True when inputs changed since the project was saved, so terrain validation must be re-run. */
export function terrainNeedsRevalidation(saved: ProjectTerrainContext, current: ProjectTerrainContext): boolean {
  return saved.fingerprint !== current.fingerprint;
}

export function packProject(plan: string, pattern: Fields, terrain?: ProjectTerrainContext) {
  settings(pattern, 'options');
  settings(pattern, 'advanced');
  if (terrain) {
    const checked = validateTerrainContext(terrain);
    if (!checked || checked.fingerprint !== terrain.fingerprint)
      throw Error('Invalid terrain project context');
    // Licensed tile/dataset bytes are never embedded; only references are
    // retained, and loading requires revalidation (see unpackProject).
    return JSON.stringify({ format: 'Aerovhyn', version: 1, plan, pattern, terrain: checked });
  }
  return JSON.stringify({ format: 'Aerovhyn', version: 1, plan, pattern });
}
export async function unpackProject(text: string, station: any, currentTerrain?: ProjectTerrainContext) {
  const doc = JSON.parse(text);
  if (doc?.format !== 'Aerovhyn' || doc.version !== 1 || typeof doc.plan !== 'string')
    throw Error('Unsupported project format');
  const p = doc.pattern;
  if (
    !shapes.includes(p?.shape) ||
    !Array.isArray(p.points) ||
    !p.points.length ||
    p.points.length > 10000 ||
    !['px4', 'ardupilot'].includes(p.family) ||
    typeof p.vtol !== 'boolean' ||
    typeof p.landMarker !== 'boolean'
  )
    throw Error('Invalid pattern geometry or firmware');
  const pattern: Record<string, unknown> = {
    shape: p.shape,
    points: p.points,
    family: p.family,
    vtol: p.vtol,
    landMarker: p.landMarker,
    options: settings(p, 'options'),
    advanced: settings(p, 'advanced'),
    camera: settings(p, 'camera'),
    ...(p.direction === 'cw' || p.direction === 'ccw' ? { direction: p.direction } : {}),
  };
  if (
    p.points.some(
      (i: Fields) =>
        !i ||
        !Number.isFinite(i.latDeg) ||
        !Number.isFinite(i.lonDeg) ||
        Math.abs(i.latDeg) > 85 ||
        Math.abs(i.lonDeg) > 180,
    )
  )
    throw Error('Invalid pattern coordinate');
  const { data } = await station('plans/import', { format: 'plan', text: doc.plan });
  const validated = await station('plans/export', { format: 'json', data: { type: 'mission', items: p.points } });
  pattern.points = JSON.parse(validated.text).items;
  const terrain = validateTerrainContext(doc.terrain);
  return {
    ...data,
    pattern,
    ...(terrain ? { terrain } : {}),
    terrainNeedsRevalidation: terrain && currentTerrain ? terrainNeedsRevalidation(terrain, currentTerrain) : !!terrain,
  };
}
