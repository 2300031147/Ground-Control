import type { ManagedService } from '../../core/index.js';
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
  private readonly waiters = new Set<(key: VehicleKey, pkt: ParsedMavlinkPacket) => void>();

  constructor(private readonly router: MavlinkRouter) {}

  start(): void {
    if (this.unsubPacket) return;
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
    this.waiters.clear();
  }

  async upload(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    missionType: number;
    items: MavMissionItem[];
    timeoutMs?: number;
  }): Promise<void> {
    const timeoutMs = opts.timeoutMs ?? 6000;

    await new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.waiters.delete(onPkt);
        reject(new GcsError('TIMEOUT', 'Mission upload timed out'));
      }, timeoutMs);
      timer.unref?.();

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey) return;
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
          void this.router.sendMessage(opts.linkId, 'MISSION_ITEM_INT', {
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
            x: Math.round(item.x),
            y: Math.round(item.y),
            z: item.z,
            mission_type: opts.missionType,
          });
        } else if (pkt.msgName === 'MISSION_ACK') {
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          const ackType = Number(pkt.fields.type ?? 1);
          if (ackType !== 0) {
            reject(new GcsError('COMMAND_REJECTED', `Mission upload rejected with MAV_MISSION_RESULT=${ackType}`));
          } else {
            resolve();
          }
        }
      };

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
    });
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

    await new Promise<void>((resolve, reject) => {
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
        });
        resolve();
      };

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey) return;
        if (pkt.msgName === 'MISSION_COUNT') {
          expectedCount = Number(pkt.fields.count ?? 0);
          if (expectedCount === 0) {
            finish();
          } else {
            requestNext(0);
          }
        } else if (pkt.msgName === 'MISSION_ITEM_INT' || pkt.msgName === 'MISSION_ITEM') {
          const seq = Number(pkt.fields.seq ?? 0);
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
            x: Number(pkt.fields.x ?? 0),
            y: Number(pkt.fields.y ?? 0),
            z: Number(pkt.fields.z ?? 0),
            missionType: Number(pkt.fields.mission_type ?? opts.missionType),
          };
          const nextSeq = items.filter(Boolean).length;
          if (expectedCount >= 0 && nextSeq >= expectedCount) {
            finish();
          } else if (expectedCount >= 0) {
            requestNext(nextSeq);
          }
        }
      };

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
    });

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
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.waiters.delete(onPkt);
        reject(new GcsError('TIMEOUT', 'Mission clear timed out'));
      }, timeoutMs);
      timer.unref?.();

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey || pkt.msgName !== 'MISSION_ACK') return;
        done = true;
        clearTimeout(timer);
        this.waiters.delete(onPkt);
        resolve();
      };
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
    });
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
