import type { ParsedMavlinkPacket } from '../../protocol/parser/index.js';

type Source = { heartbeat: number; kind: string; uid?: string; uid2?: string; boot?: number };
// Only automatically opened ports use this guard. Never route frames from a
// replacement aircraft to pending transactions for the previous aircraft.
export class SerialIdentity {
  private sources = new Map<number, Source>();
  invalid = false;
  conflictingSource = false;
  get confirmed() {
    return this.sources.size > 0;
  }
  expire(now: number) {
    for (const source of this.sources.values()) if (now - source.heartbeat >= 4500) this.invalid = true;
    return this.invalid;
  }
  accept(p: ParsedMavlinkPacket, gcs: number) {
    if (this.expire(p.receivedAtMs)) return false;
    if (!p.sysId || p.sysId === gcs) return false;
    const source = this.sources.get(p.sysId);
    if (p.compId !== 1) return !!source && p.msgName !== 'HEARTBEAT';
    if (p.msgName === 'HEARTBEAT') {
      const { type, autopilot } = p.fields;
      if (type === 6 || autopilot === 8) return false;
      const kind = autopilot + '/' + String(type);
      if (source && source.kind !== kind) {
        this.conflictingSource = true;
        this.invalid = true;
        return false;
      }
      if (source) source.heartbeat = p.receivedAtMs;
      else this.sources.set(p.sysId, { heartbeat: p.receivedAtMs, kind });
      return true;
    }
    if (!source) return false;
    if (p.msgName === 'AUTOPILOT_VERSION') {
      // Raw bytes retain all 64 UID bits. MAVLink 2 can truncate trailing zeros.
      for (const [field, start, length] of [
        ['uid', 8, 8],
        ['uid2', 60, 18],
      ] as const) {
        const bytes = Buffer.alloc(length);
        bytes.set(p.payload.subarray(start, start + length));
        if (!bytes.some(Boolean)) continue;
        const value = bytes.toString('hex');
        if (source[field] && source[field] !== value) this.invalid = this.conflictingSource = true;
        source[field] = value;
      }
    }
    if (p.msgName === 'ATTITUDE') {
      const t = Number(p.fields.time_boot_ms);
      if (source.boot !== undefined && t + 3000 < source.boot) this.invalid = true;
      if (Number.isFinite(t)) source.boot = Math.max(source.boot ?? 0, t);
    }
    return !this.invalid;
  }
}
