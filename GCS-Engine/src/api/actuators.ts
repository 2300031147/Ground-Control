import { z } from 'zod';
import { GcsError } from '../models/index.js';

const presets = { quadX: [1, 1], quadPlus: [1, 0], hexaPlus: [2, 0], octaPlus: [3, 0], octaQuadPlus: [4, 0], hexaX: [2, 1], octaX: [3, 1], octaQuadX: [4, 1] } as const;
const vector = z.tuple([z.number(), z.number(), z.number()]);
export const airframe = z.strictObject({
  kind: z.literal('airframe'),
  preset: z.enum(Object.keys(presets) as (keyof typeof presets)[]),
});
export const px4Airframe = z.strictObject({
  kind: z.literal('px4Airframe'),
  autostart: z.int().positive().max(2147483647),
});
export const geometry = z.strictObject({
  kind: z.literal('geometry'),
  rotors: z
    .array(
      z.strictObject({
        position: vector,
        axis: vector,
        km: z.number().min(-1).max(1),
        ct: z.number().positive().max(100),
        reversible: z.boolean(),
      }),
    )
    .min(1)
    .max(12),
});
export const outputs = z.strictObject({
  kind: z.literal('outputs'),
  outputs: z
    .array(
      z.strictObject({
        bank: z.enum(['MAIN', 'AUX', 'SERVO']),
        channel: z.int().min(1).max(32),
        functionId: z.int().min(0).max(65535),
        min: z.int().min(500),
        max: z.int().max(2500),
        trim: z.int().optional(),
        reversed: z.boolean().optional(),
        disarmed: z.int().min(0).max(2500).optional(),
        failsafe: z.int().min(-1).max(2500).optional(),
      }),
    )
    .min(1)
    .max(32),
});
export const px4ControlAllocation = z
  .strictObject({
    kind: z.literal('px4ControlAllocation'),
    caAirframe: z.int().min(0).max(20).optional(),
    controlSurfaces: z
      .array(
        z.strictObject({
          index: z.int().min(0).max(7),
          type: z.int().min(0).max(20).optional(),
          trqR: z.number().min(-1).max(1).optional(),
          trqP: z.number().min(-1).max(1).optional(),
          trqY: z.number().min(-1).max(1).optional(),
          flap: z.number().min(-1).max(1).optional(),
          spoil: z.number().min(-1).max(1).optional(),
          trim: z.number().min(-1).max(1).optional(),
          fail: z.number().min(-1).max(1).optional(),
        }),
      )
      .max(8)
      .optional(),
    pwmRev: z
      .array(
        z.strictObject({
          bank: z.enum(['MAIN', 'AUX']),
          channel: z.int().min(1).max(16),
          reversed: z.boolean(),
        }),
      )
      .max(32)
      .optional(),
    dshot: z
      .strictObject({
        config: z.int().min(0).max(6).optional(),
        bidirEn: z.boolean().optional(),
        min: z.number().min(0).max(0.2).optional(),
        telCfg: z.int().min(0).max(2000).optional(),
      })
      .optional(),
  })
  .refine(
    (v) =>
      v.caAirframe !== undefined ||
      (v.controlSurfaces?.length ?? 0) > 0 ||
      (v.pwmRev?.length ?? 0) > 0 ||
      (v.dshot !== undefined && Object.values(v.dshot).some((x) => x !== undefined)),
    'Specify at least one PX4 control allocation setting',
  );
