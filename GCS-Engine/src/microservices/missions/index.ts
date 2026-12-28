import type { ManagedService, TypedEventBus } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';

export interface MavMissionItem {
  seq: number;
  frame: number;
  command: number;
  current: number;
  autocontinue: number;
  param1: number;
  param2: number;
  param3: number;
  param4: number;
  x: number; // degE7
  y: number; // degE7
  z: number; // meters
  missionType: number; // 0=Mission, 1=Fence, 2=Rally
}

export class MissionMicroservice implements ManagedService {
  public readonly name = 'ms-missions';
  private unsubPacket: (() => void) | null = null;
  private readonly busy = new Set<VehicleKey>();

  private async exclusive<T>(key: VehicleKey, run: () => Promise<T>): Promise<T> {
    if (this.busy.has(key)) throw new GcsError('CONFLICT', 'A mission transfer is already in progress');
    this.busy.add(key);
    try { return await run(); } finally { this.cancellations.delete(key); this.busy.delete(key); }
  }

  private readonly waiters = new Set<(key: VehicleKey, pkt: ParsedMavlinkPacket) => void>();

  private readonly cancellations = new Map<VehicleKey, () => void>();
  private offDisconnect?: () => void;
  constructor(private readonly router: MavlinkRouter, private readonly events?: TypedEventBus) {}

