import crypto from 'node:crypto';
import type { ManagedService, TypedEventBus } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';

export interface CommandMicroserviceRequest {
  vehicleKey: VehicleKey;
  linkId: string;
  targetSystem: number;
  targetComponent: number;
  command: number;
  useInt?: boolean;
  frame?: number;
  params?: [number?, number?, number?, number?, number?, number?, number?];
  timeoutMs?: number;
  maxRetries?: number;
  idempotent?: boolean;
  signal?: AbortSignal;
  onProgress?: (progressPct: number) => void;
  returnOnProgress?: boolean;
}

export interface CommandMicroserviceResult {
  txId: string;
  command: number;
  resultCode: number;
  resultName: string;
  accepted: boolean;
  progress: number;
  resultParam2: number;
}

interface PendingTx {
  txId: string;
  vehicleKey: VehicleKey;
  linkId: string;
  sysId: number;
  compId: number;
  command: number;
  resolve: (res: CommandMicroserviceResult) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  resetTimer: () => void;
  onProgress?: (pct: number) => void;
  returnOnProgress?: boolean;
}

export class CommandMicroservice implements ManagedService {
  public readonly name = 'ms-commands';
  private readonly pending = new Map<string, PendingTx>();
  private readonly inflightDedup = new Set<string>();
  private unsubPacket: (() => void) | null = null;
  private unsubDisconnect: (() => void) | null = null;

  constructor(
    private readonly router: MavlinkRouter,
    private readonly eventBus: TypedEventBus,
  ) {}

