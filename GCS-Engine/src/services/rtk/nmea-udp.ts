import { createSocket, type Socket } from 'node:dgram';
import { decodeGga } from './receiver.js';

/**
 * External UDP NMEA receiver (Task 082).
 *
 * Accepts NMEA GGA sentences over UDP alongside the existing serial
 * receiver. Every sentence is checksum-validated by the shared decoder;
 * fixes carry quality, satellites and HDOP, and are reported stale once
 * older than the configured freshness window. Source selection is
 * explicit: callers pick 'serial', 'udp' or 'none' — nothing silently
 * falls back.
 */
export type PositionSource = 'serial' | 'udp' | 'none';

export interface NmeaFix {
  source: Exclude<PositionSource, 'none'>;
  latitude: number;
  longitude: number;
  altitudeMslM: number | null;
  quality: number;
  satellites: number | null;
  hdop: number | null;
  utc: string;
  receivedAtMs: number;
}

export interface UdpNmeaStats {
  received: number;
  valid: number;
  invalidChecksum: number;
  invalidSentence: number;
  running: boolean;
}

export class UdpNmeaReceiver {
  private socket: Socket | null = null;
  private fix: NmeaFix | null = null;
  private received = 0;
  private valid = 0;
  private invalidChecksum = 0;
  private invalidSentence = 0;
  readonly freshnessMs: number;

  constructor(opts: { freshnessMs?: number } = {}) {
    this.freshnessMs = opts.freshnessMs ?? 5000;
  }

  async start(port: number, address?: string): Promise<void> {
    if (this.socket) throw new Error('UDP NMEA receiver already running; stop it first');
    const socket = createSocket('udp4');
    this.socket = socket;
    socket.on('message', (msg) => {
      this.handle(msg.toString('utf8'));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('error', reject);
        socket.bind(port, address, () => resolve());
      });
    } catch (err) {
      socket.close();
      this.socket = null;
      throw err;
    }
  }

  stop(): void {
    this.socket?.close();
    this.socket = null;
  }

  get running(): boolean {
    return this.socket !== null;
  }

  /** Parse one datagram (may contain several lines); returns the newest fix accepted, if any. */
  handle(text: string, nowMs = Date.now()): NmeaFix | null {
    let newest: NmeaFix | null = null;
    for (const line of text.split(/\r?\n/)) {
      const sentence = line.trim();
      if (!sentence) continue;
      this.received++;
      try {
        const gga = decodeGga(sentence);
        this.valid++;
        newest = {
          source: 'udp',
          latitude: gga.latitude,
          longitude: gga.longitude,
          altitudeMslM: gga.altitudeMslM,
          quality: gga.quality,
          satellites: gga.satellites,
          hdop: gga.hdop,
          utc: gga.utc ?? '',
          receivedAtMs: nowMs,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/checksum/i.test(msg)) this.invalidChecksum++;
        else this.invalidSentence++;
      }
    }
    if (newest) this.fix = newest;
    return newest;
  }

  currentFix(nowMs = Date.now()): (NmeaFix & { stale: boolean }) | null {
    if (!this.fix) return null;
    return { ...this.fix, stale: nowMs - this.fix.receivedAtMs > this.freshnessMs };
  }

  stats(): UdpNmeaStats {
    return {
      received: this.received,
      valid: this.valid,
      invalidChecksum: this.invalidChecksum,
      invalidSentence: this.invalidSentence,
      running: this.running,
    };
  }
}

/** Explicit source selection: never substitutes a stale/unavailable source silently. */
export function selectPositionFix(
  source: PositionSource,
  sources: { serial: NmeaFix | null; udp: NmeaFix | null },
  nowMs = Date.now(),
  freshnessMs = 5000,
): { fix: NmeaFix | null; source: PositionSource; problem?: string } {
  if (source === 'none') return { fix: null, source };
  const fix = sources[source];
  if (!fix) return { fix: null, source, problem: `${source} position source has no fix` };
  if (nowMs - fix.receivedAtMs > freshnessMs)
    return { fix: null, source, problem: `${source} position source is stale` };
  return { fix, source };
}
