import type { Fields } from '../contracts.ts';
// Keep the editable geometry separate from the executable mission.
const shapes = ['survey', 'corridor', 'structure', 'landing'];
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
export function packProject(plan: string, pattern: Fields) {
  settings(pattern, 'options');
  settings(pattern, 'advanced');
  return JSON.stringify({ format: 'Aerovhyn', version: 1, plan, pattern });
}
export async function unpackProject(text: string, station: any) {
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
  const pattern = {
    shape: p.shape,
    points: p.points,
    family: p.family,
    vtol: p.vtol,
    landMarker: p.landMarker,
    options: settings(p, 'options'),
    advanced: settings(p, 'advanced'),
    camera: settings(p, 'camera'),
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
  return { ...data, pattern };
}
