import type { ManagedService, TypedEventBus } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';

export interface WireParamValue {
  rawValue?: Uint8Array;
  name: string;
  value: number;
  wireType: number;
  index: number;
  count: number;
}

export interface ParamSyncResult {
  totalExpected: number;
  receivedCount: number;
  missingIndices: number[];
  complete: boolean;
  params: WireParamValue[];
}

export interface WireExtParamValue {
  name: string;
  value: string;
  wireType: number;
  index: number;
  count: number;
}

export interface ExtParamAckResult {
  name: string;
  value: string;
  wireType: number;
  result: number;
  accepted: boolean;
}

export class ParameterMicroservice implements ManagedService {
  public readonly name = 'ms-parameters';
  private unsubPacket: (() => void) | null = null;
  private readonly packetListeners = new Set<(vehicleKey: VehicleKey, param: WireParamValue) => void>();
  private readonly extValueListeners = new Set<(vehicleKey: VehicleKey, param: WireExtParamValue) => void>();
  private readonly extAckListeners = new Set<(vehicleKey: VehicleKey, ack: ExtParamAckResult) => void>();

  constructor(
    private readonly router: MavlinkRouter,
    private readonly eventBus: TypedEventBus,
  ) {}

  start(): void {
    if (this.unsubPacket) return;
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      const key: VehicleKey = `${linkId}:${packet.sysId}:${packet.compId}`;
      if (packet.msgName === 'PARAM_VALUE') {
        const val = this.extractParamValue(packet);
        this.eventBus.emit('ParameterUpdated', {
          vehicleKey: key,
          name: val.name,
          value: val.value,
          paramType: val.wireType,
          timestampMs: packet.receivedAtMs,
        });
        for (const l of this.packetListeners) {
          try {
            l(key, val);
          } catch {}
        }
      } else if (packet.msgName === 'PARAM_EXT_VALUE') {
        const val: WireExtParamValue = {
          name: String(packet.fields.param_id ?? '').replace(/\0+$/, ''),
          value: String(packet.fields.param_value ?? '').replace(/\0+$/, ''),
          wireType: Number(packet.fields.param_type ?? 11),
          index: Number(packet.fields.param_index ?? 0),
          count: Number(packet.fields.param_count ?? 0),
        };
        for (const l of this.extValueListeners) {
          try {
            l(key, val);
          } catch {}
        }
      } else if (packet.msgName === 'PARAM_EXT_ACK') {
        const result = Number(packet.fields.param_result ?? 2);
        const ack: ExtParamAckResult = {
          name: String(packet.fields.param_id ?? '').replace(/\0+$/, ''),
          value: String(packet.fields.param_value ?? '').replace(/\0+$/, ''),
          wireType: Number(packet.fields.param_type ?? 11),
          result,
          accepted: result === 0,
        };
        for (const l of this.extAckListeners) {
          try {
            l(key, ack);
          } catch {}
        }
      }
    });
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    this.packetListeners.clear();
    this.extValueListeners.clear();
    this.extAckListeners.clear();
  }

  private extractParamValue(pkt: ParsedMavlinkPacket): WireParamValue {
    return {
      name: String(pkt.fields.param_id ?? '').replace(/\0+$/, ''),
      rawValue: pkt.payload.slice(0, 4),
      value: Number(pkt.fields.param_value ?? 0),
      wireType: Number(pkt.fields.param_type ?? 9),
      index: Number(pkt.fields.param_index ?? 0),
      count: Number(pkt.fields.param_count ?? 0),
    };
  }

  async syncAll(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    timeoutMs?: number;
    maxMissingRetries?: number;
    signal?: AbortSignal;
  }): Promise<ParamSyncResult> {
    const receivedByIdx = new Map<number, WireParamValue>();
    let totalExpected = 0;
    let lastProgressAt = Date.now();

    const listener = (key: VehicleKey, p: WireParamValue) => {
      if (key !== opts.vehicleKey) return;
      // Unindexed broadcasts (65535) must not count toward a list download.
      if (p.count <= 0 || p.index >= p.count) return;
      totalExpected = p.count;
      receivedByIdx.set(p.index, p);
      lastProgressAt = Date.now();
    };
    this.packetListeners.add(listener);

    try {
      await this.router.sendMessage(opts.linkId, 'PARAM_REQUEST_LIST', {
        target_system: opts.targetSystem,
        target_component: opts.targetComponent,
      });

      const overallDeadline = Date.now() + (opts.timeoutMs ?? 8000);
      const stallMs = 250;
      let missingRetries = 0;
      const maxMissingRetries = opts.maxMissingRetries ?? 3;

      while (Date.now() < overallDeadline) {
        if (opts.signal?.aborted) {
          throw new GcsError('CANCELLED', 'Parameter sync cancelled');
        }
        if (totalExpected > 0 && receivedByIdx.size >= totalExpected) {
          break;
        }
        // If stream stalled and we know missing indices, request them individually
        if (totalExpected > 0 && Date.now() - lastProgressAt >= stallMs && missingRetries < maxMissingRetries) {
          missingRetries++;
          const missing = this.computeMissing(totalExpected, receivedByIdx);
          for (const idx of missing.slice(0, 16)) {
            await this.router.sendMessage(opts.linkId, 'PARAM_REQUEST_READ', {
              target_system: opts.targetSystem,
              target_component: opts.targetComponent,
              param_id: '',
              param_index: idx,
            });
          }
          lastProgressAt = Date.now();
        }
        await new Promise((r) => setTimeout(r, 20));
      }

      const missingIndices = totalExpected > 0 ? this.computeMissing(totalExpected, receivedByIdx) : [];
      return {
        totalExpected,
        receivedCount: receivedByIdx.size,
        missingIndices,
        complete: totalExpected > 0 && missingIndices.length === 0,
        params: [...receivedByIdx.values()].sort((a, b) => a.index - b.index),
      };
    } finally {
      this.packetListeners.delete(listener);
    }
  }

  async readParameter(opts: {
    vehicleKey: VehicleKey; linkId: string; targetSystem: number; targetComponent: number; name: string;
  }): Promise<WireParamValue> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.packetListeners.delete(listener);
      };
      const listener = (key: VehicleKey, value: WireParamValue) => {
        if (key !== opts.vehicleKey || value.name !== opts.name) return;
        cleanup();
        resolve(value);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new GcsError('TIMEOUT', 'No response for ' + opts.name));
      }, 3000);
      this.packetListeners.add(listener);
      this.router.sendMessage(opts.linkId, 'PARAM_REQUEST_READ', {
        target_system: opts.targetSystem, target_component: opts.targetComponent,
        param_id: opts.name, param_index: -1,
      }).catch(error => { cleanup(); reject(error); });
    });
  }

  async setParameter(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    name: string;
    wireValue: number | Uint8Array;
    wireType: number;
    timeoutMs?: number;
  }): Promise<WireParamValue> {
    return new Promise<WireParamValue>((resolve, reject) => {
      const timeoutMs = opts.timeoutMs ?? 2000;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.packetListeners.delete(listener);
        reject(new GcsError('TIMEOUT', `PARAM_SET confirmation timed out for ${opts.name}`));
      }, timeoutMs);
      timer.unref?.();

      const listener = (key: VehicleKey, p: WireParamValue) => {
        if (done || key !== opts.vehicleKey || p.name !== opts.name) return;
        done = true;
        clearTimeout(timer);
        this.packetListeners.delete(listener);
        resolve(p);
      };
      this.packetListeners.add(listener);

      this.router
        .sendMessage(opts.linkId, 'PARAM_SET', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          param_id: opts.name,
          param_value: opts.wireValue,
          param_type: opts.wireType,
        })
        .catch((err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.packetListeners.delete(listener);
          reject(err);
        });
    });
  }

  async syncExtendedAll(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    timeoutMs?: number;
  }): Promise<{ totalExpected: number; complete: boolean; params: WireExtParamValue[] }> {
    const received = new Map<number, WireExtParamValue>();
    let totalExpected = 0;
    const listener = (key: VehicleKey, p: WireExtParamValue) => {
      if (key !== opts.vehicleKey) return;
      // Unindexed broadcasts (65535) must not count toward a list download.
      if (p.count <= 0 || p.index >= p.count) return;
      totalExpected = p.count;
      received.set(p.index, p);
    };
    this.extValueListeners.add(listener);
    try {
      await this.router.sendMessage(opts.linkId, 'PARAM_EXT_REQUEST_LIST', {
        target_system: opts.targetSystem,
        target_component: opts.targetComponent,
      });
      const deadline = Date.now() + (opts.timeoutMs ?? 4000);
      while (Date.now() < deadline) {
        if (totalExpected > 0 && received.size >= totalExpected) break;
        await new Promise((r) => setTimeout(r, 15));
      }
      return {
        totalExpected,
        complete: totalExpected > 0 && received.size >= totalExpected,
        params: [...received.values()].sort((a, b) => a.index - b.index),
      };
    } finally {
      this.extValueListeners.delete(listener);
    }
  }

  async setExtendedParameter(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    name: string;
    value: string;
    wireType?: number;
    timeoutMs?: number;
  }): Promise<ExtParamAckResult> {
    return new Promise<ExtParamAckResult>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.extAckListeners.delete(listener);
        reject(new GcsError('TIMEOUT', `PARAM_EXT_SET timed out for ${opts.name}`));
      }, opts.timeoutMs ?? 2000);
      timer.unref?.();

      const listener = (key: VehicleKey, ack: ExtParamAckResult) => {
        if (done || key !== opts.vehicleKey || ack.name !== opts.name) return;
        if (ack.result === 3) return; // PARAM_ACK_IN_PROGRESS
        done = true;
        clearTimeout(timer);
        this.extAckListeners.delete(listener);
        resolve(ack);
      };
      this.extAckListeners.add(listener);

      this.router
        .sendMessage(opts.linkId, 'PARAM_EXT_SET', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          param_id: opts.name,
          param_value: opts.value,
          param_type: opts.wireType ?? 11,
        })
        .catch((err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.extAckListeners.delete(listener);
          reject(err);
        });
    });
  }

  private computeMissing(total: number, map: Map<number, WireParamValue>): number[] {
    const out: number[] = [];
    for (let i = 0; i < total; i++) {
      if (!map.has(i)) out.push(i);
    }
    return out;
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: 'ready',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
