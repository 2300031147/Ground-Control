import { GcsError } from '../../models/index.js';
import { parseParameterXmlCatalog } from './xml-catalog.js';
import type { EnrichedParameter } from './index.js';

export function catalogFamily(type:number):keyof typeof names{
 if([2,3,4,13,14,15,29,35].includes(type))return 'Copter';
 if([1,19,20,21,22,23,24].includes(type))return 'Plane';
 if([10,11].includes(type))return 'Rover';
 if(type===12)return 'Sub';
 throw new GcsError('UNSUPPORTED','Unknown ArduPilot vehicle class');
}
const names={Copter:'ArduCopter',Plane:'ArduPlane',Rover:'Rover',Sub:'ArduSub'};
export function catalogMatches(xml:string,family:keyof typeof names,release:string){
 return xml.includes('parameters name="'+names[family]+'"')&&xml.includes('git tag '+(family==='Sub'?'ArduSub':family)+'-'+release+' ');
}
// User-selected public documentation. Never feed a nearby release to the write validator.
export async function firmwareReference(release: string, params: EnrichedParameter[],family:keyof typeof names) {
  const {xml,source}=await fetchCatalog(release,family);
  const catalog = new Map(parseParameterXmlCatalog(xml).map(p => [p.name,p]));
  const entries = params.flatMap(p => {
    const item = catalog.get(p.name);
    return item ? [item] : [];
  });
  return { family,release, source, referenceOnly: true, matched: entries.length, total: params.length, entries };
}
export async function fetchCatalog(release:string,family:keyof typeof names) {
  if (!/^\d{1,2}\.\d{1,2}\.\d{1,2}$/.test(release)) {
    throw new GcsError('VALIDATION_ERROR', 'Select a numeric release');
  }
  const source = 'https://autotest.ardupilot.org/Parameters/versioned/'+family+'/stable-' + release + '/apm.pdef.xml';
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.body) throw new GcsError('UNSUPPORTED', 'Catalog unavailable for '+family+' ' + release);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 10 * 1024 * 1024) throw new GcsError('VALIDATION_ERROR', 'Catalog too large');
    chunks.push(chunk);
  }
  const xml = Buffer.concat(chunks).toString('utf8');
  if (!catalogMatches(xml,family,release)) {
    throw new GcsError('VALIDATION_ERROR', 'Catalog does not identify the requested release');
  }
  return {xml,source};
}
