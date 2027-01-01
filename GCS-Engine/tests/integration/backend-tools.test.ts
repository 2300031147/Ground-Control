import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGcsEngine, LocalApiServer, exportPlan, importPlan } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';

const file = JSON.stringify({
  fileType:'Plan', version:1,
  mission:{ version:2, firmwareType:3, vehicleType:2, plannedHomePosition:[48,2,47], items:[
    {type:'SimpleItem', command:16, autoContinue:true, frame:3, params:[0,0,0,null,48.01,2.01,50]},
  ] },
  geoFence:{ version:2, polygons:[{version:1,inclusion:true,polygon:[[48,2],[48,2.2],[48.1,2]]}],
    circles:[{version:1,inclusion:false,circle:{center:[48.01,2.05],radius:25}}] },
  rallyPoints:{version:2,points:[{coordinate:[48.001,2.002,30]}]},
});

it('round trips mission yaw, fence groups and rally points without uploading', () => {
  const bundle = importPlan(file);
  expect(bundle.mission.items[0]?.param4).toBeNull();
  expect(bundle.fence.items.map(x=>x.command)).toEqual([5001,5001,5001,5004]);
  expect(bundle.rally.items[0]?.command).toBe(5100);
  expect(importPlan(exportPlan(bundle))).toEqual(bundle);
  expect(()=>importPlan(file.replace('SimpleItem','ComplexItem'))).toThrow();
  bundle.fence.items.shift();
  expect(()=>exportPlan(bundle)).toThrow(/polygon/);
});

