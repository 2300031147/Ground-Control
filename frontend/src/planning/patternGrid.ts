import { survey, offsetPolygon } from './advanced.ts';
import { generateCircularSurvey } from './circularSurvey.ts';

export type LatLon = [number, number];
export type LatLonAlt = [number, number, number];

export interface PatternOverlay {
  kind: 'survey' | 'corridor' | 'structure' | 'landing' | 'circular';
  fillPolygon: LatLon[];
  legs: LatLonAlt[][];
  connectors: LatLonAlt[][];
  flightPath: LatLon[];
  entry: LatLon | null;
  exit: LatLon | null;
  triggerPoints: LatLon[];
  areaSqM: number;
  totalDistanceM: number;
  horizontalLegDistanceM: number;
  vertices: number;
  photoCount: number;
  layers?: number;
  extended?: boolean;
  error?: string;
}

const RAD = Math.PI / 180;
const METERS_PER_DEG = 111195;

function toLocal(origin: LatLon, [lat, lon]: LatLon): [number, number] {
  const east = METERS_PER_DEG * Math.cos(origin[0] * RAD);
  return [(lon - origin[1]) * east, (lat - origin[0]) * METERS_PER_DEG];
}

function toWorld(origin: LatLon, [x, y]: [number, number]): LatLon {
  const east = METERS_PER_DEG * Math.cos(origin[0] * RAD);
  return [origin[0] + y / METERS_PER_DEG, origin[1] + x / east];
}

function distM(a: LatLon, b: LatLon): number {
  const s =
    Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2 +
    Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, s)));
}

