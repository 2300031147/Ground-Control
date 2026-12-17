import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';
import type { TransportManager } from '../../transport/index.js';

export interface TimesyncSample {
  rttMs: number;
  clockOffsetMs: number;
}

export class TimesyncMicroservice implements ManagedService {
  public readonly name = 'ms-timesync';
  private unsubPacket: (() => void) | null = null;
  private readonly waiters = new Map<string, (pkt: ParsedMavlinkPacket) => void>();

  constructor(
    private readonly router: MavlinkRouter,
    private readonly transport: TransportManager,
  ) {}

  start(): void {
    if (this.unsubPacket) return;
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      if (packet.msgName !== 'TIMESYNC') return;
      const tc1 = Number(packet.fields.tc1 ?? 0);
      const ts1 = Number(packet.fields.ts1 ?? 0);
      if (tc1 === 0) return;
      const key = `${linkId}:${packet.sysId}:${packet.compId}:${ts1}`;
      const w = this.waiters.get(key);
      if (w) w(packet);
    });
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    this.waiters.clear();
  }

  async sync(
    vehicleKey: VehicleKey,
    linkId: string,
    targetSystem: number,
    targetComponent: number,
    timeoutMs = 1500,
  ): Promise<TimesyncSample> {
    const ts1Ns = Date.now() * 1_000_000;
    const waitKey = `${vehicleKey}:${ts1Ns}`;

    return new Promise<TimesyncSample>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(waitKey);
        reject(new GcsError('TIMEOUT', `TIMESYNC timed out for ${vehicleKey}`));
      }, timeoutMs);
      timer.unref?.();

      this.waiters.set(waitKey, (pkt) => {
        clearTimeout(timer);
        this.waiters.delete(waitKey);
        const nowNs = Date.now() * 1_000_000;
        const rttMs = Math.max(0, (nowNs - ts1Ns) / 1_000_000);
        const tc1Ns = Number(pkt.fields.tc1 ?? 0);
        const clockOffsetMs = (tc1Ns - (ts1Ns + nowNs) / 2) / 1_000_000;
        this.transport.updateLatencyEstimate(linkId, rttMs);
        resolve({ rttMs, clockOffsetMs });
      });

      this.router
        .sendMessage(linkId, 'TIMESYNC', {
          tc1: 0,
          ts1: ts1Ns,
          target_system: targetSystem,
          target_component: targetComponent,
        })
        .catch((err) => {
          clearTimeout(timer);
          this.waiters.delete(waitKey);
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
