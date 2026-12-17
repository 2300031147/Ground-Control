import net from 'node:net';
import { GcsError, type LinkConnectionState, type LinkStats, type TcpLinkConfig } from '../../models/index.js';
import { LinkStatsTracker, type TransportCallbacks, type TransportLink } from '../interfaces/index.js';

export class TcpTransportLink implements TransportLink {
  public readonly id: string;
  public readonly type = 'tcp' as const;
  private socket: net.Socket | null = null;
  private server: net.Server | null = null;
  private state: LinkConnectionState = 'disconnected';
  private readonly stats: LinkStatsTracker;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private manualDisconnect = false;
  private boundPort: number | null = null;

  constructor(
    public readonly config: TcpLinkConfig,
    private readonly callbacks: TransportCallbacks,
  ) {
    this.id = config.id;
    this.stats = new LinkStatsTracker(config.id, 'tcp');
  }

  getBoundPort(): number | null {
    return this.boundPort;
  }

  async connect(): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return;
    this.manualDisconnect = false;
    this.clearReconnect();
    this.setState('connecting');

    if (this.config.mode === 'server') {
      await this.startServer();
    } else {
      await this.connectClient();
    }
  }

  private async startServer(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const server = net.createServer((clientSock) => {
        if (this.socket && !this.socket.destroyed) {
          this.socket.destroy();
        }
        this.attachSocket(clientSock);
      });

      server.on('error', (err) => {
        this.stats.onError(err.message);
        if (this.state === 'connecting') {
          this.setState('error', err.message);
          reject(new GcsError('TRANSPORT_ERROR', err.message, { cause: err }));
        }
      });

      server.listen(this.config.port, this.config.host, () => {
        this.server = server;
        const addr = server.address();
        this.boundPort = typeof addr === 'object' && addr ? addr.port : this.config.port;
        this.setState('connected');
        resolve();
      });
    });
  }

  private async connectClient(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const sock = new net.Socket();
      let settled = false;
      const timeoutMs = this.config.timeoutMs ?? 5000;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          sock.destroy();
          const msg = `TCP connect timed out for ${this.config.host}:${this.config.port}`;
          this.stats.onError(msg);
          this.setState('error', msg);
          reject(new GcsError('TIMEOUT', msg));
        }
      }, timeoutMs);

      sock.once('connect', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sock.setNoDelay(true);
        this.attachSocket(sock);
        this.stats.onError(null);
        this.setState('connected');
        resolve();
      });

      sock.once('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          sock.destroy();
          this.stats.onError(err.message);
          this.setState('error', err.message);
          reject(new GcsError('TRANSPORT_ERROR', err.message, { cause: err }));
        }
      });

      sock.connect(this.config.port, this.config.host);
    });
  }

  private attachSocket(sock: net.Socket): void {
    this.socket = sock;
    sock.on('data', (chunk: Buffer) => {
      const view = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      this.stats.onBytesReceived(view.byteLength);
      this.callbacks.onData(this.id, view, Date.now());
    });
    sock.on('error', (err) => {
      this.stats.onError(err.message);
    });
    sock.on('close', () => {
      if (this.socket === sock) {
        this.socket = null;
      }
      if (!this.manualDisconnect && this.config.mode === 'client') {
        if (this.config.autoReconnect) {
          this.scheduleReconnect();
        } else {
          this.setState('disconnected');
        }
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.manualDisconnect || this.reconnectTimer) return;
    this.setState('reconnecting');
    const delay = this.config.reconnectIntervalMs ?? 1500;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualDisconnect) return;
      this.stats.onReconnect();
      this.connectClient().catch(() => {
        if (!this.manualDisconnect && this.config.autoReconnect) {
          this.scheduleReconnect();
        }
      });
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  async disconnect(): Promise<void> {
    this.manualDisconnect = true;
    this.clearReconnect();
    const sock = this.socket;
    this.socket = null;
    if (sock && !sock.destroyed) {
      await new Promise<void>((resolve) => {
        sock.once('close', () => resolve());
        sock.destroy();
      });
    }
    const srv = this.server;
    this.server = null;
    this.boundPort = null;
    if (srv) {
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
      });
    }
    this.setState('disconnected');
  }

  async send(data: Uint8Array): Promise<void> {
    if (!this.socket || this.socket.destroyed || this.state !== 'connected') {
      throw new GcsError('TRANSPORT_ERROR', `TCP link '${this.id}' has no active socket`);
    }
    await new Promise<void>((resolve, reject) => {
      this.socket!.write(data, (err) => {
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
