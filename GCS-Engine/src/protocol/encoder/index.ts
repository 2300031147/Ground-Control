import { GcsError } from '../../models/index.js';
import { crcAccumulate, crcCalculate } from '../../utilities/index.js';
import type { DialectRegistry } from '../dialects/index.js';
import type { MavFieldDef, MavMessageDef } from '../generated/mavlink-definitions.js';
import { MAVLINK1_STX, MAVLINK2_STX } from '../parser/index.js';
import {
  appendMavlink2Signature,
  currentSigningTimestampTicks,
  MAVLINK2_IFLAG_SIGNED,
} from '../signing/index.js';

export interface EncodeOptions {
  version?: 1 | 2;
  sysId: number;
  compId: number;
  seq?: number;
  signingKey?: Uint8Array;
  signingLinkId?: number;
}

const textEncoder = new TextEncoder();

function writeScalar(view: DataView, offset: number, baseType: string, raw: unknown): void {
  const num = Number(raw ?? 0);
  switch (baseType) {
    case 'uint8_t':
    case 'uint8_t_mavlink_version':
    case 'char':
      view.setUint8(offset, num & 0xff);
      break;
    case 'int8_t':
      view.setInt8(offset, num);
      break;
    case 'uint16_t':
      view.setUint16(offset, num & 0xffff, true);
      break;
    case 'int16_t':
      view.setInt16(offset, num, true);
      break;
    case 'uint32_t':
      view.setUint32(offset, num >>> 0, true);
      break;
    case 'int32_t':
      view.setInt32(offset, num | 0, true);
      break;
    case 'float':
      view.setFloat32(offset, num, true);
      break;
    case 'uint64_t':
      view.setBigUint64(offset, typeof raw === 'bigint' ? raw : BigInt(Math.trunc(num)), true);
      break;
    case 'int64_t':
      view.setBigInt64(offset, typeof raw === 'bigint' ? raw : BigInt(Math.trunc(num)), true);
      break;
    case 'double':
      view.setFloat64(offset, num, true);
      break;
  }
}

function writeField(view: DataView, buf: Uint8Array, field: MavFieldDef, val: unknown): void {
  if (field.arrayLength === 0) {
    // Integer parameters may use every bit of the float slot, including NaN payloads.
    if (field.name === 'param_value' && field.baseType === 'float' && val instanceof Uint8Array && val.length === 4) {
      buf.set(val, field.offset);
      return;
    }
    writeScalar(view, field.offset, field.baseType, val);
    return;
  }
  if (field.baseType === 'char') {
    const str = typeof val === 'string' ? val : '';
    const encoded = textEncoder.encode(str);
    const len = Math.min(encoded.length, field.arrayLength);
    buf.set(encoded.subarray(0, len), field.offset);
    return;
  }
  if (Array.isArray(val)) {
    const len = Math.min(val.length, field.arrayLength);
    for (let i = 0; i < len; i++) {
      writeScalar(view, field.offset + i * field.elementSize, field.baseType, val[i]);
    }
  }
}

export function encodePayload(def: MavMessageDef, fields: Record<string, unknown>, includeExtensions: boolean): Uint8Array {
  const len = includeExtensions ? def.fullLength : def.baseLength;
  const buf = new Uint8Array(len);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  for (const field of def.fields) {
    if (!includeExtensions && field.isExtension) continue;
    if (fields[field.name] !== undefined) {
      writeField(view, buf, field, fields[field.name]);
    }
  }
  return buf;
}

export class MavlinkEncoder {
  private readonly seqCounters = new Map<string, number>();

  constructor(private readonly dialects: DialectRegistry) {}

  private nextSeq(sysId: number, compId: number): number {
    const key = `${sysId}:${compId}`;
    const current = this.seqCounters.get(key) ?? 0;
    this.seqCounters.set(key, (current + 1) & 0xff);
    return current;
  }

  encode(
    msgNameOrId: string | number,
    fields: Record<string, unknown>,
    options: EncodeOptions,
  ): Uint8Array {
    const def =
      typeof msgNameOrId === 'number'
        ? this.dialects.getMessageById(msgNameOrId)
        : this.dialects.getMessageByName(msgNameOrId);
    if (!def) {
      throw new GcsError('PROTOCOL_ERROR', `Unknown MAVLink message: ${String(msgNameOrId)}`);
    }

    const version = options.version ?? (def.id > 255 || options.signingKey ? 2 : 2);
    const seq = (options.seq ?? this.nextSeq(options.sysId, options.compId)) & 0xff;

    if (version === 1) {
      if (def.id > 255) {
        throw new GcsError('PROTOCOL_ERROR', `Message ${def.name} (${def.id}) requires MAVLink 2`);
      }
      const payload = encodePayload(def, fields, false);
      const frame = new Uint8Array(6 + payload.length + 2);
      frame[0] = MAVLINK1_STX;
      frame[1] = payload.length;
      frame[2] = seq;
      frame[3] = options.sysId & 0xff;
      frame[4] = options.compId & 0xff;
      frame[5] = def.id & 0xff;
      frame.set(payload, 6);

      let crc = crcCalculate(frame, 1, 6 + payload.length);
      crc = crcAccumulate(def.crcExtra, crc);
      frame[6 + payload.length] = crc & 0xff;
      frame[6 + payload.length + 1] = (crc >> 8) & 0xff;
      return frame;
    }

    // MAVLink 2
    const fullPayload = encodePayload(def, fields, true);
    let trimmedLen = fullPayload.length;
    while (trimmedLen > 1 && fullPayload[trimmedLen - 1] === 0) {
      trimmedLen--;
    }
    const payload = fullPayload.subarray(0, trimmedLen);
    const incompatFlags = options.signingKey ? MAVLINK2_IFLAG_SIGNED : 0;

    const frame = new Uint8Array(10 + payload.length + 2);
    frame[0] = MAVLINK2_STX;
    frame[1] = payload.length;
    frame[2] = incompatFlags;
    frame[3] = 0; // compat_flags
    frame[4] = seq;
    frame[5] = options.sysId & 0xff;
    frame[6] = options.compId & 0xff;
    frame[7] = def.id & 0xff;
    frame[8] = (def.id >> 8) & 0xff;
    frame[9] = (def.id >> 16) & 0xff;
    frame.set(payload, 10);

    let crc = crcCalculate(frame, 1, 10 + payload.length);
    crc = crcAccumulate(def.crcExtra, crc);
    frame[10 + payload.length] = crc & 0xff;
    frame[10 + payload.length + 1] = (crc >> 8) & 0xff;

    if (options.signingKey) {
      return appendMavlink2Signature(
        frame,
        options.signingKey,
        options.signingLinkId ?? 0,
        currentSigningTimestampTicks(),
      );
    }
    return frame;
  }
}
