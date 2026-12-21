import type { ManagedService } from '../../core/index.js';
import type { ServiceHealth } from '../../models/index.js';
import type { SecurityManager } from '../../security/index.js';
import type { TransportManager } from '../../transport/index.js';
import type { DialectRegistry } from '../dialects/index.js';
import { MavlinkEncoder, type EncodeOptions } from '../encoder/index.js';
import { MavlinkStreamParser, type ParsedMavlinkPacket, type ParseErrorEvent } from '../parser/index.js';

export interface InboundPacketContext {
  linkId: string;
  packet: ParsedMavlinkPacket;
}

export type PacketListener = (ctx: InboundPacketContext) => void;
export type RawFrameListener = (linkId: string, direction: 'rx' | 'tx', rawFrame: Uint8Array, timestampMs: number, meta?: { msgId?: number; msgName?: string; sysId?: number; compId?: number }) => void;

export class MavlinkRouter implements ManagedService {
  public readonly name = 'mavlink-router';
  public readonly parser: MavlinkStreamParser;
  public readonly encoder: MavlinkEncoder;
  private readonly packetListeners = new Set<PacketListener>();
  private readonly rawListeners = new Set<RawFrameListener>();
  private readonly errorListeners = new Set<(linkId: string, err: ParseErrorEvent) => void>();
  private unsubTransport: (() => void) | null = null;
  private totalPacketsParsed = 0;
  private totalParseErrors = 0;

  constructor(
    private readonly transport: TransportManager,
    public readonly dialects: DialectRegistry,
    private readonly security: SecurityManager,
    private readonly gcsSysId: number,
    private readonly gcsCompId: number,
  ) {
    const policy = security.getPolicy();
    this.parser = new MavlinkStreamParser(dialects, {
      maxBufferBytes: policy.maxParserBufferBytes,
      getSigningKey: (linkId) => security.getSigningKey(linkId),
      requireSignedOnSignedLinks: policy.requireSignedFramesOnSignedLinks,
    });
    this.encoder = new MavlinkEncoder(dialects);
  }

  start(): void {
    if (this.unsubTransport) return;
    this.unsubTransport = this.transport.onInboundData((linkId, chunk, receivedAtMs) => {
      const { packets, errors } = this.parser.feed(linkId, chunk, receivedAtMs);

      if (errors.length > 0) {
        let crcErrors = 0;
        let malformed = 0;
        for (const err of errors) {
          this.totalParseErrors++;
          if (err.reason === 'crc_mismatch') crcErrors++;
          else if (err.reason === 'malformed_frame' || err.reason === 'buffer_overflow') malformed++;
          if (err.reason !== 'unknown_msg_id') {
            this.security.recordEvent('malformed_packet', linkId, err.detail, { reason: err.reason, msgId: err.msgId });
          }
          for (const listener of this.errorListeners) {
            try {
              listener(linkId, err);
            } catch {}
          }
        }
        if (malformed > 0 || crcErrors > 0) {
          this.transport.recordProtocolMetrics(linkId, malformed, crcErrors);
        }
      }

      for (const packet of packets) {
        if(!this.transport.acceptPacket(linkId,packet,this.gcsSysId))continue;
        this.totalPacketsParsed++;
        for (const rawListener of this.rawListeners) {
          try {
            rawListener(linkId, 'rx', packet.rawFrame, packet.receivedAtMs, {
              msgId: packet.msgId,
              msgName: packet.msgName,
              sysId: packet.sysId,
              compId: packet.compId,
            });
          } catch {}
        }
        for (const listener of this.packetListeners) {
          try {
            listener({ linkId, packet });
          } catch {}
        }
      }
    });
  }

  stop(): void {
    this.unsubTransport?.();
    this.unsubTransport = null;
  }

  onPacket(listener: PacketListener): () => void {
    this.packetListeners.add(listener);
    return () => this.packetListeners.delete(listener);
  }

  onRawFrame(listener: RawFrameListener): () => void {
    this.rawListeners.add(listener);
    return () => this.rawListeners.delete(listener);
  }

  onParseError(listener: (linkId: string, err: ParseErrorEvent) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  async sendMessage(
    linkId: string,
    msgNameOrId: string | number,
    fields: Record<string, unknown>,
    opts: Partial<EncodeOptions> = {},
  ): Promise<Uint8Array> {
    const signingKey = opts.signingKey ?? this.security.getSigningKey(linkId);
    const frame = this.encoder.encode(msgNameOrId, fields, {
      sysId: opts.sysId ?? this.gcsSysId,
      compId: opts.compId ?? this.gcsCompId,
      version: opts.version,
      seq: opts.seq,
      signingKey,
      signingLinkId: opts.signingLinkId,
    });
    await this.transport.send(linkId, frame);
    const def =
      typeof msgNameOrId === 'number'
        ? this.dialects.getMessageById(msgNameOrId)
        : this.dialects.getMessageByName(msgNameOrId);
    for (const rawListener of this.rawListeners) {
      try {
        rawListener(linkId, 'tx', frame, Date.now(), {
          msgId: def?.id,
          msgName: def?.name,
          sysId: opts.sysId ?? this.gcsSysId,
          compId: opts.compId ?? this.gcsCompId,
        });
      } catch {}
    }
    return frame;
  }

  getPacketLossEstimate(linkId: string, sysId: number, compId: number): { received: number; lost: number; lossPct: number } {
    return this.parser.getPacketLossEstimate(linkId, sysId, compId);
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `${this.totalPacketsParsed} parsed, ${this.totalParseErrors} errors`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
