import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import { previewPattern } from './patterns.js';

const record = z.record(z.string(), z.unknown());
const input = z.looseObject({
  mission: z.looseObject({ items: z.array(record).max(65535) }),
  geoFence: record,
  rallyPoints: record,
});

function numOrUndef(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function asCoordList(v: unknown): Array<[number, number]> | null {
  if (!Array.isArray(v)) return null;
  const out: Array<[number, number]> = [];
  for (const entry of v) {
    if (!Array.isArray(entry) || entry.length < 2) return null;
    const lat = numOrUndef(entry[0]);
    const lon = numOrUndef(entry[1]);
    if (lat === undefined || lon === undefined) return null;
    out.push([lat, lon]);
  }
  return out;
}

function expandComplexItem(
  item: Record<string, unknown>,
  problem: (message: string) => GcsError,
): Record<string, unknown>[] {
  const rawType = typeof item.complexItemType === 'string' ? item.complexItemType.trim() : '';
  if (!rawType) {
    throw problem(
      'Complex items require a supported complexItemType (survey, corridorScan, or structureScan) and explicit geometry parameters.',
    );
  }
  const kindKey = rawType.toLowerCase();
  const transect =
    item.TransectStyleComplexItem && typeof item.TransectStyleComplexItem === 'object'
      ? (item.TransectStyleComplexItem as Record<string, unknown>)
      : undefined;
  const camCalc =
    transect?.CameraCalc && typeof transect.CameraCalc === 'object'
      ? (transect.CameraCalc as Record<string, unknown>)
      : undefined;
  const grid =
    item.grid && typeof item.grid === 'object' ? (item.grid as Record<string, unknown>) : undefined;

  let spec: unknown;
  if (kindKey === 'survey') {
    const polygon = asCoordList(item.polygon);
    const spacingM =
      numOrUndef(item.spacingM) ??
      numOrUndef(item.spacing) ??
      numOrUndef(grid?.spacing) ??
      numOrUndef(camCalc?.AdjustedFootprintSide);
    const headingDeg =
      numOrUndef(item.headingDeg) ??
      numOrUndef(item.angle) ??
      numOrUndef(grid?.angle);
    const altitudeM =
      numOrUndef(item.altitudeM) ??
      numOrUndef(item.altitude) ??
      numOrUndef(grid?.altitude) ??
      numOrUndef(camCalc?.DistanceToSurface);
    if (!polygon || polygon.length < 3 || spacingM === undefined || headingDeg === undefined || altitudeM === undefined) {
      throw problem(
        `Complex item "${rawType}" cannot be converted: requires polygon (3+ [lat, lon] points), spacing, heading/angle, and altitude. Export as SimpleItems or supply complete parameters.`,
      );
    }
    const normHeading = ((headingDeg % 360) + 360) % 360;
    spec = { kind: 'survey', polygon, spacingM, headingDeg: normHeading, altitudeM };
  } else if (kindKey === 'corridor' || kindKey === 'corridorscan') {
    const centerline = asCoordList(item.centerline ?? item.polyline);
    const widthM =
      numOrUndef(item.widthM) ??
      numOrUndef(item.corridorWidth) ??
      numOrUndef(item.CorridorWidth);
    const spacingM =
      numOrUndef(item.spacingM) ??
      numOrUndef(item.spacing) ??
      numOrUndef(camCalc?.AdjustedFootprintSide);
    const altitudeM =
      numOrUndef(item.altitudeM) ??
      numOrUndef(item.altitude) ??
      numOrUndef(camCalc?.DistanceToSurface);
    if (!centerline || centerline.length < 2 || widthM === undefined || spacingM === undefined || altitudeM === undefined) {
      throw problem(
        `Complex item "${rawType}" cannot be converted: requires centerline/polyline (2+ [lat, lon] points), width, spacing, and altitude.`,
      );
    }
    spec = { kind: 'corridor', centerline, widthM, spacingM, altitudeM };
  } else if (kindKey === 'structure' || kindKey === 'structurescan') {
    const perimeter = asCoordList(item.perimeter ?? item.structurePolygon ?? item.polygon);
    const bottomM = numOrUndef(item.bottomM) ?? numOrUndef(item.entranceAlt);
    const topM =
      numOrUndef(item.topM) ??
      (bottomM !== undefined && numOrUndef(item.structureHeight) !== undefined
        ? bottomM + numOrUndef(item.structureHeight)!
        : undefined);
    const layerCount = numOrUndef(item.layers);
    const layerSpacingM =
      numOrUndef(item.layerSpacingM) ??
      (bottomM !== undefined &&
      topM !== undefined &&
      topM > bottomM &&
      layerCount !== undefined &&
      Number.isInteger(layerCount) &&
      layerCount >= 1
        ? (topM - bottomM) / layerCount
        : undefined);
    if (!perimeter || perimeter.length < 3 || bottomM === undefined || topM === undefined || layerSpacingM === undefined) {
      throw problem(
        `Complex item "${rawType}" cannot be converted: requires perimeter/structurePolygon (3+ [lat, lon] points), bottomM/entranceAlt, topM/structureHeight, and layerSpacingM (or positive integer layers).`,
      );
    }
    spec = { kind: 'structure', perimeter, bottomM, topM, layerSpacingM };
  } else {
    throw problem(
      `Unsupported complex item type "${rawType}". Supported types for conversion are survey, corridorScan, and structureScan; convert other complex items to SimpleItems before import.`,
    );
  }

  let preview;
  try {
    preview = previewPattern(spec);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw problem(`Complex item "${rawType}" conversion failed: ${msg}`);
  }
  const points = preview.legs.flat();
  if (!points.length) {
    throw problem(`Complex item "${rawType}" produced no waypoints.`);
  }
  return points.map(([lat, lon, alt], idx) => ({
    type: 'SimpleItem',
    autoContinue: true,
    command: 16,
    frame: 3,
    params: [0, 0, 0, null, lat, lon, alt],
    ...(idx === 0 && typeof item.doJumpId === 'number' ? { doJumpId: item.doJumpId } : {}),
  }));
}

// Read legacy SimpleItem coordinates, supported QGC ComplexItems (survey,
// corridorScan, structureScan), empty v1 sections and terrain-height drafts.
// Final validation is performed by the regular plan schema.
export function normalizePlan(value: unknown) {
  const data = input.parse(value);
  const fence = data.geoFence;
  if (
    fence.version === 1 &&
    Array.isArray(fence.polygon) &&
    !fence.polygon.length &&
    Object.keys(fence).every((k) => ['polygon', 'version'].includes(k))
  )
    data.geoFence = { version: 2, polygons: [], circles: [] };
  if (
    data.rallyPoints.version === 1 &&
    Array.isArray(data.rallyPoints.points) &&
    !data.rallyPoints.points.length
  )
    data.rallyPoints.version = 2;

  const expanded: Record<string, unknown>[] = [];
  for (const [index, item] of data.mission.items.entries()) {
    const problem = (message: string) =>
      new GcsError('VALIDATION_ERROR', 'Item ' + (index + 1) + ' — ' + message);
    if (item.type === 'ComplexItem') {
      expanded.push(...expandComplexItem(item, problem));
      if (expanded.length > 65535) throw problem('Expanded mission exceeds 65535 items.');
      continue;
    }
    if (item.type !== 'SimpleItem') {
      throw problem(`Unsupported item type "${String(item.type)}". Only SimpleItem and supported ComplexItems (survey, corridorScan, structureScan) are accepted.`);
    }
    expanded.push(item);
  }
  data.mission.items = expanded;

  const ids = new Map<number, number>();
  data.mission.items.forEach((item, index) => {
    if (typeof item.doJumpId === 'number') {
      if (ids.has(item.doJumpId))
        throw new GcsError('VALIDATION_ERROR', 'Ambiguous jump ID at item ' + (index + 1));
      ids.set(item.doJumpId, index);
    }
  });
  for (const [index, item] of data.mission.items.entries()) {
    const problem = (message: string) =>
      new GcsError('VALIDATION_ERROR', 'Item ' + (index + 1) + ' — ' + message);
    if (!Array.isArray(item.params)) throw problem('Missing parameters.');
    const params = item.params;
    if (params.length === 4 && Array.isArray(item.coordinate) && item.coordinate.length === 3)
      params.push(...item.coordinate);
    if (params[6] === null) {
      if (item.AltitudeMode !== 3 || item.frame !== 0 || !Number.isFinite(item.Altitude))
        throw problem('Resolve missing altitude before importing.');
      // QGC calculated-above-terrain without a sampled AMSL elevation.
      // Preserve the terrain datum (MAV_FRAME_GLOBAL_TERRAIN_ALT).
      item.frame = 10;
      params[6] = item.Altitude;
    }
    if (item.command === 177) {
      const target = ids.get(params[0]);
      if (target === undefined) throw problem('Jump target missing.');
      params[0] = target;
    }
  }
  return data;
}
