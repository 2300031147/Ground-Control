import { z } from 'zod';
import { GcsError } from '../models/index.js';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

// Fixed upstreams only. No credentials, redirects or user-specified URLs.
async function download(url:string,limit:number) {
 const result=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(45000)});
 if(!result.ok||!result.body)throw new GcsError('UNSUPPORTED','Download unavailable ('+result.status+')');
 let size=0;
 const parts:Uint8Array[]=[];
 for await(const chunk of result.body){
 size+=chunk.length;
 if(size>limit)throw new GcsError('VALIDATION_ERROR','Download exceeds size limit');
 parts.push(chunk);
 }
 return Buffer.concat(parts);
}
export async function terrainTile(body:unknown){
 const {key}=z.strictObject({key:z.string().regex(/^[NS][0-8]\d[EW](?:0\d\d|1[0-7]\d|180)$/)}).parse(body);
 const url='https://s3.amazonaws.com/elevation-tiles-prod/skadi/'+key.slice(0,3)+'/'+key+'.hgt.gz';
 const bytes=await download(url,27000000);
 const size=gunzipSync(bytes,{maxOutputLength:3601*3601*2}).length;
 if(size!==3601*3601*2&&size!==1201*1201*2)throw new GcsError('VALIDATION_ERROR','Bad HGT dimensions');
 return {url,base64:bytes.toString('base64')};
}
const images={Copter:'arducopter',Plane:'arduplane',Rover:'ardurover',Sub:'ardusub'};
export async function stableImage(body:unknown){
 const {family,board,boardId}=z.strictObject({family:z.enum(['Copter','Plane','Rover','Sub']),board:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),boardId:z.int().positive()}).parse(body);
 const url='https://firmware.ardupilot.org/'+family+'/stable/'+board+'/'+images[family]+'.apj';
 const bytes=await download(url,8*1024*1024);
 const image=z.object({board_id:z.int(),image:z.string().min(1)}).parse(JSON.parse(bytes.toString()));
 if(image.board_id!==boardId)throw new GcsError('VALIDATION_ERROR','Image board ID '+image.board_id+' differs from requested board');
 return {url,boardId,sha256:createHash('sha256').update(bytes).digest('hex'),base64:bytes.toString('base64')};
}
