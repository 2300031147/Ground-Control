import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ManagedService, TypedEventBus } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import type { RecordingRecord, StorageRepositories } from '../../storage/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export interface StartRecordingOptions {
  vehicleKey?: VehicleKey;
  linkId?: string;
  fileName?: string;
  notes?: string;
}

interface ActiveRecording {
  recordingId: string;
  vehicleKey: VehicleKey | null;
  linkId: string | null;
  filePath: string;
  fd: number;
  startedAtMs: number;
  packetCount: number;
  byteCount: number;
  metadata: Record<string, unknown>;
}

/**
 * High-rate binary MAVLink (.tlog compatible: 8-byte big-endian uint64 usec + raw frame) recorder
 * decoupled from API telemetry refresh frequencies.
 */
export class RecordingService implements ManagedService {
  public readonly name = 'svc-recording';
  private active: ActiveRecording | null = null;
  private unsubRaw: (() => void) | null = null;

  constructor(
    private readonly router: MavlinkRouter,
    private readonly vehicles: VehicleRegistry,
    private readonly repos: StorageRepositories,
    private readonly eventBus: TypedEventBus,
    private readonly recordingsDir: string,
  ) {}

  start(): void {
    if (this.unsubRaw) return;
    this.unsubRaw = this.router.onRawFrame((linkId, direction, rawFrame, timestampMs, meta) => {
      if (!this.active) return;
      if (this.active.linkId && this.active.linkId !== linkId) return;
      if (this.active.vehicleKey && meta?.sysId !== undefined && meta?.compId !== undefined) {
        const expected = `${linkId}:${meta.sysId}:${meta.compId}`;
        if (direction === 'rx' && expected !== this.active.vehicleKey) return;
      }
      this.writeTlogRecord(timestampMs, rawFrame);
    });
  }

  stop(): void {
    if (this.active) {
      this.stopRecording(this.active.recordingId);
    }
    this.unsubRaw?.();
    this.unsubRaw = null;
  }

  startRecording(options: StartRecordingOptions = {}): RecordingRecord {
    if (this.active) {
      throw new GcsError('CONFLICT', `Recording '${this.active.recordingId}' is already active`);
    }

    let linkId = options.linkId ?? null;
    const paramSnapshot: Record<string, number> = {};
    if (options.vehicleKey) {
      const v = this.vehicles.getSession(options.vehicleKey);
      linkId = v.identity.linkId;
      for (const p of v.parameterCache.values()) {
        paramSnapshot[p.name] = p.value;
      }
    }

    fs.mkdirSync(this.recordingsDir, { recursive: true });
    const recordingId = crypto.randomUUID();
    const safeName = options.fileName ?? `flight-${Date.now()}-${recordingId.slice(0, 8)}.tlog`;
    if (!/^[^/\\\x00-\x1f:]+\.tlog$/i.test(safeName)) {
      throw new GcsError('VALIDATION_ERROR', 'Use a .tlog filename without directory components');
    }
    const filePath = path.resolve(this.recordingsDir, safeName);
    const fd = fs.openSync(filePath, 'wx', 0o600);
    const startedAtMs = Date.now();

    const metadata = {
      notes: options.notes ?? '',
      paramSnapshot,
    };

    this.active = {
      recordingId,
      vehicleKey: options.vehicleKey ?? null,
      linkId,
      filePath,
      fd,
      startedAtMs,
      packetCount: 0,
      byteCount: 0,
      metadata,
    };

    const rec: RecordingRecord = {
      recordingId,
      vehicleKey: this.active.vehicleKey,
      filePath,
      format: 'tlog',
      startedAtMs,
      endedAtMs: null,
      packetCount: 0,
      byteCount: 0,
      metadata,
    };
    this.repos.saveRecording(rec);
    this.eventBus.emit('LogRecordingStarted', {
      recordingId,
      vehicleKey: options.vehicleKey,
      filePath,
      timestampMs: startedAtMs,
    });
    return rec;
  }

  stopRecording(recordingId?: string): RecordingRecord {
    if (!this.active) {
      throw new GcsError('PRECONDITION_FAILED', 'No active recording');
    }
    if (recordingId && this.active.recordingId !== recordingId) {
      throw new GcsError('VALIDATION_ERROR', `Recording '${recordingId}' is not active`);
    }

    const cur = this.active;
    this.active = null;
    fs.closeSync(cur.fd);
    const endedAtMs = Date.now();

    const rec: RecordingRecord = {
      recordingId: cur.recordingId,
      vehicleKey: cur.vehicleKey,
      filePath: cur.filePath,
      format: 'tlog',
      startedAtMs: cur.startedAtMs,
      endedAtMs,
      packetCount: cur.packetCount,
      byteCount: cur.byteCount,
      metadata: cur.metadata,
    };
    this.repos.saveRecording(rec);
    this.eventBus.emit('LogRecordingStopped', {
      recordingId: cur.recordingId,
      packetCount: cur.packetCount,
      byteCount: cur.byteCount,
      timestampMs: endedAtMs,
    });
    return rec;
  }

  listRecordings(): RecordingRecord[] {
    return this.repos.listRecordings();
  }

  private writeTlogRecord(timestampMs: number, frame: Uint8Array): void {
    if (!this.active) return;
    const header = Buffer.allocUnsafe(8);
    header.writeBigUInt64BE(BigInt(timestampMs) * 1000n, 0);
    fs.writeSync(this.active.fd, header);
    fs.writeSync(this.active.fd, frame);
    this.active.packetCount += 1;
    this.active.byteCount += 8 + frame.byteLength;
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: this.active ? `recording (${this.active.packetCount} packets)` : 'idle',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
