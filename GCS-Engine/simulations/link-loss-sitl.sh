#!/bin/bash
# Two disposable flights per stack. Requires Linux, bubblewrap and Node 24.
# The observer and simulated pilot are inside the namespace. No real devices or host network.
set -eu
engine=$(realpath "$(dirname "$0")/..")
px=$(realpath "${1:?PX4 installation directory}")
ap=$(realpath "${2:?ArduCopter SITL binary}")
defaults=$(realpath "${3:?Copter SITL default parameters}")
test -x "$px/bin/px4" && test -x "$ap" && test -f "$defaults" || exit 1
logs=$(mktemp -d "${TMPDIR:-/tmp}/aerovhyn-link-test.XXXXXXXX")
echo "Writing simulation logs to $logs"
pids=()
for stack in px4 ardupilot; do
for loss in link backend; do
(
bwrap --unshare-all --die-with-parent --ro-bind /usr /usr --symlink usr/bin /bin \
  --symlink usr/lib /lib --symlink usr/lib /lib64 --proc /proc --dev /dev --tmpfs /tmp --tmpfs /dev/shm \
  --ro-bind "$engine" /engine --ro-bind "$px" /opt/px4 --ro-bind "$ap" /arducopter --ro-bind "$defaults" /copter.parm \
  --chdir /tmp --clearenv --setenv PATH /usr/bin --setenv HOME /tmp --setenv STACK "$stack" --setenv LOSS "$loss" /bin/bash -eu <<'SANDBOX'
if [ "$STACK" = px4 ]; then
  PX4_SIM_MODEL=sihsim_quadx /opt/px4/bin/px4 -d >/tmp/sim.log 2>&1 &
else
  /arducopter -w -M quad --defaults /copter.parm --serial0 udpclient:127.0.0.1:14540 --serial1 none --serial2 none >/tmp/sim.log 2>&1 &
fi
sleep 4
timeout 140 node --input-type=module <<'JS'
import {createGcsEngine,LocalApiServer} from '/engine/dist/index.js';
import {MavlinkStreamParser} from '/engine/dist/protocol/parser/index.js';
import {MavlinkEncoder} from '/engine/dist/protocol/encoder/index.js';
import {DialectRegistry} from '/engine/dist/protocol/dialects/index.js';
import {setTimeout as wait} from 'node:timers/promises';
import {createSocket} from 'node:dgram';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';

const {STACK,LOSS}=process.env, px=STACK==='px4', host='127.0.0.1';
const g=createGcsEngine({dbPath:':memory:',security:{allowFlightControlCommands:true},logLevel:'silent'});
const token=randomUUID(), api=new LocalApiServer(g,{authToken:token,port:0});
const socket=createSocket('udp4'), dialect=new DialectRegistry(), tx=new MavlinkEncoder(dialect);
const rx=new MavlinkStreamParser(dialect), upstream=new MavlinkStreamParser(dialect);
let stopped=false,simPort,cut=false,beats=0,mode,armed=false,alt=0,stick,throttle=1000;
const modes=[];
socket.on('message',(bytes,from)=>{
  if(from.address!==host)return;
  if(from.port===14600){
    if(cut||!simPort)return;
    for(const p of upstream.feed('up',bytes).packets)if(p.msgName==='HEARTBEAT')beats++;
    socket.send(bytes,simPort,host);
    return;
  }
  if(!simPort)simPort=from.port;
  if(from.port!==simPort)return;
  for(const p of rx.feed('sim',bytes).packets){
    if(p.compId!==1)continue;
    if(p.msgName==='HEARTBEAT'){
      mode=p.fields.custom_mode;
      armed=!!(p.fields.base_mode&128);
      if(modes.at(-1)!==mode)modes.push(mode);
    }
    if(p.msgName==='GLOBAL_POSITION_INT')alt=p.fields.relative_alt/1000;
    if(p.msgName==='STATUSTEXT')console.log(p.fields.text);
  }
  if(!cut)socket.send(bytes,14600,host);
});
socket.bind(14540,host);
try{
  await g.engine.start();
  g.storage.getConnection().prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
    .run('usb.discovery','false',Date.now());
  const {port}=await api.start();
  const ui=new WebSocket('ws://'+host+':'+port+'/ws?token='+token);
  await new Promise((ok,fail)=>{ui.onopen=ok;ui.onerror=fail});
  await g.connections.addLink({id:'sim',type:'udp',mode:'server',localHost:host,localPort:14600});
  await g.connections.connect('sim');
  await wait(3000);
  const v=g.vehicles.getActiveVehicle(), k=v?.identity.vehicleKey;
  assert.equal(v?.identity.firmwareFamily,STACK);
  assert.equal(v.armed,false);
  g.vehicles.trustVehicle(k,true);
  g.vehicles.setActiveVehicle(k);
  await g.vehicles.requestAutopilotVersion(k);
  assert((await g.parameters.syncParameters(k,{timeoutMs:25000})).complete);
  assert.equal(g.parameters.getParameter(k,px?'SYS_AUTOSTART':'SIM_SPEEDUP')?.value,px?10040:1);
  const auth={actor:'disposable-link-test',authorized:true};
  for(const [key,value] of Object.entries(px?{NAV_DLL_ACT:3,COM_DL_LOSS_T:4,COM_DLL_EXCEPT:0}:{FS_GCS_ENABLE:5,FS_GCS_TIMEOUT:4})){
    await g.parameters.setParameter(k,key,value,auth);
    assert.equal((await g.parameters.refreshParameter(k,key)).value,value);
  }
  for(const msg of [33,245,65])await g.telemetry.requestRate(k,msg,5,'essential');
  // Independent simulated pilot prevents an RC-loss event masking loss of the ground station.
  if(px)stick=setInterval(()=>{
    socket.send(tx.encode('MANUAL_CONTROL',{target:1,x:0,y:0,z:throttle-1000,r:0,buttons:0},
      {sysId:254,compId:191}),simPort,host);
    socket.send(tx.encode('RC_CHANNELS_OVERRIDE',{
    target_system:1,target_component:1,chan1_raw:1500,chan2_raw:1500,chan3_raw:throttle,chan4_raw:1500,
    chan5_raw:1500,chan6_raw:1500,chan7_raw:1500,chan8_raw:1500
  },{sysId:254,compId:191}),simPort,host);
  },50);
  await wait(px ? 15000 : 38000);
  const command=async p=>{const r=await p;console.log(r.message);assert(r.accepted);await wait(1500)};
  await command(g.flightControl.setFlightMode(k,px?'POSCTL':'GUIDED',auth));
  await command(g.flightControl.armDisarm(k,true,auth));
  await command(g.flightControl.takeoff(k,10,auth,px?'above-launch':'firmware'));
  throttle=1500;
  await wait(11500);
  if(px)await command(g.flightControl.setFlightMode(k,'POSCTL',auth));
  console.log(STACK,LOSS,'airborne',armed,alt,mode);
  assert(armed&&alt>7);
  const held=mode, before=beats;
  ui.close();
  await wait(6500);
  assert(armed&&mode===held&&beats>=before+4);
  console.log('PASS UI disconnected, engine heartbeats continued',beats-before);
  if(LOSS==='backend'){await api.stop();await g.engine.stop(); stopped=true}else cut=true;
  const last=beats;
  for(let i=0;i<42&&armed;i++)await wait(1000);
  console.log('observed modes',modes,'armed',armed,'height',alt);
  assert.equal(last,beats);
  assert(modes.includes(px?0x06040000:9),'Expected firmware LAND mode');
  assert(!armed&&alt<1.5);
  console.log('PASS',STACK,LOSS,'loss, land and disarm');
}finally{
  clearInterval(stick);
  socket.close();
  if(!stopped)await api.stop();
  if(!stopped)await g.engine.stop();
}
JS
SANDBOX
) >"$logs/$stack-$loss.log" 2>&1 &
pids+=("$!")
done
done
result=0
for pid in "${pids[@]}"; do wait "$pid" || result=1; done
for log in "$logs"/*.log; do
  echo "$log"
  tail -n 7 "$log"
done
exit "$result"
