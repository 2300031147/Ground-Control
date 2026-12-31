import { airframe,px4Airframe,geometry,outputs,px4ControlAllocation,actuatorValues } from './actuators.js';
import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError, type VehicleKey } from '../models/index.js';
import { previewSettings } from './settings.js';

const channel = z.number().int().min(1).max(18);
const pwm = z.number().int().min(500).max(2500);
const request = z.discriminatedUnion('kind', [
  airframe,px4Airframe,geometry,outputs,px4ControlAllocation,
  z.strictObject({ kind: z.literal('power'), battery: z.number().int().min(1).max(9),
    measurement: z.enum(['voltage','current']), indicated: z.number().positive(), reference: z.number().positive() }),
  z.strictObject({ kind: z.literal('radio'), roll: channel, pitch: channel, yaw: channel, throttle: channel }),
  z.strictObject({ kind: z.literal('modes'), channel, slots: z.array(z.number().int().min(0).max(255)).length(6) }),
  z.strictObject({ kind: z.literal('servo'), output: z.number().int().min(1).max(32),
    min: pwm, trim: pwm, max: pwm, reversed: z.boolean(), functionId: z.number().int().min(-1).max(65535) }),
  z.strictObject({ kind: z.literal('compassOrder'), deviceIds: z.array(z.number().int().positive()).min(1).max(3) }),
  z.strictObject({ kind: z.literal('bitmask'), name: z.string().regex(/^[A-Z0-9_]{1,16}$/),
    bits: z.array(z.number().int().min(0).max(31)).max(32) }),
]);

export function previewSetup(g: GcsBackendApi, key: VehicleKey, body: unknown) {
  const b = request.parse(body);
  const family = g.vehicles.getVehicle(key).identity.firmwareFamily;
  if (!['ardupilot','px4'].includes(family)) throw new GcsError('UNSUPPORTED','Unknown setup dialect');
  const ap = family === 'ardupilot';
  const values: Record<string,number> = {};
  switch (b.kind) {
    case 'airframe': case 'px4Airframe': case 'outputs': case 'geometry': case 'px4ControlAllocation':
      if(b.kind==='airframe'&&![2,3,4,13,14,15,29,35].includes(g.vehicles.getVehicle(key).identity.mavType))
        throw new GcsError('UNSUPPORTED','Select a multicopter for these presets');
      return {...previewSettings(g,key,actuatorValues(b,ap)),requiresRestart:true,
        resetsDefaults:b.kind==='px4Airframe'};
    case 'power': {
      const volts = b.measurement === 'voltage';
      const name = ap ? 'BATT' + (b.battery === 1 ? '' : b.battery) + (volts ? '_VOLT_MULT' : '_AMP_PERVLT')
        : 'BAT' + b.battery + (volts ? '_V_DIV' : '_A_PER_V');
      const old = g.parameters.getParameter(key,name);
      if (!old || old.value <= 0) throw new GcsError('PRECONDITION_FAILED','Missing or invalid scale');
      values[name] = Math.fround(old.value * b.reference / b.indicated);
      if (!Number.isFinite(values[name]) || values[name] <= 0) throw new GcsError('VALIDATION_ERROR','Invalid scale');
      break;
    }
    case 'radio':
      if (new Set([b.roll,b.pitch,b.yaw,b.throttle]).size !== 4) throw new GcsError('VALIDATION_ERROR','Axis channels must be distinct');
      for (const axis of ['roll','pitch','yaw','throttle'] as const) values[(ap ? 'RCMAP_' : 'RC_MAP_') + axis.toUpperCase()] = b[axis];
      break;
    case 'modes':
      values[ap ? 'FLTMODE_CH' : 'RC_MAP_FLTMODE'] = b.channel;
      b.slots.forEach((v,i) => { values[(ap ? 'FLTMODE' : 'COM_FLTMODE') + (i+1)] = v; });
      break;
    case 'servo': {
      if (!ap) throw new GcsError('UNSUPPORTED','Use PX4 actuator function parameters');
      if (b.min >= b.max || b.trim < b.min || b.trim > b.max) throw new GcsError('VALIDATION_ERROR','Invalid servo range');
      if (b.functionId > 0) {
        const conflict = g.parameters.listParameters(key).find((p) => {
          const m = /^SERVO(\d+)_FUNCTION$/.exec(p.name);
          return m && Number(m[1]) !== b.output && p.value === b.functionId;
        });
        if (conflict) {
          throw new GcsError('CONFLICT', `Servo function ${b.functionId} is already assigned to ${conflict.name.replace('_FUNCTION', '')}`);
        }
      }
      const prefix = 'SERVO' + b.output + '_';
      for (const [suffix,v] of Object.entries({MIN:b.min, MAX:b.max, TRIM:b.trim, REVERSED:Number(b.reversed), FUNCTION:b.functionId})) {
        values[prefix+suffix] = v;
      }
      break;
    }
    case 'compassOrder': {
      const ids = new Set(g.parameters.listParameters(key).filter(p => /^COMPASS_DEV_ID\d*$/.test(p.name) && p.value > 0).map(p => p.value));
      if (!ap || b.deviceIds.length !== Math.min(3,ids.size) || new Set(b.deviceIds).size !== b.deviceIds.length ||
          b.deviceIds.some(id => !ids.has(id))) throw new GcsError('VALIDATION_ERROR','Choose distinct detected compasses');
      for (let i=0;i<3;i++) values['COMPASS_PRIO'+(i+1)+'_ID'] = b.deviceIds[i] ?? 0;
      break;
    }
    case 'bitmask':
      values[b.name] = b.bits.reduce((v,bit) => (v | (1 << bit)) >>> 0,0);
      break;
  }
  return previewSettings(g,key,values);
}
