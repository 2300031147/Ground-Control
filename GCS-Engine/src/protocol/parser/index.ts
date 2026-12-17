import { crcAccumulate, crcCalculate } from '../../utilities/index.js';
import type { MavFieldDef, MavMessageDef } from '../generated/mavlink-definitions.js';
import type { DialectRegistry } from '../dialects/index.js';
import {
  MAVLINK2_IFLAG_SIGNED,
  MAVLINK2_SIGNATURE_LEN,
  MavlinkSigningVerifier,
} from '../signing/index.js';

export const MAVLINK1_STX = 0xfe;
export const MAVLINK2_STX = 0xfd;
export const MAX_MAVLINK_FRAME_BYTES = 280;

export interface ParsedMavlinkPacket {
  version: 1 | 2;
  seq: number;
  sysId: number;
  compId: number;
  msgId: number;
  msgName: string;
  known: boolean;
  signed: boolean;
  signatureValid: boolean | null;
  payload: Uint8Array;
  fields: Record<string, unknown>;
  rawFrame: Uint8Array;
  receivedAtMs: number;
}

export interface ParseErrorEvent {
  reason: 'crc_mismatch' | 'unknown_msg_id' | 'malformed_frame' | 'signature_invalid' | 'unsigned_rejected' | 'buffer_overflow';
  msgId?: number;
  detail: string;
}

export interface ParserOptions {
  maxBufferBytes?: number;
  getSigningKey?: (linkId: string) => Uint8Array | undefined;
  requireSignedOnSignedLinks?: boolean;
}

interface SequenceTracker {
  lastSeq: number;
  received: number;
  lost: number;
}

const textDecoder = new TextDecoder('utf-8');

export function decodePayloadFields(def: MavMessageDef, wirePayload: Uint8Array): Record<string, unknown> {
  // MAVLink 2 trims trailing zero bytes; pad to fullLength for uniform DataView reads
  const buf = new Uint8Array(def.fullLength);
  buf.set(wirePayload.subarray(0, Math.min(wirePayload.length, def.fullLength)));
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: Record<string, unknown> = {};

  for (const field of def.fields) {
    out[field.name] = readField(view, buf, field);
  }
  return out;
}

function readScalar(view: DataView, offset: number, baseType: string): number {
  switch (baseType) {
    case 'uint8_t':
    case 'uint8_t_mavlink_version':
    case 'char':
      return view.getUint8(offset);
    case 'int8_t':
      return view.getInt8(offset);
    case 'uint16_t':
      return view.getUint16(offset, true);
    case 'int16_t':
      return view.getInt16(offset, true);
    case 'uint32_t':
      return view.getUint32(offset, true);
    case 'int32_t':
      return view.getInt32(offset, true);
    case 'float':
      return view.getFloat32(offset, true);
    case 'uint64_t':
      return Number(view.getBigUint64(offset, true));
    case 'int64_t':
      return Number(view.getBigInt64(offset, true));
    case 'double':
      return view.getFloat64(offset, true);
    default:
      return 0;
  }
}

function readField(view: DataView, buf: Uint8Array, field: MavFieldDef): unknown {
  if (field.arrayLength === 0) {
    return readScalar(view, field.offset, field.baseType);
  }
  if (field.baseType === 'char') {
    const slice = buf.subarray(field.offset, field.offset + field.arrayLength);
    const zeroIdx = slice.indexOf(0);
    const strBytes = zeroIdx === -1 ? slice : slice.subarray(0, zeroIdx);
    return textDecoder.decode(strBytes);
  }
  const arr: number[] = new Array(field.arrayLength);
  for (let i = 0; i < field.arrayLength; i++) {
    arr[i] = readScalar(view, field.offset + i * field.elementSize, field.baseType);
  }
  return arr;
}

export class MavlinkStreamParser {
  private readonly buffers = new Map<string, Uint8Array>();
  private readonly seqTrackers = new Map<string, SequenceTracker>();
  private readonly signingVerifier = new MavlinkSigningVerifier();
  private readonly maxBufferBytes: number;

  constructor(
    private readonly dialects: DialectRegistry,
    private readonly options: ParserOptions = {},
  ) {
    this.maxBufferBytes = options.maxBufferBytes ?? 65536;
  }

