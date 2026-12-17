import type {
  CalibrationState,
  CalibrationType,
  DiagnosticSeverity,
  LinkConnectionState,
  TransportType,
  VehicleKey,
} from '../../models/index.js';
import { BoundedRingBuffer } from '../../utilities/index.js';

export interface GcsEventMap {
  EngineStarted: { timestampMs: number };
  EngineStopped: { timestampMs: number };
  LinkConnected: { linkId: string; type: TransportType; timestampMs: number };
  LinkDisconnected: { linkId: string; type: TransportType; reason?: string; timestampMs: number };
  LinkStateChanged: { linkId: string; state: LinkConnectionState; error?: string; timestampMs: number };
  VehicleDiscovered: { vehicleKey: VehicleKey; linkId: string; systemId: number; componentId: number; autopilot: string; vehicleType: string; timestampMs: number };
  VehicleDisconnected: { vehicleKey: VehicleKey; reason: string; timestampMs: number };
  VehicleStateUpdated: { vehicleKey: VehicleKey; fields: string[]; timestampMs: number };
  TelemetryUpdated: { vehicleKey: VehicleKey; domain: string; sourceMessage: string; timestampMs: number };
  TelemetryStale: { vehicleKey: VehicleKey; domain: string; ageMs: number; timestampMs: number };
  ParameterUpdated: { vehicleKey: VehicleKey; name: string; value: number; paramType: number; timestampMs: number };
  CalibrationProgress: { sessionId: string; vehicleKey: VehicleKey; type: CalibrationType; state: CalibrationState; progressPct: number; message: string; timestampMs: number };
  CalibrationCompleted: { sessionId: string; vehicleKey: VehicleKey; type: CalibrationType; timestampMs: number };
  CalibrationFailed: { sessionId: string; vehicleKey: VehicleKey; type: CalibrationType; reason: string; timestampMs: number };
  CommandResult: { txId: string; vehicleKey: VehicleKey; command: number; resultCode: number; success: boolean; message: string; timestampMs: number };
  DiagnosticRaised: { vehicleKey: VehicleKey; severity: DiagnosticSeverity; code: string; source: 'firmware' | 'gcs'; message: string; timestampMs: number };
  LogRecordingStarted: { recordingId: string; vehicleKey?: VehicleKey; filePath: string; timestampMs: number };
  LogRecordingStopped: { recordingId: string; packetCount: number; byteCount: number; timestampMs: number };
}

export type GcsEventName = keyof GcsEventMap;

export type GcsEventEnvelope<K extends GcsEventName = GcsEventName> = {
  type: K;
  payload: GcsEventMap[K];
};

export type EventHandler<K extends GcsEventName> = (payload: GcsEventMap[K]) => void;

interface SubscriptionEntry {
  id: number;
  eventFilter: Set<GcsEventName> | null;
  queue: BoundedRingBuffer<GcsEventEnvelope>;
  handler: (envelope: GcsEventEnvelope) => void;
  closed: boolean;
  scheduled: boolean;
}

/**
 * Typed event bus with per-subscriber bounded queues, error isolation,
 * backpressure drop accounting, and deterministic cleanup.
 */
export class TypedEventBus {
  private readonly subscriptions = new Map<number, SubscriptionEntry>();
  private nextSubId = 1;
  private totalDropped = 0;

  constructor(private readonly defaultQueueCapacity = 4096) {}

  on<K extends GcsEventName>(
    event: K,
    handler: EventHandler<K>,
    options?: { capacity?: number; signal?: AbortSignal },
  ): () => void {
    return this.subscribe([event], (env) => handler(env.payload as GcsEventMap[K]), options);
  }

  subscribe(
    events: GcsEventName[] | null,
    handler: (envelope: GcsEventEnvelope) => void,
    options?: { capacity?: number; signal?: AbortSignal },
  ): () => void {
    const id = this.nextSubId++;
    const entry: SubscriptionEntry = {
      id,
      eventFilter: events ? new Set(events) : null,
      queue: new BoundedRingBuffer<GcsEventEnvelope>(options?.capacity ?? this.defaultQueueCapacity),
      handler,
      closed: false,
      scheduled: false,
    };
    this.subscriptions.set(id, entry);

    const unsubscribe = () => {
      entry.closed = true;
      entry.queue.clear();
      this.subscriptions.delete(id);
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        unsubscribe();
        return unsubscribe;
      }
      options.signal.addEventListener('abort', unsubscribe, { once: true });
    }

    return unsubscribe;
  }

  emit<K extends GcsEventName>(type: K, payload: GcsEventMap[K]): void {
    const envelope: GcsEventEnvelope<K> = { type, payload };
    for (const sub of this.subscriptions.values()) {
      if (sub.closed) continue;
      if (sub.eventFilter && !sub.eventFilter.has(type)) continue;

      const ok = sub.queue.push(envelope);
      if (!ok) {
        this.totalDropped++;
      }
      if (!sub.scheduled) {
        sub.scheduled = true;
        queueMicrotask(() => this.drainEntry(sub));
      }
    }
  }

  /**
   * Synchronous emission path used when immediate deterministic state listeners are required internally.
   */
  emitSync<K extends GcsEventName>(type: K, payload: GcsEventMap[K]): void {
    const envelope: GcsEventEnvelope<K> = { type, payload };
    for (const sub of this.subscriptions.values()) {
      if (sub.closed) continue;
      if (sub.eventFilter && !sub.eventFilter.has(type)) continue;
      try {
        sub.handler(envelope);
      } catch {
        // Listener error isolation
      }
    }
  }

  private drainEntry(sub: SubscriptionEntry): void {
    sub.scheduled = false;
    if (sub.closed) return;
    // Process up to 256 events per microtask slice to keep event loop responsive
    let processed = 0;
    while (!sub.closed && sub.queue.size > 0 && processed < 256) {
      const env = sub.queue.shift();
      if (!env) break;
      processed++;
      try {
        sub.handler(env);
      } catch {
        // Isolate subscriber exceptions
      }
    }
    if (!sub.closed && sub.queue.size > 0 && !sub.scheduled) {
      sub.scheduled = true;
      queueMicrotask(() => this.drainEntry(sub));
    }
  }

  getStats(): { subscriberCount: number; totalDropped: number } {
    return {
      subscriberCount: this.subscriptions.size,
      totalDropped: this.totalDropped,
    };
  }

  clearAll(): void {
    for (const sub of this.subscriptions.values()) {
      sub.closed = true;
      sub.queue.clear();
    }
    this.subscriptions.clear();
  }
}
