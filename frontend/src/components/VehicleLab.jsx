import {Px4Console} from './Px4Console.jsx';
import React,{useState,useEffect} from 'react';
import {auth,Fields,Section,vehicle,station,useTask,download,fmt} from './Tools.jsx';
import {current} from '../api/useFlightData.js';
import {gcsApi} from '../api/gcsClient.js';

export function FirmwareLibrary({boardId}){
 const [catalog,load]=useState(null),[file,select]=useState('');
 const [legacy,edit]=useState({file:'',sha256:''});
 const [model,set]=useState({family:'Copter',board:''});
 const [version,setVersion]=useState(''),[release,setRelease]=useState('');
 const {run,busy,feedback}=useTask();
 return <Section title="Firmware downloads">
 <p>Use the board ID from your hardware documentation. Downloading checks the image ID. Verify the digest independently before selecting the file for USB inspection.</p>
 <label>ArduPilot stable version (blank for latest)<input placeholder="4.6.2" value={version} onChange={e=>setVersion(e.target.value.trim())}/></label>
 <Fields values={model} change={set} options={{family:['Copter','Plane','Rover','Sub','Helicopter','AntennaTracker']}} titles={{board:'ArduPilot board directory (for example CubeOrangePlus)'}}/>
 <button disabled={busy||!(boardId>0)||!model.board} onClick={()=>run(async()=>{
 const image=await station('firmware/stable',{...model,boardId,version:version||undefined});
 if(image.boardId!==boardId)throw Error('Wrong board ID');
 download(model.board+'-'+model.family+'-'+(version||'stable')+'.apj',image.base64,true);
 return {source:image.url,boardId,sha256:image.sha256}
 })}>Download stable ArduPilot image for ID {boardId||'—'}</button>
 <h3>PX4 stable firmware</h3>
 <label>Stable release tag (blank for latest)<input disabled={busy} value={release} placeholder="v1.17.0" onChange={e=>{load(null);select('');edit({file:'',sha256:''});setRelease(e.target.value.trim())}}/></label>
 <button disabled={busy} onClick={()=>run(async()=>{
 const next=await station('firmware/px4',release?{release}:{});load(next);select('');
 return next.release+' · '+next.images.length+' default board builds';
 })}>{release?'Load selected release':'Find latest stable PX4'}</button>
 {catalog&&<>
 <label>Release {catalog.release} · Board target
 <select aria-label="PX4 board target" value={file} onChange={e=>select(e.target.value)}>
 <option value="">Select exact hardware</option>
 {catalog.images.map(i=><option key={i.file} value={i.file}>{i.file.replace('_default.px4','')}</option>)}
 </select></label>
 <p>Enter the expected hardware board ID in the recovery form below. The download verifies the release checksum and board ID. Flashing is a separate step.</p>
 <button disabled={!file||busy||!(boardId>0)} onClick={()=>run(async()=>{
 const image=await station('firmware/px4',{file,release:catalog.release,boardId});
 if(image.boardId!==boardId||image.sha256!==catalog.images.find(i=>i.file===file)?.sha256)throw Error('Release changed. Reload the catalog.');
 download(catalog.release+"-"+file,image.base64,true);
 return {source:image.url,boardId,sha256:image.sha256};
 })}>Verify and download PX4</button>
 </>}
 <details><summary>Older PX4 release with independent checksum</summary>
 <p>Enter the stable release tag above, exact asset filename and SHA-256 from a trusted independent source. Set the board ID below.</p>
 <Fields values={legacy} change={edit} titles={{file:'Filename ending in _default.px4',sha256:'Expected SHA-256'}}/>
 <button disabled={busy||!/^v\d+\.\d+\.\d+$/.test(release)||!/^\w[\w-]*_default\.px4$/i.test(legacy.file)||!/^[a-f0-9]{64}$/i.test(legacy.sha256)||!(boardId>0)}
 onClick={()=>run(async()=>{
 const sha256=legacy.sha256.toLowerCase()
 const image=await station('firmware/px4',{file:legacy.file,release,boardId,sha256})
 if(image.boardId!==boardId||image.sha256!==sha256)throw Error('Board or checksum mismatch.')
 download(release+'-'+legacy.file,image.base64,true)
 return {source:image.url,boardId,sha256}
 })}>Verify pinned image and download</button></details>
 <a href="https://github.com/PX4/PX4-Autopilot/releases"  target="_blank" rel="noreferrer" style={{color:'inherit'}}>Browse official PX4 release assets ↗</a>{feedback}</Section>
}
export function Maintenance({controller,snap,ready,setup}){
 const {run,busy,feedback}=useTask();
 const [protocol,select]=useState(1);
 const id=controller.identity.vehicleKey,px4=controller.identity.firmwareFamily==='px4';
 const [samples,set]=useState([]);
 useEffect(()=>{
 const att=current(snap.flight.attitude);
 if(att)set(old=>[...old.slice(-119),att]);
 },[snap]);
 const command=(name,cmd,params)=>run(async()=>{
 if(prompt(name+' on '+id+'? Remove propellers, secure the vehicle and type '+id+' to confirm.'+(cmd===245?' Calibration and safety settings may be lost.':'Reported acceptance does not verify completion.'))!==id)return;
 const s=await vehicle(id,'setup');
 if(!s.vehicle.identity.trusted||s.vehicle.armed!==false||s.vehicle.connectionStatus!=='connected'||s.vehicle.heartbeatAgeMs>3000||s.sessions.some(x=>x.endedAtMs===null))throw Error('Need an idle, disarmed, trusted controller');
 if(cmd===245){
 if(!s.indexed)throw Error('Sync parameters before reset');
 await vehicle(id,'parameters/backup',{label:'Before factory reset'});
 }
 return gcsApi.sendCommand(id,cmd,params);
 });
 return <div className="tools">
 <Section title="Attitude tuning monitor">
 <svg viewBox="0 0 600 150" style={{maxHeight:200,background:'#101d2c'}}><path stroke="#435063" d="M0 75H600"/>
 {['rollDeg','pitchDeg'].map((field,j)=><polyline key={field} points={samples.map((a,i)=>[i*5,75-a[field]*0.4].join(',')).join(' ')} stroke={j?'#ffb45b':'#55c5ff'} strokeWidth={2} fill="none"/>)}</svg>
 <p>Blue roll {fmt(samples.at(-1)?.rollDeg)}° · Orange pitch {fmt(samples.at(-1)?.pitchDeg)}° · last 120 readings</p></Section>
 <Section title="Receiver binding and maintenance">
 <p>Confirm receiver and firmware support before pairing. Follow the receiver’s instructions to enter bind mode and verify channel movement in Radio afterward.</p>
 <select value={protocol} onChange={e=>select(+e.target.value)}>{['DSM2','DSMX','DSMX8'].map((n,i)=><option key={i} value={i}>{n}</option>)}</select>
 <fieldset disabled={busy||!ready}>
 <button onClick={()=>command('Pair receiver',500,[0,protocol])}>Pair Spektrum receiver</button>
 <button onClick={()=>command('Reboot autopilot',246,[1])}>Reboot autopilot</button>
 <button disabled={!setup?.indexed} onClick={()=>command('Factory reset parameters',245,[2])}>Back up and request factory defaults</button>
 </fieldset>
 <p>After reset or reboot, reconnect and sync. Recheck sensor calibration, modes, failsafes and outputs.</p>
 {px4&&<Px4Console key={id} id={id} ready={ready&&!busy}/>}
 <button onClick={()=>download('support-summary.json',JSON.stringify({family:controller.identity.firmwareFamily,version:controller.identity.firmwareVersion?.formatted,type:controller.identity.mavType,loss:controller.packetLossPct,parameters:setup?.total,checks:setup?.diagnostics?.map(d=>d.code)},null,2))}>Export support summary without location</button>
 {feedback}</Section></div>
}
export function Geometry({data,review}){
 const parameters=data.parameters;
 const value=n=>parameters[n]?.value;
 const [count,resize]=useState(Math.min(12,Math.max(1,value('CA_ROTOR_COUNT')||4)));
 const [selected,pick]=useState(0);
 const [rotors,set]=useState(()=>Array.from({length:12},(_,i)=>{
 const r={};for(const name of ['PX','PY','PZ','AX','AY','AZ','KM','CT'])r[name]=value('CA_ROTOR'+i+'_'+name)??NaN;
 r.reversible=!!(value('CA_R_REV')&(1<<i));
 return r;
 }));
 const outputs=Object.keys(parameters).filter(n=>/^PWM_(MAIN|AUX)_FUNC\d+$/.test(n));
 const [mapping,assign]=useState(()=>Object.fromEntries(outputs.map(n=>[n,value(n)])));
 const scale=110/Math.max(.1,...rotors.slice(0,count).flatMap(r=>[r.PX,r.PY]).filter(Number.isFinite).map(Math.abs));
 return <details className="tools" style={{flexShrink:0}}><summary>PX4 rotor geometry and motor assignment</summary>
 <Section title="Top view · forward up · right positive Y">
 <label>Rotors<select value={count} onChange={e=>{resize(+e.target.value);pick(0)}}>{rotors.map((_,i)=><option key={i}>{i+1}</option>)}</select></label>
 <svg viewBox="0 0 320 280" style={{height:240,background:'#111d2d'}}>
 {rotors.slice(0,count).map((r,i)=>{
 if(!Number.isFinite(r.PX+r.PY))return null;
 const x=160+r.PY*scale,y=140-r.PX*scale;
 return <g key={i} onClick={()=>pick(i)} style={{cursor:'pointer'}}><path stroke="#a7b2cc" strokeWidth="4" d={'M160 140L'+x+' '+y}/><circle cx={x} cy={y} r={17} fill={selected===i?'#3886ff':'#54647c'}/><text x={x} y={y+4} textAnchor="middle" fill="white">{i+1}</text></g>
 })}</svg>
 <div className="tool-row">{rotors.slice(0,count).map((_,i)=><button aria-pressed={i===selected} key={i} onClick={()=>pick(i)}>Rotor {i+1}</button>)}</div>
 <Fields values={rotors[selected]} change={v=>set(rotors.map((r,i)=>i===selected?v:r))}/>
 <button onClick={()=>review(()=>{const list=rotors.slice(0,count);
 if(list.some(r=>Object.values(r).some(v=>typeof v==='number'&&!Number.isFinite(v))))throw Error('Complete all rotor fields');
 return {kind:'geometry',rotors:list.map(r=>({position:[r.PX,r.PY,r.PZ],axis:[r.AX,r.AY,r.AZ],ct:r.CT,km:r.KM,reversible:r.reversible}))}
 },true)}>Review geometry</button>
 {outputs.length>0&&<><h3>Output functions</h3><Fields values={mapping} change={assign}/>
 <button onClick={()=>review(()=>{
 const motors=Object.values(mapping).filter(n=>n>=101&&n<=112);
 if(motors.length!==new Set(motors).size||motors.some(n=>n>100+count))throw Error('Duplicate motor or unavailable rotor');
 return Object.fromEntries(Object.entries(mapping).filter(([n,v])=>v!==value(n)));
 })}>Review motor assignment</button></>}
 </Section></details>
}
