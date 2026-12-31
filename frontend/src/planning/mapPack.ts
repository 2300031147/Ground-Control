// Offline map pack manifest: model, integrity validation, import decisions.
import {
  enumerateRegion,
  isValidZoom,
  tileKey,
  tileToBounds,
  validateBounds,
  type LatLonBounds,
  type TileRef,
} from './offlineTiles.ts';

export interface MapPackTile extends TileRef {
  hash: string;
}

export interface MapPackManifest {
  provider: string;
  bounds: LatLonBounds;
  zooms: number[];
  tiles: MapPackTile[];
  createdAtMs: number;
  licenseNote: string;
  checksum: string;
}

export type MapPackWithoutChecksum = Omit<MapPackManifest, 'checksum'>;

export type MapPackErrorCode =
  | 'invalid-json'
  | 'missing-provider'
  | 'missing-license-note'
  | 'invalid-created-at'
  | 'invalid-bounds'
  | 'invalid-zooms'
  | 'empty-pack'
  | 'tile-out-of-range'
  | 'tile-outside-bounds'
  | 'duplicate-tile'
  | 'corrupt-hash'
  | 'missing-tile'
  | 'checksum-mismatch'
  | 'invalid-structure';

export interface MapPackError {
  code: MapPackErrorCode;
  message: string;
  tile?: string;
}

const HASH_RE = /^[0-9a-f]{8,64}$/i;

export function isValidTileHash(hash: string): boolean {
  return HASH_RE.test(hash);
}

/** FNV-1a 32-bit over a canonical string; hex, zero-padded to 8. */
export function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function canonical(m: MapPackWithoutChecksum): string {
  const tiles = [...m.tiles]
    .sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y)
    .map((t) => `${t.z}/${t.x}/${t.y}:${t.hash.toLowerCase()}`)
    .join(',');
  const b = m.bounds;
  return [m.provider, `${b.west},${b.south},${b.east},${b.north}`, [...m.zooms].sort((x, y) => x - y).join('+'), String(m.createdAtMs), m.licenseNote, tiles].join('|');
}

export function computeChecksum(m: MapPackWithoutChecksum): string {
  return fnv1aHex(canonical(m));
}

export function withChecksum(m: MapPackWithoutChecksum): MapPackManifest {
  return { ...m, tiles: m.tiles.map((t) => ({ ...t })), zooms: [...m.zooms], bounds: { ...m.bounds }, checksum: computeChecksum(m) };
}

export function serializeMapPack(m: MapPackManifest): string {
  const sorted: MapPackManifest = {
    ...m,
    zooms: [...m.zooms].sort((a, b) => a - b),
    tiles: [...m.tiles].sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y),
  };
  return JSON.stringify(sorted, null, 2);
}

export function expectedTileKeys(bounds: LatLonBounds, zooms: readonly number[]): Set<string> {
  return new Set(enumerateRegion(bounds, zooms).map(tileKey));
}

export function validateMapPack(m: MapPackManifest): MapPackError[] {
  const errors: MapPackError[] = [];
  if (!m.provider?.trim()) errors.push({ code: 'missing-provider', message: 'Map pack provider is missing.' });
  if (!m.licenseNote?.trim())
    errors.push({ code: 'missing-license-note', message: 'Map pack license note is missing; redistribution terms cannot be verified.' });
  if (!Number.isFinite(m.createdAtMs) || m.createdAtMs <= 0)
    errors.push({ code: 'invalid-created-at', message: 'Map pack createdAtMs must be a positive timestamp.' });
  const boundsErrors = validateBounds(m.bounds);
  if (boundsErrors.length)
    errors.push({ code: 'invalid-bounds', message: `Invalid bounds: ${boundsErrors.join(', ')}.` });
  if (!m.zooms?.length || m.zooms.some((z) => !isValidZoom(z)) || new Set(m.zooms).size !== m.zooms.length)
    errors.push({ code: 'invalid-zooms', message: 'Zooms must be a non-empty list of unique integers 0-22.' });
  if (!m.tiles?.length) {
    errors.push({ code: 'empty-pack', message: 'Map pack contains no tiles.' });
    return errors;
  }
  const seen = new Set<string>();
  let expected: Set<string> | null = null;
  if (!boundsErrors.length && m.zooms?.length && m.zooms.every(isValidZoom)) {
    try {
      expected = expectedTileKeys(m.bounds, m.zooms);
    } catch {
      expected = null;
    }
  }
  for (const t of m.tiles) {
    const key = `${t.z}/${t.x}/${t.y}`;
    if (!isValidZoom(t.z) || !Number.isInteger(t.x) || !Number.isInteger(t.y) || t.x < 0 || t.y < 0 || t.x >= 2 ** t.z || t.y >= 2 ** t.z)
      errors.push({ code: 'tile-out-of-range', message: `Tile ${key} is outside the valid range for its zoom.`, tile: key });
    if (seen.has(key)) errors.push({ code: 'duplicate-tile', message: `Duplicate tile ${key}.`, tile: key });
    seen.add(key);
    if (!isValidTileHash(t.hash ?? ''))
      errors.push({ code: 'corrupt-hash', message: `Tile ${key} has a missing or malformed hash.`, tile: key });
    if (expected && isValidZoom(t.z) && !expected.has(key) && (!m.zooms.includes(t.z) || true))
      errors.push({ code: 'tile-outside-bounds', message: `Tile ${key} is not inside the pack bounds/zooms.`, tile: key });
  }
  if (expected) {
    for (const k of expected) if (!seen.has(k)) errors.push({ code: 'missing-tile', message: `Missing tile ${k} required by bounds/zooms.`, tile: k });
  }
  const { checksum, ...rest } = m;
  if (!checksum?.trim()) errors.push({ code: 'checksum-mismatch', message: 'Map pack checksum is missing.' });
  else if (checksum !== computeChecksum(rest))
    errors.push({ code: 'checksum-mismatch', message: 'Map pack checksum does not match its contents (corrupt or tampered pack).' });
  return errors;
}

