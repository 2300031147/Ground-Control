import type { Fields } from '../contracts.ts';
// STM32 DfuSe, ST AN3156. Application-only, full erase sectors, internal flash.
// No mass erase, option-byte write or unprotect. Leave DFU only after verified readback.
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
export function pointer(op: 0x21 | 0x41, address: number) {
  const command = new Uint8Array(5);
  command[0] = op;
  new DataView(command.buffer).setUint32(1, address, true);
  return command;
}

// ST AN3156 DFU status codes for actionable hardware diagnostics (e.g. RDP protection).
const DFU_STATUS_MESSAGES: Record<number, string> = {
  1: 'errTARGET: Target address or file is not valid for this STM32 device.',
  2: 'errFILE: File format or content rejected by bootloader.',
  3: 'errWRITE: Flash write failed — memory may be write-protected (RDP/WRP).',
  4: 'errERASE: Flash erase failed — check sector protection or USB power.',
  5: 'errCHECK_ERASED: Erase verification failed — sector was not cleared.',
  6: 'errPROG: Flash programming failed — check USB power and connection.',
  7: 'errVERIFY: Flash verify failed after programming.',
  8: 'errADDRESS: Unsupported flash address requested.',
  9: 'errNOTDONE: Operation did not complete before exit request.',
  10: 'errFIRMWARE: Firmware image corrupt or incompatible.',
  11: 'errVENDOR: Vendor-specific error (commonly STM32 Readout Protection / RDP active).',
  12: 'errUSBR: Unexpected USB reset during DFU transfer.',
  13: 'errPOR: Power-on reset detected during DFU transfer.',
  14: 'errUNKNOWN: Unknown bootloader error.',
  15: 'errSTALLEDPKT: Bootloader stalled an unexpected packet.',
};

export function dfuStatusMessage(code: number): string {
  return DFU_STATUS_MESSAGES[code] ?? `DFU error ${code}`;
}

export interface Restart {
  verifiedAt: number;
  bootRequested: boolean;
  bootAcknowledged: boolean;
  bootError?: string;
}

function checkStart(address: number, data: Uint8Array) {
  check(data.length >= 8 && address >= flash && address + data.length <= flash + 0x200000,
    'Invalid startup region.');
  const vectors = new DataView(data.buffer, data.byteOffset, data.length);
  const stack = vectors.getUint32(0, true), reset = vectors.getUint32(4, true);
  check((stack & 7) === 0 && ((stack > 0x20000000 && stack <= 0x20100000) ||
    (stack > 0x10000000 && stack <= 0x10010000) || (stack > 0x24000000 && stack <= 0x24100000) ||
    (stack > 0x30000000 && stack <= 0x30048000)) &&
    (reset & 1) === 1 && reset > address + 8 && reset + 3 <= address + data.length &&
    vectors.getUint32(reset - address - 1, true) !== 0xffffffff,
  'Missing application vector or invalid reset address.');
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
      check(s[0] === 0, dfuStatusMessage(s[0]!));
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
  async backup(plan: { address: number; size: number }, progress?: (percent: number) => void) {
    await this.idle();
    const out = new Uint8Array(plan.size);
    for (let offset = 0; offset < plan.size; offset += 1024) {
      await this.command(pointer(0x21, plan.address + offset));
      await this.abort();
      out.set(await this.read(2, 2, 1024), offset);
      await this.abort();
      progress?.(Math.floor((offset + 1024) * 100 / plan.size));
    }
    return out;
  }
  // ST AN3156 §5.5. Backup reads move the address pointer. Restore the verified
  // vector base before the zero-length DNLOAD, then GETSTATUS triggers the jump.
  async startVerified(address: number, verified: Uint8Array): Promise<Restart> {
    const result: Restart = { verifiedAt: Date.now(), bootRequested: false, bootAcknowledged: false };
    try {
      checkStart(address, verified);
      await this.idle();
      await this.command(pointer(0x21, address));
      await this.send(1, 0, new Uint8Array());
      result.bootRequested = true;
      const status = await this.read(3, 0, 6);
      check(status[0] === 0 && status[4] === 7, 'The bootloader did not accept the DFU exit.');
      result.bootAcknowledged = true;
    } catch (error) {
      // Disappearance during the final status request can be normal. Never repeat
      // the command against a re-enumerated device or turn this into an erase retry.
      result.bootError = error instanceof Error ? error.message : 'No restart acknowledgement.';
    }
    return result;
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
    checkStart(plan.address, payload);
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
    return this.startVerified(plan.address, payload);
  }
  async flashBootloader(
    address: number,
    payload: Uint8Array,
    sectors: { address: number; bytes: number }[],
    progress: (percent: number) => void = () => {},
  ): Promise<Restart> {
    checkStart(address, payload);
    const total = sectors.reduce((n, s) => n + s.bytes, 0);
    check(total >= payload.length && sectors.length > 0 && sectors[0]!.address === address,
      'Invalid bootloader sector plan.');
    await this.idle();
    let done = 0;
    for (const sector of sectors) {
      await this.command(pointer(0x41, sector.address));
      for (let i = 0; i < sector.bytes; i += 1024) {
        const offset = sector.address - address + i;
        if (offset < payload.length) {
          const chunk = payload.subarray(offset, Math.min(offset + 1024, payload.length));
          const padded = chunk.length === 1024 ? chunk : (() => {
            const p = new Uint8Array(1024).fill(0xff);
            p.set(chunk);
            return p;
          })();
          await this.command(pointer(0x21, sector.address + i));
          await this.command(padded, 2);
        }
        done += 1024;
        progress(Math.min(100, Math.round((done * 100) / total)));
      }
    }
    await this.abort();
    const readback = await this.backup({ address, size: payload.length });
    check(
      (await digest(payload)) === (await digest(readback)),
      'Bootloader readback mismatch. Keep the controller in DFU mode and retry.',
    );
    return this.startVerified(address, payload);
  }
}
