import { apiFetch } from '../api/gcsClient.ts';
import { describeWebUsbError } from './dfuAccess.ts';
import { DfuTransport, digest, pointer, type DfuUsbDevice, type Restart, type SramBounds } from './dfuse.ts';
import { flashBase, inspectFpv, internalLayout, parseInternalFlashDescriptor, prepareFpv, type FpvRelease, type Layout, type LayoutDiagnostic } from './fpvImage.ts';
import { recoverySelection, type RecoveryProfile } from './fpvRecovery.ts';

type Progress = (label: string, percent: number) => void;
interface Alternate {
  alternateSetting: number;
  interfaceClass: number;
  interfaceSubclass: number;
  interfaceProtocol: number;
  interfaceName: string;
}
interface DfuDevice extends DfuUsbDevice {
  serialNumber: string;
  vendorId: number;
  productId: number;
  configuration?: {
    interfaces: { interfaceNumber: number; alternates: Alternate[] }[];
  };
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(index: number): Promise<void>;
  selectAlternateInterface(index: number, alternate: number): Promise<void>;
}

const filter = { vendorId: 0x0483, productId: 0xdf11 };
const call = <T>(command: string, payload: unknown) =>
  apiFetch<T>('/api/recovery/fpv-' + command, { method: 'POST', body: JSON.stringify(payload) });

/** Discriminated recovery approval handed to the backend DFU session:
 *  a reviewed-image recovery (recoveryApproval) or a bootloader install
 *  that carries its own explicit operator confirmations. */
export interface BootloaderRecoveryApproval {
  mode: 'bootloader' | 'combined';
  targetId: string;
  stack: 'px4' | 'radiolink';
  target: string;
  sha256: string;
  serial: string;
  backupHash: string;
  state: 'missing' | 'damaged' | 'blank' | 'unidentified';
  flashBytes: number;
  firstSector: number;
  sectorCount: number;
  familyHint?: LayoutDiagnostic['familyHint'];
  dualBank?: boolean;
  confirmModel: true;
  confirmRevision?: true;
  confirmBootloader: true;
}

export type DfuRecoveryApproval = ReturnType<typeof recoveryApproval> | BootloaderRecoveryApproval;

async function withDfu<T>(device: DfuDevice, writing: boolean,
  operation: (io: DfuTransport, descriptor: string, session: string) => Promise<T>,
  recovery?: DfuRecoveryApproval) {
  if (device.vendorId !== filter.vendorId || device.productId !== filter.productId ||
      !/^[a-f0-9]{8,32}$/i.test(device.serialNumber) || /^0+$/.test(device.serialNumber))
    throw Error('A supported DFU device with a stable USB serial number is required.');
  const { session } = await call<{ session: string }>('begin', { writing, confirmBench: true, recovery });
  let verifiedSerial: string | undefined;
  try {
    await device.open().catch((err: unknown) => {
      const platform = typeof navigator !== 'undefined' && /win/i.test(navigator.userAgent) ? 'win32' : 'linux';
      throw Error(describeWebUsbError(err, platform).reason);
    });
    if (!device.configuration) await device.selectConfiguration(1);
    const matches = device.configuration?.interfaces.flatMap(i => i.alternates
      .filter(a => a.alternateSetting === 0 && a.interfaceClass === 254 &&
        a.interfaceSubclass === 1 && a.interfaceProtocol === 2 &&
        (!a.interfaceName || /^@Internal Flash/i.test(a.interfaceName.trim())))
      .map(a => ({ index: i.interfaceNumber, descriptor: a.interfaceName })));
    if (matches?.length !== 1) throw Error('Expected one internal flash DFU interface (alternate 0).');
    const { index, descriptor } = matches[0]!;
    await device.claimInterface(index);
    await device.selectAlternateInterface(index, 0);
    const result = await operation(new DfuTransport(device, index), descriptor, session);
    if (writing && recovery && ('mode' in recovery || recovery.stack === 'ardupilot')) verifiedSerial = recovery.serial;
    return result;
  } finally {
    await device.close().catch(() => {});
    await call('end', { session, verifiedSerial }).catch(() => {});
  }
}

export interface Board {
  device: DfuDevice;
  descriptor: string;
  serial: string;
  layout: Layout;
  diagnostic?: LayoutDiagnostic;
  inspection: ReturnType<typeof inspectFpv>;
  backup: Uint8Array<ArrayBuffer>;
  hash: string;
}