describe('authenticated vehicle tools', () => {
  const auth = { actor:'sim-operator', authorized:true };
  const key = 'tools:1:1';
  let g: ReturnType<typeof createGcsEngine>;
  let sim: ReturnType<typeof createArduPilotSimulator>;
  let server: LocalApiServer;
  let base: string;
  const token = 'test-only-vehicle-tools-token';
  const call = async (route:string, data?:unknown) => {
    const res = await fetch(base+route,{ headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      method:data ? 'POST':'GET',body:data ? JSON.stringify(data):undefined });
    return {status:res.status, body: await res.json() as any};
  };
  beforeEach(async () => {
    sim = createArduPilotSimulator({sysId:1});
    sim.params.push({name:'BATT_VOLT_MULT',type:9,value:10});
    const port=await sim.startTcpServer(0);
    g=createGcsEngine({logLevel:'silent'});
    await g.engine.start();
    server=new LocalApiServer(g,{port:0,authToken:token});
    const addr=await server.start();
    base='http://'+addr.host+':'+addr.port+'/api/vehicles/'+encodeURIComponent(key)+'/';
    await g.connections.addLink({id:'tools',type:'tcp',mode:'client',host:'127.0.0.1',port});
    await g.connections.connect('tools');
    sim.emitHeartbeat();
    await new Promise(r=>setTimeout(r,60));
  });
  afterEach(async () => { await server.stop(); await g.engine.stop(); await sim.stop(); });

  it('uses offline plan conversion and saved profiles without opening links or transmitting input', async () => {
    const vehicleBase = base;
    base = base.split('vehicles/')[0]!;
    const imported = await call('plans/import',{format:'plan',text:file});
    const exported = await call('plans/export',{format:'plan',data:imported.body.data});
    expect(importPlan(exported.body.text)).toEqual(imported.body.data);
    const config = {kind:'landing',touchdown:[40,20],headingDeg:30,approachDistanceM:350,approachHeightM:40};
    expect((await call('profiles/approach',{kind:'pattern',config})).status).toBe(200);
    expect((await call('profiles/approach/use',{})).body.previewOnly).toBe(true);
    const axes=[{min:0,max:100,center:50,deadband:0.1,reverse:true}];
    await call('profiles/stick',{kind:'joystick',config:{axes}});
    expect((await call('profiles/stick/use',{samples:[100]})).body).toEqual({transmitted:false,normalized:[-1]});
    expect((await call('profiles')).body.profiles.length).toBe(2);
    expect(g.connections.listLinks()).toHaveLength(1);
    base = vehicleBase;
    expect((await call('missions/upload',{plan:imported.body.data.mission,auth})).status).toBe(400);
    g.vehicles.trustVehicle(key,true);
    for (const plan of [imported.body.data.mission,imported.body.data.fence,imported.body.data.rally]) {
      expect((await call('missions/upload',{plan,auth})).body).toMatchObject({uploaded:true,verified:true});
      const downloaded = await call('missions/download',{type:plan.type});
      expect(downloaded.body.plan.items).toHaveLength(plan.items.length);
      expect(downloaded.body.plan.items[0].param4).toBe(plan.items[0].param4);
    }
  });

  it('requires authentication and isolates packet inspection', async () => {
    expect((await fetch(base+'inspector')).status).toBe(401);
    expect((await call('inspector')).body.messages.some((p:any)=>p.name==='HEARTBEAT')).toBe(true);
    expect(g.inspector.snapshot('other:1:1')).toEqual([]);
    expect((await call('analytics')).body.vehicleKey).toBe(key);
    expect((await call('flight/goto',{auth,latDeg:48,lonDeg:2,altM:40})).status).toBe(403);
    expect((await call('flight/mission/start',{auth})).status).toBe(403);
  });

  it('shares concurrent parameter downloads and releases the completed transfer', async () => {
    const sync = g.parameters.syncParameters.bind(g.parameters);
    let calls = 0;
    g.parameters.syncParameters = async (...args) => {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 100));
      return sync(...args);
    };
    const [a,b] = await Promise.all([call('parameters/sync',{}),call('parameters/sync',{})]);
    expect(a.body.complete).toBe(true);
    expect(a.body).toEqual(b.body);
    expect(calls).toBe(1);
    await call('parameters/sync',{});
    expect(calls).toBe(2);
  });

  it('previews power scaling and rejects duplicate axes without changes', async () => {
    await call('parameters/sync',{});
    const power=await call('setup/preview',{kind:'power',battery:1,measurement:'voltage',indicated:10,reference:11});
    expect(power.body.changes[0]).toMatchObject({name:'BATT_VOLT_MULT',previous:10,value:11});
    expect(sim.params.at(-1)?.value).toBe(10);
    expect((await call('setup/preview',{kind:'radio',roll:1,pitch:2,yaw:1,throttle:3})).status).toBe(400);
  });

  it('downloads indexed logs, verifies file writes and rejects unsafe paths', async () => {
    expect((await call('logs/download?id=1')).body.base64).toBe(Buffer.from(sim.logs[0]!.data).toString('base64'));
    expect((await call('logs/download?id=42')).status).toBe(400);
    expect((await call('files/download?path=/../bad')).status).toBe(400);
    const upload={path:'/etc/test.txt',base64:Buffer.from('roundtrip').toString('base64'),auth};
    expect((await call('files/upload',upload)).status).toBe(403);
    expect((await call('trust',{trusted:'false'})).status).toBe(400);
    g.vehicles.trustVehicle(key,true);
    expect((await call('files/upload',upload)).body.verified).toBe(true);
    expect((await call('files/download?path=/etc/test.txt')).body.base64).toBe(upload.base64);
    expect((await call('files/remove',{path:upload.path,auth})).status).toBe(200);
  });

  it('erases onboard logs only for a trusted controller with typed confirmation', async () => {
    expect((await call('logs/erase',{auth,confirm:'ERASE'})).status).toBe(403);
    g.vehicles.trustVehicle(key,true);
    expect((await call('logs/erase',{auth,confirm:'yes'})).status).toBe(400);
    expect((await call('logs/erase',{confirm:'ERASE'})).status).toBe(400);
    expect(sim.logs.length).toBeGreaterThan(0);
    const result = await call('logs/erase',{auth,confirm:'ERASE'});
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({requested:true,erased:true,remaining:0});
    expect(sim.logs).toHaveLength(0);
    expect((await call('logs')).body.logs).toEqual([]);
  });

  it('sends gripper actions for a trusted controller with validated parameters', async () => {
    expect((await call('payload/gripper',{auth,instance:1,action:'grab'})).status).toBe(403);
    g.vehicles.trustVehicle(key,true);
    expect((await call('payload/gripper',{auth,instance:7,action:'grab'})).status).toBe(400);
    expect((await call('payload/gripper',{auth,instance:1,action:'open'})).status).toBe(400);
    expect((await call('payload/gripper',{auth,instance:1,action:'grab'})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:211,params:[1,1,0,0,0,0,0]});
    const held = await call('payload/gripper',{auth,instance:0,action:'hold'});
    expect(held.body).toMatchObject({accepted:true});
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:211,params:[0,2,0,0,0,0,0]});
  });

  it('drives relay and servo bench outputs for a trusted controller', async () => {
    expect((await call('actuators/relay',{auth,instance:0,state:'on'})).status).toBe(403);
    g.vehicles.trustVehicle(key,true);
    expect((await call('actuators/relay',{auth,instance:6,state:'on'})).status).toBe(400);
    expect((await call('actuators/relay',{auth,instance:0,state:'pulse'})).status).toBe(400);
    expect((await call('actuators/relay',{auth,instance:2,state:'toggle'})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:181,params:[2,2,0,0,0,0,0]});
    expect((await call('actuators/servo',{auth,instance:0,pwm:1500})).status).toBe(400);
    expect((await call('actuators/servo',{auth,instance:1,pwm:2500})).status).toBe(400);
    expect((await call('actuators/servo',{auth,instance:5,pwm:1500})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:183,params:[5,1500,0,0,0,0,0]});
  });

  it('drives the ArduPilot payload winch with actions, length and rate', async () => {
    expect((await call('actuators/winch',{auth,action:'relax',lengthM:0,rateMs:0})).status).toBe(403);
    g.vehicles.trustVehicle(key,true);
    expect((await call('actuators/winch',{auth,action:'lock',lengthM:0,rateMs:0})).status).toBe(400);
    expect((await call('actuators/winch',{auth,action:'length',lengthM:150,rateMs:0})).status).toBe(400);
    expect((await call('actuators/winch',{auth,action:'rate',lengthM:0,rateMs:20})).status).toBe(400);
    expect((await call('actuators/winch',{auth,action:'relax',lengthM:0,rateMs:0})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:42600,params:[0,0,0,0,0,0,0]});
    expect((await call('actuators/winch',{auth,action:'length',lengthM:-5,rateMs:0})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:42600,params:[0,1,-5,0,0,0,0]});
    expect((await call('actuators/winch',{auth,action:'rate',lengthM:0,rateMs:0.5})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:42600,params:[0,2,0,0.5,0,0,0]});
  });

  it('sends ArduPilot parachute enable and disable, and requires RELEASE to release', async () => {
    expect((await call('safety/parachute',{auth,action:'enable'})).status).toBe(403);
    g.vehicles.trustVehicle(key,true);
    expect((await call('safety/parachute',{auth,action:'fire'})).status).toBe(400);
    expect((await call('safety/parachute',{auth,action:'release'})).status).toBe(400);
    expect((await call('safety/parachute',{auth,action:'release',confirm:'release'})).status).toBe(400);
    expect((await call('safety/parachute',{auth,action:'enable'})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:208,params:[1,0,0,0,0,0,0]});
    expect((await call('safety/parachute',{auth,action:'disable'})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:208,params:[0,0,0,0,0,0,0]});
    expect((await call('safety/parachute',{auth,action:'release',confirm:'RELEASE'})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:208,params:[2,0,0,0,0,0,0]});
  });

  it('starts and stops an ArduPilot engine and configures the mount', async () => {
    expect((await call('actuators/engine',{auth,start:true})).status).toBe(403);
    g.vehicles.trustVehicle(key,true);
    expect((await call('actuators/engine',{auth,start:true,coldStart:true,allowWhileDisarmed:true})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:223,params:[1,1,0,1,0,0,0]});
    expect((await call('actuators/engine',{auth,start:false})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:223,params:[0,0,0,0,0,0,0]});
    expect((await call('actuators/mount',{auth,mode:9})).status).toBe(400);
    expect((await call('actuators/mount',{auth,mode:2,stabilizePitch:true,stabilizeYaw:true})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:204,params:[2,0,1,1,0,0,0]});
    expect((await call('actuators/mount',{auth,mode:3,stabilizeRoll:true})).status).toBe(200);
    expect(sim.receivedCommands.at(-1)).toMatchObject({command:204,params:[3,1,0,0,0,0,0]});
  });

  it('handles onboard video controls with authorization', async () => {
    expect((await call('camera/video/start',{})).status).toBe(400);
    expect((await call('camera/lens',{setting:'zoom',percent:101,auth})).status).toBe(400);
    expect((await call('camera/lens',{setting:'focus',percent:50})).status).toBe(400);
    for(const setting of ['zoom','focus','autofocus'])
      expect((await call('camera/lens',{setting,percent:50,auth})).body.accepted).toBe(true);
    for(const route of ['camera/video/start','camera/video/stop','camera/stop']) {
      expect((await call(route,{auth})).body.accepted).toBe(true);
    }
  });

  it('matches acknowledgements to the right plan type and rejects failed clears', async () => {
    g.vehicles.trustVehicle(key, true);
    const send = sim.sendMessage.bind(sim);
    sim.sendMessage = (name,fields,comp) => {
      if(name==='MISSION_ACK') {
        send(name,{...fields,mission_type:2,type:0},comp);
        send(name,{...fields,type:1},comp);
      } else send(name,fields,comp);
    };
    await expect(g.missions.clearMission(key,'fence',auth)).rejects.toThrow(/rejected/);
  });
});

