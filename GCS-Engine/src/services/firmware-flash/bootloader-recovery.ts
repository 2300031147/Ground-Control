import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GcsError, type AuthorizationContext, type VehicleKey } from '../../models/index.js';
import type { GcsBackendApi } from '../../api/index.js';
import { selectFirmwareAdapter } from '../../firmware/index.js';

export const STM32_FLASH_BASE = 0x08000000;
const MAX_BOOTLOADER_BYTES = 131072; // 128 KiB (covers F4/F7 16-64 KiB & H7 128 KiB sector bootloaders)
const MAX_COMBINED_BYTES = 2 * 1024 * 1024;
const MAX_HEX_BYTES = 6 * 1024 * 1024;

export type BootloaderStack = 'px4' | 'radiolink';
export type BootloaderRecoveryMethod = 'stm32-dfu' | 'vendor-utility';
export type Stm32Family = 'STM32F405' | 'STM32F427' | 'STM32F745' | 'STM32F765' | 'STM32F767' | 'STM32H743' | 'STM32H753' | 'HC32F4A0';

export interface BootloaderRecoveryTarget {
  id: string;
  stack: BootloaderStack;
  model: string;
  target: string;
  boardId: number;
  mcu: Stm32Family;
  recoveryMethod: BootloaderRecoveryMethod;
  flashBytes: number;
  firstSector: number;
  bootloaderBytes: number;
  bootloaderAddress: number;
  dfuUsbId?: string;
  bootloaderUsbIds: string[];
  massEraseNote?: string;
  officialDocsUrl: string;
  officialDownloadUrl?: string;
  steps: string[];
  warnings: string[];
}

