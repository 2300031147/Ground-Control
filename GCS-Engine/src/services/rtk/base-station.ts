import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import { decodeGga, validateRtcm } from './receiver.js';

export const basePosition = z
  .strictObject({
    ecef: z.tuple([z.number(), z.number(), z.number()]),
    accuracyM: z.number().min(0.0001).max(1000),
  })
  .refine((p) => Math.abs(Math.hypot(...p.ecef) - 6371000) < 50000, 'Check ECEF position in metres');
export const baseMode = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('survey'),
    seconds: z.int().min(1).max(86400),
    accuracyM: z.number().min(0.0001).max(1000),
  }),
  z.strictObject({ mode: z.literal('fixed'), position: basePosition }),
  z.strictObject({ mode: z.literal('disable') }),
]);

export function ubx(cls: number, id: number, payload: Buffer = Buffer.alloc(0)) {
  const out = Buffer.alloc(payload.length + 8);
  out.set([0xb5, 0x62, cls, id]);
  out.writeUInt16LE(payload.length, 4);
  out.set(payload, 6);
  let a = 0,
    b = 0;
  for (const byte of out.subarray(2, -2)) {
    a = (a + byte) & 255;
    b = (b + a) & 255;
  }
  out.set([a, b], out.length - 2);
  return out;
}

// UBX-CFG-TMODE3, ECEF metres with 0.1 mm residuals. Volatile configuration only.
export function configureBase(value: unknown) {
  const mode = baseMode.parse(value),
    payload = Buffer.alloc(40);
  if (mode.mode === 'survey') {
    payload[2] = 1;
    payload.writeUInt32LE(mode.seconds, 24);
    payload.writeUInt32LE(Math.round(mode.accuracyM * 10000), 28);
  } else if (mode.mode === 'fixed') {
    payload[2] = 2;
    mode.position.ecef.forEach((x, i) => {
      const units = Math.round(x * 10000),
        cm = Math.trunc(units / 100);
      payload.writeInt32LE(cm, 4 + i * 4);
      payload.writeInt8(units - cm * 100, 16 + i);
    });
    payload.writeUInt32LE(Math.round(mode.position.accuracyM * 10000), 20);
  }
  return ubx(6, 0x71, payload);
}
export function surveyState(p: Buffer) {
  if (p.length !== 40 || p[0] !== 0) throw new GcsError('UNSUPPORTED', 'Unknown UBX survey format');
  const ecef = [0, 1, 2].map((i) => p.readInt32LE(12 + i * 4) / 100 + p.readInt8(24 + i) / 10000);
  return {
    seconds: p.readUInt32LE(8),
    accuracyM: p.readUInt32LE(28) / 10000,
    observations: p.readUInt32LE(32),
    valid: p[36] === 1,
    active: p[37] === 1,
    ecef,
    updated: Date.now(),
  };
}

export class ReceiverStream {
  private pending: Buffer = Buffer.alloc(0);
  fix?: ReturnType<typeof decodeGga> & { updated: number };
  survey?: ReturnType<typeof surveyState>;
  invalid = 0;
  corrections = 0;
  identified = false;
  configuration = 'Unchanged';
  constructor(private readonly correction: (frame: Buffer) => void) {}
  push(chunk: Buffer) {
    this.pending = Buffer.concat([this.pending, chunk]);
    let i = 0;
    while (i < this.pending.length) {
      const buf = this.pending.subarray(i);
      if (buf[0] === 36) {
        const end = buf.subarray(0, 246).indexOf(10);
        if (end < 0 && buf.length < 246) break;
        if (end < 0) {
          i++;
          continue;
        }
        const text = buf.toString('ascii', 0, end);
        if (text.slice(3, 6) === 'GGA') {
          try {
            this.fix = { ...decodeGga(text), updated: Date.now() };
          } catch {
            this.invalid++;
          }
        }
        i += end + 1;
      } else if (buf[0] === 0xb5) {
        if (buf.length < 6) break;
        const len = buf.readUInt16LE(4);
        if (buf[1] !== 0x62 || len > 4096) {
          i++;
          continue;
        }
        if (buf.length < len + 8) break;
        const payload = buf.subarray(6, 6 + len),
          cls = buf[2]!,
          id = buf[3]!;
        if (!ubx(cls, id, payload).equals(buf.subarray(0, len + 8))) {
          i++;
          this.invalid++;
          continue;
        }
        if (cls === 10 && id === 4 && len >= 40) this.identified = true;
        if (cls === 1 && id === 0x3b && len === 40 && payload[0] === 0) this.survey = surveyState(payload);
        if (cls === 5 && payload.equals(Buffer.from([6, 0x71])))
          this.configuration = id === 1 ? 'Acknowledged by receiver' : 'Rejected by receiver';
        i += len + 8;
      } else if (buf[0] === 0xd3) {
        if (buf.length < 3) break;
        if (buf[1]! > 3) {
          i++;
          continue;
        }
        const size = buf.readUInt16BE(1) + 6;
        if (buf.length < size) break;
        const frame = buf.subarray(0, size);
        try {
          validateRtcm(frame);
          this.corrections++;
          this.correction(frame);
        } catch {
          this.invalid++;
        }
        i += size;
      } else i++;
    }
    this.pending = Buffer.from(this.pending.subarray(i));
  }
}
