import { createSocket, type Socket } from 'node:dgram';
import { GcsError } from '../../models/index.js';
import type { ManagedService } from '../../core/index.js';
import type { ServiceHealth } from '../../models/index.js';

/**
 * HIL bridge for X-Plane (parity with Mission Planner's Simulation → HIL):
 * receives X-Plane UDP DATA datagrams, converts each frame to MAVLink
 * HIL_STATE / HIL_GPS and forwards them over an existing GCS link so a
 * real autopilot (or SITL) flies the simulator state. Parsing is pure and
 * exported for tests; no external simulator code is read or copied.
 */

export interface XPlaneDataFrame {
  /** X-Plane data index (e.g. 17 = lat/lon/alt, 20 = velocities, 16 = angular rates). */
  index: number;
  values: number[];
}

/** X-Plane DATA datagram: 4-byte "DATA" header, then 4-byte index + 8×4-byte float rows (36 bytes each). */
export function parseXPlaneData(datagram: Uint8Array): XPlaneDataFrame[] {
  if (datagram.length < 40) throw new Error('X-Plane DATA datagram too short');
  if (String.fromCharCode(...datagram.slice(0, 4)) !== 'DATA') throw new Error('Not an X-Plane DATA datagram');
  const view = new DataView(datagram.buffer, datagram.byteOffset, datagram.byteLength);
  const frames: XPlaneDataFrame[] = [];
  const rows = Math.floor((datagram.length - 4) / 36);
  for (let r = 0; r < rows; r++) {
    const at = 4 + r * 36;
    const index = view.getInt32(at, false);
    const values: number[] = [];
    for (let i = 0; i < 8; i++) values.push(view.getFloat32(at + 4 + i * 4, false));
    frames.push({ index, values });
  }
  return frames;
}

export interface XPlaneEuler_deg {
  rollDeg: number;
  pitchDeg: number;
  headingDeg: number;
}

/** Row 17/18 pitch data in X-Plane is [roll, pitch, yaw, ...] in degrees (indices 17–18 vary by version). */
export function xplaneAttitude(frames: XPlaneDataFrame[]): XPlaneEuler_deg | null {
  for (const f of frames) {
    if (f.index === 17 || f.index === 18) {
      return { rollDeg: f.values[0]!, pitchDeg: f.values[1]!, headingDeg: f.values[2]! };
    }
  }
  return null;
}

export function xplaneVelocity(frames: XPlaneDataFrame[]): { vnMs: number; veMs: number; vdMs: number } | null {
  for (const f of frames) {
    if (f.index === 20) return { vnMs: f.values[0]!, veMs: f.values[1]!, vdMs: f.values[2]! };
  }
  return null;
}

export function xplanePosition(frames: XPlaneDataFrame[]): { latDeg: number; lonDeg: number; altMslM: number } | null {
  for (const f of frames) {
    // X-Plane 11+ index 17: [latDeg, lonDeg, altMslM, aglM, ...]
    if (f.index === 17) return { latDeg: f.values[0]!, lonDeg: f.values[1]!, altMslM: f.values[2]! };
  }
  return null;
}

export interface HilOutbound {
  hilState: {
    latDeg: number;
    lonDeg: number;
    altMslM: number;
    rollDeg: number;
    pitchDeg: number;
    yawDeg: number;
    vxMs: number;
    vyMs: number;
    vzMs: number;
    altAglM: number;
  };
  hilGps: {
    latDeg: number;
    lonDeg: number;
    altMslM: number;
    ephCm: number;
    satellitesVisible: number;
  };
}

/**
 * One-datatable conversion to the HIL_STATE + HIL_GPS pair the autopilot
 * consumes (Mission Planner parity). Returns null when the datagram lacks
 * position (e.g. only joystick data), instead of fabricating values.
 */
export function xplaneToHil(frames: XPlaneDataFrame[]): HilOutbound | null {
  const pos = xplanePosition(frames);
  if (!pos) return null;
  const att = xplaneAttitude(frames) ?? { rollDeg: 0, pitchDeg: 0, headingDeg: 0 };
  const vel = xplaneVelocity(frames) ?? { vnMs: 0, veMs: 0, vdMs: 0 };
  return {
    hilState: {
      latDeg: pos.latDeg,
      lonDeg: pos.lonDeg,
      altMslM: pos.altMslM,
      rollDeg: att.rollDeg,
      pitchDeg: att.pitchDeg,
      yawDeg: att.headingDeg,
      vxMs: vel.vnMs,
      vyMs: vel.veMs,
      vzMs: vel.vdMs,
      altAglM: Math.max(0, pos.altMslM),
    },
    hilGps: {
      latDeg: pos.latDeg,
      lonDeg: pos.lonDeg,
      altMslM: pos.altMslM,
      ephCm: 20,
      satellitesVisible: 14,
    },
  };
}

export interface XPlaneHilConfig {
  /** UDP port X-Plane exports data to (its "Inet 3" output or --UDPOUT target). */
  listenPort: number;
  listenAddress?: string;
  /** GCS link the HIL_* frames are sent on (a connected vehicle link id). */
  linkId: string;
  /** HIL_STATE/HIL_GPS system/component identity of the simulated vehicle. */
  sysId: number;
  compId?: number;
  /** Cap datagrams per second so a runaway exporter cannot flood the link. */
  maxDatagramsPerSecond?: number;
}