export const bootloaderRecoveryTargets: BootloaderRecoveryTarget[] = [
  // PX4 STM32 DFU bootloader targets (official docs: https://docs.px4.io/main/en/advanced_config/bootloader_update.html)
  {
    id: 'px4:fmu-v5',
    stack: 'px4',
    model: 'Pixhawk 4 / FMUv5',
    target: 'px4_fmu-v5_bootloader',
    boardId: 50,
    mcu: 'STM32F765',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 32768,
    bootloaderBytes: 32768,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0032'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    steps: [
      'Disconnect battery and propellers. Put the board into STM32 DFU mode (hold BOOT while plugging USB, then release).',
      'Verify Windows WinUSB driver or Linux udev/ACL access for 0483:DF11.',
      'Supply the verified PX4 bootloader binary (.bin or .hex) for px4_fmu-v5_bootloader with its trusted SHA-256.',
      'Back up internal flash, flash the bootloader at 0x08000000, verify readback, and exit DFU.',
      'Confirm the board re-enumerates as PX4 bootloader (26AC:0032), then install PX4 firmware via guided serial update.',
    ],
    warnings: ['Verify the exact hardware revision on the PCB before flashing a bootloader.'],
  },
  {
    id: 'px4:fmu-v5x',
    stack: 'px4',
    model: 'Pixhawk 5X / FMUv5X',
    target: 'px4_fmu-v5x_bootloader',
    boardId: 51,
    mcu: 'STM32F765',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 32768,
    bootloaderBytes: 32768,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0033'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    steps: [
      'Disconnect battery and propellers. Enter STM32 DFU mode (hold BOOT0/FMU-BOOT while connecting USB, then release).',
      'Supply the verified px4_fmu-v5x_bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write to 0x08000000, verify readback, and exit DFU.',
      'Reinstall PX4 firmware via guided serial update once the bootloader re-enumerates.',
    ],
    warnings: ['Ensure the device is FMUv5X (not FMUv5 or FMUv6X).'],
  },
  {
    id: 'px4:fmu-v6c',
    stack: 'px4',
    model: 'Pixhawk 6C / FMUv6C',
    target: 'px4_fmu-v6c_bootloader',
    boardId: 56,
    mcu: 'STM32H743',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['3185:0038'],
    massEraseNote: 'STM32H7 uses 128 KiB sectors. Only sector 0 (0x08000000–0x0801FFFF) is overwritten for bootloader-only recovery.',
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    steps: [
      'Disconnect battery and propellers. Hold FMU-BOOT while plugging USB-C, then release.',
      'Supply the verified px4_fmu-v6c_bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write sector 0 (0x08000000, 128 KiB), verify readback, and exit DFU.',
      'Reinstall PX4 firmware via guided serial update once the board re-enumerates.',
    ],
    warnings: ['Do not interrupt USB power while erasing or writing an H7 128 KiB sector.'],
  },
  {
    id: 'px4:fmu-v6x',
    stack: 'px4',
    model: 'Pixhawk 6X / FMUv6X',
    target: 'px4_fmu-v6x_bootloader',
    boardId: 53,
    mcu: 'STM32H753',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['3185:0035'],
    massEraseNote: 'STM32H753 uses 128 KiB sectors. Only sector 0 (0x08000000–0x0801FFFF) is rewritten for bootloader-only recovery.',
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    steps: [
      'Disconnect battery and propellers. Hold FMU-BOOT while connecting USB, then release.',
      'Supply the verified px4_fmu-v6x_bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000, verify readback, and exit DFU.',
      'Reinstall PX4 firmware via guided serial update once the board re-enumerates.',
    ],
    warnings: ['Confirm PCB is FMUv6X (STM32H753) rather than FMUv6C or FMUv6X-RT.'],
  },
  {
    id: 'px4:cubeorangeplus',
    stack: 'px4',
    model: 'CubePilot CubeOrange+',
    target: 'cubepilot_cubeorangeplus_bootloader',
    boardId: 1063,
    mcu: 'STM32H753',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['2dae:1058'],
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cubepilot_cube_orangeplus.html',
    steps: [
      'Remove the CubeOrange+ from the carrier or bridge FMU_BOOT to 3.3V per CubePilot docs and plug USB.',
      'Supply the verified CubeOrange+ bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write at 0x08000000, verify readback, and exit DFU.',
      'Reconnect and install PX4 or ArduPilot firmware via guided serial update.',
    ],
    warnings: ['CubeOrange+ (1063, H753) and CubeOrange (140, H743) have different board IDs. Check the label carefully.'],
  },
  {
    id: 'px4:cubeorange',
    stack: 'px4',
    model: 'CubePilot CubeOrange',
    target: 'cubepilot_cubeorange_bootloader',
    boardId: 140,
    mcu: 'STM32H743',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['2dae:1016', '2dae:1017'],
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cubepilot_cube_orange.html',
    steps: [
      'Bridge the CubeOrange BOOT pads per CubePilot documentation and plug USB to enter DFU (0483:DF11).',
      'Supply the verified CubeOrange bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write at 0x08000000, verify readback, and exit DFU.',
      'Reconnect and install firmware via guided serial update.',
    ],
    warnings: ['Verify CubeOrange (140) vs CubeOrange+ (1063) before writing.'],
  },
  {
    id: 'px4:kakuteh7',
    stack: 'px4',
    model: 'Holybro Kakute H7 / H7 v2',
    target: 'holybro_kakuteh7_bootloader',
    boardId: 1048,
    mcu: 'STM32H743',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['1209:5740', '1209:5741'],
    massEraseNote: 'Per official PX4 docs, Kakute H7 boards moving from Betaflight may require clearing prior parameters before normal boot. Only erase sectors explicitly approved in review.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/kakuteh7.html',
    steps: [
      'Hold the BOOT button on the Kakute H7 while connecting USB, then release.',
      'Supply the verified Kakute H7 bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write at 0x08000000, verify readback, and exit DFU.',
      'If coming from Betaflight and boot loops occur, follow PX4 docs to perform a clean parameter erase and re-flash.',
    ],
    warnings: ['Kakute H7 (1048), H7 v2 (1053), H7 Mini (1058), and H7 Wing (1105) require distinct bootloader builds.'],
  },
  {
    id: 'px4:matekh743',
    stack: 'px4',
    model: 'Matek H743 (Slim / Mini / Wing)',
    target: 'matek_h743_bootloader',
    boardId: 1013,
    mcu: 'STM32H743',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['1209:5740', '1209:5741'],
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/matek_h743.html',
    steps: [
      'Hold the DFU button on the Matek H743 while plugging USB, then release.',
      'Supply the verified matek_h743 bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000, verify readback, and exit DFU.',
      'Install PX4 firmware via guided serial update after re-enumeration.',
    ],
    warnings: ['Confirm exact board variant (Slim, Mini, or Wing) before flashing.'],
  },
  {
    id: 'px4:fmu-v2',
    stack: 'px4',
    model: 'Pixhawk 1 / FMUv2 / FMUv3',
    target: 'px4_fmu-v2_bootloader',
    boardId: 9,
    mcu: 'STM32F427',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 16384,
    bootloaderBytes: 16384,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0011'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    steps: [
      'Bridge BOOT0 to 3.3V on the Pixhawk FMU processor per PX4 docs and connect USB.',
      'Supply the verified px4_fmu-v2 / v3 bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000 (16 KiB), verify readback, and exit DFU.',
    ],
    warnings: ['Some legacy FMUv2 silicon revisions have only 1 MiB usable flash due to errata; verify your backup size first.'],
  },
  {
    id: 'px4:durandal-v1',
    stack: 'px4',
    model: 'Holybro Durandal V1',
    target: 'holybro_durandal-v1_bootloader',
    boardId: 139,
    mcu: 'STM32H743',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['3162:004b'],
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/holybro_durandal-v1.html',
    steps: [
      'Enter STM32 DFU mode via the Durandal BOOT pins/button and connect USB.',
      'Supply the verified Durandal V1 bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000, verify readback, and exit DFU.',
    ],
    warnings: ['Confirm the board is Holybro Durandal V1 (board ID 139).'],
  },
  {
    id: 'px4:radiolink-pix6',
    stack: 'px4',
    model: 'RadioLink PIX6 (PX4)',
    target: 'radiolink_PIX6_bootloader',
    boardId: 1410,
    mcu: 'STM32H743',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0011', '1209:5740'],
    officialDocsUrl: 'https://www.radiolink.com/pix6',
    steps: [
      'Put the PIX6 into STM32 DFU mode (hold BOOT while connecting USB, then release).',
      'Supply the verified radiolink_PIX6 bootloader (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000, verify readback, and exit DFU.',
    ],
    warnings: ['PIX6 (board ID 1410) is distinct from CrossFlight/CrossRace (board ID 3).'],
  },

  // RadioLink bootloader recovery targets
  {
    id: 'radiolink:crossrace-pro',
    stack: 'radiolink',
    model: 'RadioLink CrossRace-Pro',
    target: 'CrossRace-Pro',
    boardId: 3,
    mcu: 'STM32H743',
    recoveryMethod: 'stm32-dfu',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['8836:1717'],
    officialDocsUrl: 'https://www.radiolink.com/crossracepro_firmware',
    officialDownloadUrl: 'https://www.radiolink.com/crossracepro_firmware',
    steps: [
      'Disconnect battery and propellers. Hold the CrossRace-Pro BOOT button while plugging a USB data cable, then release after 2–3 seconds.',
      'Verify Windows WinUSB driver or Linux udev/ACL access for ST DFU (0483:DF11).',
      'Supply the official RadioLink CrossRace-Pro bootloader/combined image (.bin or .hex) with its trusted SHA-256.',
      'Back up internal flash, write starting at 0x08000000, verify full readback, and exit DFU.',
      'Reconnect and finish with the guided RadioLink APJ update.',
    ],
    warnings: [
      'Only install official RadioLink-supplied firmware/bootloaders for CrossRace-Pro (STM32H743, 1,703,936-byte app slot).',
      'USB ID 8836:1717 is shared with CrossFlight, CrossFlight-CE, and Mini Pix — verify the PCB silkscreen.',
    ],
  },
  {
    id: 'radiolink:crossflight',
    stack: 'radiolink',
    model: 'RadioLink CrossFlight',
    target: 'CrossFlight',
    boardId: 3,
    mcu: 'HC32F4A0',
    recoveryMethod: 'vendor-utility',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 8192,
    bootloaderBytes: 65536,
    bootloaderAddress: 0x00000000,
    bootloaderUsbIds: ['8836:1717'],
    officialDocsUrl: 'https://www.radiolink.com/crossflight_firmware',
    officialDownloadUrl: 'https://www.radiolink.com/crossflight_firmware',
    steps: [
      'CrossFlight uses an HC32F4A0 MCU, NOT an STM32 MCU. Standard STM32 DFU (0483:DF11) is not compatible.',
      'For older bootloaders missing the d5a4c778 marker, download RadioLink Mission Planner and the official CrossFlight bootloader/firmware package from radiolink.com/crossflight_firmware.',
      'Disconnect telemetry/USB links, hold or bridge the BOOT pads if the board does not enumerate, and connect via a direct USB 2.0 data cable.',
      'Use RadioLink’s official updater ("Initial Setup -> Install Firmware -> Load Custom Firmware") to restore the bootloader and APJ.',
      'Once standard USB bootloader updates work (marker d5a4c778 present), return to Aerovhyn guided RadioLink updates.',
    ],
    warnings: [
      'Never attempt to flash an STM32 DFU image or upstream ArduPilot Mini Pix image to CrossFlight.',
      'Verify printed case label (CrossFlight vs CrossFlight-CE) — both share USB ID 8836:1717.',
    ],
  },
  {
    id: 'radiolink:crossflight-ce',
    stack: 'radiolink',
    model: 'RadioLink CrossFlight-CE',
    target: 'CrossFlight-CE',
    boardId: 3,
    mcu: 'HC32F4A0',
    recoveryMethod: 'vendor-utility',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 8192,
    bootloaderBytes: 65536,
    bootloaderAddress: 0x00000000,
    bootloaderUsbIds: ['8836:1717'],
    officialDocsUrl: 'https://www.radiolink.com/crossflightce_firmware',
    officialDownloadUrl: 'https://www.radiolink.com/crossflightce_firmware',
    steps: [
      'CrossFlight-CE uses an HC32F4A0 MCU, NOT an STM32 MCU. Standard STM32 DFU (0483:DF11) is not compatible.',
      'Download RadioLink Mission Planner and the official CrossFlight-CE package from radiolink.com/crossflightce_firmware.',
      'Connect directly via a USB 2.0 data cable (do not click Connect in Mission Planner) and follow RadioLink’s bootloader recovery procedure.',
      'Once restored, return to Aerovhyn guided RadioLink updates and select CrossFlight-CE explicitly.',
    ],
    warnings: [
      'Do not flash CrossFlight (non-CE) or upstream ArduPilot Mini Pix images onto CrossFlight-CE.',
    ],
  },
  {
    id: 'radiolink:crossrace',
    stack: 'radiolink',
    model: 'RadioLink CrossRace',
    target: 'CrossRace',
    boardId: 3,
    mcu: 'HC32F4A0',
    recoveryMethod: 'vendor-utility',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 8192,
    bootloaderBytes: 65536,
    bootloaderAddress: 0x00000000,
    bootloaderUsbIds: ['8836:1718'],
    officialDocsUrl: 'https://www.radiolink.com/crossrace_firmware',
    officialDownloadUrl: 'https://www.radiolink.com/crossrace_firmware',
    steps: [
      'CrossRace uses an HC32F4A0 MCU, NOT an STM32 MCU. Standard STM32 DFU (0483:DF11) is not compatible.',
      'Download RadioLink Mission Planner and the official CrossRace package from radiolink.com/crossrace_firmware.',
      'Connect directly via a USB 2.0 data cable and restore the bootloader using RadioLink’s official utility.',
      'Once the serial bootloader enumerates as 8836:1718, return to Aerovhyn guided RadioLink updates.',
    ],
    warnings: ['Do not attempt STM32 DFU flashing on HC32F4A0 CrossRace hardware.'],
  },
];

