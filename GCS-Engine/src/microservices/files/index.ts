import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';

export interface MavftpDirectoryEntry {
  kind: 'file' | 'directory' | 'skip';
  name: string;
  sizeBytes?: number;
}

export interface MavftpTarget {
  vehicleKey: VehicleKey;
  linkId: string;
  targetSystem: number;
  targetComponent: number;
  timeoutMs?: number;
}

const OPCODE_TERMINATE_SESSION = 1;
const OPCODE_RESET_SESSIONS = 2;
const OPCODE_LIST_DIRECTORY = 3;
const OPCODE_OPEN_FILE_RO = 4;
const OPCODE_READ_FILE = 5;
const OPCODE_CREATE_FILE = 6;
const OPCODE_WRITE_FILE = 7;
const OPCODE_REMOVE_FILE = 8;
const OPCODE_CREATE_DIRECTORY = 9;
const OPCODE_REMOVE_DIRECTORY = 10;
const OPCODE_CALC_FILE_CRC32 = 14;
const OPCODE_ACK = 128;
const OPCODE_NAK = 129;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

export class FileTransferMicroservice implements ManagedService {
  public readonly name = 'ms-files';
  private seq = 1;
  private unsubPacket: (() => void) | null = null;
  private readonly waiters = new Set<(key: VehicleKey, pkt: ParsedMavlinkPacket) => void>();

  constructor(private readonly router: MavlinkRouter) {}

  start(): void {
    if (this.unsubPacket) return;
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      if (packet.msgName !== 'FILE_TRANSFER_PROTOCOL') return;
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

  async listDirectory(opts: MavftpTarget & { remotePath: string }): Promise<MavftpDirectoryEntry[]> {
    const pathBytes = textEncoder.encode(opts.remotePath);
    const entries: MavftpDirectoryEntry[] = [];
    let offset = 0;

    while (true) {
      const resp = await this.sendFtpRequest(opts, OPCODE_LIST_DIRECTORY, 0, pathBytes.length, offset, pathBytes);
      if (resp.opcode === OPCODE_NAK) {
        if (resp.data[0] === 6) break; // EOF
        throw new GcsError('PROTOCOL_ERROR', `MAVFTP ListDirectory failed (err=${resp.data[0] ?? -1})`);
      }
      const rawText = textDecoder.decode(resp.data);
      const parts = rawText.split('\0').filter((s) => s.length > 0);
      if (parts.length === 0) break;

      for (const item of parts) {
        if (item.startsWith('D')) {
          entries.push({ kind: 'directory', name: item.slice(1) });
        } else if (item.startsWith('F')) {
          const rest = item.slice(1);
          const tabIdx = rest.indexOf('\t');
          if (tabIdx >= 0) {
            entries.push({
              kind: 'file',
              name: rest.slice(0, tabIdx),
              sizeBytes: Number(rest.slice(tabIdx + 1)) || 0,
            });
          } else {
            entries.push({ kind: 'file', name: rest });
          }
        } else if (item === 'S') {
          entries.push({ kind: 'skip', name: '' });
        }
      }
      offset += parts.length;
      if (offset > 32768) throw new GcsError('PROTOCOL_ERROR', 'Directory entry limit reached');
    }
    return entries;
  }

  async downloadFile(opts: MavftpTarget & { remotePath: string }): Promise<Uint8Array> {
    const pathBytes = textEncoder.encode(opts.remotePath);
    const openResp = await this.sendFtpRequest(opts, OPCODE_OPEN_FILE_RO, 0, pathBytes.length, 0, pathBytes);
    if (openResp.opcode === OPCODE_NAK) {
      throw new GcsError('PROTOCOL_ERROR', `MAVFTP OpenFileRO failed (err=${openResp.data[0] ?? -1})`);
    }
    const session = openResp.session;
    const fileSize =
      openResp.data.length >= 4
        ? new DataView(openResp.data.buffer, openResp.data.byteOffset).getUint32(0, true)
        : 0;

    const chunks: Uint8Array[] = [];
    let offset = 0;
    try {
      const limit = 32 * 1024 * 1024;
      if (fileSize > limit) throw new GcsError('VALIDATION_ERROR', 'File exceeds 32 MiB');
      while (offset < fileSize || fileSize === 0) {
        const readResp = await this.sendFtpRequest(opts, OPCODE_READ_FILE, session, 239, offset, new Uint8Array(0));
        if (readResp.opcode === OPCODE_NAK) {
          if (readResp.data[0] === 6) break; // EOF
          throw new GcsError('PROTOCOL_ERROR', `MAVFTP ReadFile failed (err=${readResp.data[0] ?? -1})`);
        }
        if (readResp.data.length === 0) break;
        chunks.push(readResp.data);
        offset += readResp.data.length;
        if (offset > limit) throw new GcsError('PROTOCOL_ERROR', 'File transfer exceeded limit');
        if (fileSize === 0 && readResp.data.length < 239) break;
      }
    } finally {
      await this.sendFtpRequest(opts, OPCODE_TERMINATE_SESSION, session, 0, 0, new Uint8Array(0)).catch(() => {});
    }

    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    if (fileSize && fileSize !== totalLen) throw new GcsError('PROTOCOL_ERROR', 'Incomplete MAVFTP download');
    const result = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      result.set(c, pos);
      pos += c.length;
    }
    return result;
  }