export function isCompletePack(m: MapPackManifest): boolean {
  return validateMapPack(m).length === 0;
}

export interface ParsedMapPack {
  ok: boolean;
  manifest?: MapPackManifest;
  errors: MapPackError[];
}

export function parseMapPack(json: string): ParsedMapPack {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: [{ code: 'invalid-json', message: 'Map pack is not valid JSON.' }] };
  }
  if (typeof raw !== 'object' || raw === null)
    return { ok: false, errors: [{ code: 'invalid-structure', message: 'Map pack must be a JSON object.' }] };
  const m = raw as Partial<MapPackManifest>;
  const manifest: MapPackManifest = {
    provider: typeof m.provider === 'string' ? m.provider : '',
    bounds: { north: NaN, south: NaN, east: NaN, west: NaN, ...(typeof m.bounds === 'object' && m.bounds !== null ? (m.bounds as LatLonBounds) : {}) },
    zooms: Array.isArray(m.zooms) ? m.zooms.filter((z): z is number => typeof z === 'number') : [],
    tiles: Array.isArray(m.tiles)
      ? m.tiles.map((t) => {
          const o = (typeof t === 'object' && t !== null ? t : {}) as Partial<MapPackTile>;
          return { z: Number(o.z), x: Number(o.x), y: Number(o.y), hash: typeof o.hash === 'string' ? o.hash : '' };
        })
      : [],
    createdAtMs: typeof m.createdAtMs === 'number' ? m.createdAtMs : NaN,
    licenseNote: typeof m.licenseNote === 'string' ? m.licenseNote : '',
    checksum: typeof m.checksum === 'string' ? m.checksum : '',
  };
  const errors = validateMapPack(manifest);
  return errors.length ? { ok: false, errors } : { ok: true, manifest, errors };
}

export type ImportPolicy = 'keep-existing' | 'replace' | 'merge-missing';

export interface ImportDecision {
  action: 'accept' | 'reject' | 'keep-existing';
  reason: string;
  tilesToAdd: MapPackTile[];
  errors: MapPackError[];
}

function sameRegion(a: MapPackManifest, b: MapPackManifest): boolean {
  return (
    a.provider === b.provider &&
    a.bounds.north === b.bounds.north &&
    a.bounds.south === b.bounds.south &&
    a.bounds.east === b.bounds.east &&
    a.bounds.west === b.bounds.west &&
    JSON.stringify([...a.zooms].sort((x, y) => x - y)) === JSON.stringify([...b.zooms].sort((x, y) => x - y))
  );
}

/** Pure import-conflict decision; never mutates either pack. Incomplete packs are always rejected. */
export function decideImport(
  existing: MapPackManifest | null,
  incoming: MapPackManifest,
  policy: ImportPolicy,
): ImportDecision {
  const errors = validateMapPack(incoming);
  if (errors.length)
    return { action: 'reject', reason: 'Incoming map pack is incomplete or corrupt; it was not imported.', tilesToAdd: [], errors };
  if (!existing)
    return { action: 'accept', reason: 'No existing map pack; incoming pack accepted.', tilesToAdd: incoming.tiles.map((t) => ({ ...t })), errors: [] };
  if (sameRegion(existing, incoming) && existing.checksum === incoming.checksum)
    return { action: 'keep-existing', reason: 'Identical pack already present; keeping the existing copy.', tilesToAdd: [], errors: [] };
  if (policy === 'keep-existing')
    return { action: 'keep-existing', reason: 'Keep-existing policy: an existing pack is present, so the incoming pack was not applied.', tilesToAdd: [], errors: [] };
  if (policy === 'replace')
    return { action: 'accept', reason: 'Replace policy: incoming pack replaces the existing pack.', tilesToAdd: incoming.tiles.map((t) => ({ ...t })), errors: [] };
  // merge-missing: add only tiles the existing pack lacks (same region assumed; otherwise reject as conflict).
  if (!sameRegion(existing, incoming))
    return {
      action: 'reject',
      reason: 'Merge-missing requires the same provider, bounds and zooms; use replace for a different region.',
      tilesToAdd: [],
      errors,
    };
  const have = new Set(existing.tiles.map(tileKey));
  const tilesToAdd = incoming.tiles.filter((t) => !have.has(tileKey(t))).map((t) => ({ ...t }));
  return { action: 'accept', reason: `Merge-missing: adding ${tilesToAdd.length} tile(s) not already present.`, tilesToAdd, errors: [] };
}