export interface XPlaneHilStats {
  datagrams: number;
  forwarded: number;
  skippedNoPosition: number;
  rateLimited: number;
  malformed: number;
  running: boolean;
  lastForwardMs: number | null;
  /** Milliseconds since the last forwarded datagram; null when none yet. */
  ageMs: number | null;
}

interface BridgeDeps {
  warn: (message: string) => void;
  send: (linkId: string, msgName: string, fields: Record<string, unknown>) => Promise<unknown>;
}

export class XPlaneHilBridge implements ManagedService {
  public readonly name = 'xplane-hil-bridge';
  private socket: Socket | null = null;
  private config: XPlaneHilConfig | null = null;
  private readonly stats_ = { datagrams: 0, forwarded: 0, skippedNoPosition: 0, rateLimited: 0, malformed: 0 };
  private lastForwardMs: number | null = null;
  private windowStartMs = 0;
  private windowCount = 0;

  constructor(private readonly deps: BridgeDeps) {}

  get running(): boolean {
    return this.socket !== null;
  }

  async start(): Promise<void> {
    // Registry lifecycle hook: the bridge idles until an operator calls
    // begin(config) with the X-Plane listen port and target link.
  }

  /** Operator start: bind the UDP listener and begin forwarding HIL frames. */
  async begin(config: XPlaneHilConfig): Promise<void> {
    if (this.socket) throw new GcsError('CONFLICT', 'X-Plane HIL bridge already running; stop it first');
    this.config = config;
    const socket = createSocket('udp4');
    this.socket = socket;
    socket.on('message', (msg) => {
      try {
        this.handle(msg);
      } catch (err) {
        this.stats_.malformed++;
        this.deps.warn('xplane-hil: ' + (err instanceof Error ? err.message : String(err)));
      }
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('error', reject);
      socket.bind(config.listenPort, config.listenAddress ?? '0.0.0.0', () => resolve());
    });
  }

  stop(): void {
    this.socket?.close();
    this.socket = null;
    this.config = null;
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: this.socket !== null,
      status: this.socket ? `forwarding on :${this.config?.listenPort}` : 'stopped',
      lastUpdatedAtMs: Date.now(),
    };
  }

  /** Pure conversion + rate limiting; exposed for tests without sockets. */
  handle(datagram: Uint8Array, nowMs = Date.now()): boolean {
    if (!this.config) throw new GcsError('PRECONDITION_FAILED', 'X-Plane HIL bridge not configured');
    this.stats_.datagrams++;
    if (!this.windowStartMs || nowMs - this.windowStartMs >= 1000) {
      this.windowStartMs = nowMs;
      this.windowCount = 0;
    }
    if (++this.windowCount > (this.config.maxDatagramsPerSecond ?? 200)) {
      this.stats_.rateLimited++;
      return false;
    }
    let frames: XPlaneDataFrame[];
    try {
      frames = parseXPlaneData(datagram);
    } catch {
      this.stats_.malformed++;
      return false;
    }
    const hil = xplaneToHil(frames);
    if (!hil) {
      this.stats_.skippedNoPosition++;
      return false;
    }
    const { linkId } = this.config;
    void this.deps
      .send(linkId, 'HIL_STATE', {
        time_usec: BigInt(nowMs * 1000),
        quat: [1, 0, 0, 0],
        roll: (hil.hilState.rollDeg * Math.PI) / 180,
        pitch: (hil.hilState.pitchDeg * Math.PI) / 180,
        yaw: (hil.hilState.yawDeg * Math.PI) / 180,
        rollspeed: 0,
        pitchspeed: 0,
        yawspeed: 0,
        lat: hil.hilState.latDeg * 1e7,
        lon: hil.hilState.lonDeg * 1e7,
        alt: hil.hilState.altMslM * 1000,
        vx: hil.hilState.vxMs * 100,
        vy: hil.hilState.vyMs * 100,
        vz: hil.hilState.vzMs * 100,
        ind_airspeed: 65535,
        true_airspeed: 65535,
        xacc: 0,
        yacc: 0,
        zacc: 0,
      })
      .catch(() => {});
    void this.deps
      .send(linkId, 'HIL_GPS', {
        time_usec: BigInt(nowMs * 1000),
        fix_type: 3,
        lat: hil.hilGps.latDeg * 1e7,
        lon: hil.hilGps.lonDeg * 1e7,
        alt: hil.hilGps.altMslM * 1000,
        eph: hil.hilGps.ephCm,
        epv: hil.hilGps.ephCm * 2,
        vel: Math.hypot(hil.hilState.vxMs, hil.hilState.vyMs, hil.hilState.vzMs) * 100,
        vn: hil.hilState.vxMs * 100,
        ve: hil.hilState.vyMs * 100,
        vd: hil.hilState.vzMs * 100,
        cog: 65535,
        satellites_visible: hil.hilGps.satellitesVisible,
      })
      .catch(() => {});
    this.stats_.forwarded++;
    this.lastForwardMs = nowMs;
    return true;
  }

  stats(nowMs = Date.now()): XPlaneHilStats {
    return {
      ...this.stats_,
      running: this.running,
      lastForwardMs: this.lastForwardMs,
      ageMs: this.lastForwardMs === null ? null : nowMs - this.lastForwardMs,
    };
  }
}