function invalid(message: string): never {
  throw new GcsError('VALIDATION_ERROR', message);
}
export function actuatorValues(
  b: z.infer<typeof airframe | typeof px4Airframe | typeof geometry | typeof outputs | typeof px4ControlAllocation>,
  ap: boolean,
) {
  const values: Record<string, number> = {};
  if (b.kind === 'airframe') {
    if (!ap) invalid('Select a PX4 autostart ID');
    const [FRAME_CLASS, FRAME_TYPE] = presets[b.preset];
    return { FRAME_CLASS, FRAME_TYPE };
  }
  if (b.kind === 'px4Airframe') {
    if (ap) invalid('PX4 only');
    return { SYS_AUTOSTART: b.autostart, SYS_AUTOCONFIG: 1 };
  }
  if (b.kind === 'px4ControlAllocation') {
    if (ap) invalid('PX4 only');
    if (b.caAirframe !== undefined) values.CA_AIRFRAME = b.caAirframe;
    if (b.controlSurfaces?.length) {
      const seen = new Set<number>();
      let maxIdx = -1;
      for (const cs of b.controlSurfaces) {
        if (seen.has(cs.index)) invalid(`Duplicate control surface index ${cs.index}`);
        seen.add(cs.index);
        if (cs.index > maxIdx) maxIdx = cs.index;
        const p = `CA_SV_CS${cs.index}_`;
        if (cs.type !== undefined) values[p + 'TYPE'] = cs.type;
        for (const [k, suffix] of [
          ['trqR', 'TRQ_R'],
          ['trqP', 'TRQ_P'],
          ['trqY', 'TRQ_Y'],
          ['flap', 'FLAP'],
          ['spoil', 'SPOIL'],
          ['trim', 'TRIM'],
          ['fail', 'FAIL'],
        ] as const) {
          const val = cs[k];
          if (val !== undefined) values[p + suffix] = Math.fround(val);
        }
      }
      values.CA_SV_CS_COUNT = maxIdx + 1;
    }
    if (b.pwmRev?.length) {
      const seen = new Set<string>();
      for (const rev of b.pwmRev) {
        const key = `${rev.bank}:${rev.channel}`;
        if (seen.has(key)) invalid(`Duplicate PWM reverse channel ${key}`);
        seen.add(key);
        values[`PWM_${rev.bank}_REV${rev.channel}`] = rev.reversed ? 1 : 0;
      }
    }
    if (b.dshot) {
      if (b.dshot.config !== undefined) values.DSHOT_CONFIG = b.dshot.config;
      if (b.dshot.bidirEn !== undefined) values.DSHOT_BIDIR_EN = b.dshot.bidirEn ? 1 : 0;
      if (b.dshot.min !== undefined) values.DSHOT_MIN = Math.fround(b.dshot.min);
      if (b.dshot.telCfg !== undefined) values.DSHOT_TEL_CFG = b.dshot.telCfg;
    }
    return values;
  }
  if (b.kind === 'geometry') {
    if (ap) invalid('PX4 only');
    values.CA_ROTOR_COUNT = b.rotors.length;
    values.CA_R_REV = 0;
    b.rotors.forEach((rotor, i) => {
      if (Math.abs(Math.hypot(...rotor.axis) - 1) > 0.001) invalid('Rotor axis must have unit length');
      if (rotor.reversible) values.CA_R_REV! |= 1 << i;
      const p = 'CA_ROTOR' + i + '_';
      ['PX', 'PY', 'PZ', 'AX', 'AY', 'AZ', 'KM', 'CT'].forEach((suffix, j) => {
        values[p + suffix] = Math.fround([...rotor.position, ...rotor.axis, rotor.km, rotor.ct][j]!);
      });
    });
    return values;
  }
  const motors = new Set<number>();
  const assignedFunctions = new Set<number>();
  for (const o of b.outputs) {
    if (ap !== (o.bank === 'SERVO') || o.min >= o.max) invalid('Wrong output bank or PWM range');
    const motor = ap
      ? (o.functionId >= 33 && o.functionId <= 40) || (o.functionId >= 82 && o.functionId <= 89)
      : o.functionId >= 101 && o.functionId <= 112;
    if (motor && motors.has(o.functionId)) invalid('Duplicate motor function');
    if (motor) motors.add(o.functionId);
    // Function 0 (Disabled) and 1 (RCPassThru) may legitimately repeat; other output functions must be unique.
    if (!motor && o.functionId > 1 && assignedFunctions.has(o.functionId))
      invalid(`Duplicate output function ${o.functionId}`);
    if (!motor && o.functionId > 1) assignedFunctions.add(o.functionId);
    const n = o.channel;
    if (ap) {
      const p = 'SERVO' + n + '_';
      if (
        p + 'FUNCTION' in values ||
        o.trim === undefined ||
        o.trim < o.min ||
        o.trim > o.max ||
        o.disarmed !== undefined ||
        o.failsafe !== undefined
      )
        invalid('Check servo trim, channel and options');
      Object.assign(values, {
        [p + 'FUNCTION']: o.functionId,
        [p + 'MIN']: o.min,
        [p + 'MAX']: o.max,
        [p + 'TRIM']: o.trim,
      });
      if (o.reversed !== undefined) values[p + 'REVERSED'] = Number(o.reversed);
    } else {
      const p = 'PWM_' + o.bank + '_';
      if (p + 'FUNC' + n in values || o.trim !== undefined || o.reversed !== undefined)
        invalid('Duplicate channel or unsupported PX4 options');
      for (const [suffix, v] of Object.entries({
        FUNC: o.functionId,
        MIN: o.min,
        MAX: o.max,
        DIS: o.disarmed,
        FAIL: o.failsafe,
      }))
        if (v !== undefined) values[p + suffix + n] = v;
    }
  }
  return values;
}
