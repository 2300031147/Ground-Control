import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import manifest from './radiolink-bootloaders.json' with { type: 'json' };
import type { BootloaderRecoveryTarget, SramRange } from './bootloader-recovery.js';

export const RADIOLINK_HC32_FLASH_BASE = 0x00000000;
export const SRAM_HC32F4A0: SramRange[] = [
  { start: 0x1ffe0000, end: 0x20060000, label: 'HC32F4A0 SRAM (512 KiB, 0x1FFE0000–0x2005FFFF)' },
];

type Hc32Key = 'CrossFlight' | 'CrossFlight-CE' | 'CrossRace';

function makeHc32Target(
  id: string,
  key: Hc32Key,
  steps: string[],
  warnings: string[],
): BootloaderRecoveryTarget {
  const asset = manifest.assets[key];
  const blobUrl = `${manifest.sourceRepo}/blob/${asset.commitSha}/${asset.assetPath}`;
  return {
    id,
    stack: 'radiolink',
    model: asset.model,
    target: asset.target,
    boardId: asset.boardId,
    hardwareRevision: asset.hardwareRevision,
    requiresRevisionConfirm: true,
    ambiguityGroup: 'radiolink-board-id-3',
    mcu: 'HC32F4A0',
    mcuFamily: 'HC32F4A0',
    recoveryMethod: 'vendor-utility',
    reviewStatus: 'manual-only',
    flashBytes: asset.flashBytes,
    firstSector: asset.firstSector,
    sectorCount: asset.sectorCount,
    bankModes: ['single'],
    bootloaderBytes: asset.bootloaderMaxBytes,
    bootloaderAddress: RADIOLINK_HC32_FLASH_BASE,
    appOffset: asset.appOffset,
    appMaxBytes: asset.appMaxBytes,
    sramRanges: SRAM_HC32F4A0,
    bootloaderUsbIds: [...asset.bootloaderUsbIds],
    massEraseNote:
      'HC32F4A0 internal flash is 2 MiB starting at 0x00000000 with 8 KiB sectors (256 sectors). Bootloader occupies up to 40 KiB (0x00000000–0x00009FFF), parameter storage sits in reserved flash, and the application starts at 0x0002E000 (184 KiB offset, 1,908,736-byte slot). STM32 USB DFU (0483:DF11) is NOT present on HC32 silicon.',
    officialDocsUrl: asset.docsUrl,
    officialDownloadUrl: blobUrl,
    officialSource: {
      type: 'manufacturer',
      repoUrl: manifest.sourceRepo,
      docsUrl: asset.docsUrl,
      releaseTag: `${asset.branch}@${asset.commitSha.slice(0, 8)}`,
      assetName: asset.assetName,
      assetSize: asset.size,
      sha256: asset.sha256,
      embeddedMarker: asset.embeddedMarker,
      mcuSignature: asset.mcuSignature,
      verifiedAt: manifest.reviewedAt,
      downloadAvailable: false,
    },
    recoveryInterfaces: [
      {
        method: 'vendor-utility',
        supportedInApp: false,
        label: 'QGroundControl custom APJ + RadioLink Mission Planner Bootloader Update',
        entryProcedure:
          'When serial communication still responds ("lost communication with the board"), flash the official RadioLink .apj via QGroundControl Advanced → Custom firmware file, then run Bootloader Update in RadioLink Mission Planner.',
        tools: 'RadioLink Mission Planner & QGroundControl',
      },
      {
        method: 'swd',
        supportedInApp: false,
        label: 'HC32F4A0 SWD / ISP Hardware Programmer (hard-bricked recovery)',
        entryProcedure: `Verify ${asset.assetName} SHA-256 below, then program it at 0x00000000 using an HC32F4A0-compatible SWD programmer (HC-Link / J-Link) and XHSC ISP/flash loader. Contact ${manifest.officialSupportEmail} if SWD pads are locked or undocumented.`,
        tools: 'HC-Link or J-Link with XHSC HC32F4A0 flash loader',
      },
    ],
    steps,
    warnings,
  };
}