export const bootloaderCatalogQuerySchema = z.strictObject({
  stack: z.enum(['px4', 'radiolink']).optional(),
  recoveryMethod: z.enum(['stm32-dfu', 'vendor-utility']).optional(),
  flashBytes: z.int().positive().optional(),
  model: z.string().min(1).max(64).optional(),
});

export function listBootloaderRecoveryTargets(input?: unknown) {
  const filter = input ? bootloaderCatalogQuerySchema.parse(input) : {};
  return bootloaderRecoveryTargets.filter((t) => {
    if (filter.stack && t.stack !== filter.stack) return false;
    if (filter.recoveryMethod && t.recoveryMethod !== filter.recoveryMethod) return false;
    if (filter.flashBytes && t.flashBytes !== filter.flashBytes) return false;
    if (filter.model && !t.model.toLowerCase().includes(filter.model.toLowerCase()) &&
        t.target.toLowerCase() !== filter.model.toLowerCase()) return false;
    return true;
  });
}

export function getBootloaderRecoveryTarget(targetIdOrName: string): BootloaderRecoveryTarget {
  const found = bootloaderRecoveryTargets.find(
    (t) => t.id === targetIdOrName || t.target.toLowerCase() === targetIdOrName.toLowerCase(),
  );
  if (!found) {
    throw new GcsError('VALIDATION_ERROR', `Unknown bootloader recovery target: ${targetIdOrName}`);
  }
  return found;
}

