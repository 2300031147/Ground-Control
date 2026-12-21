import { setTimeout as sleep } from 'node:timers/promises';
import type { ManagedService, TaskScheduler, TypedEventBus } from '../../core/index.js';
import type { ServiceHealth, VehicleKey } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import type { VehicleRegistry, VehicleTelemetrySnapshot } from '../../vehicle/index.js';
import { applyTelemetryPacket } from './normalizer.js';

export interface TelemetrySubscriptionOptions {
  maxHz?: number;
  requestedStreams?: Array<{ msgId: number; hz: number; priority?: 'essential' | 'normal' }>;
  signal?: AbortSignal;
}

export interface RateStatusEntry {
  msgId: number;
  msgName: string;
  requestedHz: number;
  effectiveHz: number;
  observedHz: number;
  priority: 'essential' | 'normal';
}

interface ActiveSub {
  id: number;
  vehicleKey: VehicleKey;
  maxHz: number;
  minIntervalMs: number;
  lastDeliveredMs: number;
  streams: Array<{ msgId: number; hz: number; priority: 'essential' | 'normal' }>;
  handler: (snapshot: VehicleTelemetrySnapshot) => void;
  closed: boolean;
  pendingDelivery: boolean;
}

export class TelemetryService implements ManagedService {
  public readonly name = 'telemetry';
  private readonly subs = new Map<number, ActiveSub>();
  private readonly rateRequests = new Map<
    string,
    {
      vehicleKey: VehicleKey;
      msgId: number;
      requestedHz: number;
      effectiveHz: number;
      priority: 'essential' | 'normal';
    }
  >();
  private readonly rxTimestamps = new Map<string, number[]>();
  private readonly startup = new Map<VehicleKey, AbortController>();
  private unsubDisconnect?: () => void;
  private nextSubId = 1;
  private unsubPacket: (() => void) | null = null;
  private unsubDiscovered: (() => void) | null = null;

  constructor(
    private readonly router: MavlinkRouter,
    private readonly vehicles: VehicleRegistry,
    private readonly eventBus: TypedEventBus,
    private readonly scheduler: TaskScheduler,
    private readonly options: {
      maxLinkBandwidthBps: number;
      staleThresholdMs: number;
      isSerial: (id: string) => boolean;
      requestVersion: (id: string, sys: number, comp: number) => Promise<void>;
    },
  ) {}

