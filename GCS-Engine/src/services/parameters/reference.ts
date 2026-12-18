import { GcsError } from '../../models/index.js';
import { parseParameterXmlCatalog } from './xml-catalog.js';
import type { EnrichedParameter } from './index.js';

// User-selected public documentation. Never feed a nearby release to the write validator.
export async function copterReference(release: string, params: EnrichedParameter[]) {
  if (!/^\d{1,2}\.\d{1,2}\.\d{1,2}$/.test(release)) {
    throw new GcsError('VALIDATION_ERROR', 'Select a numeric Copter release');
  }
  const source = 'https://autotest.ardupilot.org/Parameters/versioned/Copter/stable-' + release + '/apm.pdef.xml';
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.body) throw new GcsError('UNSUPPORTED', 'Catalog unavailable for Copter ' + release);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 10 * 1024 * 1024) throw new GcsError('VALIDATION_ERROR', 'Catalog too large');
    chunks.push(chunk);
  }
  const xml = Buffer.concat(chunks).toString('utf8');
  if (!xml.includes('parameters name="ArduCopter"') || !xml.includes('git tag Copter-' + release + ' ')) {
    throw new GcsError('VALIDATION_ERROR', 'Catalog does not identify the requested release');
  }
  const catalog = new Map(parseParameterXmlCatalog(xml).map(p => [p.name,p]));
  const entries = params.flatMap(p => {
    const item = catalog.get(p.name);
    return item ? [item] : [];
  });
  return { release, source, referenceOnly: true, matched: entries.length, total: params.length, entries };
}
