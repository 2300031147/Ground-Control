import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

/**
 * Live PX4 ULog streaming receiver (task 098).
 *
 * PX4 streams a ULog over MAVLink as LOGGING_DATA (266) / LOGGING_DATA_ACKED
 * (267) chunks: uint16 sequence, length, first_message_offset, data[249].
 * This service passively reassembles those chunks per vehicle, tracks
 * sequence gaps/duplicates, ACKs LOGGING_DATA_ACKED chunks with
 * LOGGING_ACK (268), bounds memory, and preserves partial recordings
 * (flagged, with the missing sequence list) on stop. It never sends a
 * logging start/stop command: enabling the stream on the vehicle is the
 * operator's separate action, so no unverified command encoding is guessed.
 */

export interface UlogStreamView {
  vehicleKey: VehicleKey;
  active: boolean;
  supported: boolean;
  receivedChunks: number;
  duplicateChunks: number;
  /** Wire sequences never received within [firstSeq, highestSeq]. */
  missingSeqs: number[];
  missingCount: number;
  bufferedBytes: number;
  droppedBytes: number;
  ackedSeq: number | null;
  firstSeq: number | null;
  highestSeq: number | null;
  partial: boolean;
  startedAtMs: number;
  endedAtMs: number | null;
  terminationReason: string | null;
}

interface StoredChunk {
  data: Buffer;
  firstMessageOffset: number;
}

/**
 * Reassemble sequenced ULog chunks according to MAVLink LOGGING_DATA semantics:
 * - On contiguous packets (including the first packet), keep all valid bytes
 *   (`data[0..length-1]`); NEVER discard bytes before `first_message_offset`.
 * - Only when recovering from a sequence gap/drop, skip forward to
 *   `first_message_offset` to align on a message boundary.
 *   `first_message_offset === 255` (UINT8_MAX) means no message starts in that
 *   packet, so orphaned tail bytes are skipped until a packet with a valid
 *   start offset arrives.
 */
export function reassembleUlogChunks(chunks: ReadonlyMap<number, StoredChunk>): Buffer {
  const ordered = [...chunks.entries()].sort((a, b) => a[0] - b[0]);
  const parts: Buffer[] = [];
  let prevAbs: number | null = null;
  let needsResync = false;

  for (const [abs, chunk] of ordered) {
    if (prevAbs !== null && abs > prevAbs + 1) {
      needsResync = true;
    }
    if (needsResync) {
      if (chunk.firstMessageOffset < chunk.data.length) {
        parts.push(chunk.data.subarray(chunk.firstMessageOffset));
        needsResync = false;
      }
    } else {
      parts.push(chunk.data);
    }
    prevAbs = abs;
  }

  return Buffer.concat(parts);
}

interface Session {
  vehicleKey: VehicleKey;
  linkId: string;
  targetSystem: number;
  targetComponent: number;
  chunks: Map<number, StoredChunk>;
  /** absolute seq -> wire seq */
  wireByAbs: Map<number, number>;
  epoch: number;
  prevWire: number | null;
  firstAbs: number | null;
  highestAbs: number | null;
  bufferedBytes: number;
  droppedBytes: number;
  duplicateChunks: number;
  ackedSeq: number | null;
  active: boolean;
  startedAtMs: number;
  endedAtMs: number | null;
  terminationReason: string | null;
  partial: boolean;
  droppedAbs: Set<number>;
}

export const MAX_ULOG_STREAM_BYTES = 64 * 1024 * 1024;

export class UlogStreamMicroservice implements ManagedService {
  public readonly name = 'ms-ulog-stream';
  private unsubPacket: (() => void) | null = null;
  private readonly sessions = new Map<VehicleKey, Session>();

  constructor(
    private readonly router: MavlinkRouter,
    private readonly vehicles: VehicleRegistry,
  ) {}