it('round trips a PX4 mission-frame landing marker but rejects mission-frame waypoints',()=>{
  const bundle=importPlan(file);
  const item=bundle.mission.items[0]!;
  item.frame=2;
  expect(()=>exportPlan(bundle)).toThrow(/coordinate frame/);
  item.command=189;
  expect(importPlan(exportPlan(bundle))).toEqual(bundle);
});

it('reads standard rally v2 arrays, v3 framed points and older station files without losing the altitude datum', () => {
  const read = (version: number, points: unknown[]) =>
    importPlan(JSON.stringify({...JSON.parse(file), rallyPoints: {version, points}}));
  const coordinate = [48.001, 2.002, 30];
  expect(read(2, [coordinate])).toEqual(importPlan(file));
  expect(read(3, []).rally.items).toEqual([]);
  for (const frame of [0, 3, 5, 6, 10, 11]) {
    const bundle = read(3, [{ coordinate, frame }]);
    expect(JSON.parse(exportPlan(bundle)).rallyPoints).toEqual({version: 3, points: [{coordinate, frame}]});
    expect(importPlan(exportPlan(bundle))).toEqual(bundle);
  }
  expect(() => read(3, [{coordinate}])).toThrow();
  expect(() => read(3, [{coordinate, frame: 2}])).toThrow();
});