function parseIntelHexRegion(file: Buffer, flashBytes: number): { bytes: Buffer; startAddress: number; endAddress: number } {
  if (!file.length || file.length > MAX_HEX_BYTES || file.some((b) => b > 127)) {
    throw new GcsError('VALIDATION_ERROR', 'Expected an ASCII Intel HEX file up to 6 MB.');
  }
  const text = file.toString('ascii').trimEnd();
  let base = 0;
  let done = false;
  let minAddr = Number.MAX_SAFE_INTEGER;
  let maxAddr = 0;
  const chunks: Array<{ addr: number; data: Buffer }> = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (done || !/^:(?:[\da-f]{2}){5,260}$/i.test(line)) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid Intel HEX record.');
    }
    const rec = Buffer.from(line.slice(1), 'hex');
    const sum = rec.reduce((acc, b) => (acc + b) & 0xff, 0);
    const len = rec[0]!;
    const addr16 = rec.readUInt16BE(1);
    const type = rec[3]!;
    if (len + 5 !== rec.length || sum !== 0) {
      throw new GcsError('VALIDATION_ERROR', 'Intel HEX checksum or length mismatch.');
    }
    if (type === 4 && len === 2) {
      base = rec.readUInt16BE(4) << 16;
    } else if (type === 1 && len === 0) {
      done = true;
    } else if (type === 0 && len > 0) {
      const abs = (base + addr16) >>> 0;
      if (abs < STM32_FLASH_BASE || abs + len > STM32_FLASH_BASE + flashBytes) {
        throw new GcsError('VALIDATION_ERROR', `HEX writes outside STM32 internal flash (0x${abs.toString(16)}).`);
      }
      chunks.push({ addr: abs, data: rec.subarray(4, 4 + len) });
      if (abs < minAddr) minAddr = abs;
      if (abs + len > maxAddr) maxAddr = abs + len;
    } else if (type !== 5) {
      throw new GcsError('VALIDATION_ERROR', `Unsupported Intel HEX record type ${type}.`);
    }
  }
  if (!done || !chunks.length) {
    throw new GcsError('VALIDATION_ERROR', 'Intel HEX is empty or missing EOF record.');
  }
  const startAddress = minAddr;
  const endAddress = maxAddr;
  const bytes = Buffer.alloc(endAddress - startAddress, 0xff);
  for (const chunk of chunks) {
    chunk.data.copy(bytes, chunk.addr - startAddress);
  }
  return { bytes, startAddress, endAddress };
}

