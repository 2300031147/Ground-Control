import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { GcsError } from '../models/index.js';
import type { SerialPortLike } from '../transport/index.js';
import type { GcsBackendApi } from './index.js';

// One selected browser port per engine. The adapter never enumerates devices,
// opens a native path, or receives a client-supplied link ID.
class BrowserPort extends EventEmitter implements SerialPortLike {
  isOpen = false;
  constructor(private readonly ws: WebSocket) { super(); }

  open(done: (err: Error | null) => void) {
    this.isOpen = this.ws.readyState === WebSocket.OPEN;
    done(this.isOpen ? null : Error('Browser USB disconnected'));
  }

  write(data: Uint8Array, done: (err?: Error | null) => void) {
    if (!this.isOpen || this.ws.readyState !== WebSocket.OPEN || this.ws.bufferedAmount > 65536) {
      done(Error('Browser USB unavailable or stalled'));
      this.ws.terminate();
      return false;
    }
    this.ws.send(data, { binary: true }, done);
    return true;
  }

  close(done: (err: Error | null) => void) {
    this.isOpen = false;
    if (this.ws.readyState === WebSocket.OPEN) this.ws.close(1000, 'Link closed');
    done(null);
  }
}

export class BrowserUsb {
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 65536, perMessageDeflate: false });
  private pending?: { origin: string; protocol: string; expires: number };
  private session?: { ws: WebSocket; release: () => Promise<void> };

  constructor(private readonly gcs: GcsBackendApi, private readonly maintenance: () => boolean) {}

  get active() { return !!this.session; }

  authorize(origin?: string) {
    if (process.env.GCS_CONTAINER !== 'docker' || !origin ||
        !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(origin))
      throw new GcsError('UNAUTHORIZED', 'Browser USB requires the local Docker page.');
    if (this.active || this.maintenance()) throw new GcsError('CONFLICT', 'Another USB session is active.');
    const protocol = 'gcs-usb-' + randomUUID();
    this.pending = { origin, protocol, expires: Date.now() + 10000 };
    return { protocol };
  }

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const ticket = this.pending;
    if (!ticket || ticket.expires <= Date.now() || ticket.origin !== req.headers.origin ||
        ticket.protocol !== req.headers['sec-websocket-protocol'] || this.active || this.maintenance()) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    this.pending = undefined;
    this.sockets.handleUpgrade(req, socket, head, ws => this.attach(ws));
  }

  private attach(ws: WebSocket) {
    const id = 'usb-browser-' + randomUUID();
    const port = new BrowserPort(ws);
    const links = this.gcs.connections;
    const opened = links.openUsb('browser:' + id, id, 115200, () => port);
    let closing: Promise<void> | undefined;
    let confirmed = false;
    const deadline = Date.now() + 16000;
    const timer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (links.identityChanged(id)) return ws.close(4001, 'Heartbeat lost or controller identity changed');
      if (!confirmed && this.gcs.vehicles.listVehicles().some(v => v.identity.linkId === id &&
          v.identity.componentId === 1 && v.connectionStatus === 'connected' && v.heartbeatAgeMs < 3500)) {
        confirmed = true;
        ws.send('heartbeat');
      }
      if (!confirmed && Date.now() > deadline) ws.close(4002, 'No controller heartbeat at 115200 baud');
    }, 500);
    timer.unref();
    const release = () => closing ??= (async () => {
      clearInterval(timer);
      port.isOpen = false;
      await opened.catch(() => {});
      if (links.listLinks().some(link => link.linkId === id)) await links.removeLink(id).catch(() => {});
      if (this.session?.ws === ws) this.session = undefined;
    })();
    this.session = { ws, release };
    ws.once('close', () => void release());
    ws.on('error', () => ws.terminate());
    ws.on('message', (data, binary) => {
      if (!binary || !Buffer.isBuffer(data) || !port.isOpen || ws.readyState !== WebSocket.OPEN)
        return ws.close(1003, 'Expected serial data');
      port.emit('data', data);
    });
    void opened.then(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send('ready');
    }).catch(() => ws.close(1011, 'Serial link unavailable'));
  }

  async stop() {
    this.pending = undefined;
    const session = this.session;
    session?.ws.terminate();
    await session?.release();
  }
}
