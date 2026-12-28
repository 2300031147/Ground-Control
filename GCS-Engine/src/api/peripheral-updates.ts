import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { download } from './downloads.js';
import type { UsbDiscovery } from './usb.js';
import { classifyUsb } from './usbIdentity.js';
import type { GcsBackendApi } from './index.js';
import { GcsError } from '../models/index.js';
import { PeripheralPort } from '../services/firmware-flash/peripheral-port.js';
import { CanDecoder, validatePeripheralImage } from '../services/firmware-flash/dronecan.js';
import { radioBlocks } from '../services/firmware-flash/sik.js';
import { parseFirmwareImage } from '../services/firmware-flash/index.js';

const common = { path: z.string().min(1), serial: z.string().min(1), confirmBench: z.literal(true) };
const selection = z.discriminatedUnion('kind', [
  z.strictObject({ ...common, kind: z.literal('sik') }),
  z.strictObject({
    ...common,
    kind: z.literal('can'),
    node: z.int().min(1).max(127),
    self: z.int().min(1).max(127),
    model: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  }),
]);
const approval = z.strictObject({
  ticket: z.uuid(),
  confirmErase: z.literal(true),
  confirmBackup: z.literal(true),
});
const origin = 'https://firmware.ardupilot.org/';
type Target = z.infer<typeof selection>;

export async function peripheralCatalog() {
  const index = (await download(origin + 'AP_Periph/stable/', 1024 * 1024)).toString();
  return [
    ...new Set([...index.matchAll(/href="\/AP_Periph\/stable\/([\w-]{1,80})"/g)].map((m) => m[1]!)),
  ].sort();
}
export class PeripheralUpdates {
  private pending?: {
    target: Target;
    ticket: string;
    expires: number;
    identity: string;
    bytes: Buffer;
    fingerprint: string;
  };
  busy = false;
  private phase = 'Idle';
  private progress = 0;
  constructor(
    private readonly g: GcsBackendApi,
    private readonly usb: UsbDiscovery,
  ) {}
  status() {
    return { busy: this.busy, phase: this.phase, progress: this.progress };
  }
  private isolated() {
    if (this.g.vehicles.listVehicles().some((v) => v.connectionStatus !== 'disconnected'))
      throw new GcsError('PRECONDITION_FAILED', 'Disconnect all vehicle links for peripheral maintenance.');
  }
  async run(execute: boolean, input: unknown) {
    if (this.busy) throw new GcsError('CONFLICT', 'Peripheral operation in progress');
    const previous = this.pending;
    this.pending = undefined;
    if (
      execute &&
      (!previous || approval.parse(input).ticket !== previous.ticket || Date.now() >= previous.expires)
    )
      throw new GcsError('UNAUTHORIZED', 'Review the peripheral again');
    const target = execute ? previous!.target : selection.parse(input);
    this.busy = true;
    this.progress = 0;
    this.phase = 'Identifying';
    let connection: PeripheralPort | undefined;
    try {
      await this.usb.suspend();
      this.isolated();
      const candidates = (await this.g.connections.listSerialDevices()).filter(
        (d) => d.serialNumber === target.serial,
      );
      const device = candidates[0];
      if (
        candidates.length !== 1 ||
        !device?.vendorId ||
        device.path !== target.path ||
        classifyUsb(device).role === 'controller'
      )
        throw Error('Choose one uniquely identified USB peripheral');
      const fingerprint = JSON.stringify([
        device.path,
        device.vendorId,
        device.productId,
        device.serialNumber,
        device.pnpId,
      ]);
      if (previous && execute && previous.fingerprint !== fingerprint) throw Error('USB identity changed');
      await this.usb.releasePeripheral(target.path);
      if (this.g.connections.serialInUse(target.path)) throw Error('Close the existing connection first');
      const port = (connection = new PeripheralPort(target.path, 115200));
      await port.open();
      let model: string, identity: string, url: string;
      let install: (bytes: Buffer) => Promise<void>;
      const progress = (n: number) => {
        this.progress = n;
      };
      if (target.kind === 'sik') {
        const radio = port.radio(),
          info = await radio.identify();
        model = info.model;
        identity = JSON.stringify(info);
        url = origin + 'SiK/stable/radio~' + model + '.ihx';
        install = async (bytes) => radio.install(radioBlocks(bytes.toString('ascii')), progress);
      } else {
        if (target.self === target.node) throw Error('Specify a separate unused local CAN ID');
        const bus = new CanDecoder(target.self, target.node);
        await port.connectCan();
        const info = await port.identifyCan(bus);
        identity = JSON.stringify(info);
        model = target.model;
        url = origin + 'AP_Periph/stable/' + model + '/AP_Periph.apj';
        const check = (bytes: Buffer) => {
          const meta = JSON.parse(bytes.toString());
          const parsed = parseFirmwareImage(bytes);
          if (meta.summary !== model || parsed.boardId !== info.boardId || parsed.externalBytes)
            throw Error('AP_Periph target does not match the device or board ID.');
          const image = Buffer.from(parsed.imageBytes);
          const commit = validatePeripheralImage(image, info.boardId);
          if (!commit || commit !== Number.parseInt(meta.git_identity, 16))
            throw Error('Unconfirmed AP_Periph version');
          return { image, commit };
        };
        if (!execute) {
          this.phase = 'Reading official package';
          const bytes = await download(url, 4 * 1024 * 1024);
          check(bytes);
          return this.review(target, bytes, fingerprint, identity, model, url);
        }
        install = async (bytes) => {
          const { image, commit } = check(bytes);
          await port.updateCan(bus, image, commit, info.uid, progress);
        };
      }
      if (!execute) {
        this.phase = 'Reading official package';
        const bytes = await download(url, 512 * 1024);
        radioBlocks(bytes.toString('ascii'));
        return this.review(target, bytes, fingerprint, identity, model, url);
      }
      if (previous!.identity !== identity || Date.now() >= previous!.expires)
        throw Error('Peripheral identity or review expired');
      this.isolated();
      this.phase = 'Installing and verifying';
      await install(previous!.bytes);
      this.phase =
        target.kind === 'sik'
          ? 'Program bytes verified. Restart requested.'
          : 'Node UID and running build confirmed.';
      return { verified: true, message: this.phase };
    } catch (e) {
      this.phase = 'Stopped · ' + String(e);
      throw e;
    } finally {
      connection?.close();
      this.busy = false;
      this.usb.resume();
    }
  }
  private review(
    target: Target,
    bytes: Buffer,
    fingerprint: string,
    identity: string,
    model: string,
    url: string,
  ) {
    const ticket = randomUUID(),
      expires = Date.now() + 60000;
    this.pending = { target, bytes, identity, expires, ticket, fingerprint };
    this.phase = 'Awaiting approval';
    return {
      ticket,
      expires,
      model,
      url,
      identity: JSON.parse(identity),
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }
}
