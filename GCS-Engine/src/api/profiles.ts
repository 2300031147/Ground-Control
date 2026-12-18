import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError } from '../models/index.js';
import { LinkConfigSchema } from '../security/index.js';
import { patternSchema, previewPattern } from '../services/missions/patterns.js';

const profile = z.discriminatedUnion('kind', [
  z.strictObject({kind:z.literal('link'), config:LinkConfigSchema}),
  z.strictObject({kind:z.literal('pattern'), config:patternSchema}),
  z.strictObject({kind:z.literal('joystick'), config:z.strictObject({
    axes:z.array(z.strictObject({
      min:z.number(), center:z.number(), max:z.number(), reverse:z.boolean(), deadband:z.number().min(0).lt(1),
    }).refine(a => a.min < a.center && a.center < a.max)).min(1).max(32),
  })}),
]);
const prefix = 'profile.v1.';
const nameSchema = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);

export async function profiles(g: GcsBackendApi, method: string, route: string, read: () => Promise<unknown>) {
  const match = /^\/api\/profiles(?:\/([^/]+)(?:\/(use))?)?$/.exec(route);
  if (!match) return undefined;
  const db = g.storage.getConnection();
  if (!match[1] && method === 'GET') {
    return { profiles: db.prepare('SELECT key,value_json FROM app_settings WHERE key GLOB ? ORDER BY key')
      .all(prefix+'*').map(row => ({ name: String(row.key).slice(prefix.length), ...profile.parse(JSON.parse(String(row.value_json))) })) };
  }
  const key = prefix + nameSchema.parse(match[1]);
  if (method==='POST' && !match[2]) {
    const value = profile.parse(await read());
    if (value.kind === 'pattern') previewPattern(value.config);
    db.prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
      .run(key,JSON.stringify(value),Date.now());
    return { saved:true };
  }
  if (method==='DELETE' && !match[2]) {
    return { deleted: !!db.prepare('DELETE FROM app_settings WHERE key=?').run(key).changes };
  }
  if (method!=='POST' || !match[2]) return undefined;
  const row = db.prepare('SELECT value_json FROM app_settings WHERE key=?').get(key);
  if (!row) throw new GcsError('VALIDATION_ERROR','Unknown profile');
  const value = profile.parse(JSON.parse(String(row.value_json)));
  if (value.kind==='pattern') return previewPattern(value.config);
  if (value.kind==='joystick') {
    const { axes } = value.config;
    const { samples } = z.strictObject({samples:z.array(z.number()).length(axes.length)}).parse(await read());
    return { transmitted:false, normalized:axes.map(({min,center,max,reverse,deadband},i) => {
      const delta = samples[i]! - center;
      const magnitude = Math.min(1,Math.abs(delta)/(delta>0 ? max-center : center-min));
      return Math.sign(delta)*(reverse ? -1 : 1)*Math.max(0,magnitude-deadband)/(1-deadband);
    }) };
  }
  const { connect } = z.strictObject({connect:z.boolean()}).parse(await read());
  const link = await g.connections.addLink(value.config);
  if (connect) {
    try { await g.connections.connect(link.linkId); }
    catch (err) { await g.connections.removeLink(link.linkId); throw err; }
  }
  return { link:g.connections.getLinkStats(link.linkId) };
}
