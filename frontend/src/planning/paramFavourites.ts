// Named parameter favourite collections: pure CRUD, ordering, and JSON
// export/import with firmware-family scoping. A collection imported for a
// different family is quarantined (flagged), never merged into the target
// family's collections. Param name rule matches migration.ts (1-16 word chars).

export type FirmwareFamily = 'ardupilot' | 'px4' | 'unknown' | (string & {});

export interface FavouriteCollection {
  id: string;
  name: string;
  family: FirmwareFamily;
  paramNames: string[];
}

const PARAM_NAME_RE = /^[A-Za-z0-9_]{1,16}$/;

export function isValidParamName(name: string): boolean {
  return PARAM_NAME_RE.test(name);
}

export function createCollection(input: { id: string; name: string; family: FirmwareFamily; paramNames?: readonly string[] }): FavouriteCollection {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const n of input.paramNames ?? []) if (isValidParamName(n) && !seen.has(n)) { seen.add(n); names.push(n); }
  return { id: input.id, name: input.name, family: input.family, paramNames: names };
}

export function renameCollection(collections: readonly FavouriteCollection[], id: string, name: string): FavouriteCollection[] {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Collection name must not be empty.');
  return collections.map((c) => (c.id === id ? { ...c, name: trimmed } : c));
}

export function deleteCollection(collections: readonly FavouriteCollection[], id: string): FavouriteCollection[] {
  return collections.filter((c) => c.id !== id);
}

export function addToCollection(collections: readonly FavouriteCollection[], id: string, paramName: string): FavouriteCollection[] {
  if (!isValidParamName(paramName)) throw new Error(`Invalid parameter name: ${paramName}`);
  return collections.map((c) =>
    c.id === id && !c.paramNames.includes(paramName) ? { ...c, paramNames: [...c.paramNames, paramName] } : c,
  );
}

export function removeFromCollection(collections: readonly FavouriteCollection[], id: string, paramName: string): FavouriteCollection[] {
  return collections.map((c) => (c.id === id ? { ...c, paramNames: c.paramNames.filter((n) => n !== paramName) } : c));
}

export function moveInCollection(collections: readonly FavouriteCollection[], id: string, paramName: string, toIndex: number): FavouriteCollection[] {
  return collections.map((c) => {
    if (c.id !== id) return c;
    const from = c.paramNames.indexOf(paramName);
    if (from < 0) return c;
    const next = [...c.paramNames];
    next.splice(from, 1);
    const target = Math.min(Math.max(0, Math.trunc(toIndex)), next.length);
    next.splice(target, 0, paramName);
    return { ...c, paramNames: next };
  });
}

export function collectionsForFamily(collections: readonly FavouriteCollection[], family: FirmwareFamily): FavouriteCollection[] {
  return collections.filter((c) => c.family === family);
}

export function exportCollections(collections: readonly FavouriteCollection[]): string {
  return JSON.stringify({ version: 1, collections }, null, 2);
}

export interface ImportResult {
  imported: FavouriteCollection[];
  quarantined: Array<FavouriteCollection & { familyMismatch: true }>;
  rejected: Array<{ index: number; reason: string }>;
}

export function importCollections(json: string, opts: { expectedFamily: FirmwareFamily }): ImportResult {
  let parsed: unknown;
  try { parsed = JSON.parse(json); }
  catch { return { imported: [], quarantined: [], rejected: [{ index: -1, reason: 'Invalid JSON.' }] }; }
  const list = (parsed as { collections?: unknown })?.collections;
  if (!Array.isArray(list)) return { imported: [], quarantined: [], rejected: [{ index: -1, reason: 'Missing collections array.' }] };

  const imported: FavouriteCollection[] = [];
  const quarantined: ImportResult['quarantined'] = [];
  const rejected: ImportResult['rejected'] = [];
  list.forEach((raw, index) => {
    const c = raw as Partial<FavouriteCollection>;
    if (!c || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name || typeof c.family !== 'string' || !Array.isArray(c.paramNames)) {
      rejected.push({ index, reason: 'Malformed collection entry.' });
      return;
    }
    const invalid = c.paramNames.filter((n) => typeof n !== 'string' || !isValidParamName(n));
    if (invalid.length) {
      rejected.push({ index, reason: `Invalid parameter name(s): ${invalid.join(', ')}` });
      return;
    }
    const collection = createCollection({ id: c.id, name: c.name, family: c.family, paramNames: c.paramNames as string[] });
    if (collection.family !== opts.expectedFamily) quarantined.push({ ...collection, familyMismatch: true });
    else imported.push(collection);
  });
  return { imported, quarantined, rejected };
}
