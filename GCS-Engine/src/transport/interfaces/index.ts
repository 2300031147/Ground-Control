import type { LinkConfig, LinkConnectionState, LinkStats, TransportType } from '../../models/index.js';

export interface SerialDeviceInfo {
  path: string;
  manufacturer?: string;
  friendlyName?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
  pnpId?: string;
  /** USB topology location (Linux sysfs hub/port path, e.g. '1-1.2'); stable across mode changes on the same physical port. */
  locationId?: string;
}

export interface TransportCallbacks {
  onData: (linkId: string, data: Uint8Array, receivedAtMs: number) => void;
  onStateChange: (linkId: string, state: LinkConnectionState, error?: string) => void;
}

export interface TransportLink {
  readonly id: string;
  readonly type: TransportType;
  readonly config: LinkConfig;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(data: Uint8Array): Promise<void>;
  getState(): LinkConnectionState;
  getStats(): LinkStats;
  recordProtocolMetrics(malformedDelta: number, crcErrorDelta: number): void;
  updateLatencyEstimate(latencyMs: number): void;
}

/**
 * Rolling 1-second throughput estimator + cumulative link counters.
 */
export class LinkStatsTracker {
  private bytesReceived = 0;
  private bytesSent = 0;
  private packetsReceived = 0;
  private packetsSent = 0;
  private malformedFrames = 0;
  private crcErrors = 0;
  private reconnectCount = 0;
  private lastActivityAtMs: number | null = null;
  private estimatedLatencyMs: number | null = null;
  private lastError: string | null = null;

  private windowStartMs = Date.now();
  private windowRxBytes = 0;
  private windowTxBytes = 0;
  private rxBytesPerSec = 0;
  private txBytesPerSec = 0;

  constructor(
    private readonly linkId: string,
    private readonly type: TransportType,
  ) {}

  private rollWindow(now: number): void {
    const elapsed = now - this.windowStartMs;
    if (elapsed >= 1000) {
      this.rxBytesPerSec = Math.round((this.windowRxBytes * 1000) / elapsed);
      this.txBytesPerSec = Math.round((this.windowTxBytes * 1000) / elapsed);
      this.windowRxBytes = 0;
      this.windowTxBytes = 0;
      this.windowStartMs = now;
    }
  }

  onBytesReceived(len: number, now = Date.now()): void {
    this.rollWindow(now);
    this.bytesReceived += len;
    this.packetsReceived += 1;
    this.windowRxBytes += len;
    this.lastActivityAtMs = now;
  }

  onBytesSent(len: number, now = Date.now()): void {
    this.rollWindow(now);
    this.bytesSent += len;
    this.packetsSent += 1;
    this.windowTxBytes += len;
    this.lastActivityAtMs = now;
  }

  onReconnect(): void {
    this.reconnectCount += 1;
  }

  onError(err: string | null): void {
    this.lastError = err;
  }

  recordProtocolMetrics(malformedDelta: number, crcErrorDelta: number): void {
    this.malformedFrames += malformedDelta;
    this.crcErrors += crcErrorDelta;
  }

  updateLatencyEstimate(latencyMs: number): void {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) return;
    this.estimatedLatencyMs =
      this.estimatedLatencyMs === null ? latencyMs : this.estimatedLatencyMs * 0.8 + latencyMs * 0.2;
  }

  snapshot(state: LinkConnectionState): LinkStats {
    this.rollWindow(Date.now());
    return {
      linkId: this.linkId,
      type: this.type,
      state,
      bytesReceived: this.bytesReceived,
      bytesSent: this.bytesSent,
      packetsReceived: this.packetsReceived,
      packetsSent: this.packetsSent,
      rxBytesPerSec: this.rxBytesPerSec,
      txBytesPerSec: this.txBytesPerSec,
      malformedFrames: this.malformedFrames,
      crcErrors: this.crcErrors,
      reconnectCount: this.reconnectCount,
      lastActivityAtMs: this.lastActivityAtMs,
      estimatedLatencyMs: this.estimatedLatencyMs,
      lastError: this.lastError,
    };
  }
}