// ---- Portable pack files (manifest + tile bytes), tasks 091/092 ----

/** Content hash stored in the manifest for one tile (over its base64 bytes). */
export function tileContentHash(base64: string): string {
  return fnv1aHex(base64);
}

export interface PackFileTile extends TileRef {
  base64: string;
}

export interface PackFile {
  app: 'aerovhyn-map-pack';
  version: 1;
  /** Suggested local pack name on import (backend validates its shape). */
  pack: string;
  manifest: MapPackManifest;
  tiles: PackFileTile[];
}

export interface ParsedPackFile {
  ok: boolean;
  file?: PackFile;
  errors: MapPackError[];
}

/** Builds the portable file text. Callers supply tiles whose hashes already match the manifest. */
export function buildPackFile(packName: string, manifest: MapPackManifest, tiles: readonly PackFileTile[]): string {
  const file: PackFile = { app: 'aerovhyn-map-pack', version: 1, pack: packName, manifest, tiles: tiles.map((x) => ({ ...x })) };
  return JSON.stringify(file, null, 2);
}

/**
 * Parses and fully verifies a pack file: manifest structure/checksum, exact
 * tile-set match, and every tile's content hash. Any failure rejects the
 * whole file — importers must not write anything when this returns !ok.
 */
export function parsePackFile(json: string): ParsedPackFile {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: [{ code: 'invalid-json', message: 'Map pack file is not valid JSON.' }] };
  }
  if (typeof raw !== 'object' || raw === null)
    return { ok: false, errors: [{ code: 'invalid-structure', message: 'Map pack file must be a JSON object.' }] };
  const o = raw as Partial<PackFile>;
  if (o.app !== 'aerovhyn-map-pack' || o.version !== 1)
    return { ok: false, errors: [{ code: 'invalid-structure', message: 'File is not an Aerovhyn map pack (app/version mismatch).' }] };
  if (typeof o.manifest !== 'object' || o.manifest === null)
    return { ok: false, errors: [{ code: 'invalid-structure', message: 'Map pack manifest is missing.' }] };
  const parsed = parseMapPack(JSON.stringify(o.manifest));
  if (!parsed.ok || !parsed.manifest)
    return { ok: false, errors: parsed.errors };
  const manifest = parsed.manifest;
  if (!Array.isArray(o.tiles))
    return { ok: false, errors: [{ code: 'invalid-structure', message: 'Map pack tiles are missing.' }] };
  const errors: MapPackError[] = [];
  const have = new Map<string, string>();
  for (const tile of o.tiles) {
    const t = tile as Partial<PackFileTile>;
    const key = `${Number(t.z)}/${Number(t.x)}/${Number(t.y)}`;
    if (typeof t.base64 !== 'string' || t.base64.length === 0) {
      errors.push({ code: 'missing-tile', message: `Tile ${key} has no content in the pack file.`, tile: key });
      continue;
    }
    if (have.has(key)) errors.push({ code: 'duplicate-tile', message: `Duplicate tile ${key} in pack file.`, tile: key });
    have.set(key, t.base64);
  }
  for (const mt of manifest.tiles) {
    const key = tileKey(mt);
    const base64 = have.get(key);
    if (base64 === undefined) {
      errors.push({ code: 'missing-tile', message: `Tile ${key} is listed in the manifest but absent from the file.`, tile: key });
    } else if (tileContentHash(base64) !== mt.hash.toLowerCase()) {
      errors.push({ code: 'corrupt-hash', message: `Tile ${key} content does not match its manifest hash (corrupt pack).`, tile: key });
    }
  }
  if (have.size !== manifest.tiles.length && !errors.some((e) => e.code === 'missing-tile'))
    errors.push({ code: 'invalid-structure', message: 'Pack file tile count does not match its manifest.' });
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    file: {
      app: 'aerovhyn-map-pack',
      version: 1,
      pack: typeof o.pack === 'string' ? o.pack : '',
      manifest,
      tiles: o.tiles.map((x) => ({ z: Number(x.z), x: Number(x.x), y: Number(x.y), base64: String(x.base64) })),
    },
    errors: [],
  };
}

/** Union of tile extents; used to describe a stored pack's bounds from its tiles. */
export function boundsFromTiles(tiles: readonly TileRef[]): LatLonBounds {
  if (!tiles.length) throw new Error('Cannot derive bounds from an empty tile list');
  let north = -Infinity, south = Infinity, east = -Infinity, west = Infinity;
  for (const t of tiles) {
    const b = tileToBounds(t.x, t.y, t.z);
    north = Math.max(north, b.north);
    south = Math.min(south, b.south);
    east = Math.max(east, b.east);
    west = Math.min(west, b.west);
  }
  return { north, south, east, west };
}

export function zoomsFromTiles(tiles: readonly TileRef[]): number[] {
  return [...new Set(tiles.map((t) => t.z))].sort((a, b) => a - b);
}
