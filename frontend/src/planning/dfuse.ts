import type { DfuSeReport } from './firmwareContracts.ts';
// STM32 DfuSe, ST AN3156. Application-only, full erase sectors, internal flash.
// No mass erase, option-byte write or unprotect. Leave DFU only after verified readback.
const flash = 0x08000000,
  app = flash + 0x20000;
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export async function digest(bytes: Uint8Array | ArrayBuffer) {
  const data: BufferSource = bytes instanceof Uint8Array ? Uint8Array.from(bytes) : bytes;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
}

/** Structural WebUSB device surface the DFU transport uses. The browser
 *  USB object is validated by the callers that enumerate interfaces
 *  (storageRecovery/fpvDfu define their own narrowed views); this type
 *  only names the transfer calls DfuTransport actually makes. */
export interface DfuUsbDevice {
  controlTransferIn(
    setup: { requestType: string; recipient: string; index: number; request: number; value: number },
    length: number,
  ): Promise<{ status: string; data?: DataView }>;
  controlTransferOut(
    setup: { requestType: string; recipient: string; index: number; request: number; value: number },
    data: Uint8Array,
  ): Promise<{ status: string; bytesWritten?: number }>;
}

export interface FlashSector {
  address: number;
  bytes: number;
}

export interface ApplicationPlan {
  address: number;
  size: number;
  sectors: FlashSector[];
}
export function applicationPlan(
  descriptor: string,
  report: DfuSeReport,
  bounds?: { applicationBase?: number; flashBytes?: number; reservedTailBytes?: number },
): ApplicationPlan {
  // Application boundary and total capacity come from the verified board
  // profile when supplied; the historical fixed 128 KiB / 2 MiB defaults
  // only remain for callers without a resolved profile. The manufacturer-
  // reserved tail (profile.reservedTailBytes) is excluded from the usable
  // application end exactly as in multi-region protection planning.
  const appBase = bounds?.applicationBase ?? app;
  const flashBytes = bounds?.flashBytes ?? 0x200000;
  const usableEnd = flash + flashBytes - (bounds?.reservedTailBytes ?? 0);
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
  const { address, size, alternate } = report.targets[0]!;
  check(
    alternate === 0 &&
      Number.isSafeInteger(address) &&
      Number.isSafeInteger(size) &&
      address >= appBase &&
      size > 0 &&
      address + size <= usableEnd,
    'Unsupported region. Bootloader and non-application writes are blocked.',
  );
  const match = /^@Internal Flash\s*\/0x08000000\/([^/]+)$/i.exec(descriptor?.trim());
  check(match, 'Unknown internal flash descriptor.');
  let cursor = flash;
  const sectors: FlashSector[] = [];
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
    cursor <= flash + flashBytes &&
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

/**
 * Typed post-flash restart outcome (Prompt 15). `acknowledged` means the
 * bootloader accepted the exit/boot command; `requested` means the
 * command was sent but no acknowledgement arrived (disconnect/timeout
 * can be normal); `failed` means it could not be sent; `unsupported`
 * means the path has no restart mechanism; `unknown` means no evidence
 * was produced. The legacy booleans are kept only as a derived,
 * backward-compatible view — logic must branch on `outcome`.
 */
export type RebootOutcome = 'acknowledged' | 'requested' | 'failed' | 'unsupported' | 'unknown';

export interface Restart {
  verifiedAt: number;
  bootRequested: boolean;
  bootAcknowledged: boolean;
  bootError?: string;
  outcome: RebootOutcome;
}

export interface SramBounds {
  start: number;
  end: number;
}

const defaultSramBounds: SramBounds[] = [
  { start: 0x10000000, end: 0x10010000 },
  { start: 0x20000000, end: 0x20100000 },
  { start: 0x24000000, end: 0x24100000 },
  { start: 0x30000000, end: 0x30048000 },
  { start: 0x38000000, end: 0x38010000 },
];

function checkStart(
  address: number,
  data: Uint8Array,
  options?: { allowUnalignedSp?: boolean; sramRanges?: SramBounds[] },
) {
  check(data.length >= 8 && address >= flash && address + data.length <= flash + 0x200000,
    'Invalid startup region.');
  const vectors = new DataView(data.buffer, data.byteOffset, data.length);
  const stack = vectors.getUint32(0, true), reset = vectors.getUint32(4, true);
  const spAlignMask = options?.allowUnalignedSp ? 1 : 7;
  const ranges = options?.sramRanges?.length ? options.sramRanges : defaultSramBounds;
  check((stack & spAlignMask) === 0 && ranges.some((r) => stack > r.start && stack <= r.end) &&
    (reset & 1) === 1 && reset > address + 8 && reset + 3 <= address + data.length &&
    vectors.getUint32(reset - address - 1, true) !== 0xffffffff,
  'Missing application vector or invalid reset address.');
}

export class DfuTransport {
  readonly device: DfuUsbDevice;
  readonly index: number;
  constructor(device: DfuUsbDevice, index: number) {
    this.device = device;
    this.index = index;
  }
  setup(request: number, value = 0) {
    return { requestType: 'class', recipient: 'interface', index: this.index, request, value };
  }
  async read(request: number, value: number, size: number) {
    const r = await this.device.controlTransferIn(this.setup(request, value), size);
    check(r.status === 'ok' && r.data?.byteLength === size, 'DFU read failed or truncated.');
    return new Uint8Array(r.data!.buffer, r.data!.byteOffset, size);
  }
  async send(request: number, value: number, data: Uint8Array) {
    const r = await this.device.controlTransferOut(this.setup(request, value), data);
    check(r.status === 'ok' && r.bytesWritten === data.length, 'DFU transfer rejected.');
  }
  async idle() {
    const status = await this.read(3, 0, 6);
    check(status[0] === 0 && status[4] === 2, 'Reconnect in DFU idle state.');
  }
  async command(data: Uint8Array, block = 0) {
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
  async startVerified(
    address: number,
    verified: Uint8Array,
    options?: { allowUnalignedSp?: boolean; sramRanges?: SramBounds[] },
  ): Promise<Restart> {
    const result: Restart = { verifiedAt: Date.now(), bootRequested: false, bootAcknowledged: false, outcome: 'failed' };
    try {
      checkStart(address, verified, options);
      await this.idle();
      await this.command(pointer(0x21, address));
      await this.send(1, 0, new Uint8Array());
      result.bootRequested = true;
      result.outcome = 'requested';
      const status = await this.read(3, 0, 6);
      check(status[0] === 0 && status[4] === 7, 'The bootloader did not accept the DFU exit.');
      result.bootAcknowledged = true;
      result.outcome = 'acknowledged';
    } catch (error) {
      // Disappearance during the final status request can be normal. Never repeat
      // the command against a re-enumerated device or turn this into an erase retry.
      result.bootError = error instanceof Error ? error.message : 'No restart acknowledgement.';
      result.outcome = result.bootRequested ? 'requested' : 'failed';
    }
    return result;
  }
  async program(
    descriptor: string,
    report: DfuSeReport,
    file: Uint8Array<ArrayBuffer>,
    backup: Uint8Array,
    approve: () => boolean | Promise<boolean>,
    progress: (percent: number) => void = () => {},
    bounds?: { applicationBase?: number; flashBytes?: number; reservedTailBytes?: number },
  ) {
    const plan = applicationPlan(descriptor, report, bounds);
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
    progress: (label: string, percent: number) => void = () => {},
    options?: {
      fullBackup?: Uint8Array;
      layoutSize?: number;
      sramRanges?: SramBounds[];
      allowUnalignedSp?: boolean;
    },
  ): Promise<Restart> {
    check(address === flash, 'Bootloader must be written at internal flash base 0x08000000.');
    const allowUnalignedSp = options?.allowUnalignedSp ?? true;
    checkStart(address, payload, { allowUnalignedSp, sramRanges: options?.sramRanges });
    const totalErase = sectors.reduce((n, s) => n + s.bytes, 0);
    const verifySize = options?.fullBackup?.length ?? options?.layoutSize ?? totalErase;
    check(
      totalErase >= payload.length &&
        sectors.length > 0 &&
        sectors[0]!.address === address &&
        totalErase % 1024 === 0 &&
        verifySize % 1024 === 0 &&
        verifySize >= totalErase &&
        address + verifySize <= flash + 0x200000 &&
        sectors.every((s, idx) => s.bytes % 1024 === 0 && (idx === 0 || s.address === sectors[idx - 1]!.address + sectors[idx - 1]!.bytes)),
      'Invalid bootloader sector plan or flash geometry.',
    );

    // Build complete expected flash contents: erased sectors hold payload padded with 0xFF;
    // untouched sectors beyond the erased region must remain identical to the pre-flash backup.
    const expected = options?.fullBackup
      ? Uint8Array.from(options.fullBackup)
      : new Uint8Array(verifySize).fill(0xff);
    expected.fill(0xff, 0, totalErase);
    expected.set(payload, 0);

    await this.idle();
    let done = 0;
    // Write non-zero blocks first so an interrupted transfer leaves block 0 erased (detectable for recovery).
    for (const sector of sectors) {
      await this.command(pointer(0x41, sector.address));
      for (let i = 0; i < sector.bytes; i += 1024) {
        const offset = sector.address - address + i;
        if (offset > 0) {
          const block = expected.subarray(offset, offset + 1024);
          if (block.some((b) => b !== 0xff)) {
            await this.command(pointer(0x21, sector.address + i));
            await this.command(block, 2);
          }
        }
        done += 1024;
        progress('Writing bootloader', Math.min(100, Math.round((done * 100) / totalErase)));
      }
    }
    await this.abort();

    // Verify all bytes except block 0 (still erased 0xFF) before committing the reset vector.
    const preCheck = await this.backup(
      { address, size: verifySize },
      (pct) => progress('Verifying written sectors before vector commit', pct),
    );
    for (let i = 0; i < verifySize; i++) {
      const want = i < 1024 ? 0xff : expected[i]!;
      if (preCheck[i] !== want) {
        throw Error(
          `Bootloader verification failed before vector commit at offset 0x${i.toString(16)}. Keep the controller in DFU mode.`,
        );
      }
    }

    // Commit startup vector block (first 1024 bytes) last.
    await this.command(pointer(0x21, address));
    await this.command(expected.subarray(0, 1024), 2);
    await this.abort();

    // Read back the complete flash region and verify byte-for-byte SHA-256 against expected contents.
    const fullReadback = await this.backup(
      { address, size: verifySize },
      (pct) => progress('Verifying complete flash contents', pct),
    );
    const [wantHash, gotHash] = await Promise.all([digest(expected), digest(fullReadback)]);
    check(
      wantHash === gotHash,
      'Complete flash readback mismatch after bootloader write. Keep the controller in DFU mode and inspect before retrying.',
    );

    progress('Verification passed. Requesting automatic restart', 100);
    return this.startVerified(address, expected, { allowUnalignedSp, sramRanges: options?.sramRanges });
  }
}
