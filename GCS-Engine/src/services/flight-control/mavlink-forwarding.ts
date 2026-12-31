import crypto from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';

/**
 * Configurable MAVLink forwarding (Task 088).
 *
 * Forwards received MAVLink frames to explicitly authorized destinations.
 * Forwarding is read-only by default and always: inbound datagrams from a
 * forwarding destination are never fed into the vehicle link (no command
 * ingress). Loop prevention combines a hop token, self/ingress host:port
 * rejection, and a short-lived duplicate frame signature window.
 * Throughput statistics report frames/sec and bytes/sec over a rolling window.
 */
export interface ForwardDestination {
  id: string;
  host: string;
  port: number;
  authorized: boolean;
  /** Message-name allow-list; empty = forward all. */
  messageFilter: string[];
}

export interface ForwardEndpoint {
  host: string;
  port: number;
}

export interface ForwardOptions {
  fromHost?: string;
  fromPort?: number;
  nowMs?: number;
}

export interface ForwardStats {
  forwarded: number;
  bytesForwarded: number;
  framesPerSecond: number;
  bytesPerSecond: number;
  droppedUnauthorized: number;
  droppedFiltered: number;
  droppedLoop: number;
  droppedDuplicate: number;
  droppedIngress: number;
  destinations: Array<ForwardDestination & { running: boolean }>;
}

export const FORWARD_LOOP_TOKEN = Buffer.from('AEROVHYN-FWD1');

const DEFAULT_DEDUP_WINDOW_MS = 500;
const DEFAULT_RATE_WINDOW_MS = 5000;
const MAX_DEDUP_ENTRIES = 2048;

function normalizeHost(host: string): string {
  return host.trim().toLowerCase();
}

function sameEndpoint(a: ForwardEndpoint, b: ForwardEndpoint): boolean {
  return a.port === b.port && normalizeHost(a.host) === normalizeHost(b.host);
}

export class MavlinkForwarder {
  private readonly destinations = new Map<string, ForwardDestination>();
  private readonly selfEndpoints: ForwardEndpoint[] = [];
  private readonly recentSignatures = new Map<string, number>();
  private readonly throughputSamples: Array<{ atMs: number; bytes: number }> = [];
  private sockets = new Map<string, Socket>();
  private forwarded = 0;
  private bytesForwarded = 0;
  private droppedUnauthorized = 0;
  private droppedFiltered = 0;
  private droppedLoop = 0;
  private droppedDuplicate = 0;
  private droppedIngress = 0;
  private readonly dedupWindowMs: number;
  private readonly rateWindowMs: number;

  constructor(opts: { dedupWindowMs?: number; rateWindowMs?: number } = {}) {
    this.dedupWindowMs = opts.dedupWindowMs ?? DEFAULT_DEDUP_WINDOW_MS;
    this.rateWindowMs = opts.rateWindowMs ?? DEFAULT_RATE_WINDOW_MS;
  }

  /** Register local ingress/self endpoints so frames are never looped back to them. */
  setSelfEndpoints(endpoints: readonly ForwardEndpoint[]): void {
    this.selfEndpoints.length = 0;
    for (const ep of endpoints) {
      if (!ep.host.trim() || !Number.isInteger(ep.port) || ep.port < 1 || ep.port > 65535) continue;
      this.selfEndpoints.push({ host: normalizeHost(ep.host), port: ep.port });
    }
  }

  addDestination(dest: ForwardDestination): ForwardDestination {
    if (!dest.authorized)
      throw new Error('Forwarding destination requires explicit authorization');
    if (!dest.id.trim())
      throw new Error('Forwarding destination id is required');
    if (!dest.host.trim())
      throw new Error('Forwarding destination host is required');
    if (!Number.isInteger(dest.port) || dest.port < 1 || dest.port > 65535)
      throw new Error('Invalid forwarding destination port');
    const normalized: ForwardEndpoint = { host: normalizeHost(dest.host), port: dest.port };
    if (this.selfEndpoints.some((ep) => sameEndpoint(ep, normalized))) {
      throw new Error('Forwarding destination cannot match a local ingress endpoint (loop prevention)');
    }
    const stored: ForwardDestination = {
      ...dest,
      id: dest.id.trim(),
      host: dest.host.trim(),
      messageFilter: [...dest.messageFilter],
    };
    this.destinations.set(stored.id, stored);
    return stored;
  }

  removeDestination(id: string): void {
    const socket = this.sockets.get(id);
    socket?.close();
    this.sockets.delete(id);
    this.destinations.delete(id);
  }

  listDestinations(): ForwardDestination[] {
    return [...this.destinations.values()];
  }

  startDestination(id: string): void {
    const dest = this.destinations.get(id);
    if (!dest) throw new Error(`Unknown forwarding destination: ${id}`);
    if (!dest.authorized) throw new Error('Forwarding destination is not authorized');
    if (this.sockets.has(id)) return;
    this.sockets.set(id, createSocket('udp4'));
  }

