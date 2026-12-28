// WGS84 GeoJSON. Only explicit footprints with height data are rendered.
export function buildingsFrom(doc: any) {
  if (doc?.type !== 'FeatureCollection' || !Array.isArray(doc.features) || doc.features.length > 10000)
    throw Error('Choose a GeoJSON FeatureCollection with at most 10,000 features.');
  const buildings = [],
    unknown = [];
  const obstacles = [];
  let skipped = 0,
    vertices = 0;
  for (const feature of doc.features) {
    const g = feature?.geometry,
      p = feature?.properties ?? {};
    const metres = String(p.height ?? '')
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*m?$/i);
    const levels = Number(p['building:levels']);
    const height = metres ? Number(metres[1]) : p.height == null && Number.isInteger(levels) ? levels * 3 : 0;
    if (g?.type === 'Point' || g?.type === 'LineString') {
      const path = g.type === 'Point' ? [g.coordinates] : g.coordinates;
      const radius = Number(p.radius ?? 0);
      if (
        !Array.isArray(path) ||
        path.length < (g.type === 'Point' ? 1 : 2) ||
        path.length > 500 ||
        !path.every(
          (c) =>
            Array.isArray(c) &&
            Number.isFinite(c[0]) &&
            Number.isFinite(c[1]) &&
            Math.abs(c[0]) <= 180 &&
            Math.abs(c[1]) <= 85,
        ) ||
        !(radius >= 0 && radius <= 1000)
      )
        throw Error('Check obstacle geometry and radius in metres.');
      vertices += path.length;
      if (vertices > 60000) throw Error('Split the obstacle layer.');
      obstacles.push({
        ring: path.length === 1 ? [path[0], path[0]] : path,
        linear: true,
        radius,
        height: height > 0 && height <= 1200 ? height : null,
      });
      continue;
    }
    const parts = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : null;
    if (!Array.isArray(parts) || !parts.length) {
      skipped++;
      continue;
    }
    for (const part of parts) {
      const ring = part?.[0];
      if (
        !Array.isArray(ring) ||
        // Conservative envelope: a courtyard cannot make the surrounding roof disappear.
        !Array.isArray(part) ||
        ring.length < 4 ||
        ring.length > 500 ||
        !ring.every(
          (c) =>
            Array.isArray(c) &&
            Number.isFinite(c[0]) &&
            Number.isFinite(c[1]) &&
            Math.abs(c[0]) <= 180 &&
            Math.abs(c[1]) <= 85,
        ) ||
        ring[0][0] !== ring.at(-1)[0] ||
        ring[0][1] !== ring.at(-1)[1]
      ) {
        skipped++;
        continue;
      }
      vertices += ring.length;
      if (vertices > 60000) throw Error('Split the building layer into smaller areas.');
      if (!(height > 0 && height <= 1200)) {
        unknown.push({ ring, height: null });
        continue;
      }
      buildings.push({ ring, height, estimated: !metres });
    }
  }
  if (!buildings.length && !unknown.length && !obstacles.length)
    throw Error('No supported closed building footprints.');
  return { buildings, unknown, skipped, obstacles };
}