function isValidStm32SramPointer(sp: number): boolean {
  if ((sp & 0x7) !== 0) return false;
  return (
    (sp > 0x10000000 && sp <= 0x10010000) || // CCM RAM (F4)
    (sp > 0x20000000 && sp <= 0x20100000) || // SRAM / DTCM (F4/F7/H7)
    (sp > 0x24000000 && sp <= 0x24100000) || // AXI SRAM (H7)
    (sp > 0x30000000 && sp <= 0x30048000)    // SRAM1-3 (H7)
  );
}

export const bootloaderInspectSchema = z.strictObject({
  targetId: z.string().min(1).max(96),
  format: z.enum(['bin', 'hex']),
  mode: z.enum(['bootloader', 'combined']).default('bootloader'),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  base64: z.base64(),
});

export function inspectBootloaderImage(body: unknown) {
  const input = bootloaderInspectSchema.parse(body);
  const target = getBootloaderRecoveryTarget(input.targetId);
  if (target.recoveryMethod !== 'stm32-dfu') {
    throw new GcsError(
      'UNSUPPORTED',
      `${target.model} uses ${target.mcu} and requires the manufacturer utility (${target.officialDocsUrl}).`,
    );
  }

  const raw = Buffer.from(input.base64, 'base64');
  if (!raw.length) throw new GcsError('VALIDATION_ERROR', 'Bootloader image file is empty.');
  const actualSha = createHash('sha256').update(raw).digest('hex');
  if (actualSha !== input.sha256.toLowerCase()) {
    throw new GcsError('VALIDATION_ERROR', 'Bootloader image SHA-256 mismatch.');
  }

  let payload: Buffer;
  let startAddress = STM32_FLASH_BASE;
  let endAddress: number;

  if (input.format === 'hex') {
    const parsed = parseIntelHexRegion(raw, target.flashBytes);
    if (parsed.startAddress !== STM32_FLASH_BASE) {
      throw new GcsError(
        'VALIDATION_ERROR',
        `Bootloader HEX must start at 0x08000000 (got 0x${parsed.startAddress.toString(16)}).`,
      );
    }
    payload = parsed.bytes;
    startAddress = parsed.startAddress;
    endAddress = parsed.endAddress;
  } else {
    if (raw.length > (input.mode === 'bootloader' ? MAX_BOOTLOADER_BYTES : MAX_COMBINED_BYTES)) {
      throw new GcsError('VALIDATION_ERROR', 'Binary exceeds allowed size limit for the selected mode.');
    }
    payload = raw;
    endAddress = STM32_FLASH_BASE + payload.length;
  }

  const maxAllowed = input.mode === 'bootloader' ? target.bootloaderBytes : target.flashBytes;
  if (payload.length < 256 || payload.length > maxAllowed) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Image length (${payload.length} bytes) outside allowed ${input.mode} region (max ${maxAllowed} bytes).`,
    );
  }

  const stackPointer = payload.readUInt32LE(0);
  const resetHandler = payload.readUInt32LE(4);
  if (!isValidStm32SramPointer(stackPointer)) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Invalid initial stack pointer (0x${stackPointer.toString(16)}) for ${target.mcu}.`,
    );
  }
  const resetOffset = resetHandler - 1 - STM32_FLASH_BASE;
  if (
    (resetHandler & 1) !== 1 ||
    resetOffset < 0x100 ||
    resetOffset + 4 > payload.length ||
    payload.readUInt32LE(resetOffset) === 0xffffffff
  ) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Invalid Thumb reset vector (0x${resetHandler.toString(16)}) in bootloader image.`,
    );
  }

  const sectorsCovered = Math.ceil(payload.length / target.firstSector);
  return {
    targetId: target.id,
    stack: target.stack,
    model: target.model,
    target: target.target,
    boardId: target.boardId,
    mcu: target.mcu,
    mode: input.mode,
    format: input.format,
    sha256: actualSha,
    digestVerified: true,
    startAddress,
    endAddress,
    imageBytes: payload.length,
    rawFileBytes: raw.length,
    flashBytes: target.flashBytes,
    firstSector: target.firstSector,
    bootloaderBytes: target.bootloaderBytes,
    sectorsCovered,
    stackPointer: '0x' + stackPointer.toString(16).padStart(8, '0'),
    entryPoint: '0x' + resetHandler.toString(16).padStart(8, '0'),
    bootloaderUsbIds: target.bootloaderUsbIds,
    massEraseNote: target.massEraseNote,
    base64Payload: payload.toString('base64'),
  };
}

export const rebootBootloaderSchema = z.strictObject({
  vehicleKey: z.string().min(1),
  confirmBench: z.literal(true),
  auth: z.strictObject({
    actor: z.string().trim().min(1),
    authorized: z.literal(true),
  }),
});

/**
 * Commands a connected, trusted, disarmed vehicle to reboot directly into its bootloader
 * using the firmware adapter's documented command specification
 * (MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN, command=246, param1=3 for ArduPilot/PX4/RadioLink).
 * Handles USB CDC reset-before-ACK gracefully without treating it as a hard failure.
 */
export async function rebootVehicleToBootloader(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  auth: AuthorizationContext,
) {
  const vehicle = gcs.vehicles.getVehicle(vehicleKey);
  if (vehicle.connectionStatus !== 'connected') {
    throw new GcsError('PRECONDITION_FAILED', 'Connect the controller before requesting bootloader reboot.');
  }
  if (!vehicle.identity.trusted) {
    throw new GcsError('UNAUTHORIZED', 'Trust the vehicle identity before rebooting into bootloader mode.');
  }
  if (vehicle.armed !== false) {
    throw new GcsError('PRECONDITION_FAILED', 'Vehicle must be confirmed disarmed before rebooting into bootloader mode.');
  }
  const adapter = selectFirmwareAdapter(vehicle.identity.autopilotCode);
  const spec = adapter.getBootloaderRebootSpec();
  if (!spec.supported) {
    throw new GcsError('UNSUPPORTED', spec.note);
  }
  try {
    const result = await gcs.commands.sendCommand(
      vehicleKey,
      {
        command: spec.command,
        params: spec.params,
        timeoutMs: 2500,
      },
      auth,
    );
    const rejected = !result.accepted && result.resultCode !== undefined;
    return {
      vehicleKey,
      firmwareFamily: adapter.family,
      methodLabel: spec.methodLabel,
      expectedTimeoutMs: spec.expectedTimeoutMs,
      requested: true,
      sent: true,
      acknowledged: result.accepted,
      fallbackRequired: rejected,
      ...(rejected ? { reason: `Controller declined reboot command (${result.resultName || result.resultCode}).` } : {}),
      commandResult: result,
      note: spec.note,
    };
  } catch (err) {
    // Only transport disconnects/timeouts after transmission are normal USB CDC resets.
    // Re-throw authorization/armed/precondition errors immediately.
    if (err instanceof GcsError && (err.code === 'UNAUTHORIZED' || err.code === 'PRECONDITION_FAILED' || err.code === 'VALIDATION_ERROR')) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    const likelyReset = /timeout|timed out|closed|disconnect|not open|reset|aborted/i.test(msg);
    if (!likelyReset) throw err;
    return {
      vehicleKey,
      firmwareFamily: adapter.family,
      methodLabel: spec.methodLabel,
      expectedTimeoutMs: spec.expectedTimeoutMs,
      requested: true,
      sent: true,
      acknowledged: false,
      fallbackRequired: false,
      reason: 'USB connection closed or timed out before acknowledgement (normal during bootloader reset).',
      note: spec.note,
    };
  }
}
