import { z } from 'zod';
import { GcsError } from '../../models/index.js';

const record = z.record(z.string(), z.unknown());
const input = z.looseObject({
  mission: z.looseObject({ items: z.array(record).max(65535) }),
  geoFence: record,
  rallyPoints: record,
});

// Read legacy SimpleItem coordinates, empty v1 sections and terrain-height
// drafts. Final validation is performed by the regular plan schema.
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
    if (item.type !== 'SimpleItem') throw problem('Complex items require an explicit conversion.');
    if (!Array.isArray(item.params)) throw problem('Missing parameters.');
    const params = item.params;
    if (params.length === 4 && Array.isArray(item.coordinate) && item.coordinate.length === 3)
      params.push(...item.coordinate);
    if (params[6] === null) {
      if (item.AltitudeMode !== 3 || item.frame !== 0 || !Number.isFinite(item.Altitude))
        throw problem('Resolve missing altitude before importing.');
      // QGC calculated-above-terrain without a sampled AMSL elevation.
      // Preserve the terrain datum. The planner blocks direct terrain upload.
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
