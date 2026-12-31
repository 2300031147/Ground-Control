// Persistent points of interest: pure CRUD + JSON round-trip. No storage
// backend here — callers persist serializePois() output wherever they like.

export type PoiElevationRef = 'amsl' | 'above-home' | 'terrain';

export interface PointOfInterest {
  id: string;
  name: string;
  latDeg: number;
  lonDeg: number;
  category: string;
  notes: string;
  elevationRef: PoiElevationRef;
  /** Elevation in the frame named by elevationRef; null when unknown (never invented). */
  elevationM: number | null;
}

export type PoiInput = Omit<PointOfInterest, 'id'> & { id?: string };

export interface PoiValidation {
  poi: PointOfInterest | null;
  errors: string[];
}

const ELEVATION_REFS: readonly PoiElevationRef[] = ['amsl', 'above-home', 'terrain'];

export function validatePoi(raw: unknown): PoiValidation {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null) return { poi: null, errors: ['POI must be an object.'] };
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim() : '';
  if (!id) errors.push('POI id must be a non-empty string.');
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) errors.push('POI name must be a non-empty string.');
  const latDeg = typeof r.latDeg === 'number' ? r.latDeg : NaN;
  if (!Number.isFinite(latDeg) || Math.abs(latDeg) > 85) errors.push('POI latitude must be within ±85°.');
  const lonDeg = typeof r.lonDeg === 'number' ? r.lonDeg : NaN;
  if (!Number.isFinite(lonDeg) || Math.abs(lonDeg) > 180) errors.push('POI longitude must be within ±180°.');
  const category = typeof r.category === 'string' && r.category.trim() ? r.category.trim() : 'general';
  const notes = typeof r.notes === 'string' ? r.notes : '';
  const elevationRef = (ELEVATION_REFS as readonly string[]).includes(r.elevationRef as string)
    ? (r.elevationRef as PoiElevationRef)
    : null;
  if (!elevationRef) errors.push("POI elevationRef must be 'amsl', 'above-home' or 'terrain'.");
  let elevationM: number | null = null;
  if (r.elevationM != null) {
    if (typeof r.elevationM !== 'number' || !Number.isFinite(r.elevationM))
      errors.push('POI elevationM must be a finite number or null.');
    else elevationM = r.elevationM;
  }
  if (errors.length) return { poi: null, errors };
  return {
    poi: { id, name, latDeg, lonDeg, category, notes, elevationRef: elevationRef!, elevationM },
    errors,
  };
}

let fallbackCounter = 0;
export function createPoi(input: PoiInput, id?: string): PointOfInterest {
  const candidate: unknown = { ...input, id: id ?? input.id ?? `poi-${++fallbackCounter}` };
  const { poi, errors } = validatePoi(candidate);
  if (!poi) throw new Error(errors.join(' '));
  return poi;
}

/** Dedupe by id, keeping the first occurrence. Pure: input is not mutated. */
export function dedupePois(pois: readonly PointOfInterest[]): PointOfInterest[] {
  const seen = new Set<string>();
  const out: PointOfInterest[] = [];
  for (const p of pois) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ ...p });
  }
  return out;
}

export function addPoi(pois: readonly PointOfInterest[], poi: PointOfInterest): PointOfInterest[] {
  const { poi: valid, errors } = validatePoi(poi);
  if (!valid) throw new Error(errors.join(' '));
  if (pois.some((p) => p.id === valid.id)) throw new Error(`A POI with id '${valid.id}' already exists.`);
  return [...pois.map((p) => ({ ...p })), valid];
}

export function upsertPoi(pois: readonly PointOfInterest[], poi: PointOfInterest): PointOfInterest[] {
  const { poi: valid, errors } = validatePoi(poi);
  if (!valid) throw new Error(errors.join(' '));
  const out = pois.map((p) => ({ ...p }));
  const idx = out.findIndex((p) => p.id === valid.id);
  if (idx === -1) out.push(valid);
  else out[idx] = valid;
  return out;
}

export function removePoi(pois: readonly PointOfInterest[], id: string): PointOfInterest[] {
  return pois.filter((p) => p.id !== id).map((p) => ({ ...p }));
}

export function getPoi(pois: readonly PointOfInterest[], id: string): PointOfInterest | undefined {
  const found = pois.find((p) => p.id === id);
  return found ? { ...found } : undefined;
}

export function updatePoi(
  pois: readonly PointOfInterest[],
  id: string,
  patch: Partial<Omit<PointOfInterest, 'id'>>,
): PointOfInterest[] {
  const current = pois.find((p) => p.id === id);
  if (!current) throw new Error(`No POI with id '${id}'.`);
  const { poi, errors } = validatePoi({ ...current, ...patch, id });
  if (!poi) throw new Error(errors.join(' '));
  return pois.map((p) => (p.id === id ? poi : { ...p }));
}

export function sortPois(pois: readonly PointOfInterest[], by: 'name' | 'id' = 'name'): PointOfInterest[] {
  return [...pois]
    .map((p) => ({ ...p }))
    .sort((a, b) => a[by].localeCompare(b[by]));
}

export const POI_EXPORT_VERSION = 1;

export function serializePois(pois: readonly PointOfInterest[]): string {
  return JSON.stringify({ version: POI_EXPORT_VERSION, pois: dedupePois(pois) }, null, 2);
}

export interface PoiImportResult {
  pois: PointOfInterest[];
  /** entries skipped, with why; never silently dropped */
  errors: { index: number; messages: string[] }[];
  version: number | null;
}

export function deserializePois(json: string): PoiImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { pois: [], errors: [{ index: -1, messages: ['Not valid JSON.'] }], version: null };
  }
  const root = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
  const list = Array.isArray(root.pois) ? root.pois : Array.isArray(parsed) ? parsed : null;
  if (!list)
    return { pois: [], errors: [{ index: -1, messages: ["Expected an object with a 'pois' array (or a bare array)."] }], version: null };
  const version = typeof root.version === 'number' ? root.version : null;
  if (version !== null && version !== POI_EXPORT_VERSION)
    return { pois: [], errors: [{ index: -1, messages: [`Unsupported POI export version ${version}.`] }], version };
  const pois: PointOfInterest[] = [];
  const errors: PoiImportResult['errors'] = [];
  list.forEach((entry, i) => {
    const { poi, errors: msgs } = validatePoi(entry);
    if (poi) pois.push(poi);
    else errors.push({ index: i, messages: msgs });
  });
  return { pois: dedupePois(pois), errors, version };
}
