import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Section, station, useTask, useRead, base64, download as downloadFile } from './Tools.tsx';
import {
  enumerateRegion,
  estimateStorage,
  dedupeAgainstExisting,
  importBatchesAtomically,
  reconcileTileProgress,
  resumePlan,
  tileKey,
  validateBounds,
  type LatLonBounds,
  type TileRef,
} from '../planning/offlineTiles.ts';
import {
  buildPackFile,
  boundsFromTiles,
  decideImport,
  parsePackFile,
  tileContentHash,
  validateMapPack,
  withChecksum,
  zoomsFromTiles,
  type ImportPolicy,
  type MapPackManifest,
} from '../planning/mapPack.ts';

const PACK_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_EXPORT_TILES = 8192;
const AVG_TILE_BYTES = 15000;

function doneStorageKey(pack: string): string {
  return `aerovhyn.offlineTiles.${pack}.done`;
}

function loadDone(pack: string): Set<string> {
  try {
    const raw = localStorage.getItem(doneStorageKey(pack));
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveDone(pack: string, done: ReadonlySet<string>): void {
  try {
    localStorage.setItem(doneStorageKey(pack), JSON.stringify([...done]));
  } catch {
    // Storage full/unavailable: resume state is a convenience, never data loss.
  }
}

interface PackInfo {
  pack: string;
  tiles: number;
  minZoom: number;
  maxZoom: number;
  bytes: number;
}

interface StoredTile extends TileRef {
  base64?: string;
  mime?: string;
  missing?: boolean;
}

async function listPackTiles(pack: string): Promise<TileRef[]> {
  const rows = (await station('maps/list', { pack })) as TileRef[];
  return rows.map((r) => ({ z: Number(r.z), x: Number(r.x), y: Number(r.y) }));
}

/**
 * Reconciles cached browser progress strictly against tiles actually stored
 * on the backend (Task 092). Updates localStorage so stale resume entries
 * never hide missing tiles.
 */
async function reconcileDoneWithStore(pack: string): Promise<{
  done: Set<string>;
  removedStale: number;
  addedFromStore: number;
}> {
  const saved = loadDone(pack);
  const stored = await listPackTiles(pack);
  const reconciled = reconcileTileProgress(saved, stored);
  saveDone(pack, reconciled.done);
  return {
    done: reconciled.done,
    removedStale: reconciled.removedStale.length,
    addedFromStore: reconciled.addedFromStore.length,
  };
}

async function readPackTiles(pack: string, coords: readonly TileRef[]): Promise<StoredTile[]> {
  const out: StoredTile[] = [];
  for (const c of coords) {
    const r = (await station('maps/read', { pack, z: c.z, x: c.x, y: c.y })) as StoredTile;
    if (r.missing || !r.base64) throw new Error(`Tile ${c.z}/${c.x}/${c.y} vanished from pack ${pack} during read`);
    out.push({ ...c, base64: r.base64, mime: r.mime });
  }
  return out;
}

/** Synthesizes a manifest describing what the local store actually holds for one pack. */
async function existingPackManifest(pack: string): Promise<MapPackManifest | null> {
  const coords = await listPackTiles(pack);
  if (!coords.length) return null;
  if (coords.length > MAX_EXPORT_TILES) throw new Error(`Pack ${pack} has ${coords.length} tiles; refusing to hash-verify more than ${MAX_EXPORT_TILES} in the browser`);
  const stored = await readPackTiles(pack, coords);
  return withChecksum({
    provider: 'local-store',
    bounds: boundsFromTiles(coords),
    zooms: zoomsFromTiles(coords),
    tiles: stored.map((t) => ({ z: t.z, x: t.x, y: t.y, hash: tileContentHash(t.base64!) })),
    createdAtMs: 1,
    licenseNote: 'Tiles already stored locally',
  });
}

function MultiZoomDownloader() {
  const { run, busy, feedback } = useTask();
  const [form, setForm] = useState({ pack: '', template: '', north: '', south: '', east: '', west: '', zooms: '14,15' });
  const [planInfo, setPlanInfo] = useState('');
  const [progress, setProgress] = useState('');
  const [coverage, setCoverage] = useState<Array<{ z: number; done: number; total: number }>>([]);
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), []);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function parsePlan() {
    const bounds: LatLonBounds = {
      north: Number(form.north),
      south: Number(form.south),
      east: Number(form.east),
      west: Number(form.west),
    };
    const zooms = form.zooms.split(',').map((s) => Number(s.trim())).filter((z) => Number.isInteger(z));
    const errors = validateBounds(bounds);
    if (errors.length) throw new Error(`Invalid bounds: ${errors.join(', ')}`);
    if (!PACK_RE.test(form.pack)) throw new Error('Pack name must be 1-64 letters, digits, _ or -');
    const needed = enumerateRegion(bounds, zooms);
    const reconciled = await reconcileDoneWithStore(form.pack);
    const done = reconciled.done;
    const dedupe = dedupeAgainstExisting(needed, done);
    const resume = resumePlan(needed, done);
    return { bounds, zooms, needed, done, dedupe, resume, reconciled };
  }

  return (
    <Section title="Multi-zoom offline download">
      <p>
        Download a region at several zoom levels in one job. Already-downloaded tiles are reused (resume state is
        kept per pack in this browser), storage is estimated at ~15 KB/tile, and downloads can be cancelled and
        resumed. Use a licensed HTTPS template containing {'{z}/{x}/{y}'} whose provider permits offline use.
      </p>
      <label>Pack name <input value={form.pack} onChange={set('pack')} /></label>{' '}
      <label>Zoom levels (comma separated) <input value={form.zooms} onChange={set('zooms')} /></label>
      <label>HTTPS tile template <input value={form.template} onChange={set('template')} style={{ width: '70%' }} /></label>
      <label>North <input value={form.north} onChange={set('north')} /></label>{' '}
      <label>South <input value={form.south} onChange={set('south')} /></label>{' '}
      <label>East <input value={form.east} onChange={set('east')} /></label>{' '}
      <label>West <input value={form.west} onChange={set('west')} /></label>{' '}
      <button
        onClick={() =>
          run(async () => {
            const { needed, done, dedupe, resume, reconciled } = await parsePlan();
            const est = estimateStorage(needed, AVG_TILE_BYTES);
            const driftNote =
              reconciled.removedStale || reconciled.addedFromStore
                ? ` (reconciled with store: ${reconciled.removedStale} stale removed, ${reconciled.addedFromStore} discovered)`
                : '';
            const info =
              `${needed.length} tiles across zooms ${needed.length ? [...new Set(needed.map((t) => t.z))].join(', ') : '—'}; ` +
              `estimated ~${Math.round(est.totalBytes / 1024)} KiB at 15 KB/tile; ` +
              `${dedupe.alreadyHave.length} already stored (reused), ${resume.pending.length} pending${driftNote}`;
            setPlanInfo(info);
            setCoverage(
              resume.total
                ? [...new Set(needed.map((t) => t.z))]
                    .sort((a, b) => a - b)
                    .map((z) => {
                      const atZoom = needed.filter((t) => t.z === z);
                      const have = atZoom.filter((t) => done.has(tileKey(t))).length;
                      return { z, done: have, total: atZoom.length };
                    })
                : [],
            );
            return info;
          })
        }
      >
        Estimate
      </button>{' '}
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            const { done, resume } = await parsePlan();
            const u = new URL(form.template);
            if (u.protocol !== 'https:' || u.username || u.password || /[{}]/.test(u.hostname))
              throw new Error('Use a fixed HTTPS provider URL');
            if (!['{z}', '{x}', '{y}'].every((p) => form.template.includes(p)))
              throw new Error('Template must contain {z}, {x} and {y}');
            if (!resume.pending.length) return 'Nothing to download: every tile in the region is already stored.';
            if (
              !confirm(
                `Download ${resume.pending.length} tiles from ${u.hostname} into pack ${form.pack} ` +
                  `(${done.size} already stored will be reused)?`,
              )
            )
              return 'Download cancelled before starting.';
            const ac = new AbortController();
            cancel.current = ac;
            const doneNow = new Set(done);
            let saved = 0;
            const batch: Array<{ pack: string; z: number; x: number; y: number; base64: string }> = [];
            const flush = async () => {
              if (!batch.length) return;
              const toSend = batch.splice(0, batch.length);
              await station('maps/import', { tiles: toSend });
              for (const t of toSend) doneNow.add(`${t.z}/${t.x}/${t.y}`);
              saved += toSend.length;
              saveDone(form.pack, doneNow);
            };
            for (const t of resume.pending) {
              if (ac.signal.aborted) {
                let flushError: string | null = null;
                try {
                  await flush();
                } catch (cause) {
                  flushError = cause instanceof Error ? cause.message : String(cause);
                }
                const reconciled = await reconcileDoneWithStore(form.pack).catch(() => null);
                const actualTotal = reconciled ? reconciled.done.size : doneNow.size;
                throw new Error(
                  flushError
                    ? `Download stopped after ${saved} tiles committed (final batch failed: ${flushError}); ${actualTotal} tiles verified in store.`
                    : `Download stopped by operator after ${saved} new tiles committed; ${actualTotal} tiles verified in store, resume anytime.`,
                );
              }
              const res = await fetch(
                form.template.replaceAll('{z}', String(t.z)).replaceAll('{x}', String(t.x)).replaceAll('{y}', String(t.y)),
                { credentials: 'omit', redirect: 'error', signal: ac.signal },
              );
              if (!res.ok) throw new Error(`Tile ${t.z}/${t.x}/${t.y} request failed (${res.status}); ${saved} new tiles committed so far.`);
              const blob = await res.blob();
              if (blob.size > 1050000) throw new Error(`Tile ${t.z}/${t.x}/${t.y} too large; ${saved} new tiles committed so far.`);
              batch.push({ pack: form.pack, z: t.z, x: t.x, y: t.y, base64: await base64(blob) });
              setProgress(`${saved + batch.length} / ${resume.pending.length} new tiles downloaded`);
              if (batch.length >= 128) await flush();
            }
            await flush();
            const finalStore = await reconcileDoneWithStore(form.pack);
            setProgress('');
            return `Download complete: ${saved} new tiles stored in pack ${form.pack} (${finalStore.done.size} verified in store).`;
          })
        }
      >
        Download region
      </button>
      {busy && (
        <button
          onClick={() => {
            cancel.current?.abort();
            setProgress('Stopping after current tile…');
          }}
        >
          Stop
        </button>
      )}
      {planInfo && <div style={{ marginTop: 6 }}>{planInfo}</div>}
      {coverage.map((c) => (
        <div key={c.z}>
          zoom {c.z}: {c.done} / {c.total} tiles ({c.total ? Math.round((c.done / c.total) * 100) : 0}%)
        </div>
      ))}
      {progress}
      {feedback}
    </Section>
  );
}

