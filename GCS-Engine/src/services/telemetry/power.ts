import type { ParsedMavlinkPacket } from '../../protocol/index.js';
import type { VehicleSession } from '../../vehicle/index.js';
import { validOrNull } from './measurement-values.js';

export function normalizePower(session: VehicleSession, pkt: ParsedMavlinkPacket): string | null | undefined {
  const s = session.state;
  const f = pkt.fields;
  const rxAt = pkt.receivedAtMs;

  switch (pkt.msgName) {
    case 'BATTERY_STATUS': {
      const id = Number(f.id ?? 0);
      const rawVolts = Array.isArray(f.voltages) ? (f.voltages as number[]) : [];
      const extra = Array.isArray(f.voltages_ext) ? (f.voltages_ext as number[]) : [];
      const rawCells = [...rawVolts,...extra].filter((v) => v > 0 && v < 65535).map((v) => v * 1e-3);
      // Some autopilots send whole-pack voltage in voltages[0] alone; never expose it as one cell.
      const cells = rawCells.length === 1 && rawCells[0]! > 4.5 ? [] : rawCells;
      const totalV = rawCells.length > 0 ? rawCells.reduce((a, b) => a + b, 0) : null;
      const curRaw = validOrNull(f.current_battery, -1);
      const consumed = validOrNull(f.current_consumed, -1);
      const rem = validOrNull(f.battery_remaining, -1);
      const tempRaw = validOrNull(f.temperature, 32767);
      s.batteries.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: null,
          receivedAtMs: rxAt,
          units: 'V,A,mAh,%,degC',
          quality: 'filtered',
          value: {
            id,
            voltageV: totalV,
            cellVoltagesV: cells,
            currentA: curRaw !== null ? curRaw * 1e-2 : null,
            consumedMah: consumed,
            remainingPct: rem,
            temperatureC: tempRaw !== null ? tempRaw * 1e-2 : null,
            faultBitmask: Number(f.fault_bitmask ?? 0),
          },
        }),
      );
      return `battery.${id}`;
    }

    case 'POWER_STATUS': {
      s.powerStatus = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'V',
        quality: 'raw',
        value: {
          vccV: Number(f.Vcc ?? 0) * 1e-3,
          vservoV: Number(f.Vservo ?? 0) * 1e-3,
          flags: Number(f.flags ?? 0),
        },
      });
      return 'powerStatus';
    }

    case 'ESC_INFO':
    case 'ESC_STATUS': {
      const start=Number(f.index);
      if(!Number.isInteger(start)||start<0||start>60||start%4!==0)return null;
      const info=pkt.msgName==='ESC_INFO';
      const known=s.escInfo.get(0);
      const count=info?Number(f.count):known?.value?.count;
      if(count!==undefined&&(!Number.isInteger(count)||count<1||count>64||count<=start))return null;
      if(info){
        for(const index of s.escInfo.keys())if(index>=count!)s.escInfo.delete(index);
        for(const [index,m] of s.escTelemetry)if(index>=count!&&m.sourceMessage==='ESC_STATUS')s.escTelemetry.delete(index);
      }
      for(let i=0;i<4&&start+i<(count??64);i++){
        const index=start+i;
        const read=(name:string,sentinel?:number)=>validOrNull((f[name] as number[]|undefined)?.[i],sentinel);
        const common={instance:index,sourceMessage:pkt.msgName,sourceTimestampMs:null,receivedAtMs:rxAt,quality:'raw' as const};
        if(info){
          const t=read('temperature',32767);
          s.escInfo.set(index,s.makeMeasurement({...common,units:'flags,count,degC',value:{
            count:count!,failureFlags:read('failure_flags'),errors:read('error_count'),temperatureC:t===null?null:t/100,
          }}));
        }else{
          const rpm=read('rpm'),voltageV=read('voltage'),currentA=read('current');
          if(count===undefined&&!rpm&&!voltageV&&!currentA)continue;
          s.escTelemetry.set(index,s.makeMeasurement({...common,units:'rpm,V,A',value:{
            index,rpm,voltageV,currentA,temperatureC:null,totalCurrentMah:null,
          }}));
        }
      }
      return info?'escInfo':'escTelemetry';
    }
    case 'ESC_TELEMETRY_1_TO_4':
    case 'ESC_TELEMETRY_5_TO_8':
    case 'ESC_TELEMETRY_9_TO_12': {
      const baseIdx = pkt.msgName === 'ESC_TELEMETRY_1_TO_4' ? 0 : pkt.msgName === 'ESC_TELEMETRY_5_TO_8' ? 4 : 8;
      const temps = (f.temperature as number[] | undefined) ?? [];
      const volts = (f.voltage as number[] | undefined) ?? [];
      const currents = (f.current as number[] | undefined) ?? [];
      const totals = (f.totalcurrent as number[] | undefined) ?? [];
      const rpms = (f.rpm as number[] | undefined) ?? [];
      for (let i = 0; i < 4; i++) {
        const escIdx = baseIdx + i;
        s.escTelemetry.set(
          escIdx,
          s.makeMeasurement({
            instance: escIdx,
            sourceMessage: pkt.msgName,
            sourceTimestampMs: null,
            receivedAtMs: rxAt,
            units: 'degC,V,A,mAh,rpm',
            quality: 'raw',
            value: {
              index: escIdx,
              temperatureC: validOrNull(temps[i]),
              voltageV: validOrNull(volts[i]) !== null ? Number(volts[i]) * 1e-2 : null,
              currentA: validOrNull(currents[i]) !== null ? Number(currents[i]) * 1e-2 : null,
              totalCurrentMah: validOrNull(totals[i]),
              rpm: validOrNull(rpms[i]),
            },
          }),
        );
      }
      return 'escTelemetry';
    }

    case 'RPM': {
      s.rpm = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'rpm',
        quality: 'raw',
        value: {
          rpm1: Number(f.rpm1 ?? 0),
          rpm2: Number(f.rpm2 ?? 0),
        },
      });
      return 'rpm';
    }
    default:
      return undefined;
  }
}
