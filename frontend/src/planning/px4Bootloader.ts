import type { LayoutDiagnostic } from './fpvImage.ts';
import type { Device } from './firmwareUpdate.ts';

export interface SramRange {
  start: number;
  end: number;
  label: string;
}

export interface BootloaderTargetSpec {
  id: string;
  stack: 'px4' | 'radiolink';
  model: string;
  target: string;
  boardId: number;
  mcu: string;
  mcuFamily: 'STM32F4' | 'STM32F7' | 'STM32H7' | 'HC32F4A0';
  recoveryMethod: 'stm32-dfu' | 'vendor-utility';
  flashBytes: number;
  firstSector: number;
  sectorCount: number;
  bankModes: Array<'single' | 'dual'>;
  bootloaderBytes: number;
  bootloaderAddress: number;
  appOffset: number;
  sramRanges: SramRange[];
  bootloaderUsbIds: string[];
  officialSource?: {
    embeddedMarker?: string;
  };
}

export type Px4FlashState =
  | 'missing'
  | 'damaged'
  | 'bootloader-present'
  | 'foreign-firmware'
  | 'ambiguous'
  | 'unknown-content';

export interface Px4FlashDetection {
  state: Px4FlashState;
  canRecover: boolean;
  summary: string;
  detail: string;
  detectedVersion?: string;
  detectedMarker?: string;
  hasAppContent?: boolean;
}

const FLASH_BASE = 0x08000000;

function validSp(sp: number, ranges: SramRange[]): boolean {
  if ((sp & 1) !== 0) return false;
  if (!ranges.length) return false;
  return ranges.some((r) => sp > r.start && sp <= r.end);
}