function polygonAreaSqM(poly: LatLon[]): number {
  if (poly.length < 3) return 0;
  const origin = poly[0]!;
  const local = poly.map((p) => toLocal(origin, p));
  let sum = 0;
  for (let i = 0; i < local.length; i++) {
    const a = local[i]!;
    const b = local[(i + 1) % local.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

function polylineLengthM(line: LatLon[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distM(line[i - 1]!, line[i]!);
  return total;
}

function sampleTriggers(legs: LatLonAlt[][], triggerM: number): LatLon[] {
  if (!(triggerM > 0)) return [];
  const dots: LatLon[] = [];
  for (const leg of legs) {
    for (let i = 1; i < leg.length; i++) {
      const a: LatLon = [leg[i - 1]![0], leg[i - 1]![1]];
      const b: LatLon = [leg[i]![0], leg[i]![1]];
      const d = distM(a, b);
      const steps = Math.floor(d / triggerM);
      for (let s = 0; s <= steps; s++) {
        if (dots.length >= 240) return dots;
        const t = d > 0 ? Math.min(1, (s * triggerM) / d) : 0;
        dots.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
  }
  return dots;
}

function buildFlightPath(legs: LatLonAlt[][], connectors: LatLonAlt[][]): LatLon[] {
  const path: LatLon[] = [];
  for (let i = 0; i < legs.length; i++) {
    for (const c of connectors[i] ?? []) path.push([c[0], c[1]]);
    for (const p of legs[i]!) path.push([p[0], p[1]]);
  }
  return path;
}

function buildCorridorGrid(
  centerline: LatLon[],
  widthM: number,
  spacingM: number,
  altitudeM: number,
  rotateEntry: number,
  triggerM: number,
): PatternOverlay {
  const origin = centerline[0]!;
  const pts = centerline.map((p) => toLocal(origin, p));
  const half = Math.max(1, widthM / 2);

  // Unit normals at each segment and averaged miter normals at vertices
  const segNormals: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0];
    const dy = pts[i + 1]![1] - pts[i]![1];
    const len = Math.hypot(dx, dy) || 1;
    segNormals.push([-dy / len, dx / len]);
  }

  const vertexOffsets = (offset: number): [number, number][] =>
    pts.map((p, i) => {
      if (i === 0) {
        const n = segNormals[0]!;
        return [p[0] + n[0] * offset, p[1] + n[1] * offset];
      }
      if (i === pts.length - 1) {
        const n = segNormals[segNormals.length - 1]!;
        return [p[0] + n[0] * offset, p[1] + n[1] * offset];
      }
      const n1 = segNormals[i - 1]!;
      const n2 = segNormals[i]!;
      const nx = n1[0] + n2[0];
      const ny = n1[1] + n2[1];
      const len = Math.hypot(nx, ny);
      if (len < 1e-4) return [p[0] + n1[0] * offset, p[1] + n1[1] * offset];
      const ux = nx / len;
      const uy = ny / len;
      const dot = Math.max(0.35, ux * n1[0] + uy * n1[1]);
      const scale = Math.min(2.2, 1 / dot);
      return [p[0] + ux * offset * scale, p[1] + uy * offset * scale];
    });

  const leftSide = vertexOffsets(half).map((p) => toWorld(origin, p));
  const rightSide = vertexOffsets(-half).reverse().map((p) => toWorld(origin, p));
  const fillPolygon: LatLon[] = [...leftSide, ...rightSide];

  const count = Math.max(1, Math.min(40, Math.round(widthM / Math.max(1, spacingM))));
  const legs: LatLonAlt[][] = [];
  const connectors: LatLonAlt[][] = [];
  for (let i = 0; i < count; i++) {
    const off = count === 1 ? 0 : -half + ((i + 0.5) * widthM) / count;
    const raw = vertexOffsets(off).map((p): LatLonAlt => {
      const [lat, lon] = toWorld(origin, p);
      return [lat, lon, altitudeM];
    });
    const reverse = (i + rotateEntry) % 2 === 1;
    legs.push(reverse ? [...raw].reverse() : raw);
    connectors.push([]);
  }
  if (rotateEntry % 2 === 1) legs.reverse();

  const flightPath = buildFlightPath(legs, connectors);
  const legDist = legs.reduce(
    (s, l) => s + polylineLengthM(l.map((p): LatLon => [p[0], p[1]])),
    0,
  );
  const centerLen = polylineLengthM(centerline);
  return {
    kind: 'corridor',
    fillPolygon,
    legs,
    connectors,
    flightPath,
    entry: flightPath[0] ?? null,
    exit: flightPath.at(-1) ?? null,
    triggerPoints: sampleTriggers(legs, triggerM),
    areaSqM: centerLen * widthM,
    totalDistanceM: polylineLengthM(flightPath),
    horizontalLegDistanceM: legDist,
    vertices: flightPath.length,
    photoCount: triggerM > 0 ? Math.max(1, Math.floor(legDist / triggerM) + legs.length) : 0,
  };
}

function buildStructureGrid(
  polygon: LatLon[],
  offsetM: number,
  altitudeM: number,
  bottomM: number,
  layerSpacingM: number,
  rotateEntry: number,
  triggerM: number,
): PatternOverlay {
  let ring: LatLon[];
  try {
    ring = offsetPolygon(polygon, Math.max(1, offsetM));
  } catch {
    // Graceful radial offset around centroid for concave footprints
    const origin = polygon[0]!;
    const locals = polygon.map((p) => toLocal(origin, p));
    const cx = locals.reduce((s, p) => s + p[0], 0) / locals.length;
    const cy = locals.reduce((s, p) => s + p[1], 0) / locals.length;
    ring = locals.map((p) => {
      const dx = p[0] - cx;
      const dy = p[1] - cy;
      const len = Math.hypot(dx, dy) || 1;
      return toWorld(origin, [p[0] + (dx / len) * offsetM, p[1] + (dy / len) * offsetM]);
    });
  }

  const shift = ((rotateEntry % ring.length) + ring.length) % ring.length;
  const shifted = [...ring.slice(shift), ...ring.slice(0, shift)];
  const closedRing: LatLonAlt[] = [...shifted, shifted[0]!].map((p) => [p[0], p[1], altitudeM]);
  const legs = [closedRing];
  const connectors: LatLonAlt[][] = [[]];
  const flightPath = buildFlightPath(legs, connectors);
  const perimLen = polylineLengthM(flightPath);
  const layers = Math.max(1, Math.ceil(Math.max(1, altitudeM - bottomM) / Math.max(1, layerSpacingM)));

  return {
    kind: 'structure',
    fillPolygon: polygon,
    legs,
    connectors,
    flightPath,
    entry: flightPath[0] ?? null,
    exit: flightPath.at(-1) ?? null,
    triggerPoints: sampleTriggers(legs, triggerM),
    areaSqM: polygonAreaSqM(polygon),
    totalDistanceM: perimLen * layers,
    horizontalLegDistanceM: perimLen,
    vertices: closedRing.length,
    photoCount: triggerM > 0 ? Math.max(1, Math.floor((perimLen * layers) / triggerM)) : 0,
    layers,
  };
}

function buildLandingOverlay(
  touchdown: LatLon,
  headingDeg: number,
  approachDistM: number,
  altitudeM: number,
): PatternOverlay {
  const rad = headingDeg * RAD;
  const start = toWorld(touchdown, [-Math.sin(rad) * approachDistM, -Math.cos(rad) * approachDistM]);
  const legs: LatLonAlt[][] = [[[start[0], start[1], altitudeM], [touchdown[0], touchdown[1], 0]]];
  const flightPath: LatLon[] = [start, touchdown];
  return {
    kind: 'landing',
    fillPolygon: [],
    legs,
    connectors: [[]],
    flightPath,
    entry: start,
    exit: touchdown,
    triggerPoints: [],
    areaSqM: 0,
    totalDistanceM: approachDistM,
    horizontalLegDistanceM: approachDistM,
    vertices: 2,
    photoCount: 0,
  };
}

export function computePatternGrid(params: {
  shape: string;
  points: LatLon[];
  altitudeM: number;
  spacingM: number;
  headingDeg: number;
  widthM: number;
  bottomM: number;
  turnaroundM: number;
  triggerM: number;
  structureOffsetM: number;
  crossGrid: boolean;
  rotateEntry: number;
  /** Circular-survey direction; defaults to 'cw' for existing callers. */
  direction?: 'cw' | 'ccw';
}): PatternOverlay | null {
  const {
    shape,
    points,
    altitudeM,
    spacingM,
    headingDeg,
    widthM,
    bottomM,
    turnaroundM,
    triggerM,
    structureOffsetM,
    crossGrid,
    rotateEntry,
  } = params;

  try {
    if (shape === 'survey') {
      if (points.length < 3) {
        return {
          kind: 'survey',
          fillPolygon: points,
          legs: [],
          connectors: [],
          flightPath: [],
          entry: null,
          exit: null,
          triggerPoints: [],
          areaSqM: 0,
          totalDistanceM: 0,
          horizontalLegDistanceM: 0,
          vertices: 0,
          photoCount: 0,
          error: 'Add at least 3 polygon points on the map to generate a survey grid.',
        };
      }
      const normAngle = ((headingDeg % 360) + 360) % 360;
      const primary = survey(
        { polygon: points, spacingM: Math.max(1, spacingM), headingDeg: normAngle, altitudeM: Math.max(1, altitudeM) },
        Math.max(0, turnaroundM),
      );
      let legs: LatLonAlt[][] = primary.legs as LatLonAlt[][];
      let connectors: LatLonAlt[][] = primary.connectors as LatLonAlt[][];
      let horizDist = primary.horizontalLegDistanceM;

      if (rotateEntry % 2 === 1 && legs.length > 0) {
        const n = legs.length;
        const prevConnectors = connectors;
        legs = Array.from({ length: n }, (_, i) => [...legs[n - 1 - i]!].reverse());
        connectors = Array.from({ length: n }, (_, i) =>
          i === 0 ? [] : [...(prevConnectors[n - i] ?? [])].reverse(),
        );
      }

      if (crossGrid) {
        const crossAngle = (normAngle + 90) % 360;
        const secondary = survey(
          { polygon: points, spacingM: Math.max(1, spacingM), headingDeg: crossAngle, altitudeM: Math.max(1, altitudeM) },
          Math.max(0, turnaroundM),
        );
        legs = [...legs, ...(secondary.legs as LatLonAlt[][])];
        connectors = [...connectors, ...(secondary.connectors as LatLonAlt[][])];
        horizDist += secondary.horizontalLegDistanceM;
      }

      const flightPath = buildFlightPath(legs, connectors);
      return {
        kind: 'survey',
        fillPolygon: points,
        legs,
        connectors,
        flightPath,
        entry: flightPath[0] ?? null,
        exit: flightPath.at(-1) ?? null,
        triggerPoints: sampleTriggers(legs, triggerM),
        areaSqM: polygonAreaSqM(points),
        totalDistanceM: polylineLengthM(flightPath),
        horizontalLegDistanceM: horizDist,
        vertices: flightPath.length,
        photoCount: triggerM > 0 ? Math.max(1, Math.floor(horizDist / triggerM) + legs.length) : 0,
        extended: turnaroundM > 0,
      };
    }

    if (shape === 'corridor') {
      if (points.length < 2) {
        return {
          kind: 'corridor',
          fillPolygon: [],
          legs: [],
          connectors: [],
          flightPath: [],
          entry: null,
          exit: null,
          triggerPoints: [],
          areaSqM: 0,
          totalDistanceM: 0,
          horizontalLegDistanceM: 0,
          vertices: 0,
          photoCount: 0,
          error: 'Add at least 2 centerline points on the map to generate a corridor scan.',
        };
      }
      return buildCorridorGrid(points, Math.max(2, widthM), Math.max(1, spacingM), Math.max(1, altitudeM), rotateEntry, triggerM);
    }

    if (shape === 'structure') {
      if (points.length < 3) {
        return {
          kind: 'structure',
          fillPolygon: points,
          legs: [],
          connectors: [],
          flightPath: [],
          entry: null,
          exit: null,
          triggerPoints: [],
          areaSqM: 0,
          totalDistanceM: 0,
          horizontalLegDistanceM: 0,
          vertices: 0,
          photoCount: 0,
          error: 'Add at least 3 structure perimeter points to generate a structure scan.',
        };
      }
      return buildStructureGrid(
        points,
        Math.max(1, structureOffsetM),
        Math.max(1, altitudeM),
        Math.max(0, bottomM),
        Math.max(1, spacingM),
        rotateEntry,
        triggerM,
      );
    }

    if (shape === 'circular') {
      if (points.length < 1) {
        return {
          kind: 'circular', fillPolygon: [], legs: [], connectors: [], flightPath: [], entry: null, exit: null,
          triggerPoints: [], areaSqM: 0, totalDistanceM: 0, horizontalLegDistanceM: 0, vertices: 0, photoCount: 0,
          error: 'Add a centre point on the map for the circular survey.',
        };
      }
      const center = points[0]!;
      const preview = generateCircularSurvey({
        center: { latDeg: center[0], lonDeg: center[1] },
        radiusM: Math.max(1, widthM),
        spacingM: Math.max(1, spacingM),
        altitudeM: Math.max(1, altitudeM),
        direction: params.direction ?? 'cw',
        startHeadingDeg: ((headingDeg % 360) + 360) % 360,
      });
      const circle: LatLonAlt[] = preview.points.map((p): LatLonAlt => [p.latDeg, p.lonDeg, p.altM]);
      const flightPath: LatLon[] = circle.map(([la, lo]) => [la, lo]);
      return {
        kind: 'circular',
        fillPolygon: flightPath,
        legs: [circle],
        connectors: [],
        flightPath,
        entry: flightPath[0] ?? null,
        exit: flightPath.at(-1) ?? null,
        triggerPoints: sampleTriggers([circle], triggerM),
        areaSqM: Math.PI * widthM * widthM,
        totalDistanceM: preview.circumferenceM,
        horizontalLegDistanceM: preview.circumferenceM,
        vertices: preview.count,
        photoCount: triggerM > 0 ? Math.max(1, Math.floor(preview.circumferenceM / triggerM) + 1) : 0,
      };
    }

    if (shape === 'landing') {
      if (points.length < 1) {
        return {
          kind: 'landing',
          fillPolygon: [],
          legs: [],
          connectors: [],
          flightPath: [],
          entry: null,
          exit: null,
          triggerPoints: [],
          areaSqM: 0,
          totalDistanceM: 0,
          horizontalLegDistanceM: 0,
          vertices: 0,
          photoCount: 0,
          error: 'Add a touchdown point on the map.',
        };
      }
      return buildLandingOverlay(points.at(-1)!, headingDeg, Math.max(10, widthM), Math.max(1, altitudeM));
    }

    return null;
  } catch (err) {
    return {
      kind: (['survey', 'corridor', 'structure', 'landing'].includes(shape) ? shape : 'survey') as PatternOverlay['kind'],
      fillPolygon: points,
      legs: [],
      connectors: [],
      flightPath: [],
      entry: null,
      exit: null,
      triggerPoints: [],
      areaSqM: 0,
      totalDistanceM: 0,
      horizontalLegDistanceM: 0,
      vertices: 0,
      photoCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
