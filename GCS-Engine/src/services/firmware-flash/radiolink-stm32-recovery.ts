import { createHash } from 'node:crypto';
import { GcsError } from '../../models/index.js';
import { download } from '../../api/downloads.js';
import manifest from './radiolink-bootloaders.json' with { type: 'json' };
import type { BootloaderRecoveryTarget, SramRange } from './bootloader-recovery.js';

export const RADIOLINK_STM32_FLASH_BASE = 0x08000000;
const MAX_RADIOLINK_STM32_BL_BYTES = 131072; // 128 KiB sector 0 on STM32H743

export const SRAM_RADIOLINK_H743: SramRange[] = [
  { start: 0x20000000, end: 0x20020000, label: 'DTCM (128 KiB)' },
  { start: 0x24000000, end: 0x24080000, label: 'AXI SRAM (512 KiB)' },
  { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3 (288 KiB)' },
  { start: 0x38000000, end: 0x38010000, label: 'SRAM4 (64 KiB)' },
];

const pro = manifest.assets['CrossRace-Pro'];
const proRawUrl = `https://raw.githubusercontent.com/radiolinkW/ArduPilot-RL/${pro.commitSha}/${pro.assetPath}`;
const proBlobUrl = `${manifest.sourceRepo}/blob/${pro.commitSha}/${pro.assetPath}`;

export const radioLinkStm32Targets: BootloaderRecoveryTarget[] = [
  {
    id: 'radiolink:crossrace-pro',
    stack: 'radiolink',
    model: pro.model,
    target: pro.target,
    boardId: pro.boardId,
    hardwareRevision: pro.hardwareRevision,
    requiresRevisionConfirm: true,
    ambiguityGroup: 'radiolink-board-id-3',
    mcu: 'STM32H743',
    mcuFamily: 'STM32H7',
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'reviewed',
    flashBytes: pro.flashBytes,
    firstSector: pro.firstSector,
    sectorCount: pro.sectorCount,
    bankModes: ['single', 'dual'],
    bootloaderBytes: pro.bootloaderMaxBytes,
    bootloaderAddress: RADIOLINK_STM32_FLASH_BASE,
    appOffset: pro.appOffset,
    appMaxBytes: pro.appMaxBytes,
    sramRanges: SRAM_RADIOLINK_H743,
    dfuUsbId: pro.dfuUsbId,
    bootloaderUsbIds: [...pro.bootloaderUsbIds],
    massEraseNote:
      'STM32H743 uses 128 KiB sectors. Bootloader-only recovery writes only sector 0 (0x08000000–0x0801FFFF) and preserves sectors 1–2 (256 KiB reserved storage) and the application starting at 0x08060000 (384 KiB offset, 1,703,936-byte slot).',
    officialDocsUrl: pro.docsUrl,
    officialDownloadUrl: proBlobUrl,
    officialSource: {
      type: 'manufacturer',
      repoUrl: manifest.sourceRepo,
      docsUrl: pro.docsUrl,
      releaseTag: `${pro.branch}@${pro.commitSha.slice(0, 8)}`,
      assetName: pro.assetName,
      assetSize: pro.size,
      sha256: pro.sha256,
      embeddedMarker: pro.embeddedMarker,
      mcuSignature: pro.mcuSignature,
      verifiedAt: manifest.reviewedAt,
      downloadAvailable: true,
    },
    recoveryInterfaces: [
      {
        method: 'stm32-dfu',
        supportedInApp: true,
        label: 'STM32 USB DFU (0483:DF11)',
        entryProcedure:
          'Hold the CrossRace Pro BOOT button while plugging a USB-C data cable, then release after 2–3 seconds.',
        tools: 'Built-in Aerovhyn WebUSB DFU (WinUSB on Windows, udev/ACL on Linux)',
      },
      {
        method: 'swd',
        supportedInApp: false,
        label: 'SWD Hardware Debugger (external fallback)',
        entryProcedure:
          'Connect SWCLK, SWDIO, GND, and 3.3V to the CrossRace Pro debug pads and flash Crossrace-Pro_bl.bin at 0x08000000.',
        tools: 'ST-Link / J-Link with STM32CubeProgrammer or OpenOCD',
      },
      {
        method: 'serial-mavlink',
        supportedInApp: true,
        label: 'MAVLink Reboot-to-Bootloader (only if firmware still boots)',
        entryProcedure: 'Use the normal Firmware page when CrossRace Pro enumerates and responds over MAVLink.',
      },
    ],
    steps: [
      'Disconnect battery and propellers. Hold the CrossRace Pro BOOT button while plugging a direct USB-C data cable, then release after 2–3 seconds.',
      'Verify Windows WinUSB driver or Linux udev/ACL access for STM32 DFU (0483:DF11).',
      'Identify the controller in DFU mode and save the complete 2 MiB internal flash backup.',
      `Download the official RadioLink ${pro.assetName} (pinned SHA-256 from radiolinkW/ArduPilot-RL commit ${pro.commitSha.slice(0, 8)}) or import a verified local copy.`,
      'Confirm the CrossRace Pro PCB label (STM32H743 — NOT CrossRace HC32F4A0, CrossFlight, or Mini Pix), USB serial, and backup before erasing sector 0 (0x08000000–0x0801FFFF).',
      'After full 2 MiB readback verification and automatic restart, confirm the restored serial bootloader (1209:5741 / Crossrace-Pro-BL or 8836:1717), then continue to guided RadioLink APJ installation.',
    ],
    warnings: [
      'CrossRace Pro uses STM32H743 (1,703,936-byte app slot at 0x08060000). Never flash HC32F4A0 binaries (CrossFlight/CrossRace) or generic ArduPilot/Mini Pix firmware.',
      'Board ID 3 is shared with CrossFlight, CrossFlight-CE, CrossRace, and Mini Pix. Bootloader USB ID 1209:5741 and app USB ID 8836:1717 are also shared — always verify the physical PCB label.',
      'Do not use Crossrace_bl.bin or Crossrace-H_bl.bin from radiolinkW/ArduPilot-RL; those are distinct hardware variants.',
    ],
  },
];

/**
 * Verifies metadata and blocks HC32, foreign firmware, generic ArduPilot,
 * and wrong RadioLink hardware revisions from being flashed to CrossRace Pro (STM32H743).
 */
export function verifyRadioLinkStm32Metadata(
  payload: Buffer,
  target: BootloaderRecoveryTarget,
  mode: 'bootloader' | 'combined',
) {
  if (target.mcuFamily !== 'STM32H7' || target.target !== 'CrossRace-Pro') {
    throw new GcsError('UNSUPPORTED', `${target.model} is not an STM32H7 RadioLink DFU target.`);
  }
  const actualSha = createHash('sha256').update(payload).digest('hex');
  const blocked = manifest.blockedAmbiguousArtifacts.find((a) => a.sha256 === actualSha);
  if (blocked) {
    throw new GcsError('CONFLICT', `Blocked ambiguous RadioLink artifact (${blocked.name}): ${blocked.reason}`);
  }

  const blSlice = payload.subarray(0, Math.min(payload.length, target.bootloaderBytes));
  const blText = blSlice.toString('latin1');
  const fullText = payload.toString('latin1');

  if (/HC32F4/i.test(blText)) {
    throw new GcsError('CONFLICT', 'HC32F4A0 bootloader image is incompatible with STM32H743 CrossRace Pro. Blocked.');
  }
  if (blText.includes('Betaflight\0') || blText.includes('INAV\0') || /PX4BLv|PX4 BL/.test(blText)) {
    throw new GcsError('CONFLICT', 'Image contains non-RadioLink (PX4/Betaflight/INAV) firmware or bootloader signatures. Blocked.');
  }
  if (/Crossrace-H(?:_Test)?\0/i.test(blText)) {
    throw new GcsError('CONFLICT', 'Image is for Crossrace-H, not CrossRace Pro. Blocked.');
  }
  if (/minipix-v2|mini-pix|RadiolinkPIX6|RadiolinkF405/i.test(blText)) {
    throw new GcsError('CONFLICT', 'Image is for a different RadioLink/ArduPilot board, not CrossRace Pro. Blocked.');
  }
  if (target.officialSource.embeddedMarker && !blText.includes(target.officialSource.embeddedMarker)) {
    // Explicitly call out plain Crossrace STM32H7 marker mismatch
    if (/\bCrossrace\0/.test(blText)) {
      throw new GcsError('CONFLICT', 'Image matches Crossrace (non-Pro), not CrossRace Pro. Blocked.');
    }
    throw new GcsError(
      'CONFLICT',
      `RadioLink bootloader marker mismatch: expected "${target.officialSource.embeddedMarker}" for ${target.target}.`,
    );
  }
  if (target.officialSource.mcuSignature && !blText.includes(target.officialSource.mcuSignature)) {
    throw new GcsError(
      'CONFLICT',
      `RadioLink bootloader MCU signature mismatch: expected "${target.officialSource.mcuSignature}" for ${target.mcu}.`,
    );
  }
  if (mode === 'bootloader' && /Betaflight\0|INAV\0|Ardu(?:Copter|Plane|Rover)/.test(fullText)) {
    throw new GcsError('CONFLICT', 'Bootloader-only image contains application firmware signatures.');
  }
  const appBaseBytes = Buffer.alloc(4);
  appBaseBytes.writeUInt32LE(RADIOLINK_STM32_FLASH_BASE + target.appOffset, 0);
  if (mode === 'bootloader' && !payload.includes(appBaseBytes)) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Bootloader image does not reference the expected CrossRace Pro application base 0x${(RADIOLINK_STM32_FLASH_BASE + target.appOffset).toString(16)}.`,
    );
  }
  const mcuSig = blText.match(/STM32H743\/753\/750|STM32H7[4|5]x/)?.[0];
  return { blVersion: undefined as string | undefined, mcuSig };
}

/**
 * Downloads the pinned official CrossRace Pro STM32H743 bootloader binary from
 * RadioLink's immutable commit on GitHub (radiolinkW/ArduPilot-RL).
 * Refuses redirects and validates exact byte count and pinned SHA-256.
 */
export async function fetchOfficialRadioLinkStm32BootloaderBytes(): Promise<{
  bytes: Buffer;
  sourceUrl: string;
  sha256: string;
  size: number;
}> {
  if (
    !/^[0-9a-f]{40}$/.test(pro.commitSha) ||
    pro.size <= 0 ||
    pro.size > MAX_RADIOLINK_STM32_BL_BYTES
  ) {
    throw new GcsError('VALIDATION_ERROR', 'Invalid pinned RadioLink STM32 bootloader metadata.');
  }
  const bytes = await download(proRawUrl, pro.size);
  if (bytes.length !== pro.size) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Official RadioLink CrossRace Pro bootloader size mismatch (got ${bytes.length}, expected ${pro.size}).`,
    );
  }
  const actualSha = createHash('sha256').update(bytes).digest('hex');
  if (actualSha !== pro.sha256) {
    throw new GcsError('VALIDATION_ERROR', 'Official RadioLink CrossRace Pro bootloader SHA-256 mismatch.');
  }
  return {
    bytes,
    sourceUrl: proRawUrl,
    sha256: actualSha,
    size: bytes.length,
  };
}
