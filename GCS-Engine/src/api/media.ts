import { z } from 'zod';
import { GcsError } from '../models/index.js';
import type { GcsBackendApi } from './index.js';

const coord = z.int().min(0);
const pack = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const tile = z
  .strictObject({ pack, z: coord.max(24), x: coord, y: coord })
  .refine((t) => t.x < 2 ** t.z && t.y < 2 ** t.z, 'Invalid XYZ coordinates');
export const source = z.strictObject({
  uri: z
    .string()
    .max(512)
    .regex(
      /^(?:udp:\/\/(?:0\.0\.0\.0|127\.0\.0\.1):\d{1,5}|rtsp:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?\/[a-zA-Z0-9._~\/-]+)$/,
    ),
});
export async function media(g: GcsBackendApi, route: string, body: unknown) {
  const video = g.videoStreams;
  switch (route) {
    case 'GET video':
      return video.listRecordings();
    case 'POST video/probe':
      return video.probeStream(source.parse(body).uri);
    case 'POST video/snapshot':
      return video.snapshot(source.parse(body).uri);
    case 'POST video/start': {
      const b = source
        .extend({
          format: z.enum(['mkv', 'mov', 'mp4']),
          vehicleKey: z.string().min(1).max(256).optional(),
          componentId: z.number().int().min(1).max(255).optional(),
          streamId: z.number().int().min(0).max(255).optional(),
        })
        .parse(body);
      return video.record(b.uri, b.format, {
        ...(b.vehicleKey ? { vehicleKey: b.vehicleKey } : {}),
        ...(b.componentId !== undefined ? { componentId: b.componentId } : {}),
        ...(b.streamId !== undefined ? { streamId: b.streamId } : {}),
      });
    }
    case 'POST video/stop':
      return video.stopStreamRecording(z.object({ id: z.uuid() }).parse(body).id);
  }
  const db = g.storage.getConnection();
  db.exec(
    'CREATE TABLE IF NOT EXISTS offline_tiles(pack TEXT,z INTEGER,x INTEGER,y INTEGER,mime TEXT,data BLOB, PRIMARY KEY(pack,z,x,y)) WITHOUT ROWID',
  );
  switch (route) {
    case 'GET maps':
      return db
        .prepare(
          'SELECT pack,count(*) AS tiles,min(z) AS minZoom,max(z) AS maxZoom,sum(length(data)) AS bytes FROM offline_tiles GROUP BY pack',
        )
        .all();
    case 'POST maps/list': {
      // Coordinates only (no bytes): lets the frontend build/export map-pack
      // manifests and reuse already-downloaded tiles without moving bulk data.
      return db
        .prepare('SELECT z,x,y FROM offline_tiles WHERE pack=? ORDER BY z,x,y')
        .all(z.strictObject({ pack }).parse(body).pack);
    }
    case 'POST maps/read': {
      const t = tile.parse(body);
      const row = db
        .prepare('SELECT mime,data FROM offline_tiles WHERE pack=? AND z=? AND x=? AND y=?')
        .get(t.pack, t.z, t.x, t.y);
      return row
        ? { mime: row.mime, base64: Buffer.from(row.data as Uint8Array).toString('base64') }
        : { missing: true };
    }
    case 'POST maps/import': {
      const parsedBody = Array.isArray(body)
        ? { tiles: body, replace: false }
        : z.object({ tiles: z.array(z.unknown()), replace: z.boolean().optional() }).parse(body);
      const tiles = z
        .array(tile.safeExtend({ base64: z.base64().max(1400000) }))
        .min(1)
        .max(512)
        .parse(parsedBody.tiles);
      const insert = db.prepare('INSERT OR REPLACE INTO offline_tiles VALUES(?,?,?,?,?,?)');
      const removePack = db.prepare('DELETE FROM offline_tiles WHERE pack=?');
      db.exec('BEGIN IMMEDIATE');
      try {
        if (parsedBody.replace) {
          for (const p of new Set(tiles.map((t) => t.pack))) removePack.run(p);
        }
        for (const t of tiles) {
          const bytes = Buffer.from(t.base64, 'base64');
          const magic = bytes.subarray(0, 8).toString('hex');
          const mime =
            magic === '89504e470d0a1a0a'
              ? 'image/png'
              : magic.startsWith('ffd8ff')
                ? 'image/jpeg'
                : magic.startsWith('52494646') && bytes.toString('ascii', 8, 12) === 'WEBP'
                  ? 'image/webp'
                  : null;
          if (!mime) throw new GcsError('VALIDATION_ERROR', 'Expected PNG, JPEG or WebP tiles');
          insert.run(t.pack, t.z, t.x, t.y, mime, bytes);
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return { imported: tiles.length, replaced: Boolean(parsedBody.replace) };
    }
    case 'POST maps/delete':
      return {
        removed: db
          .prepare('DELETE FROM offline_tiles WHERE pack=?')
          .run(z.strictObject({ pack, confirm: z.literal(true) }).parse(body).pack).changes,
      };
  }
  return undefined;
}
