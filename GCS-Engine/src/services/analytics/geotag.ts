import { z } from 'zod';
import { GcsError } from '../../models/index.js';

const time = z.number().int().nonnegative();
const inputSchema = z.strictObject({
  photos: z.array(z.strictObject({ name:z.string().min(1).max(255), utcMs:time })).min(1).max(10000),
  fixes: z.array(z.strictObject({ utcMs:time, latitude:z.number().min(-90).max(90),
    longitude:z.number().min(-180).max(180), altitudeMslM:z.number().min(-1000).max(50000) })).min(1).max(100000),
  offsetMs:z.number().int().default(0), maxDeltaMs:z.number().int().min(0).max(60000).default(1000),
});

function coordinate(v:number, positive:string, negative:string) {
  const minuteUnits = Math.round(Math.abs(v)*60e7);
  return Math.floor(minuteUnits/60e7) + ',' + ((minuteUnits%60e7)/1e7).toFixed(7) + (v < 0 ? negative : positive);
}

// Return sidecars only. Never modify camera originals or silently use an out-of-window location.
export function photoSidecars(input: unknown) {
  const {photos,fixes,offsetMs,maxDeltaMs} = inputSchema.parse(input);
  fixes.sort((a,b)=>a.utcMs-b.utcMs);
  if (new Set(photos.map(p=>p.name)).size !== photos.length || new Set(fixes.map(p=>p.utcMs)).size !== fixes.length) {
    throw new GcsError('VALIDATION_ERROR','Duplicate photo name or ambiguous fix time');
  }
  return photos.map(({name,utcMs})=>{
    const target=utcMs+offsetMs;
    let lo=0, hi=fixes.length;
    while (lo<hi) {
      const mid=Math.floor((lo+hi)/2);
      if (fixes[mid]!.utcMs<target) lo=mid+1;
      else hi=mid;
    }
    const fix=fixes.slice(Math.max(0,lo-1),lo+1).sort((a,b)=>Math.abs(a.utcMs-target)-Math.abs(b.utcMs-target))[0]!;
    const deltaMs=fix.utcMs-target;
    if (Math.abs(deltaMs)>maxDeltaMs) return {name,matched:false,deltaMs};
    const lat=coordinate(fix.latitude,'N','S'), lon=coordinate(fix.longitude,'E','W');
    const altitude=Math.round(Math.abs(fix.altitudeMslM)*1000);
    const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="${lat}" exif:GPSLongitude="${lon}" exif:GPSAltitude="${altitude}/1000" exif:GPSAltitudeRef="${fix.altitudeMslM<0?1:0}"/></rdf:RDF></x:xmpmeta>`;
    return {name,matched:true,deltaMs,fix,xmp};
  });
}
