import { randomUUID } from 'node:crypto';
import type { GcsBackendApi } from './index.js';
import type { SerialDeviceInfo } from '../transport/index.js';

export function flightUsb(d: SerialDeviceInfo) {
  const name = [d.manufacturer, d.pnpId].join(' ');
  if (
    /boot[ _-]?loader|[-_ ]BL(?=$|[^a-z0-9])|DFU|diagnostic|debug|gimbal|GPS|GNSS|console|jtag|rfd[ _-]?(900|868|433)|SiK|telemetry|radio|periph|mavlink.router|[-_]if(?!00(?:$|[^0-9a-f]))[0-9a-f]{2}/i.test(
      name,
    )
  )
    return false;
  const vid = d.vendorId?.toLowerCase().replace(/^0x/, '');
  const pid = d.productId?.toLowerCase().replace(/^0x/, '');
  return (
    (vid === '2dae' && ['1058', '1016', '1017'].includes(pid ?? '')) ||
    // OEM firmware can use a board maker's VID. Confirm identity by MAVLink heartbeat.
    /CubeOrange|CubePilot|pixhawk|ardupilot|crossflight|durandal|kakute|cuav[_ -]?(v5|v6|nora|x7|x25)|matek(h743|f405|f765)|speedybee[_ -]?(f4|f7)|px4[_ -]?(fmu|flight)|flight[_ -]?controller/i.test(name)
  );
}
export function radioUsb(d: SerialDeviceInfo) {
  const name = [d.manufacturer, d.pnpId].join(' ');
  if (
    /boot[ _-]?loader|[-_ ]BL(?=$|[^a-z0-9])|DFU|diagnostic|debug|gimbal|GPS|GNSS|periph|bluetooth|modem|printer|zigbee|jtag|console|[-_]if(?!00(?:$|[^0-9a-f]))[0-9a-f]{2}/i.test(
      name,
    )
  )
    return false;
  if (/\bsik|[_-]sik|rfd[ _-]?(900|868|433)|telemetry|3dr[_ -]?radio|holybro[_ -]?radio/i.test(name)) return true;
  const key = [d.vendorId, d.productId].map((x) => x?.toLowerCase().replace(/^0x/, '')).join(':');
  return ['0403:6001', '10c4:ea60', '1a86:7523', '1a86:55d4', '067b:2303'].includes(key);
}
const rates = [57600, 115200, 38400, 19200, 9600, 230400];
type Entry = {
  radio: boolean;
  baudRate: number;
  nextVersion: number;
  path: string;
  device: string;
  linkId: string;
  state: string;
  since: number;
  retry: number;
  detected: boolean;
  detail?: string;
};
export class UsbDiscovery {
  private conflicts = new Map<string,number>();
  private records = new Map<string, Entry>();
  private timer?: NodeJS.Timeout;
  private pending?: Promise<void>;
  private error = '';
  private enabled = true;
  private pauses = 0;
  private radios = true;
  constructor(private g: GcsBackendApi) {}
  start() {
    const row = this.g.storage
      .getConnection()
      .prepare("SELECT value_json FROM app_settings WHERE key='usb.discovery'")
      .get();
    this.enabled = row?.value_json !== 'false';
    this.radios =
      this.g.storage.getConnection().prepare("SELECT value_json FROM app_settings WHERE key='usb.radios'").get()
        ?.value_json !== 'false';
    this.pauses = 0;
    this.timer = setInterval(() => void this.scan(), 1200);
    this.timer.unref();
    void this.scan();
  }
  status() {
    return {
      enabled: this.enabled,
      radios: this.radios,
      error: this.error,
      ports: [...this.records.values()].map(({ path, state, linkId, detail, radio, baudRate }) => ({
        radio,
        baudRate,
        path,
        state,
        linkId,
        detail,
      })),
    };
  }
  async configure(enabled: boolean, radios = this.radios) {
    this.radios = radios;
    this.g.storage
      .getConnection()
      .prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
      .run('usb.radios', JSON.stringify(radios), Date.now());
    this.g.storage
      .getConnection()
      .prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
      .run('usb.discovery', JSON.stringify(enabled), Date.now());
    this.enabled = enabled;
    await this.pending;
    if (!enabled || !radios) {
      for (const [path, r] of this.records) {
        if ((!enabled || r.radio) && !r.detected && r.state !== 'paused') {
          await this.release(r);
          this.records.delete(path);
        }
      }
    }
    if (enabled) {
      for (const r of this.records.values())
        if (r.state === 'paused' || r.state === 'retry') {
          this.conflicts.delete(r.path);
          await this.release(r);
          r.retry = 0;
          r.state = 'retry';
        }
      await this.scan();
    }
    return this.status();
  }
  manual(id: string, connected = false) {
    for (const r of this.records.values())
      if (r.linkId === id) {
        r.state = connected ? 'waiting' : 'paused';
        r.since = Date.now();
        r.detected = false;
      }
  }
  async switchController(id: string) {
    await this.suspend();
    try {
      const record = [...this.records.values()].find((r) => r.linkId === id);
      if (!record || !this.enabled || (record.radio && !this.radios))
        throw new Error('Select an automatic link with scanning enabled');
      if (
        this.g.vehicles
          .listVehicles()
          .some((v) => v.identity.linkId === id && v.connectionStatus === 'connected' && v.armed !== false)
      )
        throw new Error('Disarm before changing controllers');
      this.conflicts.delete(record.path);
      await this.release(record);
      record.detected = false;
      record.retry = 0;
      record.state = 'retry';
    } finally {
      this.resume();
    }
    await this.scan();
    return this.status();
  }
  async suspend() {
    this.pauses++;
    await this.pending;
  }
  resume() {
    this.pauses = Math.max(0, this.pauses - 1);
  }
  async stop() {
    clearInterval(this.timer);
    await this.suspend();
  }
  scan() {
    if (this.pauses) return Promise.resolve();
    if (!this.pending)
      this.pending = this.poll()
        .catch((e) => {
          this.error = String(e.message ?? e);
        })
        .finally(() => {
          this.pending = undefined;
        });
    return this.pending;
  }
  private async release(r: Entry) {
    const c = this.g.connections;
    if (c.listLinks().some((l) => l.linkId === r.linkId)) await c.removeLink(r.linkId);
  }
  private async poll() {
    if (!this.enabled && !this.records.size) return;
    const c = this.g.connections,
      now = Date.now();
    const seen = new Set<string>();
    const devices = (await c.listSerialDevices())
      .filter((d) => flightUsb(d) || radioUsb(d))
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
      .filter((d) => {
        if (!d.serialNumber || radioUsb(d)) return true;
        const key = [d.vendorId, d.productId, d.serialNumber].join('/');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    this.error = '';
    const present = new Map(
      devices.map((d) => [d.path, [d.vendorId, d.productId, d.serialNumber, d.pnpId].join('/')]),
    );
    for (const [path, r] of this.records) {
      if (present.get(path) !== r.device) {
        this.conflicts.delete(path);
        await this.release(r);
        this.records.delete(path);
      }
    }
    for (const [path, device] of present) {
      const radio = !flightUsb(devices.find((d) => d.path === path)!);
      let r = this.records.get(path);
      let baudRate = r?.baudRate ?? (radio ? 57600 : 115200);
      if (r?.state === 'paused') continue;
      if (r && c.identityChanged(r.linkId)) {
        if (radio && c.identityConflict(r.linkId)) {
          const previous = this.conflicts.get(path);
          this.conflicts.set(path, now);
          if (previous !== undefined && now - previous < 60000) {
            await this.release(r);
            r.detected = false;
            r.state = 'paused';
            r.detail = 'Repeated identity conflict. Isolate one controller per system ID and retry USB connections.';
            continue;
          }
        }
        await this.release(r);
        this.records.delete(path);
        r = undefined;
      }
      if (r && r.state !== 'retry') {
        const link = c.listLinks().find((l) => l.linkId === r!.linkId);
        const heartbeat = this.g.vehicles
          .listVehicles()
          .some(
            (v) =>
              v.identity.linkId === r!.linkId &&
              v.identity.componentId === 1 &&
              v.identity.autopilotCode !== 8 &&
              v.connectionStatus === 'connected' &&
              v.heartbeatAgeMs < 3500,
          );
        if (link?.state === 'connected' && heartbeat) {
          if (r.detected && now >= r.nextVersion) {
            r.nextVersion = now + 12000;
            for (const v of this.g.vehicles.listVehicles())
              if (
                v.identity.linkId === r.linkId &&
                v.identity.componentId === 1 &&
                v.connectionStatus === 'connected'
              )
                void this.g.vehicles.requestAutopilotVersion(v.identity.vehicleKey).catch(() => {});
          }
          r.detected = true;
          r.state = 'connected';
          continue;
        }
        if (link?.state === 'connected' && r.detected) {
          r.state = 'heartbeat lost';
          continue;
        }
        if (link?.state === 'connected' && now - r.since < (radio ? 4600 : 12500)) continue;
        await this.release(r);
        r.state = 'retry';
        r.detail = 'No flight controller heartbeat. Retrying.';
        if (radio) {
          baudRate = rates[(rates.indexOf(baudRate) + 1) % rates.length]!;
          r.baudRate = baudRate;
        }
        r.retry = now + (radio ? 0 : 4000);
      }
      if (!this.enabled || (radio && !this.radios) || this.pauses || (r && now < r.retry) || c.serialInUse(path))
        continue;
      const id = (radio ? 'usb-radio-' : 'usb-') + randomUUID().slice(0, 12);
      r = {
        device,
        path,
        radio,
        baudRate,
        nextVersion: now + 12000,
        linkId: id,
        state: 'waiting',
        since: now,
        retry: 0,
        detected: false,
      };
      this.records.set(path, r);
      try {
        await c.openUsb(path, id, baudRate);
      } catch (e) {
        await this.release(r);
        r.state = 'retry';
        r.retry = now + 8000;
        r.detail = e instanceof Error ? e.message : 'Port unavailable';
      }
    }
  }
}