export async function readController(progress: Progress): Promise<Board> {
  if (!navigator.usb) throw Error('Use the desktop app, Chrome or Edge for USB DFU.');
  const device: DfuDevice = await navigator.usb.requestDevice({ filters: [filter] }).catch((e: Error) => {
    if (e.name === 'NotFoundError') throw Error('No DFU device selected. Connect one controller in DFU mode and approve USB access.');
    throw e;
  });
  return withDfu(device, false, async (io, descriptor) => {
    const diagnostic = parseInternalFlashDescriptor(descriptor);
    const layout = diagnostic.layout;
    const backup = await io.backup(layout, n => progress('Reading controller', n));
    const inspection = inspectFpv(backup);
    return { device, descriptor, serial: device.serialNumber, layout, diagnostic, inspection, backup, hash: await digest(backup) };
  });
}

export interface BootloaderDfuRequest {
  targetId: string;
  stack: 'px4' | 'radiolink';
  target: string;
  mode: 'bootloader' | 'combined';
  sha256: string;
  payload: Uint8Array<ArrayBuffer>;
  savedBackup: File;
  serial: string;
  state: 'missing' | 'damaged' | 'blank' | 'unidentified';
  sramRanges?: SramBounds[];
  confirmBootloader: true;
  confirmModel: true;
  confirmRevision?: true;
}

export async function installBootloaderDfu(
  board: Board,
  req: BootloaderDfuRequest,
  progress: Progress,
): Promise<Restart> {
  if (board.serial !== req.serial || board.device.serialNumber !== req.serial)
    throw Error('Controller USB serial changed. Identify the board again.');
  if (req.savedBackup.size !== board.layout.size || await digest(await req.savedBackup.arrayBuffer()) !== board.hash)
    throw Error('Select the exact backup downloaded from this controller.');
  if (board.diagnostic?.protectedFlags.length)
    throw Error('Memory protection is active. Aerovhyn never bypasses readout/write protection.');
  const approval: BootloaderRecoveryApproval = {
    mode: req.mode,
    targetId: req.targetId,
    stack: req.stack,
    target: req.target,
    sha256: req.sha256,
    serial: board.serial,
    backupHash: board.hash,
    state: req.state,
    flashBytes: board.layout.size,
    firstSector: board.layout.sectors[0]!.bytes,
    sectorCount: board.layout.sectors.length,
    ...(board.diagnostic ? { familyHint: board.diagnostic.familyHint, dualBank: board.diagnostic.dualBank } : {}),
    confirmModel: true as const,
    ...(req.confirmRevision ? { confirmRevision: true as const } : {}),
    confirmBootloader: true as const,
  };
  return withDfu(board.device, true, async (io, descriptor, session) => {
    if (descriptor !== board.descriptor) throw Error('USB flash layout changed. Identify the board again.');
    const diag = parseInternalFlashDescriptor(descriptor);
    const layout = diag.layout;
    const before = await io.backup(layout, n => progress('Rechecking backup', n));
    if (await digest(before) !== board.hash) throw Error('Controller flash changed since backup. Start over.');
    const sectors = layout.sectors.filter(s => s.address < flashBase + req.payload.length);
    await call('check', { session, recovery: approval });
    if (board.device.serialNumber !== req.serial) throw Error('USB serial changed. No erase performed.');
    progress('Flashing bootloader at 0x08000000', 0);
    return io.flashBootloader(
      flashBase,
      req.payload,
      sectors,
      (label, percent) => progress(label, percent),
      { fullBackup: before, sramRanges: req.sramRanges, allowUnalignedSp: req.stack === 'px4' },
    );
  }, approval);
}

export interface Review {
  board: Board;
  file: Uint8Array<ArrayBuffer>;
  sha256: string;
  release?: FpvRelease;
  recovery?: RecoveryProfile;
  verifiedRevision?: string;
  expires: number;
  plan: ReturnType<typeof prepareFpv>;
}

export async function reviewFpv(board: Board, file: Uint8Array<ArrayBuffer>, hash: string,
  release?: FpvRelease, recovery?: RecoveryProfile): Promise<Review> {
  if (await digest(file) !== hash || (release && release.sha256 !== hash) || (recovery && recovery.sha256 !== hash))
    throw Error('Firmware SHA-256 mismatch.');
  const plan = prepareFpv(file, board.backup, board.layout, release, recovery);
  if (recovery?.stack === 'ardupilot' &&
      await digest(plan.expected.subarray(recovery.offset, recovery.end)) !== recovery.applicationSha256)
    throw Error('The application in this HEX differs from the official ArduPilot package.');
  return { board, file, sha256: hash, release, recovery, plan, expires: Date.now() + 300000 };
}

