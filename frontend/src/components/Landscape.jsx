import React,{useState} from 'react';
import {station,useTask} from './Tools.jsx';
import {tileKey,elevation,loadTiles} from '../planning/terrain.js';
export async function routeTiles(items,home,tiles){
 const coords=[...items.map(p=>[p.latDeg,p.lonDeg]),home];
 if(coords.some(([a,b])=>!Number.isFinite(a+b)||Math.abs(a)>85||Math.abs(b)>180))throw Error('Invalid route bounds');
 const bounds=[0,1].map(i=>coords.map(p=>Math.floor(p[i])));
 const keys=[];
 for(let y=Math.min(...bounds[0]);y<=Math.max(...bounds[0]);y++)for(let x=Math.min(...bounds[1]);x<=Math.max(...bounds[1]);x++){
 keys.push(tileKey(y,x));
 if(keys.length>8)throw Error('Split the area into at most eight tiles');
 }
 let next=tiles;
 const cache=await caches.open('gcs-skadi-v1');
 for(const key of keys){
 if(next.has(key))continue;
 const path='/local-elevation/'+key;
 let response=await cache.match(path);
 const fresh=!response;
 if(!response){
 const r=await station('elevation',{key});
 response=new Response(Uint8Array.fromBase64(r.base64));
 }
 const bytes=await new Response(response.clone().body.pipeThrough(new DecompressionStream('gzip'))).blob();
 next=await loadTiles([new File([bytes],key+'.hgt')],next);
 if(fresh)await cache.put(path,response);
 }
 return next;
}
export function OnlineTiles({items,homeCoords,tiles,change}){
 const {busy,feedback,run}=useTask();
 return <><button disabled={busy} onClick={()=>run(async()=>{
 if(!confirm('Load cached elevation and request missing one-degree tiles from AWS? This reveals the approximate area to the provider.'))return;
 const next=await routeTiles(items,homeCoords,tiles);
 change(prev=>({...prev,tiles:next,enabled:true}));
 return next.size+' elevation tiles in memory';
 })}>Load elevation for route</button>
 <small>Terrain Tiles · <a style={{color:'inherit'}} href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">Mapzen and contributors</a> · cached in this browser</small>
 <button disabled={busy} onClick={()=>run(async()=>{await caches.delete('gcs-skadi-v1');return 'Cleared browser terrain cache'})}>Clear elevation cache</button>{feedback}</>
}
export function Landscape({tiles,items,homeM,vehicle}){
 const [yaw,rotate]=useState(32),[pitch,tilt]=useState(48),[gain,scale]=useState(2);
 const points=items.filter(p=>p.command===16);
 const center=vehicle??points[0];
 if(!center||!tiles.size)return <p>Load elevation for the route and choose a waypoint or a live position.</p>;
 const east=111195*Math.cos(center.latDeg*Math.PI/180);
 let radius=200;
 if(!vehicle)for(const p of points)radius=Math.max(radius,Math.hypot((p.lonDeg-center.lonDeg)*east,(p.latDeg-center.latDeg)*111195)*1.1);
 const angle=yaw*Math.PI/180,t=pitch*Math.PI/180;
 let ground;
 try{ground=elevation(tiles,center.latDeg,center.lonDeg)}catch(e){return <p>{e.message}</p>}
 function project(x,y,h){
 const u=x*Math.cos(angle)-y*Math.sin(angle),v=x*Math.sin(angle)+y*Math.cos(angle);
 return [250+u*153/radius,170-(v*Math.sin(t)+(h-ground)*gain*Math.cos(t))*153/radius];
 }
 const lines=[];
 for(let j=-18;j<=18;j++){
 const row=[],col=[];
 for(let i=-18;i<=18;i++){
 const x=i*radius/18,y=j*radius/18;
 for(const [u,v,line] of [[x,y,row],[y,x,col]]){
 try{line.push(project(u,v,elevation(tiles,center.latDeg+v/111195,center.lonDeg+u/east)))}catch{line.push(null)}
 }
 }
 lines.push(row,col);
 }
 const path=xs=>xs.map((p,i)=>p?(xs[i-1]?'L':'M')+p.join(','):'').join('');
 const route=points.map(p=>{
 const z=[0,5].includes(p.frame)?p.altM:[3,6].includes(p.frame)?homeM+p.altM:NaN;
 return Number.isFinite(z)?project((p.lonDeg-center.lonDeg)*east,(p.latDeg-center.latDeg)*111195,z):null;
 });
 return <div className="tools"><svg viewBox="0 0 500 340" style={{width:'100%',maxHeight:'57vh',background:'#0c1822'}} aria-label="3D terrain wireframe">
 {lines.map((l,i)=><path key={i} d={path(l)} stroke="#397770" fill="none"/>)}
 <path d={path(route)} stroke="#ffb45b" strokeWidth={3} fill="none"/>
 {Number.isFinite(vehicle?.altMslM)&&<circle cx={250} cy={project(0,0,vehicle.altMslM)[1]} r={6} fill="#50cbff"/>}
 </svg><small>Ground {ground.toFixed(1)} m AMSL · orange draft · blue live position · gaps indicate missing data</small>
 {[[yaw,rotate,360,'Rotation'],[pitch,tilt,90,'Tilt'],[gain,scale,10,'Vertical scale']].map(([v,set,max,label])=><label key={label}>{label} {v}<input type="range" min={1} max={max} value={v} onChange={e=>set(+e.target.value)}/></label>)}</div>
}
