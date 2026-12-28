import { GcsError } from '../../models/index.js';

const models = new Map([
  [0x4e, 'hm_trp'],
  [0x4d, 'rf50'],
  [0x50, 'hb1060'],
]);
export function sikModel(id: number) {
  const name = models.get(id);
  if (!name) throw new GcsError('UNSUPPORTED', 'Unsupported SiK bootloader board ID ' + id);
  return name;
}

// These three 16-bit radios reserve the first KiB and the last two KiB.
// Leave the application-valid signature until all other blocks compare.
export function radioBlocks(text: string) {
  const memory = new Map<number, number>();
  let ended = false;
  for (const line of text.trim().split(/\r?\n/)) {
    if (ended || !/^:(?:[\da-f]{2}){5,260}$/i.test(line)) throw Error('Malformed Intel HEX record');
    const b = Buffer.from(line.slice(1), 'hex'),
      addr = b.readUInt16BE(1);
    if (b.length !== b[0]! + 5 || b.reduce((n, x) => n + x, 0) % 256)
      throw Error('Invalid Intel HEX checksum or size');
    if (b[3] === 1 && b.length === 5 && !addr) {
      ended = true;
      continue;
    }
    if (b[3] !== 0 || addr < 1024 || addr + b[0]! > 0xf800) throw Error('Unsupported SiK flash address');
    for (const [i, x] of b.subarray(4, -1).entries()) {
      if (memory.has(addr + i)) throw Error('Overlapping SiK image');
      memory.set(addr + i, x);
    }
  }
  if (!ended || memory.get(1024) !== 2 || memory.get(0xf7fe) !== 0x3d || memory.get(0xf7ff) !== 0xc2)
    throw Error('Missing SiK application vector or signature');
  const blocks: { address: number; bytes: Buffer }[] = [];
  for (const address of [...memory.keys()].sort((a, b) => a - b)) {
    const last = blocks.at(-1);
    if (
      !last ||
      last.address + last.bytes.length !== address ||
      last.bytes.length >= 64 ||
      address === 0xf7fe
    )
      blocks.push({ address, bytes: Buffer.from([memory.get(address)!]) });
    else last.bytes = Buffer.concat([last.bytes, Buffer.from([memory.get(address)!])]);
  }
  return blocks;
}

export type RadioExchange = (bytes: Buffer, count: number, timeout: number) => Promise<Buffer>;
export class RadioLoader {
  constructor(private readonly exchange: RadioExchange) {}
  private async command(bytes: number[], n = 0, ms = 1500) {
    const result = await this.exchange(Buffer.from([...bytes, 0x20]), n + 2, ms);
    if (result.length !== n + 2 || result[n] !== 0x12 || result[n + 1] !== 0x10)
      throw Error('SiK bootloader did not acknowledge');
    return result.subarray(0, n);
  }
  async identify() {
    await this.command([0x21]);
    const data = await this.command([0x22], 2);
    return { model: sikModel(data[0]!), frequency: data[1]! };
  }
  async install(blocks: ReturnType<typeof radioBlocks>, progress: (n: number) => void) {
    await this.command([0x23], 0, 10000);
    for (const [index, { address, bytes }] of blocks.entries()) {
      const seek = [0x24, address & 255, address >>> 8];
      await this.command(seek);
      await this.command([0x27, bytes.length, ...bytes]);
      await this.command(seek);
      const read = await this.command([0x28, bytes.length], bytes.length);
      if (!read.equals(bytes)) throw Error('SiK readback mismatch at ' + address);
      progress(Math.round((100 * (index + 1)) / blocks.length));
    }
    await this.exchange(Buffer.from([0x30]), 0, 1000);
  }
}
