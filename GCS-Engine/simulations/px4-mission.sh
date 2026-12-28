#!/bin/bash
# Test only an isolated PX4 SIH process. No host devices or network.
set -eu
engine=$(realpath "$(dirname "$0")/..")
px=$(realpath "${1:?Pass the PX4 SIH installation directory}")
test -x "$px/bin/px4"
# An optional second argument exercises a real same-ID ArduPilot to PX4 switch.
bindings=()
if [ "$#" -ge 2 ]; then
  test -x "$2"
  bindings=(--ro-bind "$(realpath "$2")" /arducopter)
fi
exec bwrap --unshare-all --die-with-parent --ro-bind /usr /usr \
  --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib /lib64 \
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /dev/shm \
  --ro-bind "$engine" /engine "${bindings[@]}" --ro-bind "$px" /opt/px4 \
  --chdir /tmp --clearenv --setenv PATH /usr/bin --setenv HOME /tmp /bin/bash -eu <<'SANDBOX'
if [ -x /arducopter ]; then
  mkdir /tmp/ap
  (cd /tmp/ap && exec /arducopter -w -M quad --sysid 1 --serial1=none --serial2=none) >/tmp/aplog 2>&1 &
fi
PX4_SIM_MODEL=sihsim_quadx /opt/px4/bin/px4 -d >/tmp/pxlog 2>&1 &
sleep 4
node --input-type=module <<'JS'
import { createGcsEngine } from '/engine/dist/index.js';
import { planItem } from '/engine/dist/services/missions/plan-file.js';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const g = createGcsEngine({dbPath:':memory:',logLevel:'silent',security:{allowFlightControlCommands:true}});
try {
  await g.engine.start();
  let previous;
  if(existsSync('/arducopter')){
    await g.connections.addLink({id:'sih',type:'tcp',mode:'client',host:'127.0.0.1',port:5760});
    await g.connections.connect('sih');
    await wait(4000);
    const old=g.vehicles.getActiveVehicle();
    assert.equal(old?.identity.firmwareFamily,'ardupilot');
    assert.equal(old.armed,false);
    const oldKey=old.identity.vehicleKey;
    assert.equal(oldKey,'sih:1:1');
    previous=old.firstSeenAtMs;
    g.vehicles.trustVehicle(oldKey,true);
    assert((await g.parameters.syncParameters(oldKey,{timeoutMs:25000})).complete);
    const oldPlan={type:'mission',items:[planItem(0,22,-35.36216,149.16413,30)]};
    await g.missions.uploadMission(oldKey,oldPlan,{actor:'isolated-switch',authorized:true});
    assert.equal(g.missions.getCachedMission(oldKey)?.items.length,1);
    await g.connections.removeLink('sih');
    assert.equal(g.missions.getCachedMission(oldKey),null);
  }
  await g.connections.addLink({id:'sih',type:'udp',mode:'server',localHost:'127.0.0.1',localPort:14540});
  await g.connections.connect('sih');
  await wait(2600);
  const v=g.vehicles.getActiveVehicle();
  assert.equal(v.identity.firmwareFamily,'px4');
  assert.equal(v.armed,false);
  const key=v.identity.vehicleKey;
  if(previous !== undefined){
    assert.equal(key,'sih:1:1');
    assert(v.firstSeenAtMs>previous);
    assert.equal(v.identity.trusted,false);
    assert.equal(g.missions.getCachedMission(key),null);
    assert(!g.parameters.listParameters(key).some(p=>p.name==='FRAME_CLASS'));
    console.log('PASS ArduPilot to PX4 switch on same link name and vehicle key',key);
  }
  g.vehicles.trustVehicle(key,true);
  await g.vehicles.requestAutopilotVersion(key);
  const params=await g.parameters.syncParameters(key,{timeoutMs:25000});
  assert(params.complete);
  console.log('PX4',g.vehicles.getVehicle(key).identity.firmwareVersion?.formatted,params.receivedCount);
  const auth={actor:'isolated-sih',authorized:true};
  const wpl=['QGC WPL 110','0 1 0 16 0 0 0 0 47.397742 8.545594 488 1',
    '1 0 3 22 0 0 0 NaN 47.397742 8.545594 30 1','2 0 3 16 0 0 0 NaN 47.398 8.546 40 1'].join('\n');
  const plan=g.missions.importWpl(wpl,'mission','home');
  for(const items of [plan.items,[...plan.items,planItem(2,16,47.399,8.547,50)]]){
    await g.missions.uploadMission(key,{type:'mission',items},auth);
    const read=await g.missions.downloadMission(key);
    assert.deepEqual(read.items.map(p=>[p.command,p.altM]),items.map(p=>[p.command,p.altM]));
    console.log('Verified actions',read.items.map(p=>p.command));
  }
  await g.flightControl.setCurrentMissionItem(key,1,auth);
  console.log('PX4 confirmed MISSION_CURRENT sequence 1');
  await g.missions.clearMission(key,'mission',auth);
  assert.equal((await g.missions.downloadMission(key)).items.length,0);
  console.log('PX4 mission clear confirmed');
} finally { await g.engine.stop() }
JS
SANDBOX
