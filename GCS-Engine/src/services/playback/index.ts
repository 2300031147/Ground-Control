import fs from 'node:fs';
import type { ManagedService } from '../../core/index.js';
import { selectFirmwareAdapter } from '../../firmware/index.js';
import { GcsError, makeVehicleKey, type ServiceHealth } from '../../models/index.js';
import { DialectRegistry, MavlinkStreamParser, type ParsedMavlinkPacket } from '../../protocol/index.js';
import type { StorageRepositories } from '../../storage/index.js';
import { VehicleSession, type VehicleTelemetrySnapshot } from '../../vehicle/index.js';
import { applyTelemetryPacket } from '../telemetry/normalizer.js';

export interface IndexedTlogEntry {
  index: number;
  timestampMs: number;
  offsetMs: number;
  packet: ParsedMavlinkPacket;
}

export interface PlaybackStatus {
  recordingId: string | null;
  playing: boolean;
  speed: number;
  cursorIndex: number;
  totalPackets: number;
  durationMs: number;
  currentOffsetMs: number;
}

/**
 * Isolated offline flight log playback engine.
 * Reads recorded .tlog binary files in-memory without touching TransportManager or live MAVLink links.
 */
export class PlaybackService implements ManagedService {
  public readonly name = 'svc-playback';
  private readonly dialects = new DialectRegistry();
  private recordingId: string | null = null;
  private entries: IndexedTlogEntry[] = [];
  private cursor = 0;
  private playing = false;
  private speed = 1;
  private timer: NodeJS.Timeout | null = null;
  private isolatedSession: VehicleSession | null = null;
  private readonly frameHandlers = new Set<(entry: IndexedTlogEntry, snapshot: VehicleTelemetrySnapshot | null) => void>();

  constructor(private readonly repos: StorageRepositories) {}

  stop(): void {
    this.close();
  }

  openRecording(recordingId: string): PlaybackStatus {
    const rec = this.repos.getRecording(recordingId);
    if (!rec) throw new GcsError('VALIDATION_ERROR', `Recording '${recordingId}' not found`);
    if (!fs.existsSync(rec.filePath)) {
      throw new GcsError('STORAGE_ERROR', `Recording file missing: ${rec.filePath}`);
    }

    this.close();
    const raw = fs.readFileSync(rec.filePath);
    const parser = new MavlinkStreamParser(this.dialects);
    const entries: IndexedTlogEntry[] = [];
    let pos = 0;
    let firstTs: number | null = null;

    while (pos + 8 <= raw.length) {
      const tsUs = raw.readBigUInt64BE(pos);
      const tsMs = Number(tsUs / 1000n);
      pos += 8;
      if (pos >= raw.length) break;

      const stx = raw[pos]!;
      let frameLen = 0;
      if (stx === 0xfe && pos + 8 <= raw.length) {
        frameLen = 6 + raw[pos + 1]! + 2;
      } else if (stx === 0xfd && pos + 12 <= raw.length) {
        const signed = (raw[pos + 2]! & 0x01) !== 0;
        frameLen = 10 + raw[pos + 1]! + 2 + (signed ? 13 : 0);
      } else {
        break;
      }
      if (pos + frameLen > raw.length) break;

      const frame = raw.subarray(pos, pos + frameLen);
      pos += frameLen;
      const { packets } = parser.feed('playback', frame, tsMs);
      for (const pkt of packets) {
        if (firstTs === null) firstTs = tsMs;
        entries.push({
          index: entries.length,
          timestampMs: tsMs,
          offsetMs: tsMs - firstTs,
          packet: pkt,
        });
      }
    }

    this.recordingId = recordingId;
    this.entries = entries;
    this.cursor = 0;
    this.isolatedSession = null;
    return this.getStatus();
  }

  onFrame(handler: (entry: IndexedTlogEntry, snapshot: VehicleTelemetrySnapshot | null) => void): () => void {
    this.frameHandlers.add(handler);
    return () => this.frameHandlers.delete(handler);
  }

  play(): PlaybackStatus {
    if (!this.recordingId) throw new GcsError('PRECONDITION_FAILED', 'No recording opened');
    this.playing = true;
    this.scheduleNext();
    return this.getStatus();
  }

  pause(): PlaybackStatus {
    this.playing = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    return this.getStatus();
  }

  setSpeed(rate: number): PlaybackStatus {
    if (!Number.isFinite(rate) || rate <= 0 || rate > 64) {
      throw new GcsError('VALIDATION_ERROR', `Invalid playback speed: ${rate}`);
    }
    this.speed = rate;
    return this.getStatus();
  }

  seek(offsetMs: number): PlaybackStatus {
    if (!this.recordingId) throw new GcsError('PRECONDITION_FAILED', 'No recording opened');
    this.isolatedSession = null;
    let idx = this.entries.findIndex((e) => e.offsetMs >= offsetMs);
    if (idx === -1) idx = this.entries.length;
    for (let i = 0; i < idx; i++) {
      this.applyEntryToIsolatedSession(this.entries[i]!);
    }
    this.cursor = idx;
    return this.getStatus();
  }