function PackExportImport({ pack }: { pack: string }) {
  const { run, feedback } = useTask();
  const { data } = useRead('maps', 5000);
  const [provider, setProvider] = useState('');
  const [licenseNote, setLicenseNote] = useState('');
  const [policy, setPolicy] = useState<ImportPolicy>('keep-existing');
  const packs = useMemo(() => ((data ?? []) as PackInfo[]).map((p) => p.pack), [data]);

  return (
    <Section title="Offline map packs (portable export / import)">
      <p>
        Export a stored pack as a portable file containing its manifest (provider, bounds, zooms, per-tile hashes,
        license note, checksum) plus tile bytes. Import re-verifies the manifest checksum and every tile hash
        before anything is written, so corrupt or incomplete packs never replace valid local data.
      </p>
      <label>
        Pack to export{' '}
        <select id="export-pack" defaultValue="">
          <option value="">Select current pack…</option>
          {(pack ? [pack, ...packs.filter((p) => p !== pack)] : packs).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>{' '}
      <label>Provider <input value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="e.g. Esri World Imagery" /></label>{' '}
      <label>License note <input value={licenseNote} onChange={(e) => setLicenseNote(e.target.value)} placeholder="Offline-use terms" /></label>{' '}
      <button
        onClick={() =>
          run(async () => {
            const sel = document.getElementById('export-pack') as HTMLSelectElement | null;
            const name = sel?.value || pack;
            if (!name || !PACK_RE.test(name)) throw new Error('Select a pack to export');
            if (!provider.trim()) throw new Error('Provider name is required for the pack manifest');
            if (!licenseNote.trim()) throw new Error('A license note is required; verify the provider permits this redistribution');
            const coords = await listPackTiles(name);
            if (!coords.length) throw new Error(`Pack ${name} contains no tiles`);
            if (coords.length > MAX_EXPORT_TILES) throw new Error(`Pack ${name} has ${coords.length} tiles; export is limited to ${MAX_EXPORT_TILES}`);
            const stored = await readPackTiles(name, coords);
            const manifest = withChecksum({
              provider: provider.trim(),
              bounds: boundsFromTiles(coords),
              zooms: zoomsFromTiles(coords),
              tiles: stored.map((t) => ({ z: t.z, x: t.x, y: t.y, hash: tileContentHash(t.base64!) })),
              createdAtMs: Date.now(),
              licenseNote: licenseNote.trim(),
            });
            const errors = validateMapPack(manifest);
            if (errors.length)
              throw new Error(
                `Pack ${name} is not a complete rectangle per zoom and cannot be exported as a verified pack: ` +
                  errors.slice(0, 3).map((e) => e.message).join(' '),
              );
            const text = buildPackFile(name, manifest, stored.map((t) => ({ z: t.z, x: t.x, y: t.y, base64: t.base64! })));
            downloadFile(`${name}.map-pack.json`, text);
            return `Exported pack ${name}: ${stored.length} tiles, zooms ${manifest.zooms.join(', ')}, checksum ${manifest.checksum}.`;
          })
        }
      >
        Export pack
      </button>
      <div style={{ marginTop: 8 }}>
        <label>
          Import conflict policy{' '}
          <select value={policy} onChange={(e) => setPolicy(e.target.value as ImportPolicy)}>
            <option value="keep-existing">Keep existing</option>
            <option value="replace">Replace</option>
            <option value="merge-missing">Merge missing tiles only</option>
          </select>
        </label>{' '}
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            void run(async () => {
              const parsed = parsePackFile(await f.text());
              if (!parsed.ok || !parsed.file)
                throw new Error('Pack rejected, nothing imported: ' + parsed.errors.slice(0, 4).map((x) => x.message).join(' '));
              const file = parsed.file;
              const target = PACK_RE.test(file.pack) ? file.pack : '';
              if (!target) throw new Error('Pack file names no valid target pack; nothing imported.');
              const existing = await existingPackManifest(target).catch((c) => {
                throw new Error(`Existing pack ${target} could not be verified (${c instanceof Error ? c.message : String(c)}); nothing imported.`);
              });
              const decision = decideImport(existing, file.manifest, policy);
              if (decision.action !== 'accept') return `Import skipped (${decision.action}): ${decision.reason}`;
              if (!confirm(`${decision.reason}\nImport ${decision.tilesToAdd.length} tiles into pack ${target}?`))
                return 'Import cancelled by operator; nothing written.';
              const byKey = new Map(file.tiles.map((t) => [tileKey(t), t.base64]));
              const wanted = new Set(decision.tilesToAdd.map(tileKey));
              const entries = file.tiles
                .filter((t) => wanted.has(tileKey(t)))
                .map((t) => ({ pack: target, z: t.z, x: t.x, y: t.y, base64: byKey.get(tileKey(t))! }));
              // Snapshot pre-existing pack tiles before multi-batch replace so
              // a later batch failure can roll back cleanly (Task 091).
              const hadExisting = existing !== null;
              let priorSnapshot: Array<{ pack: string; z: number; x: number; y: number; base64: string }> | null = null;
              if (hadExisting && policy === 'replace' && entries.length > 256) {
                const existingCoords = await listPackTiles(target);
                const existingTiles = await readPackTiles(target, existingCoords);
                priorSnapshot = existingTiles.map((t) => ({ pack: target, z: t.z, x: t.x, y: t.y, base64: t.base64! }));
              }
              const result = await importBatchesAtomically({
                entries,
                batchSize: 256,
                writeBatch: async (batch) => {
                  await station('maps/import', { tiles: batch });
                },
                rollback: async () => {
                  if (!hadExisting) {
                    await station('maps/delete', { pack: target, confirm: true });
                  } else if (priorSnapshot) {
                    await station('maps/delete', { pack: target, confirm: true });
                    for (let i = 0; i < priorSnapshot.length; i += 256) {
                      await station('maps/import', { tiles: priorSnapshot.slice(i, i + 256) });
                    }
                  } else {
                    throw new Error('Existing pack was not snapshotted prior to multi-batch merge.');
                  }
                },
              });
              await reconcileDoneWithStore(target).catch(() => undefined);
              if (!result.ok) {
                if (result.rolledBack) {
                  throw new Error(
                    `Import failed at batch ${result.batchIndex}/${result.totalBatches} (${result.error}); rolled back cleanly (0 of ${result.totalCount} tiles committed).`,
                  );
                }
                throw new Error(
                  `Import failed at batch ${result.batchIndex}/${result.totalBatches} (${result.error}): committed ${result.committedCount} of ${result.totalCount} tiles, ${result.failedCount} failed` +
                    (result.rollbackError ? `; rollback failed (${result.rollbackError}).` : '.'),
                );
              }
              return `Imported ${result.committedCount} tiles into pack ${target}. ${decision.reason}`;
            });
          }}
        />
      </div>
      {feedback}
    </Section>
  );
}

export function OfflineMaps({ pack }: { pack: string }) {
  return (
    <>
      <MultiZoomDownloader />
      <PackExportImport pack={pack} />
    </>
  );
}
