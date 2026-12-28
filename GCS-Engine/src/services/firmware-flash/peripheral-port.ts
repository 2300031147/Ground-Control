import { SerialPort } from 'serialport';
import { setTimeout as wait } from 'node:timers/promises';
import { CanDecoder, canFrames, fileReply, nodeInfo } from './dronecan.js';
import { RadioLoader } from './sik.js';

export class PeripheralPort {
  private readonly port: SerialPort;
  private rx: Buffer = Buffer.alloc(0);
  private fault?: Error;
  private reader?: () => void;
  private seq = 0;
  constructor(path: string, baudRate: number) {
    this.port = new SerialPort({ path, baudRate, autoOpen: false, lock: true });
    this.port.on('data', (bytes: Buffer) => {
      if (this.rx.length + bytes.length > 65536) this.fault = Error('Unexpected serial traffic');
      else this.rx = Buffer.concat([this.rx, bytes]);
      this.reader?.();
    });
    this.port.on('error', (error) => {
      this.fault = error;
      this.reader?.();
    });
    this.port.on('close', () => {
      this.fault = Error('Peripheral disconnected');
      this.reader?.();
    });
  }
  open() {
    return new Promise<void>((ok, fail) => this.port.open((e) => (e ? fail(e) : ok())));
  }
  close() {
    if (this.port.isOpen) this.port.close();
  }
  private async send(bytes: Buffer | string) {
    if (this.fault) throw this.fault;
    await new Promise<void>((ok, fail) => this.port.write(bytes, (e) => (e ? fail(e) : ok())));
    await new Promise<void>((ok, fail) => this.port.drain((e) => (e ? fail(e) : ok())));
  }
  private async read(count: number, until: number) {
    while (count < 0 ? this.rx.indexOf(13) < 0 : this.rx.length < count) {
      if (this.fault) throw this.fault;
      if (Date.now() >= until) throw Error('Peripheral reply timed out');
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          this.reader = undefined;
          resolve();
        };
        const timer = setTimeout(finish, until - Date.now());
        this.reader = finish;
      });
    }
    const length = count < 0 ? this.rx.indexOf(13) + 1 : count;
    const result = this.rx.subarray(0, length);
    this.rx = this.rx.subarray(length);
    return result;
  }
  radio() {
    return new RadioLoader(async (bytes, count, timeout) => {
      await this.send(bytes);
      return this.read(count, Date.now() + timeout);
    });
  }
  async connectCan() {
    await this.send('C\r');
    await wait(100);
    this.rx = Buffer.alloc(0);
    await this.send('S8\r');
    if ((await this.read(-1, Date.now() + 1200)).length !== 1) throw Error('SLCAN bitrate rejected');
    await this.send('O\r');
    if ((await this.read(-1, Date.now() + 1200)).length !== 1) throw Error('SLCAN adapter rejected open');
  }
  async identifyCan(decoder: CanDecoder) {
    const tid = this.seq++ & 31;
    await this.send(canFrames(1, true, decoder.self, decoder.target, tid, Buffer.alloc(0)).join(''));
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      const response = decoder.accept((await this.read(-1, deadline)).toString().trim());
      if (response?.service === 1 && !response.request && response.tid === tid)
        return nodeInfo(response.data);
    }
    throw Error('No identification from the selected CAN node');
  }
  async updateCan(
    decoder: CanDecoder,
    image: Buffer,
    commit: number,
    uid: string,
    progress: (value: number) => void,
  ) {
    const tid = this.seq++ & 31;
    const path = Buffer.from('ap.bin');
    await this.send(
      canFrames(
        40,
        true,
        decoder.self,
        decoder.target,
        tid,
        Buffer.concat([Buffer.from([decoder.self]), path]),
      ).join(''),
    );
    const deadline = Date.now() + 240000;
    let reached = 0;
    while (Date.now() < deadline) {
      const frame = decoder.accept(
        (await this.read(-1, Math.min(deadline, Date.now() + 15000))).toString().trim(),
      );
      if (!frame) continue;
      if (!frame.request && frame.service === 40 && frame.tid === tid && frame.data[0] !== 0)
        throw Error('Node rejected the update request');
      if (!frame.request) continue;
      const reply = fileReply(frame.service, frame.data, path, image);
      if (!reply) continue;
      for (const line of canFrames(frame.service, false, decoder.self, decoder.target, frame.tid, reply.data))
        await this.send(line);
      reached = Math.max(reached, reply.end);
      progress(Math.floor((99 * reached) / image.length));
      if (reached === image.length && reply.data.length < 258) {
        await wait(3000);
        for (let attempt = 0; attempt < 5; attempt++) {
          const info = await this.identifyCan(decoder).catch(() => undefined);
          if (info?.uid === uid && info.commit === commit) {
            progress(100);
            return;
          }
          await wait(1200);
        }
        throw Error('Image served. Running build and node identity unconfirmed.');
      }
    }
    throw Error('DroneCAN transfer timed out');
  }
}