  stopDestination(id: string): void {
    this.sockets.get(id)?.close();
    this.sockets.delete(id);
  }

  stopAll(): void {
    for (const id of [...this.sockets.keys()]) this.stopDestination(id);
  }

  private pruneSignatures(nowMs: number): void {
    for (const [sig, atMs] of this.recentSignatures) {
      if (nowMs - atMs >= this.dedupWindowMs) this.recentSignatures.delete(sig);
    }
  }

  private pruneThroughput(nowMs: number): void {
    const cutoff = nowMs - this.rateWindowMs;
    while (this.throughputSamples.length > 0 && this.throughputSamples[0]!.atMs < cutoff) {
      this.throughputSamples.shift();
    }
  }

  /**
   * Forward one frame. `sink` is injected for tests; production uses the
   * per-destination UDP socket. Returns destinations actually sent to.
   */
  async forward(
    frame: Uint8Array,
    messageName: string,
    sink?: (dest: ForwardDestination, payload: Uint8Array) => Promise<void>,
    options: ForwardOptions = {},
  ): Promise<string[]> {
    const nowMs = options.nowMs ?? Date.now();
    const frameBuf = Buffer.from(frame);
    if (frameBuf.includes(FORWARD_LOOP_TOKEN)) {
      this.droppedLoop++;
      return [];
    }

    const fromEp =
      options.fromHost && options.fromPort !== undefined
        ? { host: normalizeHost(options.fromHost), port: options.fromPort }
        : null;
    if (fromEp && this.selfEndpoints.some((ep) => sameEndpoint(ep, fromEp))) {
      this.droppedLoop++;
      return [];
    }

    if (this.dedupWindowMs > 0) {
      this.pruneSignatures(nowMs);
      const sig = crypto
        .createHash('sha256')
        .update(messageName)
        .update('\0')
        .update(frameBuf)
        .digest('hex');
      const seenAt = this.recentSignatures.get(sig);
      if (seenAt !== undefined && nowMs - seenAt < this.dedupWindowMs) {
        this.droppedDuplicate++;
        this.droppedLoop++;
        return [];
      }
      if (this.recentSignatures.size >= MAX_DEDUP_ENTRIES) {
        const oldest = this.recentSignatures.keys().next().value;
        if (oldest !== undefined) this.recentSignatures.delete(oldest);
      }
      this.recentSignatures.set(sig, nowMs);
    }

    const sent: string[] = [];
    const payload = Buffer.concat([frameBuf, FORWARD_LOOP_TOKEN]);
    for (const dest of this.destinations.values()) {
      if (!dest.authorized) {
        this.droppedUnauthorized++;
        continue;
      }
      if (fromEp && sameEndpoint(fromEp, dest)) {
        this.droppedLoop++;
        continue;
      }
      if (this.selfEndpoints.some((ep) => sameEndpoint(ep, dest))) {
        this.droppedLoop++;
        continue;
      }
      if (dest.messageFilter.length > 0 && !dest.messageFilter.includes(messageName)) {
        this.droppedFiltered++;
        continue;
      }
      if (sink) {
        await sink(dest, payload);
      } else {
        const socket = this.sockets.get(dest.id);
        if (!socket) continue;
        await new Promise<void>((resolve, reject) =>
          socket.send(payload, dest.port, dest.host, (e) => (e ? reject(e) : resolve())),
        );
      }
      this.forwarded++;
      this.bytesForwarded += payload.length;
      this.throughputSamples.push({ atMs: nowMs, bytes: payload.length });
      sent.push(dest.id);
    }
    this.pruneThroughput(nowMs);
    return sent;
  }

  /** Command ingress from a forwarding destination is always rejected. */
  handleIngress(_frame: Uint8Array): boolean {
    this.droppedIngress++;
    return false;
  }

  stats(nowMs = Date.now()): ForwardStats {
    this.pruneThroughput(nowMs);
    const windowSec = Math.max(0.001, this.rateWindowMs / 1000);
    const windowBytes = this.throughputSamples.reduce((sum, s) => sum + s.bytes, 0);
    return {
      forwarded: this.forwarded,
      bytesForwarded: this.bytesForwarded,
      framesPerSecond: Number((this.throughputSamples.length / windowSec).toFixed(2)),
      bytesPerSecond: Number((windowBytes / windowSec).toFixed(2)),
      droppedUnauthorized: this.droppedUnauthorized,
      droppedFiltered: this.droppedFiltered,
      droppedLoop: this.droppedLoop,
      droppedDuplicate: this.droppedDuplicate,
      droppedIngress: this.droppedIngress,
      destinations: [...this.destinations.values()].map((d) => ({
        ...d,
        running: this.sockets.has(d.id),
      })),
    };
  }
}