  stepAll(): VehicleTelemetrySnapshot | null {
    while (this.cursor < this.entries.length) {
      const entry = this.entries[this.cursor++]!;
      const snap = this.applyEntryToIsolatedSession(entry);
      for (const h of this.frameHandlers) {
        try {
          h(entry, snap);
        } catch {}
      }
    }
    return this.isolatedSession?.state.snapshot(this.entries[this.entries.length - 1]?.timestampMs ?? Date.now()) ?? null;
  }

  close(): void {
    this.pause();
    this.recordingId = null;
    this.entries = [];
    this.cursor = 0;
    this.isolatedSession = null;
  }

  position(){
    const entry=this.entries[this.cursor-1];
    if(!entry||!this.isolatedSession)return null;
    const p=this.isolatedSession.state.snapshot(entry.timestampMs).flight.globalPosition;
    return p?.validity==='valid'&&p.freshness==='current'?p.value:null;
  }
  getStatus(): PlaybackStatus {
    const durationMs = this.entries.length > 0 ? this.entries[this.entries.length - 1]!.offsetMs : 0;
    const currentOffsetMs =
      this.cursor > 0 && this.cursor <= this.entries.length
        ? this.entries[this.cursor - 1]!.offsetMs
        : 0;
    return {
      recordingId: this.recordingId,
      playing: this.playing,
      speed: this.speed,
      cursorIndex: this.cursor,
      totalPackets: this.entries.length,
      durationMs,
      currentOffsetMs,
    };
  }

  exportJson(recordingId: string, outPath: string): { count: number; outPath: string } {
    const wasOpen = this.recordingId === recordingId;
    if (!wasOpen) this.openRecording(recordingId);
    const rows = this.entries.map((e) => ({
      index: e.index,
      timestampMs: e.timestampMs,
      offsetMs: e.offsetMs,
      sysId: e.packet.sysId,
      compId: e.packet.compId,
      msgId: e.packet.msgId,
      msgName: e.packet.msgName,
      fields: e.packet.fields,
    }));
    fs.writeFileSync(outPath, JSON.stringify(rows, null, 2));
    return { count: rows.length, outPath };
  }

  exportCsv(recordingId: string, outPath: string): { count: number; outPath: string } {
    const wasOpen = this.recordingId === recordingId;
    if (!wasOpen) this.openRecording(recordingId);
    const lines = ['index,timestampMs,offsetMs,sysId,compId,msgId,msgName,fieldsJson'];
    for (const e of this.entries) {
      const json = JSON.stringify(e.packet.fields).replace(/"/g, '""');
      lines.push(`${e.index},${e.timestampMs},${e.offsetMs},${e.packet.sysId},${e.packet.compId},${e.packet.msgId},${e.packet.msgName},"${json}"`);
    }
    fs.writeFileSync(outPath, lines.join('\n') + '\n');
    return { count: this.entries.length, outPath };
  }

  private scheduleNext(): void {
    if (!this.playing || this.cursor >= this.entries.length) {
      this.playing = false;
      return;
    }
    const current = this.entries[this.cursor]!;
    const prevOffset = this.cursor > 0 ? this.entries[this.cursor - 1]!.offsetMs : current.offsetMs;
    const delayMs = Math.max(0, Math.round((current.offsetMs - prevOffset) / this.speed));

    this.timer = setTimeout(() => {
      if (!this.playing || this.cursor >= this.entries.length) return;
      const entry = this.entries[this.cursor++]!;
      const snap = this.applyEntryToIsolatedSession(entry);
      for (const h of this.frameHandlers) {
        try {
          h(entry, snap);
        } catch {}
      }
      this.scheduleNext();
    }, delayMs);
    this.timer.unref?.();
  }

  private applyEntryToIsolatedSession(entry: IndexedTlogEntry): VehicleTelemetrySnapshot | null {
    const pkt = entry.packet;
    if (pkt.msgName === 'HEARTBEAT' && Number(pkt.fields.type) !== 6) {
      if (!this.isolatedSession) {
        const autopilot = Number(pkt.fields.autopilot ?? 0);
        const adapter = selectFirmwareAdapter(autopilot);
        const key = makeVehicleKey('playback', pkt.sysId, pkt.compId);
        this.isolatedSession = new VehicleSession(
          {
            vehicleKey: key,
            linkId: 'playback',
            systemId: pkt.sysId,
            componentId: pkt.compId,
            autopilotCode: autopilot,
            mavType: Number(pkt.fields.type ?? 0),
            mavlinkVersion: pkt.version,
            adapter,
            trusted: false,
            staleThresholdMs: 3000,
            nowMs: entry.timestampMs,
          },
          adapter,
        );
      }
      const mode = this.isolatedSession.adapter.decodeMode(
        this.isolatedSession.identity.mavType,
        Number(pkt.fields.base_mode ?? 0),
        Number(pkt.fields.custom_mode ?? 0),
      );
      this.isolatedSession.state.armed = (Number(pkt.fields.base_mode ?? 0) & 128) !== 0;
      this.isolatedSession.state.modeCode = mode.code;
      this.isolatedSession.state.modeName = mode.name;
    }

    if (this.isolatedSession) {
      applyTelemetryPacket(this.isolatedSession, pkt);
      return this.isolatedSession.state.snapshot(entry.timestampMs);
    }
    return null;
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: this.recordingId ? `opened=${this.recordingId} (${this.cursor}/${this.entries.length})` : 'idle',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