  start(): void {
    if (!this.unsubPacket) {
      this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
        const key: VehicleKey = `${linkId}:${packet.sysId}:${packet.compId}`;
        const session = this.vehicles.findSession(key);
        if (!session) return;

        // Track observed message rate
        const rateKey = `${key}:${packet.msgId}`;
        let stamps = this.rxTimestamps.get(rateKey);
        if (!stamps) {
          stamps = [];
          this.rxTimestamps.set(rateKey, stamps);
        }
        stamps.push(packet.receivedAtMs);
        while (stamps.length > 0 && packet.receivedAtMs - stamps[0]! > 2000) {
          stamps.shift();
        }

        const domain = applyTelemetryPacket(session, packet);
        if (domain) {
          this.eventBus.emit('TelemetryUpdated', {
            vehicleKey: key,
            domain,
            sourceMessage: packet.msgName,
            timestampMs: packet.receivedAtMs,
          });
          this.notifySubscribers(key, packet.receivedAtMs);
        }
      });
    }

    if (!this.unsubDiscovered) {
      this.unsubDiscovered = this.eventBus.on('VehicleDiscovered', ({ vehicleKey }) => {
        const id = this.vehicles.findSession(vehicleKey)?.identity;
        if (
          !id ||
          id.componentId !== 1 ||
          ![3, 12].includes(id.autopilotCode) ||
          !this.options.isSerial(id.linkId)
        ) {
          void this.restoreRates(vehicleKey);
          return;
        }
        this.startup.get(vehicleKey)?.abort();
        const controller = new AbortController();
        this.startup.set(vehicleKey, controller);
        void this.startMeasurements(vehicleKey, controller.signal).finally(() => {
          if (this.startup.get(vehicleKey) === controller) this.startup.delete(vehicleKey);
        });
      });
      this.unsubDisconnect = this.eventBus.on('VehicleDisconnected', ({ vehicleKey }) => {
        this.startup.get(vehicleKey)?.abort();
      });
    }

    this.scheduler.scheduleInterval('telemetry-stale-check', 1000, () => {
      const now = Date.now();
      for (const summary of this.vehicles.listVehicles()) {
        if (summary.connectionStatus === 'disconnected') continue;
        const session = this.vehicles.findSession(summary.identity.vehicleKey);
        if (!session) continue;
        const att = session.state.attitude;
        if (att.receivedAtMs > 0 && now - att.receivedAtMs > this.options.staleThresholdMs) {
          this.eventBus.emit('TelemetryStale', {
            vehicleKey: summary.identity.vehicleKey,
            domain: 'attitude',
            ageMs: now - att.receivedAtMs,
            timestampMs: now,
          });
        }
      }
    });
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    this.unsubDiscovered?.();
    this.unsubDiscovered = null;
    this.unsubDisconnect?.();
    for (const pending of this.startup.values()) pending.abort();
    this.startup.clear();
    this.scheduler.cancel('telemetry-stale-check');
    for (const sub of this.subs.values()) sub.closed = true;
    this.subs.clear();
  }

  getSnapshot(vehicleKey: VehicleKey): VehicleTelemetrySnapshot {
    return this.vehicles.getSession(vehicleKey).state.snapshot();
  }

  subscribeTelemetry(
    vehicleKey: VehicleKey,
    options: TelemetrySubscriptionOptions,
    handler: (snapshot: VehicleTelemetrySnapshot) => void,
  ): () => void {
    this.vehicles.getSession(vehicleKey);
    const id = this.nextSubId++;
    const maxHz = Math.max(0.5, Math.min(100, options.maxHz ?? 10));
    const streams = (options.requestedStreams ?? []).map((s) => ({
      msgId: s.msgId,
      hz: s.hz,
      priority: s.priority ?? ('normal' as const),
    }));

    const sub: ActiveSub = {
      id,
      vehicleKey,
      maxHz,
      minIntervalMs: Math.floor(1000 / maxHz),
      lastDeliveredMs: 0,
      streams,
      handler,
      closed: false,
      pendingDelivery: false,
    };
    this.subs.set(id, sub);

    for (const st of streams) {
      void this.reconcileStreamRate(vehicleKey, st.msgId);
    }

    const unsub = () => {
      sub.closed = true;
      this.subs.delete(id);
      for (const st of streams) {
        void this.reconcileStreamRate(vehicleKey, st.msgId);
      }
    };

    if (options.signal) {
      if (options.signal.aborted) unsub();
      else options.signal.addEventListener('abort', unsub, { once: true });
    }
    return unsub;
  }

  async requestRate(
    vehicleKey: VehicleKey,
    msgId: number,
    hz: number,
    priority: 'essential' | 'normal' = 'normal',
  ): Promise<RateStatusEntry> {
    this.vehicles.getSession(vehicleKey);
    const cappedHz = Math.max(0, Math.min(50, hz));
    const effectiveHz = this.applyBandwidthBudget(vehicleKey, msgId, cappedHz, priority);
    const rk = `${vehicleKey}:${msgId}`;
    const prev = this.rateRequests.get(rk);

    if (!prev || prev.effectiveHz !== effectiveHz) {
      await this.sendRateCommand(vehicleKey, msgId, effectiveHz);
    }

    this.rateRequests.set(rk, { vehicleKey, msgId, requestedHz: cappedHz, effectiveHz, priority });
    const def = this.router.dialects.getMessageById(msgId);
    return {
      msgId,
      msgName: def?.name ?? `MSG_${msgId}`,
      requestedHz: cappedHz,
      effectiveHz,
      observedHz: this.getObservedHz(vehicleKey, msgId),
      priority,
    };
  }

  getRateStatus(vehicleKey: VehicleKey): RateStatusEntry[] {
    this.vehicles.getSession(vehicleKey);
    const out: RateStatusEntry[] = [];
    for (const req of this.rateRequests.values()) {
      if (req.vehicleKey !== vehicleKey) continue;
      const def = this.router.dialects.getMessageById(req.msgId);
      out.push({
        msgId: req.msgId,
        msgName: def?.name ?? `MSG_${req.msgId}`,
        requestedHz: req.requestedHz,
        effectiveHz: req.effectiveHz,
        observedHz: this.getObservedHz(vehicleKey, req.msgId),
        priority: req.priority,
      });
    }
    return out;
  }

  private getObservedHz(vehicleKey: VehicleKey, msgId: number): number {
    const stamps = this.rxTimestamps.get(`${vehicleKey}:${msgId}`);
    if (!stamps || stamps.length < 2) return 0;
    const now = Date.now();
    const recent = stamps.filter((t) => now - t <= 2000);
    if (recent.length < 2) return 0;
    const spanSec = Math.max(0.1, (recent[recent.length - 1]! - recent[0]!) / 1000);
    return Number(((recent.length - 1) / spanSec).toFixed(2));
  }

  private applyBandwidthBudget(
    vehicleKey: VehicleKey,
    msgId: number,
    requestedHz: number,
    priority: 'essential' | 'normal',
  ): number {
    if (priority === 'essential' || requestedHz <= 0) return requestedHz;
    // Rough conservative estimate: 60 bytes avg MAVLink frame. Reserve 30% for heartbeat & transactions.
    const usableBps = this.options.maxLinkBandwidthBps * 0.7;
    const maxMsgsPerSec = Math.max(10, Math.floor(usableBps / 60));
    const currentNonEssential = [...this.rateRequests.values()]
      .filter((r) => r.vehicleKey === vehicleKey && r.msgId !== msgId && r.priority === 'normal')
      .reduce((sum, r) => sum + r.effectiveHz, 0);
    if (currentNonEssential + requestedHz > maxMsgsPerSec) {
      return Math.max(1, Math.min(requestedHz, Math.floor(maxMsgsPerSec / 4)));
    }
    return requestedHz;
  }

  private async reconcileStreamRate(vehicleKey: VehicleKey, msgId: number): Promise<void> {
    let maxReq = 0;
    let priority: 'essential' | 'normal' = 'normal';
    for (const sub of this.subs.values()) {
      if (sub.closed || sub.vehicleKey !== vehicleKey) continue;
      for (const s of sub.streams) {
        if (s.msgId === msgId) {
          if (s.hz > maxReq) maxReq = s.hz;
          if (s.priority === 'essential') priority = 'essential';
        }
      }
    }
    if (maxReq > 0) {
      await this.requestRate(vehicleKey, msgId, maxReq, priority).catch(() => {});
    }
  }

  // Serial devices may start in heartbeat-only mode. Pace requests on narrow radio links.
  private async startMeasurements(key: VehicleKey, signal: AbortSignal) {
    const session = this.vehicles.findSession(key);
    if (!session) return;
    const id = session.identity;
    const active = () =>
      !signal.aborted && session.connectionStatus === 'connected' && Date.now() - session.lastHeartbeatAtMs < 3000;
    const pause = (ms = 100) => sleep(ms, undefined, { signal, ref: false }).catch(() => {});
    const defaults = new Map<number, number>([
      [30, 4],
      [1, 1],
      [24, 1],
      [33, 1],
      [74, 2],
      [147, 1],
      [65, 2],
      [116, 3],
      [27, 2],
      [29, 2],
      [241, 1],
      [id.autopilotCode === 3 ? 193 : 230, 1],
      [245, 1],
      [125, 1],
      [83, 2],
    ]);
    for (const r of this.rateRequests.values()) if (r.vehicleKey === key) defaults.set(r.msgId, r.requestedHz);
    if (!active()) return;
    await this.options.requestVersion(id.linkId, id.systemId, id.componentId).catch(() => {});
    for (const [msgId, hz] of defaults) {
      await pause();
      if (!active()) return;
      const current = this.rateRequests.get(key + ':' + msgId);
      if (!current) await this.requestRate(key, msgId, hz).catch(() => {});
      else if (current.effectiveHz > 0)
        await this.sendRateCommand(key, msgId, current.effectiveHz).catch(() => {});
    }
    // A successful serial write is not evidence of receipt. Retry missing core streams only.
    for (const delay of [3500, 8000]) {
      await pause(delay);
      for (const msgId of [30, 1, 24, 33, 74, 147, 65]) {
        if (!active()) return;
        const rk = key + ':' + msgId;
        if (Date.now() - (this.rxTimestamps.get(rk)?.at(-1) ?? 0) < 3000) continue;
        const current = this.rateRequests.get(rk);
        if (!current) await this.requestRate(key, msgId, defaults.get(msgId)!).catch(() => {});
        else if (current.effectiveHz >= 1)
          await this.sendRateCommand(key, msgId, current.effectiveHz).catch(() => {});
        await pause();
      }
    }
  }

  private async restoreRates(vehicleKey: VehicleKey): Promise<void> {
    for (const req of this.rateRequests.values()) {
      if (req.vehicleKey === vehicleKey && req.effectiveHz > 0) {
        await this.sendRateCommand(vehicleKey, req.msgId, req.effectiveHz).catch(() => {});
      }
    }
  }

  private async sendRateCommand(vehicleKey: VehicleKey, msgId: number, hz: number): Promise<void> {
    const session = this.vehicles.findSession(vehicleKey);
    if (!session) return;
    const intervalUs = hz <= 0 ? -1 : Math.round(1_000_000 / hz);

    if (session.adapter.supportsMessageIntervalCommand()) {
      await this.router.sendMessage(session.identity.linkId, 'COMMAND_LONG', {
        target_system: session.identity.systemId,
        target_component: session.identity.componentId,
        command: 511, // MAV_CMD_SET_MESSAGE_INTERVAL
        confirmation: 0,
        param1: msgId,
        param2: intervalUs,
      });
    }

    if (session.adapter.supportsRequestDataStream() && hz > 0) {
      // Also configure legacy stream group for older ArduPilot stacks when requested
      const streamId = msgId === 30 ? 10 : msgId === 33 ? 6 : 0; // EXTRA1 / POSITION / ALL
      if (streamId > 0) {
        await this.router.sendMessage(session.identity.linkId, 'REQUEST_DATA_STREAM', {
          target_system: session.identity.systemId,
          target_component: session.identity.componentId,
          req_stream_id: streamId,
          req_message_rate: Math.max(1, Math.round(hz)),
          start_stop: 1,
        });
      }
    }
  }

  private notifySubscribers(vehicleKey: VehicleKey, nowMs: number): void {
    for (const sub of this.subs.values()) {
      if (sub.closed || sub.vehicleKey !== vehicleKey || sub.pendingDelivery) continue;
      if (nowMs - sub.lastDeliveredMs < sub.minIntervalMs) continue;
      sub.pendingDelivery = true;
      queueMicrotask(() => {
        sub.pendingDelivery = false;
        if (sub.closed) return;
        const session = this.vehicles.findSession(vehicleKey);
        if (!session) return;
        sub.lastDeliveredMs = Date.now();
        try {
          sub.handler(session.state.snapshot(sub.lastDeliveredMs));
        } catch {
          // Slow/faulty consumer isolation
        }
      });
    }
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `${this.subs.size} telemetry subscribers, ${this.rateRequests.size} scheduled rates`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
