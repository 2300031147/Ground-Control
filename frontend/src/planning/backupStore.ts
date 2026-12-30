// Persisted pre-erase flash backups in IndexedDB, with read-back digest
// verification. A backup that cannot be stored AND read back blocks erase.

const DB_NAME = 'aerovhyn-firmware-backups';
const STORE = 'backups';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser; cannot persist a verifiable backup.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const req = run(transaction.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB operation failed'));
    transaction.oncomplete = () => db.close();
    transaction.onerror = () => { db.close(); reject(transaction.error ?? new Error('IndexedDB transaction failed')); };
  }));
}

/** Persist backup bytes under `key`; resolves with the storage identifier. */
export async function persistFirmwareBackup(key: string, bytes: Uint8Array): Promise<string> {
  await tx('readwrite', (store) => store.put(bytes, key));
  return `idb:${key}`;
}

/** Read a persisted backup back and confirm its SHA-256 digest. */
export async function verifyPersistedFirmwareBackup(
  persistedId: string,
  expectedSha256: string,
): Promise<boolean> {
  if (!persistedId.startsWith('idb:')) return false;
  const key = persistedId.slice('idb:'.length);
  const stored = await tx<Uint8Array>('readonly', (store) => store.get(key) as IDBRequest<Uint8Array>);
  if (!stored || stored.length === 0) return false;
  const digest = await crypto.subtle.digest('SHA-256', stored as Uint8Array<ArrayBuffer>);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === expectedSha256;
}