export const radioLinkHc32Targets: BootloaderRecoveryTarget[] = [
  makeHc32Target(
    'radiolink:crossflight',
    'CrossFlight',
    [
      'CrossFlight uses an XHSC/HDSC HC32F4A0PITB MCU (NOT STM32). Standard STM32 USB DFU (0483:DF11) cannot recover this processor.',
      'Check the firmware version string in RadioLink Mission Planner: boards with marker (d5a4c778) support standard USB updates; older pre-August-2023 boards must first flash the latest official CrossFlight .apj and run Bootloader Update.',
      'If Mission Planner reports "lost communication with the board", download QGroundControl, open Vehicle Setup → Firmware, check Advanced settings → Custom firmware file, and force-flash the official CrossFlight .apj from radiolink.com/crossflight_firmware.',
      'After QGroundControl succeeds, open RadioLink Mission Planner and run Bootloader Update. Then return to Aerovhyn for guided RadioLink updates.',
      `If the USB bootloader is completely missing or unresponsive, flash the verified HC32F4A0 bootloader (${manifest.assets.CrossFlight.assetName}, 29,476 B) at 0x00000000 via SWD (HC-Link / J-Link) or contact ${manifest.officialSupportEmail}.`,
    ],
    [
      'Never attempt STM32 DFU recovery or flash STM32H743/F405 images onto HC32F4A0 CrossFlight.',
      'CrossFlight shares board ID 3 and USB ID 8836:1717 with CrossFlight-CE, CrossRace Pro, and Mini Pix. Its official HC32 bootloader identifies over USB as 1209:5741 with string "minipix-v2-BL" — never flash generic ArduPilot Mini Pix firmware.',
    ],
  ),
  makeHc32Target(
    'radiolink:crossflight-ce',
    'CrossFlight-CE',
    [
      'CrossFlight-CE uses an XHSC/HDSC HC32F4A0PITB MCU (CE hardware revision with QMI8658/SPL06 sensors). Standard STM32 USB DFU (0483:DF11) is NOT compatible.',
      'If Mission Planner reports "lost communication with the board", force-flash the official CrossFlight-CE .apj from radiolink.com/crossflightce_firmware via QGroundControl (Advanced → Custom firmware file), then run Bootloader Update in RadioLink Mission Planner.',
      `If the USB bootloader is completely missing, verify ${manifest.assets['CrossFlight-CE'].assetName} (29,476 B, SHA-256 pinned below) and program at 0x00000000 via HC32F4A0 SWD (HC-Link / J-Link), or contact ${manifest.officialSupportEmail}.`,
      'Once the serial bootloader enumerates, return to Aerovhyn guided RadioLink updates and select CrossFlight-CE explicitly.',
    ],
    [
      'Never flash standard CrossFlight (non-CE), CrossRace, CrossRace Pro, or generic ArduPilot Mini Pix images onto CrossFlight-CE.',
      'The official CrossFlight-CE bootloader shares the exact binary with CrossFlight (USB 1209:5741, string "minipix-v2-BL"). Always verify the printed CrossFlight-CE case label.',
    ],
  ),
  makeHc32Target(
    'radiolink:crossrace',
    'CrossRace',
    [
      'Production CrossRace uses an XHSC/HDSC HC32F4A0PITB MCU (USB 8836:1718, 1,908,736-byte app slot). Standard STM32 USB DFU (0483:DF11) is NOT compatible.',
      'Connect via a direct USB-C data cable (do not click Connect in Mission Planner) and flash the official CrossRace .apj from radiolink.com/crossrace_firmware. If a board shows a solid red LED or refuses updates as "already latest", follow RadioLink FAQ guidance or contact after_service@radiolink.com.cn.',
      `If the USB bootloader is completely missing, verify the HC32F4A0 Crossrace_bl.bin from commit ${manifest.assets.CrossRace.commitSha.slice(0, 8)} (29,476 B, SHA-256 ${manifest.assets.CrossRace.sha256.slice(0, 12)}…) and program at 0x00000000 via SWD (HC-Link / J-Link).`,
      'Once the serial bootloader enumerates, return to Aerovhyn guided RadioLink updates and confirm CrossRace (8836:1718).',
    ],
    [
      'WARNING: radiolinkW/ArduPilot-RL branch Crossrace-4.6 also contains an unrelated 17,652-byte STM32H7 Crossrace_bl.bin (SHA-256 c2a41a4e…). Do NOT flash it to HC32F4A0 CrossRace hardware.',
      'CrossRace shares board ID 3 with CrossFlight, CrossFlight-CE, CrossRace Pro, and Mini Pix. Never flash generic ArduPilot firmware.',
    ],
  ),
];

