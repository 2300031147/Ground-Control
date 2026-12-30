import { linuxUsbPorts } from './linux.js';
import { SerialPort, SerialPortMock } from 'serialport';
import type { EventEmitter } from 'node:events';
import { GcsError, type LinkConnectionState, type LinkStats, type SerialLinkConfig } from '../../models/index.js';
import {
  LinkStatsTracker,
  type SerialDeviceInfo,
  type TransportCallbacks,
  type TransportLink,
} from '../interfaces/index.js';

export interface SerialPortLike extends EventEmitter {
  isOpen: boolean;
  open(callback?: (err: Error | null) => void): void;
  close(callback?: (err: Error | null) => void): void;
  write(data: Uint8Array | Buffer, callback?: (err: Error | null | undefined) => void): boolean;
  drain?(callback?: (err: Error | null) => void): void;
}

export type SerialPortFactory = (config: SerialLinkConfig) => SerialPortLike;

export async function discoverSerialDevices(): Promise<SerialDeviceInfo[]> {
  try {
    const linux = process.platform === 'linux';
    const ports = await SerialPort.list().catch((error) => {
      if (!linux) throw error;
      return [];
    });
    const devices: SerialDeviceInfo[] = ports.map((p) => ({
      path: p.path,
      manufacturer: p.manufacturer,
      serialNumber: p.serialNumber,
      vendorId: p.vendorId,
      productId: p.productId,
      pnpId: p.pnpId,
      locationId: 'locationId' in p && typeof p.locationId === 'string' ? p.locationId : undefined,
      friendlyName: 'friendlyName' in p && typeof p.friendlyName === 'string' ? p.friendlyName : undefined,
    }));
    if (linux) {
      for (const usb of await linuxUsbPorts()) {
        const match = devices.find((d) => d.path === usb.path);
        if (!match) devices.push(usb);
        else {
          match.vendorId ??= usb.vendorId;
          match.productId ??= usb.productId;
          match.manufacturer ??= usb.manufacturer;
          match.friendlyName ??= usb.friendlyName;
          match.serialNumber ??= usb.serialNumber;
          match.pnpId ??= usb.pnpId;
          match.locationId ??= usb.locationId;
        }
      }
    }
    return devices;
  } catch (err) {
    throw new GcsError('TRANSPORT_ERROR', 'Failed to list serial devices', { cause: err });
  }
}

export function createDefaultSerialPort(config: SerialLinkConfig): SerialPortLike {
  return new SerialPort({
    path: config.path,
    baudRate: config.baudRate,
    dataBits: config.dataBits ?? 8,
    stopBits: config.stopBits ?? 1,
    parity: config.parity ?? 'none',
    autoOpen: false,
  }) as unknown as SerialPortLike;
}

export { SerialPortMock };

export class SerialTransportLink implements TransportLink {
  public readonly id: string;
  public readonly type = 'serial' as const;
  private port: SerialPortLike | null = null;
  private state: LinkConnectionState = 'disconnected';
  private readonly stats: LinkStatsTracker;
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(
    public readonly config: SerialLinkConfig,
    private readonly callbacks: TransportCallbacks,
    private readonly portFactory: SerialPortFactory = createDefaultSerialPort,
  ) {
    this.id = config.id;
    this.stats = new LinkStatsTracker(config.id, 'serial');
  }

  async connect(): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return;
    this.manualDisconnect = false;
    this.clearReconnect();
    this.setState('connecting');

    await new Promise<void>((resolve, reject) => {
      const port = this.portFactory(this.config);
      let settled = false;
      const timeoutMs = this.config.timeoutMs ?? 5000;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          const msg = `Serial open timed out for ${this.config.path}`;
          this.stats.onError(msg);
          this.setState('error', msg);
          reject(new GcsError('TIMEOUT', msg));
        }
      }, timeoutMs);

      port.on('data', (chunk: Buffer | Uint8Array) => {
        const view =
          chunk instanceof Buffer
            ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
            : new Uint8Array(chunk);
        this.stats.onBytesReceived(view.byteLength);
        this.callbacks.onData(this.id, view, Date.now());
      });

      port.on('error', (err: Error) => {
        this.stats.onError(err.message);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this.setState('error', err.message);
          reject(new GcsError('TRANSPORT_ERROR', err.message, { cause: err }));
        } else {
          this.setState('error', err.message);
        }
      });

      port.on('close', () => {
        if (this.port === port) this.port = null;
        if (!this.manualDisconnect && this.config.autoReconnect) {
          this.scheduleReconnect();
        } else if (!this.manualDisconnect) {
          this.setState('disconnected');
        }
      });

      port.open((err) => {
        if (settled || this.manualDisconnect) {
          if (port.isOpen) port.close(() => {});
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(new GcsError('TRANSPORT_ERROR', 'Serial open cancelled'));
          }
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (err) {
          this.stats.onError(err.message);
          this.setState('error', err.message);
          reject(new GcsError('TRANSPORT_ERROR', err.message, { cause: err }));
          return;
        }
        this.port = port;
        this.stats.onError(null);
        this.setState('connected');
        resolve();
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.manualDisconnect || this.reconnectTimer) return;
    this.setState('reconnecting');
    const delay = this.config.reconnectIntervalMs ?? 2000;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualDisconnect) return;
      this.stats.onReconnect();
      this.connect().catch(() => {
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
    const port = this.port;
    this.port = null;
    if (port && port.isOpen) {
      await new Promise<void>((resolve) => {
        port.close(() => resolve());
      });
    }
    this.setState('disconnected');
  }

  async send(data: Uint8Array): Promise<void> {
    if (!this.port || !this.port.isOpen || this.state !== 'connected') {
      throw new GcsError('TRANSPORT_ERROR', `Serial link '${this.id}' is not open`);
    }
    await new Promise<void>((resolve, reject) => {
      this.port!.write(data, (err) => {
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
