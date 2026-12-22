import type { Fields } from '../contracts.ts';
// STM32 DfuSe, ST AN3156. Application-only, full erase sectors, internal flash.
// Never issue a mass erase, option-byte write, unprotect or manifestation command.
const flash = 0x08000000,
  app = flash + 0x20000;
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
const sleep = (ms: any) => new Promise((resolve) => setTimeout(resolve, ms));
export async function digest(bytes: any) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
}
export function applicationPlan(descriptor: string, report: any) {
  check(
    report.format === 'DfuSe' &&
      report.dfuVersion === '011a' &&
      report.vendorId === '0483' &&
      report.productId === 'df11' &&
      report.crcChecked &&
      report.digestChecked &&
      report.targets?.length === 1,
    'Require a digest-checked, single-element STM32 DfuSe image.',
  );
  const { address, size, alternate } = report.targets[0];
  check(
    alternate === 0 &&
      Number.isSafeInteger(address) &&
      Number.isSafeInteger(size) &&
      address >= app &&
      size > 0 &&
      address + size <= flash + 0x200000,
    'Unsupported region. Bootloader and non-application writes are blocked.',
  );
  const match = /^@Internal Flash\s*\/0x08000000\/([^/]+)$/i.exec(descriptor?.trim());
  check(match, 'Unknown internal flash descriptor.');
  let cursor = flash;
  const sectors = [];
  for (const group of match[1]!.split(',')) {
    const part = /^\s*(\d{1,3})\*(\d{1,3})Kg\s*$/.exec(group);
    check(part && Number(part[1]) && Number(part[2]), 'Require readable, erasable, writable KiB sectors.');
    const bytes = Number(part[2]) * 1024;
    for (let i = 0; i < Number(part[1]); i++) {
      if (cursor >= address && cursor < address + size) sectors.push({ address: cursor, bytes });
      cursor += bytes;
    }
  }
  check(
    cursor <= flash + 0x200000 &&
      sectors[0]?.address === address &&
      sectors.at(-1)!.address + sectors.at(-1)!.bytes === address + size,
    'Image must cover complete application flash sectors.',
  );
  return { address, size, sectors };
}
function pointer(op: any, address: any) {
  const command = new Uint8Array(5);
  command[0] = op;
  new DataView(command.buffer).setUint32(1, address, true);
  return command;
}
export class DfuTransport {
  readonly device: Fields;
  readonly index: number;
  constructor(device: Fields, index: number) {
    this.device = device;
    this.index = index;
  }
  setup(request: number, value = 0) {
    return { requestType: 'class', recipient: 'interface', index: this.index, request, value };
  }
  async read(request: number, value: any, size: any) {
    const r = await this.device.controlTransferIn(this.setup(request, value), size);
    check(r.status === 'ok' && r.data?.byteLength === size, 'DFU read failed or truncated.');
    return new Uint8Array(r.data.buffer, r.data.byteOffset, size);
  }
  async send(request: number, value: any, data: any) {
    const r = await this.device.controlTransferOut(this.setup(request, value), data);
    check(r.status === 'ok' && r.bytesWritten === data.length, 'DFU transfer rejected.');
  }
  async idle() {
    const status = await this.read(3, 0, 6);
    check(status[0] === 0 && status[4] === 2, 'Reconnect in DFU idle state.');
  }
  async command(data: any, block = 0) {
    await this.send(1, block, data);
    for (let n = 0; n < 30; n++) {
      const s = await this.read(3, 0, 6);
      check(s[0] === 0, 'DFU error ' + s[0]);
      if (s[4] === 5) return;
      const ms = s[1]! + 256 * s[2]! + 65536 * s[3]!;
      check([3, 4].includes(s[4]!) && ms <= 10000, 'Unexpected DFU state or timeout.');
      await sleep(Math.max(1, ms));
    }
    throw Error('DFU operation timed out.');
  }
  async abort() {
    await this.send(6, 0, new Uint8Array());
    await this.idle();
  }
  async backup(plan: Fields) {
    await this.idle();
    const out = new Uint8Array(plan.size);
    for (let offset = 0; offset < plan.size; offset += 1024) {
      await this.command(pointer(0x21, plan.address + offset));
      await this.abort();
      out.set(await this.read(2, 2, 1024), offset);
      await this.abort();
    }
    return out;
  }
  async program(
    descriptor: string,
    report: any,
    file: Uint8Array<ArrayBuffer>,
    backup: any,
    approve: any,
    progress: (percent: number) => void = () => {},
  ) {
    const plan = applicationPlan(descriptor, report);
    check(
      file.length === plan.size + 309 && (await digest(file)) === report.sha256,
      'File changed or unsupported prefix.',
    );
    const header = new DataView(file.buffer, file.byteOffset, file.length);
    check(
      header.getUint8(17) === 0 &&
        header.getUint32(281, true) === 1 &&
        header.getUint32(285, true) === plan.address &&
        header.getUint32(289, true) === plan.size,
      'Image target differs from inspected range.',
    );
    const payload = file.slice(293, -16);
    check(
      backup.length === plan.size && (await digest(backup)) === (await digest(await this.backup(plan))),
      'Flash no longer matches your backup.',
    );
    check(await approve(), 'Cancelled before erase.');
    await this.idle();
    for (const sector of plan.sectors) {
      await this.command(pointer(0x41, sector.address));
      for (let i = 0; i < sector.bytes; i += 1024) {
        const offset = sector.address - plan.address + i;
        await this.command(pointer(0x21, sector.address + i));
        await this.command(payload.subarray(offset, offset + 1024), 2);
        progress(Math.round((100 * (offset + 1024)) / plan.size));
      }
    }
    await this.abort();
    check(
      (await digest(payload)) === (await digest(await this.backup(plan))),
      'Readback mismatch. Leave the board in recovery mode.',
    );
  }
}