  async uploadFile(opts: MavftpTarget & { remotePath: string; data: Uint8Array }): Promise<void> {
    const pathBytes = textEncoder.encode(opts.remotePath);
    const createResp = await this.sendFtpRequest(opts, OPCODE_CREATE_FILE, 0, pathBytes.length, 0, pathBytes);
    if (createResp.opcode === OPCODE_NAK) {
      throw new GcsError('PROTOCOL_ERROR', `MAVFTP CreateFile failed (err=${createResp.data[0] ?? -1})`);
    }
    const session = createResp.session;
    try {
      let offset = 0;
      while (offset < opts.data.length) {
        const chunk = opts.data.subarray(offset, Math.min(opts.data.length, offset + 239));
        const writeResp = await this.sendFtpRequest(opts, OPCODE_WRITE_FILE, session, chunk.length, offset, chunk);
        if (writeResp.opcode === OPCODE_NAK) {
          throw new GcsError('PROTOCOL_ERROR', `MAVFTP WriteFile failed (err=${writeResp.data[0] ?? -1})`);
        }
        offset += chunk.length;
      }
    } finally {
      await this.sendFtpRequest(opts, OPCODE_TERMINATE_SESSION, session, 0, 0, new Uint8Array(0)).catch(() => {});
    }
  }

  async removeFile(opts: MavftpTarget & { remotePath: string }): Promise<void> {
    const pathBytes = textEncoder.encode(opts.remotePath);
    const resp = await this.sendFtpRequest(opts, OPCODE_REMOVE_FILE, 0, pathBytes.length, 0, pathBytes);
    if (resp.opcode === OPCODE_NAK) {
      throw new GcsError('PROTOCOL_ERROR', `MAVFTP RemoveFile failed (err=${resp.data[0] ?? -1})`);
    }
  }

  async createDirectory(opts: MavftpTarget & { remotePath: string }): Promise<void> {
    const pathBytes = textEncoder.encode(opts.remotePath);
    const resp = await this.sendFtpRequest(opts, OPCODE_CREATE_DIRECTORY, 0, pathBytes.length, 0, pathBytes);
    if (resp.opcode === OPCODE_NAK) {
      throw new GcsError('PROTOCOL_ERROR', `MAVFTP CreateDirectory failed (err=${resp.data[0] ?? -1})`);
    }
  }

  async removeDirectory(opts: MavftpTarget & { remotePath: string }): Promise<void> {
    const pathBytes = textEncoder.encode(opts.remotePath);
    const resp = await this.sendFtpRequest(opts, OPCODE_REMOVE_DIRECTORY, 0, pathBytes.length, 0, pathBytes);
    if (resp.opcode === OPCODE_NAK) {
      throw new GcsError('PROTOCOL_ERROR', `MAVFTP RemoveDirectory failed (err=${resp.data[0] ?? -1})`);
    }
  }

  async calcFileCrc32(opts: MavftpTarget & { remotePath: string }): Promise<number> {
    const pathBytes = textEncoder.encode(opts.remotePath);
    const resp = await this.sendFtpRequest(opts, OPCODE_CALC_FILE_CRC32, 0, pathBytes.length, 0, pathBytes);
    if (resp.opcode === OPCODE_NAK || resp.data.length < 4) {
      throw new GcsError('PROTOCOL_ERROR', `MAVFTP CalcFileCRC32 failed (err=${resp.data[0] ?? -1})`);
    }
    return new DataView(resp.data.buffer, resp.data.byteOffset).getUint32(0, true);
  }

  async resetSessions(opts: MavftpTarget): Promise<void> {
    const resp = await this.sendFtpRequest(opts, OPCODE_RESET_SESSIONS, 0, 0, 0, new Uint8Array(0));
    if (resp.opcode === OPCODE_NAK) {
      throw new GcsError('PROTOCOL_ERROR', `MAVFTP ResetSessions failed (err=${resp.data[0] ?? -1})`);
    }
  }

  private async sendFtpRequest(
    opts: MavftpTarget,
    opcode: number,
    session: number,
    size: number,
    offset: number,
    data: Uint8Array,
  ): Promise<{ opcode: number; session: number; data: Uint8Array }> {
    const seqNum = (this.seq++) & 0xffff;
    const payload = new Uint8Array(251);
    const view = new DataView(payload.buffer);
    view.setUint16(0, seqNum, true);
    payload[2] = session;
    payload[3] = opcode;
    payload[4] = size;
    payload[5] = 0;
    payload[6] = 0;
    payload[7] = 0;
    view.setUint32(8, offset, true);
    payload.set(data.subarray(0, 239), 12);

    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.waiters.delete(onPkt);
        reject(new GcsError('TIMEOUT', 'MAVFTP request timed out'));
      }, opts.timeoutMs ?? 2000);
      timer.unref?.();

      const onPkt = (key: VehicleKey, pkt: ParsedMavlinkPacket) => {
        if (done || key !== opts.vehicleKey) return;
        const arr = (pkt.fields.payload as number[]) ?? [];
        if (arr.length < 12) return;
        const buf = Uint8Array.from(arr);
        const dv = new DataView(buf.buffer);
        const rSeq = dv.getUint16(0, true);
        if (rSeq !== ((seqNum + 1) & 0xffff)) return;
        done = true;
        clearTimeout(timer);
        this.waiters.delete(onPkt);
        const rSize = buf[4]!;
        resolve({
          opcode: buf[3] ?? OPCODE_ACK,
          session: buf[2]!,
          data: buf.slice(12, 12 + rSize),
        });
      };

      this.waiters.add(onPkt);
      this.router
        .sendMessage(opts.linkId, 'FILE_TRANSFER_PROTOCOL', {
          target_network: 0,
          target_system: opts.targetSystem,
          target_component: opts.targetComponent,
          payload: Array.from(payload),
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