  feed(
    linkId: string,
    chunk: Uint8Array,
    receivedAtMs = Date.now(),
  ): { packets: ParsedMavlinkPacket[]; errors: ParseErrorEvent[] } {
    const packets: ParsedMavlinkPacket[] = [];
    const errors: ParseErrorEvent[] = [];

    const existing = this.buffers.get(linkId);
    let buf: Uint8Array;
    if (existing && existing.length > 0) {
      if (existing.length + chunk.length > this.maxBufferBytes) {
        errors.push({
          reason: 'buffer_overflow',
          detail: `Parser buffer exceeded ${this.maxBufferBytes} bytes on link ${linkId}; resetting`,
        });
        buf = new Uint8Array(chunk.subarray(Math.max(0, chunk.length - this.maxBufferBytes)));
      } else {
        buf = new Uint8Array(existing.length + chunk.length);
        buf.set(existing, 0);
        buf.set(chunk, existing.length);
      }
    } else {
      buf = new Uint8Array(chunk);
    }

    let pos = 0;
    while (pos < buf.length) {
      const stx = buf[pos]!;
      if (stx !== MAVLINK1_STX && stx !== MAVLINK2_STX) {
        pos++;
        continue;
      }

      if (stx === MAVLINK1_STX) {
        if (pos + 8 > buf.length) break; // need header + crc
        const payloadLen = buf[pos + 1]!;
        const frameLen = 6 + payloadLen + 2;
        if (frameLen > MAX_MAVLINK_FRAME_BYTES) {
          errors.push({ reason: 'malformed_frame', detail: `MAVLink1 frame length ${frameLen} exceeds limit` });
          pos++;
          continue;
        }
        if (pos + frameLen > buf.length) break; // partial frame

        const frame = buf.slice(pos, pos + frameLen);
        const seq = frame[2]!;
        const sysId = frame[3]!;
        const compId = frame[4]!;
        const msgId = frame[5]!;
        const def = this.dialects.getMessageById(msgId);
        const payload = frame.slice(6, 6 + payloadLen);

        if (!def) {
          // Unknown message ID: cannot validate CRC_EXTRA, preserve raw frame for diagnostics
          errors.push({
            reason: 'unknown_msg_id',
            msgId,
            detail: `Unknown MAVLink 1 message ID ${msgId}`,
          });
          packets.push({
            version: 1,
            seq,
            sysId,
            compId,
            msgId,
            msgName: `UNKNOWN_${msgId}`,
            known: false,
            signed: false,
            signatureValid: null,
            payload,
            fields: {},
            rawFrame: frame,
            receivedAtMs,
          });
          this.trackSequence(`${linkId}:${sysId}:${compId}`, seq);
          pos += frameLen;
          continue;
        }

        let crc = crcCalculate(frame, 1, 6 + payloadLen);
        crc = crcAccumulate(def.crcExtra, crc);
        const expectedCrc = frame[6 + payloadLen]! | (frame[6 + payloadLen + 1]! << 8);
        if (crc !== expectedCrc) {
          errors.push({
            reason: 'crc_mismatch',
            msgId,
            detail: `MAVLink 1 CRC mismatch on ${def.name} (${msgId})`,
          });
          pos++;
          continue;
        }

        const fields = decodePayloadFields(def, payload);
        this.trackSequence(`${linkId}:${sysId}:${compId}`, seq);
        packets.push({
          version: 1,
          seq,
          sysId,
          compId,
          msgId,
          msgName: def.name,
          known: true,
          signed: false,
          signatureValid: null,
          payload,
          fields,
          rawFrame: frame,
          receivedAtMs,
        });
        pos += frameLen;
      } else {
        // MAVLink 2 (0xFD)
        if (pos + 12 > buf.length) break; // need 10-byte header + 2-byte crc
        const payloadLen = buf[pos + 1]!;
        const incompatFlags = buf[pos + 2]!;
        const isSigned = (incompatFlags & MAVLINK2_IFLAG_SIGNED) !== 0;
        const sigLen = isSigned ? MAVLINK2_SIGNATURE_LEN : 0;
        const frameLen = 10 + payloadLen + 2 + sigLen;

        if (frameLen > MAX_MAVLINK_FRAME_BYTES) {
          errors.push({ reason: 'malformed_frame', detail: `MAVLink2 frame length ${frameLen} exceeds limit` });
          pos++;
          continue;
        }
        if (pos + frameLen > buf.length) break; // partial frame

        const frame = buf.slice(pos, pos + frameLen);
        const seq = frame[4]!;
        const sysId = frame[5]!;
        const compId = frame[6]!;
        const msgId = frame[7]! | (frame[8]! << 8) | (frame[9]! << 16);
        const def = this.dialects.getMessageById(msgId);
        const payload = frame.slice(10, 10 + payloadLen);

        if (!def) {
          errors.push({
            reason: 'unknown_msg_id',
            msgId,
            detail: `Unknown MAVLink 2 message ID ${msgId}`,
          });
          packets.push({
            version: 2,
            seq,
            sysId,
            compId,
            msgId,
            msgName: `UNKNOWN_${msgId}`,
            known: false,
            signed: isSigned,
            signatureValid: null,
            payload,
            fields: {},
            rawFrame: frame,
            receivedAtMs,
          });
          this.trackSequence(`${linkId}:${sysId}:${compId}`, seq);
          pos += frameLen;
          continue;
        }

        let crc = crcCalculate(frame, 1, 10 + payloadLen);
        crc = crcAccumulate(def.crcExtra, crc);
        const expectedCrc = frame[10 + payloadLen]! | (frame[10 + payloadLen + 1]! << 8);
        if (crc !== expectedCrc) {
          errors.push({
            reason: 'crc_mismatch',
            msgId,
            detail: `MAVLink 2 CRC mismatch on ${def.name} (${msgId})`,
          });
          pos++;
          continue;
        }

        let signatureValid: boolean | null = null;
        const signingKey = this.options.getSigningKey?.(linkId);
        if (isSigned && signingKey) {
          const check = this.signingVerifier.verify(frame, signingKey, `${linkId}:${sysId}:${compId}`);
          signatureValid = check.valid;
          if (!check.valid) {
            errors.push({
              reason: 'signature_invalid',
              msgId,
              detail: check.reason ?? 'Invalid MAVLink 2 signature',
            });
            pos += frameLen;
            continue;
          }
        } else if (!isSigned && signingKey && this.options.requireSignedOnSignedLinks) {
          errors.push({
            reason: 'unsigned_rejected',
            msgId,
            detail: `Unsigned frame ${def.name} rejected on signed link ${linkId}`,
          });
          pos += frameLen;
          continue;
        }

        const fields = decodePayloadFields(def, payload);
        this.trackSequence(`${linkId}:${sysId}:${compId}`, seq);
        packets.push({
          version: 2,
          seq,
          sysId,
          compId,
          msgId,
          msgName: def.name,
          known: true,
          signed: isSigned,
          signatureValid,
          payload,
          fields,
          rawFrame: frame,
          receivedAtMs,
        });
        pos += frameLen;
      }
    }

    if (pos < buf.length) {
      this.buffers.set(linkId, buf.slice(pos));
    } else {
      this.buffers.delete(linkId);
    }

    return { packets, errors };
  }

  private trackSequence(key: string, seq: number): void {
    const tracker = this.seqTrackers.get(key);
    if (!tracker) {
      this.seqTrackers.set(key, { lastSeq: seq, received: 1, lost: 0 });
      return;
    }
    const delta = (seq - tracker.lastSeq + 256) % 256;
    if (delta > 1) {
      tracker.lost += delta - 1;
    }
    tracker.lastSeq = seq;
    tracker.received += 1;
  }

  getPacketLossEstimate(linkId: string, sysId: number, compId: number): { received: number; lost: number; lossPct: number } {
    const tracker = this.seqTrackers.get(`${linkId}:${sysId}:${compId}`);
    if (!tracker) return { received: 0, lost: 0, lossPct: 0 };
    const total = tracker.received + tracker.lost;
    return {
      received: tracker.received,
      lost: tracker.lost,
      lossPct: total > 0 ? (tracker.lost / total) * 100 : 0,
    };
  }

  clearLink(linkId: string): void {
    this.buffers.delete(linkId);
  }
}