function validReset(reset: number, startAddress: number, regionEnd: number, bytes: Uint8Array): boolean {
  const off = reset - 1 - startAddress;
  if ((reset & 1) !== 1 || off < 0x100 || off + 4 > regionEnd - startAddress || off + 4 > bytes.length) {
    return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  return view.getUint32(off, true) !== 0xffffffff;
}

function decodeLatin1(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

/**
 * Classifies an STM32 internal flash backup for PX4 bootloader recovery.
 * Blocks existing valid bootloaders, foreign firmware, ambiguous/conflicting metadata,
 * and unknown non-blank contents so only missing or damaged bootloaders can be recovered.
 */
export function inspectPx4BootloaderFlash(
  backup: Uint8Array,
  target: Pick<BootloaderTargetSpec, 'flashBytes' | 'bootloaderBytes' | 'mcuFamily' | 'sramRanges' | 'target' | 'officialSource'>,
): Px4FlashDetection {
  if (backup.length !== target.flashBytes) {
    return {
      state: 'unknown-content',
      canRecover: false,
      summary: 'Backup size does not match target flash geometry.',
      detail: `Read ${backup.length / 1024} KiB, expected ${target.flashBytes / 1024} KiB for ${target.target}.`,
    };
  }

  if (backup.every((b) => b === 0xff)) {
    return {
      state: 'missing',
      canRecover: true,
      summary: 'Missing bootloader (blank internal flash).',
      detail:
        'All internal flash bytes are erased (0xFF). USB DFU does not identify the PCB model or hardware revision — confirm the exact board marking before continuing.',
      hasAppContent: false,
    };
  }

  const blRegion = backup.subarray(0, target.bootloaderBytes);
  const appRegion = backup.subarray(target.bootloaderBytes);
  const blAllBlank = blRegion.every((b) => b === 0xff);
  const appHasData = appRegion.some((b) => b !== 0xff);
  const firstBlockBlank = blRegion.subarray(0, Math.min(1024, blRegion.length)).every((b) => b === 0xff);

  const blText = decodeLatin1(blRegion);
  const fullText = decodeLatin1(backup);

  const hasBetaflight = fullText.includes('Betaflight\0');
  const hasInav = fullText.includes('INAV\0');
  const hasArduPilot = /AP_Bootloader|Ardu(?:Pilot|Copter|Plane|Rover|Sub)/.test(fullText);
  const hasRadioLink = /RadioLink|CrossFlight|CrossRace/i.test(blText);
  const hasForeign = hasBetaflight || hasInav || hasArduPilot || hasRadioLink;

  const px4VerMatch = blText.match(/PX4BLv[0-9]+\.[0-9]+\.[0-9]+[\w.-]*/);
  const px4MarkerMatch = blText.match(/(?:PX4 BL|ARK BL|CUAV BL) [ -~]{2,40}|Matek(?: H743-slim| H743-mini|H743)/);
  const hasPx4InBl = !!(px4VerMatch || px4MarkerMatch);
  const hasPx4InApp = /PX4_FMU|px4_fmu|PX4 Autopilot|NuttX/i.test(decodeLatin1(appRegion));

  if (hasForeign && (hasPx4InBl || hasPx4InApp)) {
    return {
      state: 'ambiguous',
      canRecover: false,
      summary: 'Conflicting firmware signatures detected.',
      detail: 'Flash contains both PX4 and non-PX4 (Betaflight/INAV/ArduPilot/RadioLink) markers. Recovery is blocked to avoid damaging the wrong controller.',
    };
  }
  if (hasForeign) {
    const label = hasBetaflight
      ? 'Betaflight'
      : hasInav
        ? 'INAV'
        : hasArduPilot
          ? 'ArduPilot'
          : 'RadioLink';
    return {
      state: 'foreign-firmware',
      canRecover: false,
      summary: `${label} firmware or bootloader detected.`,
      detail: `Internal flash contains ${label} signatures, not a missing or damaged PX4 bootloader. Use the matching updater or manufacturer recovery procedure.`,
    };
  }

  const view = new DataView(backup.buffer, backup.byteOffset, backup.byteLength);
  const sp = view.getUint32(0, true);
  const reset = view.getUint32(4, true);
  const blVectorValid =
    validSp(sp, target.sramRanges) &&
    validReset(reset, FLASH_BASE, FLASH_BASE + target.bootloaderBytes, blRegion);

  if (blVectorValid && hasPx4InBl) {
    return {
      state: 'bootloader-present',
      canRecover: false,
      summary: 'Valid PX4 bootloader already present.',
      detail:
        `A valid vector table (SP 0x${sp.toString(16)}, Entry 0x${reset.toString(16)}) and PX4 bootloader marker were found at 0x08000000. ` +
        'Disconnect BOOT/DFU, reconnect normally, and use the PX4 serial firmware wizard instead of overwriting the bootloader.',
      detectedVersion: px4VerMatch?.[0],
      detectedMarker: px4MarkerMatch?.[0],
      hasAppContent: appHasData,
    };
  }

  if (blAllBlank) {
    return {
      state: 'damaged',
      canRecover: true,
      summary: hasPx4InApp
        ? 'Missing PX4 bootloader (PX4 application data present).'
        : 'Missing bootloader region (application memory non-empty).',
      detail: hasPx4InApp
        ? 'Bootloader sector(s) at 0x08000000 are erased (0xFF), while PX4 application content remains in higher flash. Confirm exact hardware revision before recovery.'
        : 'Bootloader sector(s) at 0x08000000 are erased (0xFF). Verify exact PCB model and hardware revision before rewriting sector 0.',
      hasAppContent: appHasData,
    };
  }

  if (firstBlockBlank || (!blVectorValid && (hasPx4InBl || hasPx4InApp))) {
    return {
      state: 'damaged',
      canRecover: true,
      summary: firstBlockBlank
        ? 'Incomplete or interrupted bootloader write detected.'
        : 'Damaged PX4 bootloader vector table detected.',
      detail: firstBlockBlank
        ? 'The first 1 KiB startup vector block at 0x08000000 is erased (0xFF) while later bootloader bytes remain. Confirm exact PCB model and revision before recovery.'
        : `Vector table at 0x08000000 is invalid (SP 0x${sp.toString(16)}, Entry 0x${reset.toString(16)}) with PX4 markers present.`,
      detectedVersion: px4VerMatch?.[0],
      detectedMarker: px4MarkerMatch?.[0],
      hasAppContent: appHasData,
    };
  }

  if (blVectorValid && !hasPx4InBl) {
    return {
      state: 'unknown-content',
      canRecover: false,
      summary: 'Non-PX4 or unrecognized bootloader already present.',
      detail: `Flash at 0x08000000 has a valid vector table (SP 0x${sp.toString(16)}, Entry 0x${reset.toString(16)}) without a recognized PX4 bootloader marker. Overwriting is blocked.`,
    };
  }

  if (!blVectorValid && !hasPx4InBl && !hasPx4InApp) {
    return {
      state: 'unknown-content',
      canRecover: false,
      summary: 'Unrecognized corrupt flash contents.',
      detail: 'No valid vector table or PX4 evidence found in internal flash. Keep the downloaded backup and verify hardware compatibility or use SWD recovery.',
    };
  }

  return {
    state: 'ambiguous',
    canRecover: false,
    summary: 'Ambiguous internal flash state.',
    detail: 'Unable to safely determine bootloader status. Keep the backup and use manufacturer SWD recovery.',
  };
}

export interface GeometryValidationResult {
  ok: boolean;
  errors: string[];
}

export function validateBoardGeometryForTarget(
  diagnostic: LayoutDiagnostic,
  target: Pick<BootloaderTargetSpec, 'target' | 'mcu' | 'mcuFamily' | 'flashBytes' | 'firstSector' | 'sectorCount' | 'bankModes' | 'recoveryMethod'>,
): GeometryValidationResult {
  const errors: string[] = [];
  if (target.recoveryMethod !== 'stm32-dfu') {
    errors.push(`${target.target} (${target.mcu}) requires the manufacturer utility, not STM32 DFU.`);
  }
  if (diagnostic.protectedFlags.length > 0) {
    errors.push(
      `Memory protection active (${diagnostic.protectedFlags.join('; ')}). Aerovhyn never bypasses readout/write protection.`,
    );
  }
  if (diagnostic.layout.size !== target.flashBytes) {
    errors.push(
      `Flash size mismatch: board reports ${diagnostic.layout.size / 1024} KiB, target requires ${target.flashBytes / 1024} KiB.`,
    );
  }
  const first = diagnostic.layout.sectors[0]?.bytes ?? 0;
  if (first !== target.firstSector) {
    errors.push(
      `First sector mismatch: board reports ${first / 1024} KiB, target requires ${target.firstSector / 1024} KiB.`,
    );
  }
  if (diagnostic.familyHint !== 'unknown' && diagnostic.familyHint !== target.mcuFamily) {
    errors.push(
      `Processor family mismatch: flash descriptor indicates ${diagnostic.familyHint}, target requires ${target.mcu} (${target.mcuFamily}).`,
    );
  }
  const bankMode = diagnostic.dualBank ? 'dual' : 'single';
  if (!target.bankModes.includes(bankMode)) {
    errors.push(`Flash bank layout (${bankMode}-bank) is unsupported for ${target.target}.`);
  }
  if (target.bankModes.length === 1 && diagnostic.layout.sectors.length !== target.sectorCount) {
    errors.push(
      `Sector count mismatch: board has ${diagnostic.layout.sectors.length} sectors, target requires ${target.sectorCount}.`,
    );
  }
  return { ok: errors.length === 0, errors };
}

export type RestoredBootloaderResult =
  | { status: 'waiting'; message: string }
  | { status: 'detected'; matchMethod: 'usb-id-and-serial' | 'usb-id-new-device'; device: Device; vidPid: string }
  | { status: 'ambiguous'; message: string; devices: Device[] }
  | { status: 'mismatch'; message: string; device: Device; vidPid: string };

function normalizeVidPid(d: Pick<Device, 'vendorId' | 'productId'>): string {
  const vid = (d.vendorId ?? '').toLowerCase().replace(/^0x/, '');
  const pid = (d.productId ?? '').toLowerCase().replace(/^0x/, '');
  return vid && pid ? `${vid}:${pid}` : '';
}

export function matchRestoredPx4Bootloader(
  devices: Device[],
  expectedUsbIds: string[],
  dfuSerial: string,
  baselinePaths: string[] = [],
): RestoredBootloaderResult {
  const expected = new Set(expectedUsbIds.map((id) => id.toLowerCase()));
  const baseline = new Set(baselinePaths);
  const eligible = devices.filter((d) => !!d.serialNumber && !!d.vendorId);
  const byExpectedUsb = eligible.filter((d) => expected.has(normalizeVidPid(d)));
  const sameSerialUsb = byExpectedUsb.filter(
    (d) => d.serialNumber.toLowerCase() === dfuSerial.toLowerCase(),
  );

  if (sameSerialUsb.length > 1) {
    return {
      status: 'ambiguous',
      message: 'Multiple controllers share the expected PX4 bootloader USB ID and serial number. Disconnect extras and rescan.',
      devices: sameSerialUsb,
    };
  }
  if (sameSerialUsb.length === 1) {
    const device = sameSerialUsb[0]!;
    return {
      status: 'detected',
      matchMethod: 'usb-id-and-serial',
      device,
      vidPid: normalizeVidPid(device),
    };
  }

  const newlyAppeared = byExpectedUsb.filter((d) => !baseline.has(d.path));
  if (newlyAppeared.length > 1) {
    return {
      status: 'ambiguous',
      message: 'Multiple new PX4 bootloader devices appeared. Disconnect other boards and rescan.',
      devices: newlyAppeared,
    };
  }
  if (newlyAppeared.length === 1) {
    const device = newlyAppeared[0]!;
    return {
      status: 'detected',
      matchMethod: 'usb-id-new-device',
      device,
      vidPid: normalizeVidPid(device),
    };
  }

  const sameSerialWrongVid = eligible.filter(
    (d) =>
      d.serialNumber.toLowerCase() === dfuSerial.toLowerCase() &&
      normalizeVidPid(d) !== '0483:df11' &&
      !expected.has(normalizeVidPid(d)),
  );
  if (sameSerialWrongVid.length === 1) {
    const device = sameSerialWrongVid[0]!;
    return {
      status: 'mismatch',
      message: `Controller re-enumerated with unexpected USB ID ${normalizeVidPid(device).toUpperCase()} (expected ${expectedUsbIds.join(', ').toUpperCase()}).`,
      device,
      vidPid: normalizeVidPid(device),
    };
  }

  return {
    status: 'waiting',
    message: `Waiting for restored PX4 serial bootloader (${expectedUsbIds.join(', ').toUpperCase()})…`,
  };
}
