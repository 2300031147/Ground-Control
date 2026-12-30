import type { Device } from './firmwareUpdate.ts';
import type { BootloaderTargetSpec, Px4FlashDetection, RestoredBootloaderResult, SramRange } from './px4Bootloader.ts';

const STM32_FLASH_BASE = 0x08000000;

function validSp(sp: number, ranges: SramRange[]): boolean {
  if ((sp & 1) !== 0 || !ranges.length) return false;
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
 * Classifies internal STM32H743 flash contents specifically for RadioLink CrossRace Pro
 * bootloader recovery. Blocks existing valid bootloaders, HC32F4A0 binaries, PX4/Betaflight/INAV,
 * wrong RadioLink variants (Crossrace / Crossrace-H / minipix-v2), generic mini-pix, and ambiguous dumps.
 */
export function inspectRadioLinkStm32Flash(
  backup: Uint8Array,
  target: Pick<BootloaderTargetSpec, 'flashBytes' | 'bootloaderBytes' | 'appOffset' | 'mcuFamily' | 'sramRanges' | 'target'>,
): Px4FlashDetection {
  if (target.mcuFamily !== 'STM32H7' || target.target !== 'CrossRace-Pro') {
    return {
      state: 'unknown-content',
      canRecover: false,
      summary: 'Target is not a supported STM32 DFU RadioLink controller.',
      detail: 'HC32F4A0 RadioLink controllers (CrossFlight, CrossFlight-CE, CrossRace) cannot be recovered over STM32 DFU.',
    };
  }
  if (backup.length !== target.flashBytes) {
    return {
      state: 'unknown-content',
      canRecover: false,
      summary: 'Backup size does not match CrossRace Pro 2 MiB internal flash.',
      detail: `Read ${backup.length / 1024} KiB, expected ${target.flashBytes / 1024} KiB.`,
    };
  }
  if (backup.every((b) => b === 0xff)) {
    return {
      state: 'missing',
      canRecover: true,
      summary: 'Missing bootloader (blank STM32H743 internal flash).',
      detail:
        'All internal flash bytes are erased (0xFF). STM32 DFU does not identify the PCB model — confirm the physical CrossRace Pro silkscreen before flashing.',
      hasAppContent: false,
    };
  }

  const blRegion = backup.subarray(0, target.bootloaderBytes);
  const appRegion = backup.subarray(target.appOffset);
  const blAllBlank = blRegion.every((b) => b === 0xff);
  const appHasData = appRegion.some((b) => b !== 0xff);
  const firstBlockBlank = blRegion.subarray(0, Math.min(1024, blRegion.length)).every((b) => b === 0xff);

  const blText = decodeLatin1(blRegion);
  const appText = decodeLatin1(appRegion);
  const fullText = decodeLatin1(backup);

  const hasForeignStack =
    fullText.includes('Betaflight\0') ||
    fullText.includes('INAV\0') ||
    /PX4BLv|PX4 BL|PX4_FMU|NuttX/i.test(fullText) ||
    /HC32F4/i.test(blText);
  const hasWrongRlVariant =
    /Crossrace-H(?:_Test)?\0/i.test(blText) ||
    /minipix-v2|mini-pix|RadiolinkPIX6|RadiolinkF405/i.test(blText) ||
    (/\bCrossrace\0/.test(blText) && !blText.includes('Crossrace-Pro'));

  const hasProBlMarker = blText.includes('Crossrace-Pro');
  const hasProAppMarker = /Crossrace-Pro/i.test(appText);

  if ((hasForeignStack || hasWrongRlVariant) && (hasProBlMarker || hasProAppMarker)) {
    return {
      state: 'ambiguous',
      canRecover: false,
      summary: 'Conflicting firmware signatures detected.',
      detail: 'Flash contains both CrossRace Pro and unrelated firmware/bootloader signatures. Recovery is blocked.',
    };
  }
  if (hasForeignStack) {
    const label = fullText.includes('Betaflight\0')
      ? 'Betaflight'
      : fullText.includes('INAV\0')
        ? 'INAV'
        : /HC32F4/i.test(blText)
          ? 'HC32F4A0'
          : 'PX4';
    return {
      state: 'foreign-firmware',
      canRecover: false,
      summary: `${label} firmware or bootloader detected.`,
      detail: `Internal flash contains ${label} signatures, not a missing or damaged CrossRace Pro bootloader.`,
    };
  }
  if (hasWrongRlVariant) {
    return {
      state: 'foreign-firmware',
      canRecover: false,
      summary: 'Different RadioLink or ArduPilot bootloader variant detected.',
      detail: 'Flash appears to belong to a different hardware target (not CrossRace Pro). Overwriting is blocked.',
    };
  }

  const view = new DataView(backup.buffer, backup.byteOffset, backup.byteLength);
  const sp = view.getUint32(0, true);
  const reset = view.getUint32(4, true);
  const blVectorValid =
    validSp(sp, target.sramRanges) &&
    validReset(reset, STM32_FLASH_BASE, STM32_FLASH_BASE + target.bootloaderBytes, blRegion);

  if (blVectorValid && hasProBlMarker) {
    return {
      state: 'bootloader-present',
      canRecover: false,
      summary: 'Valid RadioLink CrossRace Pro bootloader already present.',
      detail:
        `A valid vector table (SP 0x${sp.toString(16)}, Entry 0x${reset.toString(16)}) and Crossrace-Pro marker were found at 0x08000000. ` +
        'Exit DFU mode, reconnect normally, and use the guided RadioLink serial firmware update instead.',
      detectedMarker: 'Crossrace-Pro',
      hasAppContent: appHasData,
    };
  }

  if (blAllBlank) {
    return {
      state: 'damaged',
      canRecover: true,
      summary: hasProAppMarker
        ? 'Missing CrossRace Pro bootloader (application data present at 0x08060000).'
        : 'Missing bootloader sector 0 (higher flash non-empty).',
      detail:
        'Sector 0 (0x08000000–0x0801FFFF) is erased (0xFF). Recovery rewrites only sector 0 and preserves sectors 1–2 (256 KiB storage) and higher flash.',
      hasAppContent: appHasData,
    };
  }

  if (firstBlockBlank || (!blVectorValid && (hasProBlMarker || hasProAppMarker))) {
    return {
      state: 'damaged',
      canRecover: true,
      summary: firstBlockBlank
        ? 'Incomplete or interrupted CrossRace Pro bootloader write detected.'
        : 'Damaged CrossRace Pro bootloader vector table detected.',
      detail: firstBlockBlank
        ? 'The first 1 KiB startup vector block at 0x08000000 is erased (0xFF) while later bootloader bytes remain.'
        : `Vector table at 0x08000000 is invalid (SP 0x${sp.toString(16)}, Entry 0x${reset.toString(16)}) with CrossRace Pro markers present.`,
      detectedMarker: hasProBlMarker ? 'Crossrace-Pro' : undefined,
      hasAppContent: appHasData,
    };
  }

  if (blVectorValid) {
    return {
      state: 'unknown-content',
      canRecover: false,
      summary: 'Unrecognized valid bootloader already present.',
      detail: `Flash at 0x08000000 has a valid vector table (SP 0x${sp.toString(16)}, Entry 0x${reset.toString(16)}) without a Crossrace-Pro marker. Overwriting is blocked.`,
    };
  }

  return {
    state: 'unknown-content',
    canRecover: false,
    summary: 'Unrecognized corrupt flash contents.',
    detail: 'No valid vector table or CrossRace Pro marker found. Keep the saved backup and use SWD recovery or contact after_service@radiolink.com.cn.',
  };
}

function normalizeVidPid(d: Pick<Device, 'vendorId' | 'productId'>): string {
  const vid = (d.vendorId ?? '').toLowerCase().replace(/^0x/, '');
  const pid = (d.productId ?? '').toLowerCase().replace(/^0x/, '');
  return vid && pid ? `${vid}:${pid}` : '';
}

/**
 * Matches a restored RadioLink serial bootloader after DFU exit (1209:5741 or 8836:1717),
 * rejecting conflicting board labels (CrossFlight, CrossRace, minipix-v2, mini-pix) and
 * multi-device ambiguity.
 */
export function matchRestoredRadioLinkBootloader(
  devices: Device[],
  expectedUsbIds: string[],
  dfuSerial: string,
  baselinePaths: string[] = [],
  expectedTarget = 'CrossRace-Pro',
): RestoredBootloaderResult {
  const expected = new Set(expectedUsbIds.map((id) => id.toLowerCase()));
  const baseline = new Set(baselinePaths);
  const eligible = devices.filter((d) => !!d.serialNumber && !!d.vendorId);
  const byExpectedUsb = eligible.filter((d) => expected.has(normalizeVidPid(d)));

  const hasConflict = (d: Device) => {
    const label = [d.friendlyName, d.manufacturer].filter(Boolean).join(' ');
    if (d.firmwareModel === 'conflict' || d.firmwareModel === 'mini-pix') return true;
    if (expectedTarget === 'CrossRace-Pro') {
      return (
        d.firmwareModel === 'CrossFlight-CE' ||
        d.firmwareModel === 'CrossRace' ||
        /cross[ _-]*flight|mini[ _-]*pix/i.test(label) ||
        (/cross[ _-]*race/i.test(label) && !/cross[ _-]*race[ _-]*pro/i.test(label))
      );
    }
    // HC32F4A0 targets (CrossFlight / CrossFlight-CE / CrossRace): cross-model labels
    // conflict, except the generic CrossFlight identity which both CrossFlight variants
    // legitimately report (8836:1717 / minipix-v2-BL). CrossRace identifies as 8836:1718.
    const model = d.firmwareModel;
    if (expectedTarget === 'CrossRace') {
      return model === 'CrossFlight' || model === 'CrossFlight-CE' || model === 'CrossRace-Pro' ||
        /cross[ _-]*flight/i.test(label);
    }
    if (expectedTarget === 'CrossFlight') {
      return model === 'CrossFlight-CE' || model === 'CrossRace' || model === 'CrossRace-Pro' ||
        /cross[ _-]*race/i.test(label) || /cross[ _-]*flight[ _-]*ce/i.test(label);
    }
    if (expectedTarget === 'CrossFlight-CE') {
      return model === 'CrossRace' || model === 'CrossRace-Pro' || /cross[ _-]*race/i.test(label);
    }
    return false;
  };

  const sameSerialUsb = byExpectedUsb.filter(
    (d) => d.serialNumber.toLowerCase() === dfuSerial.toLowerCase(),
  );
  if (sameSerialUsb.length > 1) {
    return {
      status: 'ambiguous',
      message: 'Multiple controllers share the expected RadioLink bootloader USB ID and serial number. Disconnect extras and rescan.',
      devices: sameSerialUsb,
    };
  }
  if (sameSerialUsb.length === 1) {
    const device = sameSerialUsb[0]!;
    if (hasConflict(device)) {
      return {
        status: 'mismatch',
        message: `Connected device label conflicts with ${expectedTarget}. Verify the physical PCB before continuing.`,
        device,
        vidPid: normalizeVidPid(device),
      };
    }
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
      message: 'Multiple new serial bootloader devices appeared. Disconnect other boards and rescan.',
      devices: newlyAppeared,
    };
  }
  if (newlyAppeared.length === 1) {
    const device = newlyAppeared[0]!;
    if (hasConflict(device)) {
      return {
        status: 'mismatch',
        message: `Newly enumerated bootloader label conflicts with ${expectedTarget}. Verify the physical PCB before continuing.`,
        device,
        vidPid: normalizeVidPid(device),
      };
    }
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
    message: `Waiting for restored RadioLink ${expectedTarget} serial bootloader (${expectedUsbIds.join(', ').toUpperCase()})…`,
  };
}