  start(): void {
    if (this.unsubPacket) return;
    this.offDisconnect = this.events?.on('VehicleDisconnected', ({ vehicleKey }) => {
      this.cancellations.get(vehicleKey)?.();
    });
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      if (!packet.msgName.startsWith('MISSION_')) return;
      const key: VehicleKey = `${linkId}:${packet.sysId}:${packet.compId}`;
      for (const w of this.waiters) {
        try {
          w(key, packet);
        } catch {}
      }
    });
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    this.offDisconnect?.();
    for (const cancel of this.cancellations.values()) cancel();
    this.waiters.clear();
  }

  async upload(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    missionType: number;
    items: MavMissionItem[];
    preferInt?: boolean;
    timeoutMs?: number;
  }): Promise<void> {
    const timeoutMs = opts.timeoutMs ?? 6000;
    const requested = new Set<number>();

    await this.exclusive(opts.vehicleKey, () => new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.waiters.delete(onPkt);
        reject(new GcsError('TIMEOUT', 'Mission upload timed out'));
      }, timeoutMs);
      timer.unref?.();

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey || Number(pkt.fields.mission_type ?? 0) !== opts.missionType) return;
        if (pkt.msgName === 'MISSION_REQUEST_INT' || pkt.msgName === 'MISSION_REQUEST') {
          const seq = Number(pkt.fields.seq ?? 0);
          const item = opts.items[seq];
          if (!item) {
            done = true;
            clearTimeout(timer);
            this.waiters.delete(onPkt);
            reject(new GcsError('PROTOCOL_ERROR', `Vehicle requested out-of-range mission seq ${seq}`));
            return;
          }
          requested.add(seq);
          timer.refresh();
          const legacy = pkt.msgName === 'MISSION_REQUEST' && !opts.preferInt;
          void this.router.sendMessage(opts.linkId, legacy ? 'MISSION_ITEM' : 'MISSION_ITEM_INT', {
            target_system: opts.targetSystem,
            target_component: opts.targetComponent,
            seq,
            frame: item.frame,
            command: item.command,
            current: item.current,
            autocontinue: item.autocontinue,
            param1: item.param1,
            param2: item.param2,
            param3: item.param3,
            param4: item.param4,
            x: legacy ? item.x / 1e7 : Math.round(item.x),
            y: legacy ? item.y / 1e7 : Math.round(item.y),
            z: item.z,
            mission_type: opts.missionType,
          }).catch(err => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            this.waiters.delete(onPkt);
            reject(err);
          });
        } else if (pkt.msgName === 'MISSION_ACK') {
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          const ackType = Number(pkt.fields.type ?? 1);
          if (ackType !== 0) {
            reject(new GcsError('COMMAND_REJECTED', `Mission upload rejected after item ${Array.from(requested).at(-1)??"none"} with MAV_MISSION_RESULT=${ackType}`));
          } else if (requested.size !== opts.items.length) {
            reject(new GcsError('PROTOCOL_ERROR', 'Premature mission acknowledgement'));
          } else {
            resolve();
          }
        }
      };

      this.cancellations.set(opts.vehicleKey, () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.waiters.delete(onPkt);
        reject(new GcsError('CANCELLED', 'Controller disconnected during mission transfer'));
      });
      this.waiters.add(onPkt);
      this.router
        .sendMessage(opts.linkId, 'MISSION_COUNT', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          count: opts.items.length,
          mission_type: opts.missionType,
        })
        .catch((err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          reject(err);
        });
    }));
  }

  async download(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    missionType: number;
    timeoutMs?: number;
  }): Promise<MavMissionItem[]> {
    const timeoutMs = opts.timeoutMs ?? 6000;
    const items: MavMissionItem[] = [];
    let expectedCount = -1;

    await this.exclusive(opts.vehicleKey, () => new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.waiters.delete(onPkt);
        reject(new GcsError('TIMEOUT', 'Mission download timed out'));
      }, timeoutMs);
      timer.unref?.();

      const requestNext = (seq: number) => {
        void this.router.sendMessage(opts.linkId, 'MISSION_REQUEST_INT', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          seq,
          mission_type: opts.missionType,
        }).catch(err => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          reject(err);
        });
      };

      const finish = () => {
        done = true;
        clearTimeout(timer);
        this.waiters.delete(onPkt);
        void this.router.sendMessage(opts.linkId, 'MISSION_ACK', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          type: 0,
          mission_type: opts.missionType,
        }).then(() => resolve(), reject);
      };

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey || Number(pkt.fields.mission_type ?? 0) !== opts.missionType) return;
        if (pkt.msgName === 'MISSION_COUNT') {
          if (expectedCount !== -1) return;
          expectedCount = Number(pkt.fields.count ?? 0);
          if (expectedCount === 0) {
            finish();
          } else {
            requestNext(0);
          }
        } else if (pkt.msgName === 'MISSION_ITEM_INT' || pkt.msgName === 'MISSION_ITEM') {
          const seq = Number(pkt.fields.seq ?? 0);
          if (seq >= expectedCount || seq !== items.length) return;
          timer.refresh();
          const scale = pkt.msgName === 'MISSION_ITEM' ? 1e7 : 1;
          items[seq] = {
            seq,
            frame: Number(pkt.fields.frame ?? 3),
            command: Number(pkt.fields.command ?? 16),
            current: Number(pkt.fields.current ?? 0),
            autocontinue: Number(pkt.fields.autocontinue ?? 1),
            param1: Number(pkt.fields.param1 ?? 0),
            param2: Number(pkt.fields.param2 ?? 0),
            param3: Number(pkt.fields.param3 ?? 0),
            param4: Number(pkt.fields.param4 ?? 0),
            x: Math.round(Number(pkt.fields.x ?? 0) * scale),
            y: Math.round(Number(pkt.fields.y ?? 0) * scale),
            z: Number(pkt.fields.z ?? 0),
            missionType: Number(pkt.fields.mission_type ?? opts.missionType),
          };
          const nextSeq = items.length;
          if (expectedCount >= 0 && nextSeq >= expectedCount) {
            finish();
          } else if (expectedCount >= 0) {
            requestNext(nextSeq);
          }
        }
      };

      this.cancellations.set(opts.vehicleKey, () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.waiters.delete(onPkt);
        reject(new GcsError('CANCELLED', 'Controller disconnected during mission transfer'));
      });
      this.waiters.add(onPkt);
      this.router
        .sendMessage(opts.linkId, 'MISSION_REQUEST_LIST', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          mission_type: opts.missionType,
        })
        .catch((err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          reject(err);
        });
    }));

    return items;
  }

  async clear(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    missionType: number;
    timeoutMs?: number;
  }): Promise<void> {
    const timeoutMs = opts.timeoutMs ?? 3000;
    await this.exclusive(opts.vehicleKey, () => new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.waiters.delete(onPkt);
        reject(new GcsError('TIMEOUT', 'Mission clear timed out'));
      }, timeoutMs);
      timer.unref?.();

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey || Number(pkt.fields.mission_type ?? 0) !== opts.missionType || pkt.msgName !== 'MISSION_ACK') return;
        done = true;
        clearTimeout(timer);
        this.waiters.delete(onPkt);
        if (Number(pkt.fields.type) !== 0) reject(new GcsError('COMMAND_REJECTED','Mission clear rejected'));
        else resolve();
      };
      this.cancellations.set(opts.vehicleKey, () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.waiters.delete(onPkt);
        reject(new GcsError('CANCELLED', 'Controller disconnected during mission transfer'));
      });
      this.waiters.add(onPkt);

      this.router
        .sendMessage(opts.linkId, 'MISSION_CLEAR_ALL', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          mission_type: opts.missionType,
        })
        .catch((err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          reject(err);
        });
    }));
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