  start(): void {
    if (!this.unsubPacket) {
      this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
        if (packet.msgName === 'COMMAND_ACK') {
          this.handleAck(linkId, packet);
        }
      });
    }
    if (!this.unsubDisconnect) {
      this.unsubDisconnect = this.eventBus.on('VehicleDisconnected', ({ vehicleKey, reason }) => {
        for (const [txId, tx] of this.pending.entries()) {
          if (tx.vehicleKey === vehicleKey) {
            clearTimeout(tx.timer);
            this.pending.delete(txId);
            this.inflightDedup.delete(`${tx.vehicleKey}:${tx.command}`);
            tx.reject(new GcsError('TRANSPORT_ERROR', `Vehicle disconnected during command ${tx.command}: ${reason}`));
          }
        }
      });
    }
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    this.unsubDisconnect?.();
    this.unsubDisconnect = null;
    for (const [txId, tx] of this.pending.entries()) {
      clearTimeout(tx.timer);
      this.pending.delete(txId);
      tx.reject(new GcsError('CANCELLED', 'Engine stopping'));
    }
    this.inflightDedup.clear();
  }

  private handleAck(linkId: string, pkt: ParsedMavlinkPacket): void {
    const command = Number(pkt.fields.command ?? -1);
    const resultCode = Number(pkt.fields.result ?? 4);
    const progress = Number(pkt.fields.progress ?? 0);
    const resultParam2 = Number(pkt.fields.result_param2 ?? 0);
    const resultName = this.router.dialects.getEnumEntryName('MAV_RESULT', resultCode) ?? `MAV_RESULT_${resultCode}`;

    for (const [txId, tx] of this.pending.entries()) {
      if (tx.linkId === linkId && tx.sysId === pkt.sysId && tx.compId === pkt.compId && tx.command === command) {
        if (resultCode === 5 && !tx.returnOnProgress) {
          // MAV_RESULT_IN_PROGRESS
          tx.resetTimer();
          tx.onProgress?.(progress);
          return;
        }
        clearTimeout(tx.timer);
        this.pending.delete(txId);
        this.inflightDedup.delete(`${tx.vehicleKey}:${tx.command}`);
        tx.resolve({
          txId,
          command,
          resultCode,
          resultName,
          accepted: resultCode === 0,
          progress,
          resultParam2,
        });
        return;
      }
    }
  }

  async execute(req: CommandMicroserviceRequest): Promise<CommandMicroserviceResult> {
    const dedupKey = `${req.vehicleKey}:${req.command}`;
    if (this.inflightDedup.has(dedupKey)) {
      throw new GcsError('CONFLICT', `Command ${req.command} is already in flight for ${req.vehicleKey}`);
    }

    const maxAttempts = req.idempotent ? Math.max(1, (req.maxRetries ?? 1) + 1) : 1;
    const timeoutMs = req.timeoutMs ?? 2500;
    let lastErr: Error | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (req.signal?.aborted) {
        throw new GcsError('CANCELLED', 'Command aborted before send');
      }
      try {
        return await this.sendSingleAttempt(req, attempt, timeoutMs);
      } catch (err) {
        lastErr = err as Error;
        if (!(err instanceof GcsError) || err.code !== 'TIMEOUT' || !req.idempotent) {
          throw err;
        }
      }
    }
    throw lastErr ?? new GcsError('TIMEOUT', `Command ${req.command} timed out`);
  }

  private async sendSingleAttempt(
    req: CommandMicroserviceRequest,
    confirmation: number,
    timeoutMs: number,
  ): Promise<CommandMicroserviceResult> {
    const txId = crypto.randomUUID();
    const dedupKey = `${req.vehicleKey}:${req.command}`;
    this.inflightDedup.add(dedupKey);

    const p = req.params ?? [];
    const fields: Record<string, unknown> = req.useInt
      ? {
          target_system: req.targetSystem,
          target_component: req.targetComponent,
          frame: req.frame ?? 0,
          command: req.command,
          current: 0,
          autocontinue: 0,
          param1: p[0] ?? 0,
          param2: p[1] ?? 0,
          param3: p[2] ?? 0,
          param4: p[3] ?? 0,
          x: Math.round(p[4] ?? 0),
          y: Math.round(p[5] ?? 0),
          z: p[6] ?? 0,
        }
      : {
          target_system: req.targetSystem,
          target_component: req.targetComponent,
          command: req.command,
          confirmation,
          param1: p[0] ?? 0,
          param2: p[1] ?? 0,
          param3: p[2] ?? 0,
          param4: p[3] ?? 0,
          param5: p[4] ?? 0,
          param6: p[5] ?? 0,
          param7: p[6] ?? 0,
        };

    return new Promise<CommandMicroserviceResult>((resolve, reject) => {
      const cleanup = () => {
        this.pending.delete(txId);
        this.inflightDedup.delete(dedupKey);
        req.signal?.removeEventListener('abort', onAbort);
      };

      const startTimer = () => {
        const t = setTimeout(() => {
          cleanup();
          reject(new GcsError('TIMEOUT', `Command ${req.command} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        t.unref?.();
        return t;
      };

      const tx: PendingTx = {
        txId,
        vehicleKey: req.vehicleKey,
        linkId: req.linkId,
        sysId: req.targetSystem,
        compId: req.targetComponent,
        command: req.command,
        resolve: (res) => {
          cleanup();
          resolve(res);
        },
        reject: (err) => {
          cleanup();
          reject(err);
        },
        timer: startTimer(),
        resetTimer: () => {
          clearTimeout(tx.timer);
          tx.timer = startTimer();
        },
        onProgress: req.onProgress,
        returnOnProgress:req.command===212&&req.returnOnProgress===true,
      };

      const onAbort = () => {
        clearTimeout(tx.timer);
        cleanup();
        void this.cancel(req.linkId, req.targetSystem, req.targetComponent, req.command).catch(() => {});
        reject(new GcsError('CANCELLED', `Command ${req.command} cancelled`));
      };

      if (req.signal) {
        req.signal.addEventListener('abort', onAbort, { once: true });
      }

      this.pending.set(txId, tx);

      this.router
        .sendMessage(req.linkId, req.useInt ? 'COMMAND_INT' : 'COMMAND_LONG', fields)
        .catch((err) => {
          clearTimeout(tx.timer);
          tx.reject(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }

  async cancel(linkId: string, targetSystem: number, targetComponent: number, command: number): Promise<void> {
    await this.router.sendMessage(linkId, 'COMMAND_CANCEL', {
      target_system: targetSystem,
      target_component: targetComponent,
      command,
    });
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `${this.pending.size} pending commands`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