export const hc32VerifySchema = z.strictObject({
  targetId: z.enum(['radiolink:crossflight', 'radiolink:crossflight-ce', 'radiolink:crossrace']),
  base64: z.base64(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
});

/**
 * Read-only verification of a locally supplied HC32F4A0 RadioLink bootloader binary
 * for operators performing external SWD/ISP recovery. NEVER enables in-app DFU writing.
 */
export function verifyRadioLinkHc32BootloaderFile(body: unknown) {
  const input = hc32VerifySchema.parse(body);
  const target = radioLinkHc32Targets.find((t) => t.id === input.targetId);
  if (!target) {
    throw new GcsError('VALIDATION_ERROR', `Unknown HC32F4A0 RadioLink target: ${input.targetId}`);
  }
  const raw = Buffer.from(input.base64, 'base64');
  if (!raw.length || raw.length > target.bootloaderBytes) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `HC32F4A0 bootloader binary length (${raw.length} bytes) exceeds allowed ${target.bootloaderBytes}-byte region.`,
    );
  }
  const actualSha = createHash('sha256').update(raw).digest('hex');
  if (input.sha256 && actualSha !== input.sha256.toLowerCase()) {
    throw new GcsError('VALIDATION_ERROR', 'Supplied SHA-256 does not match the HC32F4A0 file.');
  }
  const blocked = manifest.blockedAmbiguousArtifacts.find((a) => a.sha256 === actualSha);
  if (blocked) {
    throw new GcsError('CONFLICT', `Blocked incompatible artifact (${blocked.name}): ${blocked.reason}`);
  }
  if (raw.length < 256) {
    throw new GcsError('VALIDATION_ERROR', 'HC32F4A0 bootloader file is too small.');
  }
  const text = raw.toString('latin1');
  if (/STM32[FGH]/i.test(text)) {
    throw new GcsError('CONFLICT', 'STM32 bootloader image is incompatible with HC32F4A0 hardware. Rejected.');
  }
  const sp = raw.readUInt32LE(0);
  const reset = raw.readUInt32LE(4);
  const spOk = (sp & 1) === 0 && SRAM_HC32F4A0.some((r) => sp > r.start && sp <= r.end);
  if (!spOk) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Invalid HC32F4A0 initial stack pointer (0x${sp.toString(16)}). Expected 0x1FFE0000–0x2005FFFF.`,
    );
  }
  const resetOffset = reset - 1 - RADIOLINK_HC32_FLASH_BASE;
  if (
    (reset & 1) !== 1 ||
    resetOffset < 0x100 ||
    resetOffset + 4 > raw.length ||
    raw.readUInt32LE(resetOffset) === 0xffffffff
  ) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Invalid HC32F4A0 Thumb reset vector (0x${reset.toString(16)}).`,
    );
  }
  const assetKey = target.target as Hc32Key;
  const pinned = manifest.assets[assetKey];
  if (!text.includes('HC32F4A0')) {
    throw new GcsError('CONFLICT', 'Binary does not contain the expected HC32F4A0 processor marker.');
  }
  if (target.target === 'CrossRace' && !text.includes('Crossrace')) {
    throw new GcsError('CONFLICT', 'Binary does not contain the Crossrace board marker (CrossFlight binary is not interchangeable).');
  }
  if ((target.target === 'CrossFlight' || target.target === 'CrossFlight-CE') && /\bCrossrace\0/.test(text)) {
    throw new GcsError('CONFLICT', 'Binary is for CrossRace, not CrossFlight/CrossFlight-CE.');
  }
  const officialPinned = actualSha === pinned.sha256 && raw.length === pinned.size;
  if (!officialPinned) {
    throw new GcsError(
      'CONFLICT',
      `File SHA-256 (${actualSha.slice(0, 12)}…) does not match the pinned official ${pinned.assetName} (${pinned.sha256.slice(0, 12)}…).`,
    );
  }
  return {
    verified: true,
    officialPinned: true,
    canFlashInApp: false,
    targetId: target.id,
    model: target.model,
    target: target.target,
    mcu: 'HC32F4A0',
    flashBase: '0x00000000',
    appOffset: '0x' + target.appOffset.toString(16).padStart(8, '0'),
    appMaxBytes: target.appMaxBytes,
    imageBytes: raw.length,
    sha256: actualSha,
    stackPointer: '0x' + sp.toString(16).padStart(8, '0'),
    entryPoint: '0x' + reset.toString(16).padStart(8, '0'),
    usbBoardString: pinned.usbBoardString,
    sourceUrl: target.officialDownloadUrl,
    note: `Verified official ${pinned.assetName} from radiolinkW/ArduPilot-RL. Aerovhyn cannot flash HC32F4A0 over STM32 DFU — use an HC32F4A0 SWD/ISP programmer at 0x00000000 or follow the RadioLink Mission Planner / QGroundControl recovery steps.`,
  };
}
