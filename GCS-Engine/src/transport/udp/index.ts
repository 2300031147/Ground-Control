import dgram from 'node:dgram';
import { GcsError, type LinkConnectionState, type LinkStats, type UdpLinkConfig } from '../../models/index.js';
import { LinkStatsTracker, type TransportCallbacks, type TransportLink } from '../interfaces/index.js';

export class UdpTransportLink implements TransportLink {
  public readonly id: string;
  public readonly type = 'udp' as const;
  private socket: dgram.Socket | null = null;
  private state: LinkConnectionState = 'disconnected';
  private readonly stats: LinkStatsTracker;
  private remoteHost: string | undefined;
  private remotePort: number | undefined;
  private boundPort: number | null = null;

  constructor(
    public readonly config: UdpLinkConfig,
    private readonly callbacks: TransportCallbacks,
  ) {
    this.id = config.id;
    this.stats = new LinkStatsTracker(config.id, 'udp');
    this.remoteHost = config.remoteHost;
    this.remotePort = config.remotePort;
  }

  getBoundPort(): number | null {
    return this.boundPort;
  }

  async connect(): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return;
    this.setState('connecting');

    await new Promise<void>((resolve, reject) => {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      let settled = false;

      const timeoutMs = this.config.timeoutMs ?? 5000;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          sock.close();
          const err = new GcsError('TIMEOUT', `UDP bind timed out for link ${this.id}`);
          this.setState('error', err.message);
          reject(err);
        }
      }, timeoutMs);

      sock.on('error', (err) => {
        this.stats.onError(err.message);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          sock.close();
          this.setState('error', err.message);
          reject(new GcsError('TRANSPORT_ERROR', err.message, { cause: err }));
        } else {
          this.setState('error', err.message);
        }
      });

      sock.on('message', (msg, rinfo) => {
        if (!this.remoteHost || !this.remotePort) {
          this.remoteHost = rinfo.address;
          this.remotePort = rinfo.port;
        }
        const copy = new Uint8Array(msg.buffer, msg.byteOffset, msg.byteLength);
        this.stats.onBytesReceived(copy.byteLength);
        this.callbacks.onData(this.id, copy, Date.now());
      });

      sock.on('listening', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.socket = sock;
        this.boundPort = sock.address().port;
        this.stats.onError(null);
        this.setState('connected');
        resolve();
      });

      sock.bind(this.config.localPort, this.config.localHost ?? '0.0.0.0');
    });
  }

  async disconnect(): Promise<void> {
    const sock = this.socket;
    this.socket = null;
    this.boundPort = null;
    if (sock) {
      await new Promise<void>((resolve) => {
        sock.close(() => resolve());
      });
    }
    this.setState('disconnected');
  }

  async send(data: Uint8Array): Promise<void> {
    if (!this.socket || this.state !== 'connected') {
      throw new GcsError('TRANSPORT_ERROR', `UDP link '${this.id}' is not connected`);
    }
    if (!this.remoteHost || !this.remotePort) {
      throw new GcsError('TRANSPORT_ERROR', `UDP link '${this.id}' has no remote target yet`);
    }
    const host = this.remoteHost;
    const port = this.remotePort;
    await new Promise<void>((resolve, reject) => {
      this.socket!.send(data, port, host, (err) => {
        if (err) {
          this.stats.onError(err.message);
          reject(new GcsError('TRANSPORT_ERROR', err.message, { cause: err }));
          return;
        }
        this.stats.onBytesSent(data.byteLength);
        resolve();
      });
    });
  }

  getState(): LinkConnectionState {
    return this.state;
  }

  getStats(): LinkStats {
    return this.stats.snapshot(this.state);
  }

  recordProtocolMetrics(malformedDelta: number, crcErrorDelta: number): void {
    this.stats.recordProtocolMetrics(malformedDelta, crcErrorDelta);
  }

  updateLatencyEstimate(latencyMs: number): void {
    this.stats.updateLatencyEstimate(latencyMs);
  }

  private setState(state: LinkConnectionState, error?: string): void {
    this.state = state;
    this.callbacks.onStateChange(this.id, state, error);
  }
}
