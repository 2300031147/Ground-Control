import type { ManagedService, TypedEventBus } from '../../core/index.js';
import type { VehicleKey } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';

interface Entry {
  vehicleKey: VehicleKey;
  id: number;
  name: string;
  count: number;
  times: number[];
  fields: Record<string, unknown>;
}
const privateMessages = new Set(['SETUP_SIGNING','AUTH_KEY','WIFI_CONFIG_AP','FILE_TRANSFER_PROTOCOL',
  'SERIAL_CONTROL','LOG_DATA','DATA_TRANSMISSION_HANDSHAKE','ENCAPSULATED_DATA','TUNNEL']);

export class MessageInspector implements ManagedService {
  readonly name = 'message-inspector';
  private serial=0;
  private readonly traces=new Map<VehicleKey,Array<{seq:number;t:number;actual:Record<string,unknown>;target?:Record<string,unknown>}>>();
  tuning(key:VehicleKey){
    return this.traces.get(key)?.filter(row=>Date.now()-row.t<3000)??[];
  }
  private readonly entries = new Map<string,Entry>();
  private readonly cleanup: Array<() => void> = [];
  constructor(private readonly router: MavlinkRouter, private readonly events: TypedEventBus) {}

  start() {
    if (this.cleanup.length) return;
    this.cleanup.push(this.router.onPacket(({ linkId, packet: p }) => {
      if (!p.known || privateMessages.has(p.msgName)) return;
      const vehicleKey: VehicleKey = `${linkId}:${p.sysId}:${p.compId}`;
      const k = vehicleKey + ':' + p.msgId;
      const entry = this.entries.get(k) ?? { vehicleKey, id: p.msgId, name: p.msgName, count: 0, times: [] as number[], fields: {} };
      if(p.msgName==='ATTITUDE'){
        const target=this.entries.get(vehicleKey+':83');
        const rows=this.traces.get(vehicleKey)??[];
        const valid=target&&Math.abs(p.receivedAtMs-target.times.at(-1)!)<=150&&
          Math.abs(Number(p.fields.time_boot_ms)-Number(target.fields.time_boot_ms))<=150;
        rows.push({seq:++this.serial,t:p.receivedAtMs,actual:p.fields,target:valid?target.fields:undefined});
        if(rows.length>128)rows.shift();
        if(!this.traces.has(vehicleKey)&&this.traces.size>=64)this.traces.delete(this.traces.keys().next().value!);
        this.traces.set(vehicleKey,rows);
      }
      entry.count++;
      entry.times.push(p.receivedAtMs);
      if (entry.times.length > 64) entry.times.shift();
      entry.fields = p.fields;
      this.entries.delete(k);
      if (this.entries.size >= 2048) this.entries.delete(this.entries.keys().next().value!);
      this.entries.set(k, entry);
    }), this.events.on('VehicleDisconnected', ({vehicleKey}) => this.clear(vehicleKey)));
  }

  snapshot(key: VehicleKey, now = Date.now(), systemWide = false) {
    return [...this.entries.values()].filter(e => e.vehicleKey === key || (systemWide && e.vehicleKey.startsWith(key.slice(0,key.lastIndexOf(':')+1)))).map(({times, fields, ...e}) => {
      const last = times.at(-1)!;
      const elapsed = last - times[0]!;
      const ageMs = Math.max(0, now - last);
      const hz = elapsed > 0 ? (times.length - 1) * 1000 / elapsed : null;
      return { ...e, receivedAtMs: last, ageMs, hz: hz && ageMs > Math.max(3000, 3000 / hz) ? 0 : hz,
        fields: JSON.parse(JSON.stringify(fields, (_,v) => typeof v === 'bigint' ? v.toString() : v)) as Record<string,unknown> };
    }).sort((a,b) => a.id - b.id);
  }

  clear(key: VehicleKey) {
    this.traces.delete(key);
    for (const [k,e] of this.entries) if (e.vehicleKey === key) this.entries.delete(k);
  }
  stop() {
    for (const fn of this.cleanup.splice(0)) fn();
    this.entries.clear();this.traces.clear();
  }
  getHealth() { return { name: this.name, healthy: true, status: this.entries.size + ' messages', lastUpdatedAtMs: Date.now() }; }
}