  start(): void {
    if (this.unsubPacket) return;
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      if (packet.msgName !== 'LOGGING_DATA' && packet.msgName !== 'LOGGING_DATA_ACKED') return;
      const key: VehicleKey = `${linkId}:${packet.sysId}:${packet.compId}`;
      const session = this.sessions.get(key);
      if (!session || !session.active) return;
      void this.handleChunk(session, packet).catch(() => undefined);
    });
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    for (const session of this.sessions.values()) {
      if (session.active) {
        session.active = false;
        session.endedAtMs = Date.now();
        session.terminationReason = 'service-stop';
        session.partial = true;
      }
    }
  }

  getHealth(): ServiceHealth {
    const active = [...this.sessions.values()].filter((s) => s.active).length;
    return { name: this.name, healthy: true, status: `${active} active ULog stream(s)`, lastUpdatedAtMs: Date.now() };
  }

  startSession(vehicleKey: VehicleKey): UlogStreamView {
    const vehicle = this.vehicles.getSession(vehicleKey);
    if (vehicle.adapter.family !== 'px4')
      throw new GcsError(
        'UNSUPPORTED',
        `Live ULog streaming is a PX4 MAVLink feature; this vehicle reports family '${vehicle.adapter.family}'`,
      );
    const existing = this.sessions.get(vehicleKey);
    if (existing?.active) throw new GcsError('CONFLICT', 'A ULog stream session is already active for this vehicle');
    const session: Session = {
      vehicleKey,
      linkId: vehicle.identity.linkId,
      targetSystem: vehicle.identity.systemId,
      targetComponent: vehicle.identity.componentId,
      chunks: new Map(),
      wireByAbs: new Map(),
      epoch: 0,
      prevWire: null,
      firstAbs: null,
      highestAbs: null,
      bufferedBytes: 0,
      droppedBytes: 0,
      duplicateChunks: 0,
      ackedSeq: null,
      active: true,
      startedAtMs: Date.now(),
      endedAtMs: null,
      terminationReason: null,
      partial: false,
      droppedAbs: new Set(),
    };
    this.sessions.set(vehicleKey, session);
    return this.toView(session);
  }

  stopSession(vehicleKey: VehicleKey): UlogStreamView {
    const session = this.sessions.get(vehicleKey);
    if (!session) throw new GcsError('VALIDATION_ERROR', 'No ULog stream session exists for this vehicle');
    if (session.active) {
      session.active = false;
      session.endedAtMs = Date.now();
      session.terminationReason = 'operator-stop';
      if (this.missing(session).length > 0 || session.droppedBytes > 0) session.partial = true;
    }
    return this.toView(session);
  }

  getSession(vehicleKey: VehicleKey): UlogStreamView {
    const session = this.sessions.get(vehicleKey);
    if (!session) throw new GcsError('VALIDATION_ERROR', 'No ULog stream session exists for this vehicle');
    return this.toView(session);
  }

  downloadSession(vehicleKey: VehicleKey): { base64: string; partial: boolean; missingSeqs: number[]; bytes: number } {
    const session = this.sessions.get(vehicleKey);
    if (!session) throw new GcsError('VALIDATION_ERROR', 'No ULog stream session exists for this vehicle');
    const bytes = reassembleUlogChunks(session.chunks);
    return {
      base64: bytes.toString('base64'),
      partial: session.partial || this.missing(session).length > 0 || session.droppedBytes > 0,
      missingSeqs: this.missing(session),
      bytes: bytes.length,
    };
  }

  private missing(session: Session): number[] {
    if (session.firstAbs === null || session.highestAbs === null) return [];
    const out: number[] = [];
    for (let abs = session.firstAbs; abs <= session.highestAbs && out.length < 1000; abs++) {
      if (!session.chunks.has(abs) && !session.droppedAbs.has(abs)) out.push(session.wireByAbs.get(abs) ?? abs % 65536);
    }
    return out;
  }

  private toView(session: Session): UlogStreamView {
    const missing = this.missing(session);
    const missingCount =
      session.firstAbs !== null && session.highestAbs !== null
        ? session.highestAbs - session.firstAbs + 1 - session.chunks.size - session.droppedAbs.size
        : 0;
    return {
      vehicleKey: session.vehicleKey,
      active: session.active,
      supported: true,
      receivedChunks: session.chunks.size,
      duplicateChunks: session.duplicateChunks,
      missingSeqs: missing,
      missingCount: Math.max(0, missingCount),
      bufferedBytes: session.bufferedBytes,
      droppedBytes: session.droppedBytes,
      ackedSeq: session.ackedSeq,
      firstSeq: session.firstAbs === null ? null : session.wireByAbs.get(session.firstAbs) ?? session.firstAbs % 65536,
      highestSeq: session.highestAbs === null ? null : session.wireByAbs.get(session.highestAbs) ?? session.highestAbs % 65536,
      partial: session.partial || missingCount > 0 || session.droppedBytes > 0,
      startedAtMs: session.startedAtMs,
      endedAtMs: session.endedAtMs,
      terminationReason: session.terminationReason,
    };
  }

  private async handleChunk(session: Session, packet: ParsedMavlinkPacket): Promise<void> {
    const f = packet.fields;
    const wireSeq = Number(f.sequence);
    const length = Number(f.length);
    const rawOffset = f.first_message_offset === undefined || f.first_message_offset === null ? 0 : Number(f.first_message_offset);
    const firstMessageOffset =
      Number.isInteger(rawOffset) && rawOffset >= 0 && rawOffset <= 255 ? rawOffset : 255;
    const data = f.data;
    if (!Number.isInteger(wireSeq) || wireSeq < 0 || wireSeq > 65535) return;
    if (!Number.isInteger(length) || length < 0 || length > 249) return;
    if (!Array.isArray(data)) return;
    // Keep all valid bytes (0..length). `first_message_offset` is only applied
    // by reassembleUlogChunks when recovering from an actual sequence gap/drop.
    const payload = Buffer.from(data.slice(0, length).map((n) => Number(n) & 0xff));

    // Map the wrapping uint16 wire sequence onto an absolute sequence.
    if (session.prevWire !== null && wireSeq < session.prevWire - 32768) session.epoch += 1;
    session.prevWire = wireSeq;
    const abs = session.epoch * 65536 + wireSeq;

    if (session.chunks.has(abs)) {
      session.duplicateChunks += 1;
    } else if (session.bufferedBytes + payload.length > MAX_ULOG_STREAM_BYTES) {
      session.droppedBytes += payload.length;
      session.partial = true;
      session.droppedAbs.add(abs);
      session.wireByAbs.set(abs, wireSeq);
    } else {
      session.chunks.set(abs, { data: payload, firstMessageOffset });
      session.bufferedBytes += payload.length;
      session.wireByAbs.set(abs, wireSeq);
    }
    if (session.firstAbs === null || abs < session.firstAbs) session.firstAbs = abs;
    if (session.highestAbs === null || abs > session.highestAbs) session.highestAbs = abs;

    if (packet.msgName === 'LOGGING_DATA_ACKED') {
      session.ackedSeq = wireSeq;
      await this.router
        .sendMessage(session.linkId, 'LOGGING_ACK', {
          target_system: session.targetSystem,
          target_component: session.targetComponent,
          sequence: wireSeq,
        })
        .catch(() => undefined);
    }
  }
}
