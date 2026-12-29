import { classifyUsb } from './usbIdentity.js';
export { flightUsb, radioUsb } from './usbIdentity.js';
import { randomUUID } from 'node:crypto';
import type { GcsBackendApi } from './index.js';
import type { SerialDeviceInfo } from '../transport/index.js';

const radioRates = [57600, 115200, 38400, 19200, 9600, 230400];
const directRates = [115200, 57600, 230400, 460800, 921600, 38400, 19200, 9600];
function fingerprint(d: SerialDeviceInfo) {
  return JSON.stringify([
    d.path,
    d.vendorId,
    d.productId,
    d.serialNumber,
    d.pnpId,
    d.friendlyName,
    d.manufacturer,
  ]);
}
type Candidate = { path: string; label: string; id: string; fingerprint: string };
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
  accessDenied?: boolean;
};
export class UsbDiscovery {
  private candidates = new Map<string, Candidate>();
  private restart?:{serial:string;until:number};
  expectRestart(serial:string){
    this.restart={serial,until:Date.now()+90000};
  }
  private selected = new Set<string>();

  async scanController(id: string) {
    await this.pending;
    const candidate = [...this.candidates.values()].find((d) => d.id === id);
    if (!this.enabled || !candidate) throw new Error('Refresh USB devices and enable automatic connections.');
    if (this.g.connections.serialInUse(candidate.path))
      throw new Error('Port already registered. Remove its manual link first.');
    this.selected.add(candidate.fingerprint);
    await this.scan();
    return this.status();
  }
  private conflicts = new Map<string, number>();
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
      runtime: process.env.GCS_CONTAINER === 'docker' ? 'docker' : process.platform,
      enabled: this.enabled,
      radios: this.radios,
      error: this.error,
      candidates: [...this.candidates.values()].map(({ path, label, id }) => ({ path, label, id })),
      ports: [...this.records.values()].map(({ path, state, linkId, detail, accessDenied, radio, baudRate }) => ({
        radio,
        baudRate,
        path,
        state,
        linkId,
        detail,
        accessDenied,
      })),
    };
  }
  // Refresh the OS inventory without changing discovery preferences, clearing
  // identity conflicts or restarting healthy links.
  async rescan() {
    await this.pending;
    if (this.enabled) {
      for (const port of this.records.values()) {
        if (port.state === 'retry') port.retry = 0;
      }
      await this.scan();
    }
    return this.status();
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
    if (!enabled) {
      this.candidates.clear();
      for (const key of this.selected) {
        if (![...this.records.values()].some((r) => r.detected && r.device === key)) this.selected.delete(key);
      }
    }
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
  // Called with discovery suspended so the scanner cannot reopen this port.
  async releasePeripheral(path:string) {
    const record=this.records.get(path);
    if(!record)return;
    if(!this.pauses || !record.radio || record.detected)throw Error('Peripheral is carrying vehicle traffic');
    await this.release(record);
    this.records.delete(path);
  }
  async releaseForFirmware(path:string){
    const record=this.records.get(path);
    if(!record)return;
    if(record.radio)throw Error('Use a direct controller connection');
    await this.release(record);
    this.records.delete(path);
    this.conflicts.delete(path);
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
    const attached = await c.listSerialDevices();
    if(this.restart&&now>this.restart.until)this.restart=undefined;
    const candidates = new Map<string, Candidate>();
    const presentSelections = new Set<string>();
    const devices = attached
      .map((device) => {
        let { role } = classifyUsb(device);
        const { path, vendorId, productId, pnpId, friendlyName, manufacturer } = device;
        if (
          role === 'unknown' &&
          (vendorId || /VID_[0-9a-f]{4}/i.test(pnpId ?? '') || /^\/dev\/tty(ACM|USB)\d+$/.test(path))
        ) {
          const key = fingerprint(device);
          // Permission is scoped to this attachment. Never probe arbitrary serial devices automatically.
          const returning=this.restart&&device.serialNumber===this.restart.serial&&
            classifyUsb(device).recoveryEligible&&attached.filter(d=>d.serialNumber===this.restart?.serial&&classifyUsb(d).recoveryEligible).length===1;
          if (this.selected.has(key)||returning) {
            if(returning)this.restart=undefined;
            presentSelections.add(key);
            role = 'controller';
          } else {
            const previous = this.candidates.get(path);
            candidates.set(path, {
              path,
              fingerprint: key,
              label: friendlyName || manufacturer || [vendorId, productId].filter(Boolean).join(':'),
              id: previous?.fingerprint === key ? previous.id : randomUUID(),
            });
          }
        }
        return { ...device, role };
      })
      .filter((d) => d.role === 'controller' || d.role === 'radio')
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
      .filter((d) => {
        if (!d.serialNumber || d.role === 'radio') return true;
        const key = [d.vendorId, d.productId, d.serialNumber].join('/');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    this.candidates = candidates;
    this.selected = presentSelections;
    this.error = '';
    const present = new Map(
      devices.map((d) => [
        d.path,
        {
          fingerprint: fingerprint(d),
          radio: d.role === 'radio',
        },
      ]),
    );
    for (const [path, r] of this.records) {
      if (present.get(path)?.fingerprint !== r.device) {
        this.conflicts.delete(path);
        await this.release(r);
        this.records.delete(path);
      }
    }
    for (const [path, { fingerprint: device, radio }] of present) {
      let r = this.records.get(path);
      const rates = radio ? radioRates : directRates;
      let baudRate = r?.baudRate ?? rates[0]!;
      if (r?.state === 'paused') continue;
      if (r && c.identityChanged(r.linkId)) {
        if (radio && c.identityConflict(r.linkId)) {
          const previous = this.conflicts.get(path);
          this.conflicts.set(path, now);
          if (previous !== undefined && now - previous < 60000) {
            await this.release(r);
            r.detected = false;
            r.state = 'paused';
            r.detail =
              'Repeated identity conflict. Isolate one controller per system ID and retry USB connections.';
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
        if (link?.state === 'connected' && now - r.since < (!radio && baudRate === 115200 ? 12500 : 4600))
          continue;
        await this.release(r);
        r.state = 'retry';
        r.detail = 'No flight controller heartbeat. Retrying.';
        if (!r.detected) {
          baudRate = rates[(rates.indexOf(baudRate) + 1) % rates.length]!;
          r.baudRate = baudRate;
        }
        r.retry = now;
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
        const reason = e instanceof Error ? e.message : 'Port unavailable';
        if (/invalid baud|unsupported baud|invalid argument|EINVAL/i.test(reason)) {
          r.baudRate = rates[(rates.indexOf(baudRate) + 1) % rates.length]!;
          r.retry = now;
        }
        r.accessDenied = /EACCES|permission denied|access denied/i.test(reason);
        r.detail = r.accessDenied
          ? 'Serial access denied on ' + path + '. Check device permissions and close other ground stations.'
          : reason;
      }
    }
  }
}
