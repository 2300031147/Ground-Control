import type { FpvIdentity, FpvRelease, Layout, LayoutDiagnostic } from './fpvImage.ts';

export type SupportedStm32Cpu =
  | 'STM32F405'
  | 'STM32F427'
  | 'STM32F722'
  | 'STM32F745'
  | 'STM32F765'
  | 'STM32F767'
  | 'STM32F777'
  | 'STM32H743'
  | 'STM32H747'
  | 'STM32H753'
  | 'STM32H757';

export interface SramRangeSpec {
  start: number;
  end: number;
  label?: string;
}

export interface BlockedBoardInfo {
  id: string;
  brand: string;
  model: string;
  revisions: string[];
  processor: string;
  flashBytes: number;
  firstSector: number;
  blockReason: string;
  docsUrl: string;
  bootloaderRequirement?: string;
}

export interface CpuGeometrySpec {
  family: 'STM32F4' | 'STM32F7' | 'STM32H7';
  flashBytes: number;
  firstSector: number;
  bankModes: Array<'single' | 'dual'>;
  sramRanges: SramRangeSpec[];
}

export const SUPPORTED_CPU_GEOMETRIES: Record<SupportedStm32Cpu, CpuGeometrySpec> = {
  STM32F405: {
    family: 'STM32F4',
    flashBytes: 1048576,
    firstSector: 16384,
    bankModes: ['single'],
    sramRanges: [
      { start: 0x10000000, end: 0x10010000, label: 'CCMRAM' },
      { start: 0x20000000, end: 0x20020000, label: 'SRAM' },
    ],
  },
  STM32F427: {
    family: 'STM32F4',
    flashBytes: 2097152,
    firstSector: 16384,
    bankModes: ['single', 'dual'],
    sramRanges: [
      { start: 0x10000000, end: 0x10010000, label: 'CCMRAM' },
      { start: 0x20000000, end: 0x20030000, label: 'SRAM' },
    ],
  },
  STM32F722: {
    family: 'STM32F7',
    flashBytes: 524288,
    firstSector: 16384,
    bankModes: ['single'],
    sramRanges: [{ start: 0x20000000, end: 0x20040000, label: 'DTCM+SRAM' }],
  },
  STM32F745: {
    family: 'STM32F7',
    flashBytes: 1048576,
    firstSector: 32768,
    bankModes: ['single'],
    sramRanges: [{ start: 0x20000000, end: 0x20050000, label: 'DTCM+SRAM' }],
  },
  STM32F765: {
    family: 'STM32F7',
    flashBytes: 2097152,
    firstSector: 32768,
    bankModes: ['single', 'dual'],
    sramRanges: [{ start: 0x20000000, end: 0x20080000, label: 'DTCM+SRAM' }],
  },
  STM32F767: {
    family: 'STM32F7',
    flashBytes: 2097152,
    firstSector: 32768,
    bankModes: ['single', 'dual'],
    sramRanges: [{ start: 0x20000000, end: 0x20080000, label: 'DTCM+SRAM' }],
  },
  STM32F777: {
    family: 'STM32F7',
    flashBytes: 2097152,
    firstSector: 32768,
    bankModes: ['single', 'dual'],
    sramRanges: [{ start: 0x20000000, end: 0x20080000, label: 'DTCM+SRAM' }],
  },
  STM32H743: {
    family: 'STM32H7',
    flashBytes: 2097152,
    firstSector: 131072,
    bankModes: ['single', 'dual'],
    sramRanges: [
      { start: 0x20000000, end: 0x20020000, label: 'DTCM' },
      { start: 0x24000000, end: 0x24080000, label: 'AXI SRAM' },
      { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3' },
      { start: 0x38000000, end: 0x38010000, label: 'SRAM4' },
    ],
  },
  STM32H747: {
    family: 'STM32H7',
    flashBytes: 2097152,
    firstSector: 131072,
    bankModes: ['single', 'dual'],
    sramRanges: [
      { start: 0x20000000, end: 0x20020000, label: 'DTCM' },
      { start: 0x24000000, end: 0x24080000, label: 'AXI SRAM' },
      { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3' },
      { start: 0x38000000, end: 0x38010000, label: 'SRAM4' },
    ],
  },
  STM32H753: {
    family: 'STM32H7',
    flashBytes: 2097152,
    firstSector: 131072,
    bankModes: ['single', 'dual'],
    sramRanges: [
      { start: 0x20000000, end: 0x20020000, label: 'DTCM' },
      { start: 0x24000000, end: 0x24080000, label: 'AXI SRAM' },
      { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3' },
      { start: 0x38000000, end: 0x38010000, label: 'SRAM4' },
    ],
  },
  STM32H757: {
    family: 'STM32H7',
    flashBytes: 2097152,
    firstSector: 131072,
    bankModes: ['single', 'dual'],
    sramRanges: [
      { start: 0x20000000, end: 0x20020000, label: 'DTCM' },
      { start: 0x24000000, end: 0x24080000, label: 'AXI SRAM' },
      { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3' },
      { start: 0x38000000, end: 0x38010000, label: 'SRAM4' },
    ],
  },
};

interface Profile extends FpvRelease {
  boardIdRef?: string;
  brand?: string;
  model: string;
  revisions?: string[];
  requiresRevisionConfirm?: boolean;
  ambiguityGroup?: string;
  cpu: SupportedStm32Cpu;
  flashBytes: number;
  firstSector: number;
  bytes: number;
  bootloaderRequirement?: string;
  docsUrl?: string;
  supportedTargets?: string[];
  warnings?: string[];
  sramRanges?: SramRangeSpec[];
}
export type RecoveryProfile = Profile & (
  | { stack: FpvIdentity['stack']; manufacturer?: string }
  | {
      stack: 'ardupilot';
      family: 'Copter' | 'Plane' | 'Rover';
      boardId: number;
      offset: number;
      end: number;
      applicationSha256: string;
    }
);

export type FlashInspection =
  | { state: 'identified'; identity: FpvIdentity }
  | { state: 'blocked'; reason: string }
  | { state: 'blank' }
  | { state: 'unidentified'; remnant?: FpvIdentity; family?: RecoveryProfile['stack']; missingStart: boolean };

export function recoverySelection(profile: RecoveryProfile, layout: Layout) {
  const { model, stack, target, sha256 } = profile;
  return { model, stack, target, sha256, firstSector: layout.sectors[0]?.bytes, flashBytes: layout.size };
}

export function fitsProfile(
  profile: RecoveryProfile,
  inspection: FlashInspection,
  layout: Layout,
  diagnostic?: Pick<LayoutDiagnostic, 'familyHint' | 'dualBank' | 'protectedFlags'>,
) {
  if (inspection.state !== 'blank' && inspection.state !== 'unidentified') return false;
  if (diagnostic?.protectedFlags.length) return false;
  const geom = SUPPORTED_CPU_GEOMETRIES[profile.cpu];
  if (!geom) return false;
  const firstSector = layout.sectors[0]?.bytes;
  if (
    profile.flashBytes !== layout.size ||
    profile.firstSector !== firstSector ||
    geom.flashBytes !== layout.size ||
    geom.firstSector !== firstSector
  ) {
    return false;
  }
  if (diagnostic) {
    const bankMode = diagnostic.dualBank ? 'dual' : 'single';
    if (!geom.bankModes.includes(bankMode)) return false;
    // 512 KiB 16K/64K/128K geometry is shared by STM32F411 and STM32F722; check familyHint strictly at >=1 MiB.
    if (layout.size >= 1048576 && diagnostic.familyHint !== 'unknown' && diagnostic.familyHint !== geom.family) {
      return false;
    }
  }
  if (inspection.state === 'blank') return true;
  if (profile.stack === 'ardupilot') {
    return inspection.missingStart && !inspection.remnant && (!inspection.family || inspection.family === 'ardupilot');
  }
  const hint = inspection.remnant;
  return (!inspection.family || profile.stack === inspection.family) &&
    (!hint || (hint.stack === profile.stack && hint.target === profile.target &&
      hint.mcu === profile.mcu && hint.manufacturer === profile.manufacturer));
}

export function filterCompatibleProfiles(
  profiles: RecoveryProfile[],
  inspection: FlashInspection,
  layout: Layout,
  options?: {
    diagnostic?: Pick<LayoutDiagnostic, 'familyHint' | 'dualBank' | 'protectedFlags'>;
    brand?: string;
    stack?: RecoveryProfile['stack'];
  },
): RecoveryProfile[] {
  return profiles.filter((p) => {
    if (!fitsProfile(p, inspection, layout, options?.diagnostic)) return false;
    if (options?.brand && p.brand !== options.brand) return false;
    if (options?.stack && p.stack !== options.stack) return false;
    return true;
  });
}

// A matching USB VID/PID, chip size or filename cannot identify the board. Keep evidence
// of foreign firmware and bootloaders out of the manual recovery path.
export function inspectDamage(bytes: Uint8Array, text: string, hints: FpvIdentity[]): FlashInspection {
  if (bytes.every(b => b === 255)) return { state: 'blank' };
  const bf = text.includes('Betaflight\0'), inav = text.includes('INAV\0');
  if ((bf && inav) || hints.length > 1)
    return { state: 'blocked', reason: 'Conflicting firmware identifiers. Use the board manufacturer’s recovery tool.' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const entry = view.getUint32(4, true);
  const missingStart = bytes.subarray(0, 1024).every(b => b === 255);
  // Only an exact incomplete write of a catalog image can pass the second check below.
  if (missingStart && !bf && !inav && /Ardu(Copter|Plane|Rover) V|ChibiOS/.test(text))
    return { state: 'unidentified', family: 'ardupilot', missingStart };
  if ((entry >= 0x08000000 && entry < 0x08020000) ||
      /Ardu(Pilot|Copter|Plane|Rover|Sub)|PX4[ _-]|AP_Bootloader|ChibiOS|RadioLink|CrossFlight|CrossRace/.test(text) ||
      /boot[ _-]?loader|[ _-]BL\x00/i.test(text.slice(0, 16384)))
    return { state: 'blocked', reason: 'Possible bootloader or other firmware. Use serial recovery or the manufacturer’s tool.' };
  if (!missingStart && !bf && !inav)
    return { state: 'blocked', reason: 'Unknown contents with no Betaflight or INAV evidence. Keep the backup and check the board maker’s recovery procedure.' };
  return { state: 'unidentified', remnant: hints[0], family: bf ? 'betaflight' : inav ? 'inav' : undefined, missingStart };
}

export function checkRecovery(profile: RecoveryProfile, inspection: FlashInspection, layout: Layout,
  original: Uint8Array, image: FpvIdentity, data: Uint8Array, fileSize: number) {
  if (profile.stack === 'ardupilot' || !fitsProfile(profile, inspection, layout) || profile.bytes !== fileSize ||
      profile.stack !== image.stack || profile.version !== image.version || profile.target !== image.target ||
      profile.mcu !== image.mcu || profile.manufacturer !== image.manufacturer ||
      (image.stack === 'betaflight' && profile.cpu !== image.mcu))
    throw Error('Recovery image, target or flash layout differs from the chosen board.');
  if (inspection.state === 'blank') return;
  if (inspection.state !== 'unidentified') throw Error('Cannot override the current board identity.');
  if (inspection.remnant) return;
  // A damaged version string can leave an exact target and family behind. Otherwise only
  // accept a partial write of this very image, with the startup block still erased.
  const text = new TextDecoder('latin1').decode(original).toUpperCase();
  if (inspection.family === profile.stack && text.includes('\0' + profile.target + '\0')) return;
  requireInterruptedImage(original, data);
}

function requireInterruptedImage(original: Uint8Array, data: Uint8Array) {
  if (!original.subarray(0, 1024).every(b => b === 255))
    throw Error('No matching installed target. Recovery stopped before erase.');
  let matched = 0;
  for (let i = 1024; i < original.length; i += 1024) {
    const block = original.subarray(i, i + 1024);
    if (block.every(b => b === 255)) continue;
    if (!block.every((b, n) => b === data[i + n]))
      throw Error('Unidentified data differs from this image. Use manufacturer recovery.');
    matched += block.reduce((n, b) => n + Number(b !== 255), 0);
  }
  if (matched < 512) throw Error('Too little matching firmware to confirm an interrupted write.');
}

function isValidSramSp(sp: number, ranges: SramRangeSpec[]): boolean {
  if ((sp & 7) !== 0) return false;
  return ranges.some((r) => sp > r.start && sp <= r.end);
}

export function combinedPlan(
  profile: Extract<RecoveryProfile, { stack: 'ardupilot' }>,
  inspection: FlashInspection,
  layout: Layout,
  original: Uint8Array,
  fileSize: number,
  { data, used, end }: { data: Uint8Array; used: Uint8Array; end: number },
) {
  const { target, offset, family, version, boardId, cpu, firstSector } = profile;
  const geom = SUPPORTED_CPU_GEOMETRIES[cpu];
  if (
    !geom ||
    !fitsProfile(profile, inspection, layout) ||
    fileSize !== profile.bytes ||
    !Number.isSafeInteger(boardId) ||
    boardId <= 0 ||
    profile.end !== end ||
    offset < firstSector ||
    offset % firstSector !== 0 ||
    end <= offset ||
    end > layout.size ||
    used.subarray(0, end).includes(0)
  ) {
    throw Error('Unexpected combined firmware layout. No erase permitted.');
  }
  // Never replace an existing bootloader. An interrupted write must match the pinned HEX
  // block for block wherever the flash is nonempty, including any bytes beyond the image.
  if (inspection.state !== 'blank') requireInterruptedImage(original, data);
  const sramRanges = profile.sramRanges?.length ? profile.sramRanges : geom.sramRanges;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (const [start, limit] of [[0, firstSector], [offset, end]] as const) {
    const sp = view.getUint32(start, true);
    const reset = view.getUint32(start + 4, true) - 0x08000000;
    if (
      !isValidSramSp(sp, sramRanges) ||
      !(reset & 1) ||
      reset < start + 256 ||
      reset + 3 > limit ||
      view.getUint32(reset - 1, true) === 0xffffffff
    ) {
      throw Error('Invalid bootloader or application vector.');
    }
  }
  const text = new TextDecoder('latin1');
  const application = text.decode(data.subarray(offset, end));
  if (
    (offset > firstSector && !data.subarray(firstSector, offset).every(b => b === 255)) ||
    !text.decode(data.subarray(0, firstSector)).includes(target + '\0') ||
    !application.includes(target + '\0') ||
    !application.includes('Ardu' + family + ' V' + version + '\0')
  ) {
    throw Error('ArduPilot target, version or reserved area differs from the reviewed package.');
  }
  return {
    image: { stack: profile.stack, target, version, family },
    sectors: layout.sectors.filter(s => s.address - layout.address < end),
    expected: data,
    matching: false,
  };
}
