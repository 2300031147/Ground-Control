import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';

export interface AutopilotLogInfo {
  id: number;
  numLogs: number;
  timeUtc: number;
  sizeBytes: number;
}

export class LogTransferMicroservice implements ManagedService {
  public readonly name = 'ms-logs';
  private unsubPacket: (() => void) | null = null;
  private readonly waiters = new Set<(key: VehicleKey, pkt: ParsedMavlinkPacket) => void>();

  constructor(private readonly router: MavlinkRouter) {}

  start(): void {
    if (this.unsubPacket) return;
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      if (packet.msgName !== 'LOG_ENTRY' && packet.msgName !== 'LOG_DATA') return;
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

  async listLogs(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    timeoutMs?: number;
  }): Promise<AutopilotLogInfo[]> {
    const entries = new Map<number, AutopilotLogInfo>();
    let totalExpected = -1;

    await new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.waiters.delete(onPkt);
        if (entries.size > 0 || totalExpected === 0) resolve();
        else reject(new GcsError('TIMEOUT', 'LOG_REQUEST_LIST timed out'));
      }, opts.timeoutMs ?? 2000);
      timer.unref?.();

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey || pkt.msgName !== 'LOG_ENTRY') return;
        const id = Number(pkt.fields.id ?? 0);
        const numLogs = Number(pkt.fields.num_logs ?? 0);
        totalExpected = numLogs;
        if (numLogs === 0) {
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          resolve();
          return;
        }
        entries.set(id, {
          id,
          numLogs,
          timeUtc: Number(pkt.fields.time_utc ?? 0),
          sizeBytes: Number(pkt.fields.size ?? 0),
        });
        if (entries.size >= numLogs) {
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          resolve();
        }
      };

      this.waiters.add(onPkt);
      this.router
        .sendMessage(opts.linkId, 'LOG_REQUEST_LIST', {
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          start: 0,
          end: 0xffff,
        })
        .catch((err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.waiters.delete(onPkt);
          reject(err);
        });
    });

    return [...entries.values()].sort((a, b) => a.id - b.id);
  }

  async eraseLogs(opts: { linkId: string; targetSystem: number; targetComponent: number }): Promise<void> {
    await this.router.sendMessage(opts.linkId, 'LOG_ERASE', {
      target_system: opts.targetSystem,
      target_component: opts.targetComponent,
    });
  }

  async downloadLog(opts: {
    vehicleKey: VehicleKey;
    linkId: string;
    targetSystem: number;
    targetComponent: number;
    logId: number;
    sizeBytes: number;
    timeoutMs?: number;
  }): Promise<Uint8Array> {
    if (!Number.isSafeInteger(opts.sizeBytes) || opts.sizeBytes < 0 || opts.sizeBytes > 64 * 1024 * 1024) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid log size or log exceeds 64 MiB');
    }
    const out = new Uint8Array(opts.sizeBytes);
    let offset = 0;

    try {
      while (offset < opts.sizeBytes) {
        const want = Math.min(90, opts.sizeBytes - offset);
        const chunk = await new Promise<Uint8Array>((resolve, reject) => {
          let done = false;
          const timer = setTimeout(() => {
            if (done) return;
            done = true;
            this.waiters.delete(onPkt);
            reject(new GcsError('TIMEOUT', `LOG_DATA timed out at offset ${offset}`));
          }, opts.timeoutMs ?? 1500);
          timer.unref?.();

          const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
            if (done || key !== opts.vehicleKey || pkt.msgName !== 'LOG_DATA') return;
            if (Number(pkt.fields.id) !== opts.logId || Number(pkt.fields.ofs) !== offset) return;
            done = true;
            clearTimeout(timer);
            this.waiters.delete(onPkt);
            const cnt = Number(pkt.fields.count ?? 0);
            const data = (pkt.fields.data as number[]) ?? [];
            resolve(Uint8Array.from(data.slice(0, cnt)));
          };

          this.waiters.add(onPkt);
          this.router
            .sendMessage(opts.linkId, 'LOG_REQUEST_DATA', {
              target_system: opts.targetSystem,
              target_component: opts.targetComponent,
              id: opts.logId,
              ofs: offset,
              count: want,
            })
            .catch((err) => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              this.waiters.delete(onPkt);
              reject(err);
            });
        });

        if (!chunk.length || chunk.length > want) throw new GcsError('PROTOCOL_ERROR', 'Incomplete or oversized log chunk');
        out.set(chunk, offset);
        offset += chunk.length;
      }

      return out;
    } finally {
      await this.router.sendMessage(opts.linkId, 'LOG_REQUEST_END', {
        target_system: opts.targetSystem, target_component: opts.targetComponent,
      }).catch(() => {});
    }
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
export * from './ulog-stream.js';
