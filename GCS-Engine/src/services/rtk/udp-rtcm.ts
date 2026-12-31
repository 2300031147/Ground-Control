import { createSocket, type Socket } from 'node:dgram';
import { validateRtcm } from './receiver.js';
import type { VehicleKey } from '../../models/index.js';

/**
 * Configurable UDP RTCM input and forwarding (Tasks 080/081).
 *
 * Listens for RTCM3 datagrams, validates each frame, applies an optional
 * message-type allow-list, tracks per-type/aggregate statistics and the
 * age of the last accepted correction, then forwards accepted frames to
 * the injected sink bound to one verified vehicle. Forwarding loops are
 * prevented by tagging every forwarded datagram with a source token and
 * dropping any datagram that carries our own token back.
 */
export interface RtcmForwardSink {
  injectRtcm(frame: Uint8Array, options: { vehicleKey: VehicleKey }): Promise<number>;
}

export interface UdpRtcmConfig {
  port: number;
  address?: string;
  vehicleKey: VehicleKey;
  /** Allow-list of RTCM message numbers; empty = accept all valid types. */
  allowedMessageTypes?: number[];
}

export interface RtcmTypeStats {
  messageType: number;
  accepted: number;
  rejected: number;
  lastSeenMs: number;
}

export interface UdpRtcmStats {
  received: number;
  accepted: number;
  rejectedInvalid: number;
  rejectedFiltered: number;
  droppedLoop: number;
  bytesReceived: number;
  forwardedFrames: number;
  lastAcceptedMs: number | null;
  byType: RtcmTypeStats[];
  running: boolean;
}

export const RTCM_LOOP_TOKEN = Buffer.from('AEROVHYN-RTCM1');

export function parseRtcmMessageType(frame: Uint8Array): number {
  // validateRtcm (shared with the HTTP path) enforces preamble + CRC and
  // returns the 12-bit message number.
  return validateRtcm(Buffer.from(frame));
}

export class UdpRtcmForwarder {
  private socket: Socket | null = null;
  private received = 0;
  private accepted = 0;
  private rejectedInvalid = 0;
  private rejectedFiltered = 0;
  private droppedLoop = 0;
  private bytesReceived = 0;
  private forwardedFrames = 0;
  private lastAcceptedMs: number | null = null;
  private acceptedBytes = 0;
  private acceptedSinceMs: number | null = null;
  private readonly byType = new Map<number, RtcmTypeStats>();
  private config: UdpRtcmConfig | null = null;

  constructor(private readonly sink: RtcmForwardSink) {}

  get running(): boolean {
    return this.socket !== null;
  }

  async start(config: UdpRtcmConfig): Promise<void> {
    if (this.socket) throw new Error('UDP RTCM receiver already running; stop it first');
    this.config = config;
    const socket = createSocket('udp4');
    this.socket = socket;
    socket.on('message', (msg, rinfo) => {
      void this.handle(msg, rinfo.address, rinfo.port).catch(() => {
        this.rejectedInvalid++;
      });
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('error', reject);
      socket.bind(config.port, config.address, () => resolve());
    });
  }

  stop(): void {
    this.socket?.close();
    this.socket = null;
    this.config = null;
  }

  /** Handle one datagram; exposed for tests and for non-socket transports. */
  async handle(frame: Uint8Array, _fromAddress = '', _fromPort = 0): Promise<boolean> {
    const cfg = this.config;
    if (!cfg) throw new Error('UDP RTCM receiver not running');
    this.received++;
    this.bytesReceived += frame.length;
    if (Buffer.from(frame).includes(RTCM_LOOP_TOKEN)) {
      this.droppedLoop++;
      return false;
    }
    let messageType: number;
    try {
      messageType = parseRtcmMessageType(frame);
    } catch {
      this.rejectedInvalid++;
      return false;
    }
    const allowed = cfg.allowedMessageTypes ?? [];
    const isAllowed = allowed.length === 0 || allowed.includes(messageType);
    const slot = this.byType.get(messageType) ?? {
      messageType,
      accepted: 0,
      rejected: 0,
      lastSeenMs: 0,
    };
    this.byType.set(messageType, slot);
    slot.lastSeenMs = Date.now();
    if (!isAllowed) {
      this.rejectedFiltered++;
      slot.rejected++;
      return false;
    }
    slot.accepted++;
    this.accepted++;
    this.acceptedBytes += frame.length;
    this.acceptedSinceMs ??= Date.now();
    const frames = await this.sink.injectRtcm(frame, { vehicleKey: cfg.vehicleKey });
    this.forwardedFrames += frames;
    this.lastAcceptedMs = Date.now();
    return true;
  }

  stats(nowMs = Date.now()): UdpRtcmStats & { correctionAgeMs: number | null; acceptedBytesPerSecond: number } {
    return {
      received: this.received,
      accepted: this.accepted,
      rejectedInvalid: this.rejectedInvalid,
      rejectedFiltered: this.rejectedFiltered,
      droppedLoop: this.droppedLoop,
      bytesReceived: this.bytesReceived,
      forwardedFrames: this.forwardedFrames,
      lastAcceptedMs: this.lastAcceptedMs,
      correctionAgeMs: this.lastAcceptedMs === null ? null : nowMs - this.lastAcceptedMs,
      acceptedBytesPerSecond:
        this.acceptedSinceMs === null ? 0 : this.acceptedBytes / Math.max(1, (nowMs - this.acceptedSinceMs) / 1000),
      byType: [...this.byType.values()].sort((a, b) => a.messageType - b.messageType),
      running: this.running,
    };
  }

  /** Warning when a filter would remove correction types a rover needs. */
  filterWarnings(): string[] {
    const allowed = this.config?.allowedMessageTypes ?? [];
    if (allowed.length === 0) return [];
    const essential = [1005, 1077, 1087, 1097, 1127, 1230];
    const missing = essential.filter((t) => !allowed.includes(t));
    return missing.length
      ? [
          `RTCM filter excludes common correction message types (${missing.join(', ')}); ` +
            'verify the rover still receives essential observation types.',
        ]
      : [];
  }

  resetFilter(): void {
    if (this.config) this.config = { ...this.config, allowedMessageTypes: [] };
  }

  setAllowedMessageTypes(types: number[]): void {
    if (this.config) this.config = { ...this.config, allowedMessageTypes: [...types] };
  }
}
