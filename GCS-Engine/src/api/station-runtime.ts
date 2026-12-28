import net from 'node:net';
import { SerialPort } from 'serialport';
import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError, type VehicleKey } from '../models/index.js';
import { classifyUsb } from './usbIdentity.js';
import { configureBase, ReceiverStream, ubx } from '../services/rtk/base-station.js';

export function decodeSbs(line: string) {
  const f = line.split(',');
  if (
    f[0] !== 'MSG' ||
    f[1] !== '3' ||
    !/^[A-F0-9]{6}$/i.test(f[4] ?? '') ||
    !f[14]?.trim() ||
    !f[15]?.trim()
  )
    return;
  const latitude = Number(f[14]),
    longitude = Number(f[15]),
    altitude = Number(f[11]);
  if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return;
  return {
    icao: f[4]!.toUpperCase(),
    latitude,
    longitude,
    altitudeFt: f[11]?.trim() && Number.isFinite(altitude) ? altitude : null,
    receivedAt: Date.now(),
  };
}
export class StationRuntime {
  private serial?: SerialPort;
  private receiver?: ReceiverStream;
  private poll?: NodeJS.Timeout;
  private selected?: { key: VehicleKey; firstSeen: number };
  private socket?: net.Socket;
  private tracks = new Map<string, NonNullable<ReturnType<typeof decodeSbs>>>();
  private autoId?: string;
  private logTimer?: NodeJS.Timeout;
  private lastSession?: string;
  private receiverError = '';
  private trafficError = '';
  private logError = '';
  private sent = 0;
  private correctionChain = Promise.resolve();
  private queued = 0;
  recordingStopped(id: string) {
    if (this.autoId === id) this.autoId = undefined;
  }
  constructor(private readonly g: GcsBackendApi) {}
  autoLog(enabled: boolean) {
    clearInterval(this.logTimer);
    const stop = () => {
      if (this.autoId) {
        try {
          this.g.recording.stopRecording(this.autoId);
        } catch {
          /* Already stopped manually. */
        }
        this.autoId = undefined;
      }
    };
    if (!enabled) {
      stop();
      this.lastSession = undefined;
      return;
    }
    const update = () => {
      const v = this.g.vehicles.getActiveVehicle();
      const session =
        v?.connectionStatus === 'connected' && v.identity.componentId === 1
          ? v.identity.vehicleKey + '@' + v.firstSeenAtMs
          : undefined;
      if (this.lastSession === session) return;
      stop();
      this.lastSession = session;
      if (!session || !v) return;
      try {
        this.autoId = this.g.recording.startRecording({
          vehicleKey: v.identity.vehicleKey,
          notes: 'Automatic telemetry',
        }).recordingId;
        this.logError = '';
      } catch (e) {
        this.logError = String(e);
      }
    };
    update();
    this.logTimer = setInterval(update, 1000);
    this.logTimer.unref();
  }
  private stopReceiver() {
    clearInterval(this.poll);
    this.selected = undefined;
    const old = this.serial;
    this.serial = undefined;
    this.receiver = undefined;
    if (old?.isOpen) old.close();
  }
  private forward(frame: Buffer) {
    const target = this.selected;
    if (!target) return;
    if (this.queued >= 24) {
      this.receiverError = 'Correction link overloaded. Forwarding stopped.';
      this.selected = undefined;
      return;
    }
    const arrived = Date.now();
    this.queued++;
    // A serial read can contain several RTCM messages. Keep fragments together
    // and discard queued work immediately after a target or session change.
    this.correctionChain = this.correctionChain
      .then(async () => {
        if (this.selected !== target) return;
        const v = this.g.vehicles.getVehicle(target.key);
        if (
          v.firstSeenAtMs !== target.firstSeen ||
          !v.identity.trusted ||
          v.connectionStatus !== 'connected' ||
          !(v.heartbeatAgeMs >= 0 && v.heartbeatAgeMs <= 2500) ||
          this.g.vehicles.getActiveVehicle()?.identity.vehicleKey !== target.key
        )
          throw Error('Target changed or disconnected');
        if (Date.now() - arrived > 1500) throw Error('Correction link too slow. Forwarding stopped.');
        await this.g.rtkTerrain.injectRtcm(frame, { vehicleKey: target.key });
        if (this.selected === target) this.sent++;
      })
      .catch((error) => {
        if (this.selected === target) {
          this.receiverError = String(error);
          this.selected = undefined;
        }
      })
      .finally(() => {
        this.queued--;
      });
  }
  private stopTraffic() {
    this.socket?.destroy();
    this.socket = undefined;
    this.tracks.clear();
  }
  stop() {
    this.autoLog(false);
    this.stopTraffic();
    this.stopReceiver();
  }
  status() {
    const r = this.receiver;
    for (const [key, t] of this.tracks) if (Date.now() - t.receivedAt > 15000) this.tracks.delete(key);
    return {
      serial: this.serial?.isOpen ? this.serial.path : null,
      fix: r?.fix,
      survey: r?.survey,
      identified: r?.identified,
      configuration: r?.configuration,
      invalid: r?.invalid,
      corrections: r?.corrections,
      forwarding: this.selected?.key,
      sent: this.sent,
      receiverError: this.receiverError,
      trafficError: this.trafficError,
      traffic: [...this.tracks.values()],
      trafficConnected: this.socket?.readyState === 'open',
      automaticRecording: this.autoId,
      logError: this.logError,
    };
  }
  async action(input: Record<string, unknown>) {
    switch (input.action) {
      case 'traffic-stop':
        this.stopTraffic();
        break;
      case 'traffic-start': {
        const { host, port } = z
          .object({ host: z.string().regex(/^[a-z0-9.:-]{1,253}$/i), port: z.int().min(1).max(65535) })
          .parse(input);
        this.stopTraffic();
        this.trafficError = '';
        const client = (this.socket = net.createConnection({ host, port }));
        let buffer = '';
        client.setTimeout(30000, () => client.destroy(Error('No SBS data for 30 seconds')));
        client.on('data', (chunk) => {
          if (this.socket !== client) return;
          const lines = (buffer + chunk.toString('ascii')).split('\n');
          buffer = lines.pop()!.slice(0, 1000);
          for (const line of lines) {
            const t = decodeSbs(line);
            if (t && (this.tracks.size < 500 || this.tracks.has(t.icao))) this.tracks.set(t.icao, t);
          }
        });
        client.on('error', (e) => {
          if (this.socket === client) this.trafficError = e.message;
        });
        client.on('close', () => {
          if (this.socket === client) this.stopTraffic();
        });
        break;
      }
      case 'close':
        this.stopReceiver();
        break;
      case 'open': {
        const { path, baudRate } = z
          .object({ path: z.string().min(1), baudRate: z.int().min(1200).max(4000000) })
          .parse(input);
        const device = (await this.g.connections.listSerialDevices()).find((d) => d.path === path);
        if (
          !device ||
          classifyUsb(device).role === 'controller' ||
          this.g.connections.serialInUse(path) ||
          this.serial
        )
          throw new GcsError('PRECONDITION_FAILED', 'Choose an unused GNSS serial device.');
        const port = (this.serial = new SerialPort({ path, baudRate, autoOpen: false, lock: true }));
        const reader = (this.receiver = new ReceiverStream((frame) => void this.forward(frame)));
        this.receiverError = '';
        this.sent = 0;
        port.on('data', (buf) => reader.push(buf));
        port.on('error', (e) => {
          if (this.serial === port) {
            this.receiverError = e.message;
            this.stopReceiver();
          }
        });
        port.on('close', () => {
          if (this.serial === port) this.stopReceiver();
        });
        try {
          await new Promise<void>((ok, fail) => port.open((e) => (e ? fail(e) : ok())));
        } catch (e) {
          if (this.serial === port) this.stopReceiver();
          throw e;
        }
        if (this.serial !== port) {
          port.close();
          throw Error('Open cancelled');
        }
        break;
      }
      case 'identify':
        if (!this.serial?.isOpen) throw Error('Open a u-blox base first');
        this.serial.write(ubx(10, 4));
        break;
      case 'configure': {
        if (!this.serial?.isOpen || !this.receiver?.identified || input.confirm !== true)
          throw new GcsError('PRECONDITION_FAILED', 'Identify and confirm the selected u-blox base');
        const bytes = configureBase(input.mode);
        this.selected = undefined;
        this.receiver.survey = undefined;
        this.receiver.configuration = 'Awaiting receiver acknowledgement';
        this.serial.write(bytes);
        clearInterval(this.poll);
        this.poll = setInterval(() => {
          if (this.serial?.isOpen) this.serial.write(ubx(1, 0x3b));
        }, 2000);
        break;
      }
      case 'forward': {
        const key = z.string().min(1).parse(input.key) as VehicleKey;
        const v = this.g.vehicles.getVehicle(key);
        if (
          !this.serial?.isOpen ||
          !v.identity.trusted ||
          v.connectionStatus !== 'connected' ||
          input.confirm !== true
        )
          throw new GcsError(
            'PRECONDITION_FAILED',
            'Choose a trusted controller and confirm correction forwarding',
          );
        this.receiverError = '';
        this.selected = { key, firstSeen: v.firstSeenAtMs };
        break;
      }
      case 'stop-forward':
        this.selected = undefined;
        break;
      default:
        throw new GcsError('VALIDATION_ERROR', 'Unknown station action');
    }
    return this.status();
  }
}