function recoveryApproval(review: Review, { typedTarget, confirmBootloader, confirmRevision, revision }: InstallConsent) {
  const { recovery, board, sha256 } = review;
  if (!recovery) return undefined;
  if (typedTarget !== recovery.target.toUpperCase() || recovery.sha256 !== sha256 ||
      (recovery.stack === 'ardupilot') !== (confirmBootloader === true) ||
      !['blank', 'unidentified'].includes(board.inspection.state))
    throw Error('Confirm the exact recovery target and check the board again.');
  if (recovery.requiresRevisionConfirm && confirmRevision !== true)
    throw Error('Confirm the printed hardware model and revision before erasing.');
  return {
    ...recoverySelection(recovery, board.layout),
    serial: board.serial,
    state: board.inspection.state,
    backupHash: board.hash,
    confirmModel: true,
    confirmBootloader,
    ...(confirmRevision ? { confirmRevision: true as const } : {}),
    ...(revision ? { revision } : {}),
  };
}

async function writeSectors(io: DfuTransport, layout: Layout, plan: Review['plan'], progress: Progress) {
  const { sectors, expected } = plan;
  if (!sectors.length || sectors[0]!.address !== flashBase) throw Error('Missing start sector.');
  const total = sectors.reduce((n, s) => n + s.bytes, 0);
  let done = 0;
  await io.idle();
  // Invalidate the reset vector first and restore it only after the other bytes compare.
  for (const sector of sectors) {
    await io.command(pointer(0x41, sector.address));
    for (let i = 0; i < sector.bytes; i += 1024) {
      const offset = sector.address - flashBase + i;
      if (!offset) continue;
      const block = expected.subarray(offset, offset + 1024);
      if (block.some(byte => byte !== 255)) {
        await io.command(pointer(0x21, sector.address + i));
        await io.command(block, 2);
      }
      done += 1024;
      progress('Writing firmware', Math.floor(100 * done / total));
    }
  }
  await io.abort();
  const check = await io.backup(layout, n => progress('Checking written sectors', n));
  if (!check.every((b, i) => b === (i < 1024 ? 255 : expected[i])))
    throw Error('Readback failed before restoring the startup vector.');
  await io.command(pointer(0x21, flashBase));
  await io.command(expected.subarray(0, 1024), 2);
  await io.abort();
  const result = await io.backup(layout, n => progress('Verifying complete flash', n));
  if (!result.every((b, i) => b === expected[i])) throw Error('Final flash verification failed.');
}

export interface InstallConsent {
  saved: File;
  serial: string;
  confirmed: boolean;
  action: 'update' | 'reinstall' | 'recover';
  typedTarget?: string;
  confirmBootloader?: true;
  confirmRevision?: true;
  revision?: string;
}

export async function installFpv(review: Review, consent: InstallConsent, progress: Progress): Promise<Restart> {
  const { board, file, release, expires, sha256, recovery } = review;
  const { saved, serial, confirmed, action } = consent;
  if (!confirmed || board.serial !== serial || board.device.serialNumber !== serial || Date.now() >= expires)
    throw Error('Check the controller serial and refresh the review.');
  if (saved.size !== board.layout.size || await digest(await saved.arrayBuffer()) !== board.hash)
    throw Error('Choose the backup downloaded from this controller.');
  if (await digest(file) !== sha256) throw Error('The selected firmware changed.');
  const approval = recoveryApproval(review, consent);
  return withDfu(board.device, true, async (io, descriptor, session) => {
    if (descriptor !== board.descriptor) throw Error('USB flash layout changed. Identify the board again.');
    const layout = internalLayout(descriptor);
    const before = await io.backup(layout, n => progress('Rechecking backup', n));
    if (await digest(before) !== board.hash) throw Error('Controller contents changed. Start over.');
    const plan = prepareFpv(file, before, layout, release, recovery);
    if (action !== (recovery ? 'recover' : plan.matching ? 'reinstall' : 'update') ||
        plan.sectors.length !== review.plan.sectors.length || !plan.expected.every((b, i) => b === review.plan.expected[i]))
      throw Error('Firmware action differs from the approved review.');
    await call('check', { session, recovery: recoveryApproval(review, consent) });
    if (board.device.serialNumber !== serial) throw Error('USB serial changed. No erase performed.');
    if (Date.now() >= expires) throw Error('Review expired. No erase performed.');
    try {
      progress('Erasing selected sectors', 0);
      await writeSectors(io, layout, plan, progress);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Transfer failed.';
      throw Error(message + ' Write unconfirmed. Keep the controller in DFU mode and use manufacturer recovery.');
    }
    progress('Readback verified. Requesting automatic restart', 100);
    return io.startVerified(flashBase, plan.expected);
  }, approval);
}
