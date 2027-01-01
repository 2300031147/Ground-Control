import {randomUUID} from 'node:crypto';
import {StringDecoder} from 'node:string_decoder';
import { LinuxStick, stickConfig } from './linux-stick.js';
import { z } from 'zod';
import { GcsError, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';
import type { SecurityManager } from '../../security/index.js';
import { caster, NtripClient } from '../rtk/ntrip.js';

const auth = z.object({ authorized: z.literal(true), actor: z.string().trim().min(1).max(128) });
const axis = z.number().min(-1).max(1);
const sample = z.strictObject({
  auth,
  deadman: z.literal(true),
  sampleMs: z.int(),
  firstSeenAtMs: z.int().optional(),
  pitch: axis,
  roll: axis,
  throttle: z.number().min(0).max(1),
  yaw: axis,
});
const odid = z.strictObject({
  auth,
  confirmBroadcast: z.literal(true),
  targetComponent: z.int().min(1).max(255),
  operatorId: z.string().regex(/^[!-~]{1,20}$/),
  description: z
    .string()
    .regex(/^[ -~]{1,23}$/)
    .optional(),
  locationType: z.int().min(0).max(2),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  altitudeGeoM: z.number().gt(-1000).max(30000),
  fixMs: z.int(),
  categoryEu: z.int().min(0).max(3).default(0),
  basic: z
    .strictObject({
      idType: z.int().min(1).max(2),
      uaType: z.int().min(1).max(15),
      uasId: z.string().regex(/^[!-~]{1,20}$/),
    })
    .optional(),
  classEu: z.int().min(0).max(7).default(0),
});
function reject(message: string): never {
  throw new GcsError('PRECONDITION_FAILED', message);
}

export class LiveInputs {
  readonly name = 'live-inputs';
  private readonly last = new Map<VehicleKey, { sampleMs: number; actor: string; sent: number }>();
  private readonly busy = new Set<VehicleKey>();
  private readonly clients = new Map<VehicleKey, NtripClient>();
  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly router: MavlinkRouter,
    private readonly security: SecurityManager,
    private readonly inject: (k: VehicleKey, data: Buffer) => Promise<number>,
  ) {}
  private check(k: VehicleKey, a: z.infer<typeof auth>, action: string) {
    this.security.assertAuthorized(a, action, k);
    const s = this.vehicles.getSession(k);
    if (!s.identity.trusted || s.connectionStatus !== 'connected' || Date.now() - s.lastHeartbeatAtMs > 3000)
      reject('Fresh trusted heartbeat required');
    return s;
  }
  private consoles=new Set<string>();
  private shells = new Map<VehicleKey,{token:string;release:()=>Promise<void>;exchange:(input:string)=>Promise<string>}>();
  async terminal(k:VehicleKey,body:unknown){
    const b=z.strictObject({auth,action:z.enum(['open','exchange','close']),token:z.string().uuid().optional(),input:z.string().max(2048).default(''),confirmed:z.literal(true).optional()}).parse(body);
    const current=this.shells.get(k);
    if(b.action!=='open'){
      if(!current||current.token!==b.token)throw new GcsError('PRECONDITION_FAILED','Console expired');
      if(b.action==='close'){await current.release();return {output:''}}
      return {output:await current.exchange(b.input)};
    }
    const s=this.check(k,b.auth,'console:open'),link=s.identity.linkId;
    const guard=()=>{
      this.security.assertBenchIdle(k);
      if(this.vehicles.getSession(k)!==s||(s.identity.firmwareFamily!=='px4'&&s.identity.firmwareFamily!=='ardupilot')||s.state.armed!==false||!s.identity.trusted||s.connectionStatus!=='connected'||Date.now()-s.lastHeartbeatAtMs>3000||this.vehicles.listVehicles().filter(v=>v.identity.linkId===link).length!==1)
        throw new GcsError('PRECONDITION_FAILED','Requires one fresh trusted disarmed ArduPilot or PX4 vehicle on a dedicated link');
    };
    guard();
    if(!b.confirmed||current||this.consoles.has(link))throw new GcsError('PRECONDITION_FAILED','Confirm bench access and close other consoles');
    this.consoles.add(link);
    const token=randomUUID(),decoder=new StringDecoder('utf8');
    let output='',busy=false,closed=false,lastPoll=Date.now(),lastKey=lastPoll;
    const off=this.router.onPacket(({linkId,packet:p})=>{
      if(linkId!==link||p.sysId!==s.identity.systemId||p.compId!==s.identity.componentId||p.msgName!=='SERIAL_CONTROL'||Number(p.fields.device)!==10||!(Number(p.fields.flags)&1))return;
      output=(output+decoder.write(Buffer.from(p.fields.data as number[]).subarray(0,Math.min(70,Number(p.fields.count))))).slice(-65536);
    });
    const send=(chunk:Buffer,flags:number)=>{
      const data=Buffer.alloc(70);chunk.copy(data);
      return this.router.sendMessage(link,'SERIAL_CONTROL',{device:10,flags,timeout:0,baudrate:0,count:chunk.length,data:[...data],target_system:s.identity.systemId,target_component:s.identity.componentId});
    };
    const release=async()=>{
      if(closed)return;
      closed=true;clearInterval(timer);off();this.shells.delete(k);
      try{await send(Buffer.alloc(0),0)}catch{/* disconnected */}finally{this.consoles.delete(link)}
    };
    const timer=setInterval(()=>{
      try{guard();if(Date.now()-lastPoll>6000||Date.now()-lastKey>120000)void release()}catch{void release()}
    },500);
    const exchange=async(input:string)=>{
      if(busy)throw new GcsError('CONFLICT','Console busy');
      busy=true;
      try{
        lastPoll=Date.now();if(input)lastKey=lastPoll;
        const data=Buffer.from(input);
        for(let i=0;i<Math.max(1,data.length);i+=70){
          guard();if(closed)throw new GcsError('PRECONDITION_FAILED','Console closed');
          await send(data.subarray(i,i+70),6);
        }
        const result=output;output='';return result;
      }catch(e){await release();throw e}finally{busy=false}
    };
    this.shells.set(k,{token,release,exchange});
    return {token,output:await exchange('\n')};
  }
  async px4Status(k:VehicleKey,body:unknown){
    const b=z.strictObject({auth,command:z.enum(['ver all','commander status','sensors status','mavlink status','ekf2 status','battery_status status','uptime'])}).parse(body);
    const s=this.check(k,b.auth,'console:diagnostics');
    this.security.assertBenchIdle(k);
    if(s.identity.firmwareFamily!=='px4'||s.state.armed!==false||this.consoles.has(s.identity.linkId))throw new GcsError('PRECONDITION_FAILED','Select an idle disarmed PX4 vehicle');
    const link=s.identity.linkId;
    this.consoles.add(link);
    let output='';
    const off=this.router.onPacket(({linkId,packet:p})=>{
      if(linkId!==link||p.sysId!==s.identity.systemId||p.compId!==s.identity.componentId||p.msgName!=='SERIAL_CONTROL'||Number(p.fields.device)!==10||!(Number(p.fields.flags)&1)||output.length>=16384)return;
      output+=Buffer.from(p.fields.data as number[]).subarray(0,Math.min(70,Number(p.fields.count))).toString('utf8');
    });
    const send=(data:string,flags:number)=>this.router.sendMessage(link,'SERIAL_CONTROL',{device:10,flags,timeout:0,baudrate:0,count:data.length,data:[...Buffer.from(data.padEnd(70,'\0'))],target_system:s.identity.systemId,target_component:s.identity.componentId});
    try{
      await send(b.command+'\n',6);
      for(let i=0;i<12&&!output.includes('nsh>');i++){
        await new Promise(resolve=>setTimeout(resolve,120));
        if(s.state.armed!==false||Date.now()-s.lastHeartbeatAtMs>3000)break;
        await send('',6);
      }
      if(!output)throw new GcsError('TIMEOUT','No PX4 console response');
      return {output};
    }finally{off();this.consoles.delete(link);await send('',0).catch(()=>{});}
  }
  private stick?: { key: VehicleKey; reader: LinuxStick };
  stickStatus(k: VehicleKey) {
    return this.stick?.key === k ? this.stick.reader.status : { state: 'stopped' };
  }
  stopStick(k: VehicleKey) {
    if (this.stick?.key === k) {
      this.stick.reader.stop();
      this.stick = undefined;
    }
    return this.stickStatus(k);
  }
  startStick(k: VehicleKey, body: unknown) {
    const b = z.strictObject({ auth, config: stickConfig, confirmLive: z.literal(true) }).parse(body);
    if (this.stick) reject('Stop the existing joystick first');
    const initial = this.check(k, b.auth, 'flight:joystick');
    const check = () => {
      if (
        initial !== this.check(k, b.auth, 'flight:joystick') ||
        !this.security.getPolicy().allowFlightControlCommands
      )
        reject('Joystick link or policy changed');
      this.security.assertBenchIdle(k);
    };
    check();
    const reader = new LinuxStick(b.config, check, (axes) =>
      this.transmit(k, { ...axes, sampleMs: Date.now(), deadman: true, auth: b.auth }),
    );
    this.stick = { key: k, reader };
    return reader.status;
  }
  async joystick(k: VehicleKey, body: unknown) {
    if (this.stick?.key === k) reject('Physical joystick active');
    return this.transmit(k, body);
  }
  private async transmit(k: VehicleKey, body: unknown) {
    const b = sample.parse(body);
    const s = this.check(k, b.auth, 'flight:joystick');
    if (b.firstSeenAtMs !== undefined && (s.firstSeenAtMs !== b.firstSeenAtMs ||
        this.vehicles.getActiveVehicle()?.identity.vehicleKey !== k))
      reject('Gamepad controller changed');
    this.security.assertBenchIdle(k);
    if (!this.security.getPolicy().allowFlightControlCommands)
      throw new GcsError('UNAUTHORIZED', 'Flight control disabled');
    const now = Date.now(),
      prev = this.last.get(k);
    if (
      this.busy.has(k) ||
      b.sampleMs > now ||
      now - b.sampleMs > 200 ||
      (prev &&
        (prev.sampleMs >= b.sampleMs ||
          now - prev.sent < 20 ||
          (now - prev.sent < 1000 && prev.actor !== b.auth.actor)))
    )
      reject('Stale, conflicting or excessive joystick samples');
    this.last.set(k, { sampleMs: b.sampleMs, actor: b.auth.actor, sent: now });
    this.busy.add(k);
    try {
      await this.router.sendMessage(s.identity.linkId, 'MANUAL_CONTROL', {
        target: s.identity.systemId,
        x: Math.round(b.pitch * 1000),
        y: Math.round(b.roll * 1000),
        z: Math.round(b.throttle * 1000),
        r: Math.round(b.yaw * 1000),
        buttons: 0,
      });
      return { transmitted: true, sampleMs: b.sampleMs };
    } finally {
      this.busy.delete(k);
    }
  }
  async remoteId(k: VehicleKey, body: unknown) {
    const b = odid.parse(body);
    const send = async (name: string, fields: Record<string, unknown>) => {
      const s = this.check(k, b.auth, 'remote-id:send');
      if (b.fixMs > Date.now() || Date.now() - b.fixMs > 2000 || (!b.latitude && !b.longitude))
        reject('Current operator position required');
      await this.router.sendMessage(s.identity.linkId, 'OPEN_DRONE_ID_' + name, {
        target_system: s.identity.systemId,
        target_component: b.targetComponent,
        id_or_mac: Array(20).fill(0),
        ...fields,
      });
    };
    if (b.basic)
      await send('BASIC_ID', {
        id_type: b.basic.idType,
        ua_type: b.basic.uaType,
        uas_id: [...Buffer.from(b.basic.uasId)],
      });
    await send('SYSTEM', {
      operator_location_type: b.locationType,
      classification_type: b.categoryEu || b.classEu ? 1 : 0,
      operator_latitude: Math.round(b.latitude * 1e7),
      operator_longitude: Math.round(b.longitude * 1e7),
      operator_altitude_geo: b.altitudeGeoM,
      timestamp: Math.floor(b.fixMs / 1000) - 1546300800,
      area_count: 1,
      area_radius: 0,
      area_floor: -1000,
      area_ceiling: -1000,
      category_eu: b.categoryEu,
      class_eu: b.classEu,
    });
    await send('OPERATOR_ID', { operator_id_type: 0, operator_id: b.operatorId });
    if (b.description) await send('SELF_ID', { description_type: 0, description: b.description });
    return { transmitted: true, broadcastVerified: false };
  }
  async updateRemoteId(k: VehicleKey, body: unknown) {
    const b = odid
      .pick({
        auth: true,
        confirmBroadcast: true,
        targetComponent: true,
        latitude: true,
        longitude: true,
        altitudeGeoM: true,
        fixMs: true,
      })
      .parse(body);
    const s = this.check(k, b.auth, 'remote-id:update');
    if (b.fixMs > Date.now() || Date.now() - b.fixMs > 2000 || (!b.latitude && !b.longitude))
      reject('Current operator position required');
    await this.router.sendMessage(s.identity.linkId, 'OPEN_DRONE_ID_SYSTEM_UPDATE', {
      target_system: s.identity.systemId,
      target_component: b.targetComponent,
      operator_latitude: Math.round(b.latitude * 1e7),
      operator_longitude: Math.round(b.longitude * 1e7),
      operator_altitude_geo: b.altitudeGeoM,
      timestamp: Math.floor(b.fixMs / 1000) - 1546300800,
    });
    return { transmitted: true, broadcastVerified: false };
  }
  updateGga(k: VehicleKey, body: unknown) {
    const b = z.strictObject({ auth, gga: z.string().max(250) }).parse(body);
    this.check(k, b.auth, 'ntrip:gga');
    const client = this.clients.get(k);
    if (!client) reject('Start the caster first');
    return client.updateGga(b.gga);
  }
  startCaster(k: VehicleKey, body: unknown) {
    const b = z.strictObject({ auth, config: caster }).parse(body);
    const initial = this.check(k, b.auth, 'ntrip:start');
    if (this.clients.has(k)) reject('Stop the existing caster first');
    if (
      this.vehicles
        .listVehicles()
        .some(
          (v) =>
            v.identity.linkId === initial.identity.linkId &&
            v.identity.systemId !== initial.identity.systemId &&
            v.connectionStatus === 'connected',
        )
    )
      reject('RTCM requires a dedicated vehicle link');
    const client = new NtripClient(b.config, async (frame) => {
      if (
        this.vehicles
          .listVehicles()
          .some(
            (v) =>
              v.identity.linkId === initial.identity.linkId &&
              v.identity.systemId !== initial.identity.systemId &&
              v.connectionStatus === 'connected',
          )
      )
        reject('Shared correction link');
      if (initial !== this.check(k, b.auth, 'ntrip:forward')) reject('Session changed');
      await this.inject(k, frame);
    });
    this.clients.set(k, client);
    return client.status;
  }
  status(k: VehicleKey) {
    return this.clients.get(k)?.status ?? { state: 'stopped' };
  }
  stopCaster(k: VehicleKey) {
    this.clients.get(k)?.stop();
    this.clients.delete(k);
    return this.status(k);
  }
  stop() {
    for(const session of this.shells.values())void session.release();
    if (this.stick) this.stopStick(this.stick.key);
    for (const k of this.clients.keys()) this.stopCaster(k);
    this.last.clear();
  }
  getHealth() {
    return {
      name: this.name,
      healthy: true,
      status: this.clients.size + ' caster sessions',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
