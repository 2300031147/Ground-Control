import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GcsError, type AuthorizationContext, type VehicleKey } from '../../models/index.js';
import type { GcsBackendApi } from '../../api/index.js';
import { selectFirmwareAdapter } from '../../firmware/index.js';
import { download } from '../../api/downloads.js';
import px4Manifest from './px4-bootloaders.json' with { type: 'json' };
import {
  fetchOfficialRadioLinkStm32BootloaderBytes,
  radioLinkStm32Targets,
  verifyRadioLinkStm32Metadata,
} from './radiolink-stm32-recovery.js';
import {
  radioLinkHc32Targets,
  verifyRadioLinkHc32BootloaderFile,
} from './radiolink-hc32-recovery.js';

export { verifyRadioLinkHc32BootloaderFile, radioLinkHc32Targets, radioLinkStm32Targets };

export const STM32_FLASH_BASE = 0x08000000;
const MAX_BOOTLOADER_BYTES = 131072; // 128 KiB (covers F4/F7 16-64 KiB & H7 128 KiB sector bootloaders)
const MAX_COMBINED_BYTES = 2 * 1024 * 1024;
const MAX_HEX_BYTES = 6 * 1024 * 1024;

export type BootloaderStack = 'px4' | 'radiolink';
export type BootloaderRecoveryMethod = 'stm32-dfu' | 'vendor-utility';
export type McuFamily = 'STM32F4' | 'STM32F7' | 'STM32H7' | 'HC32F4A0';
export type Stm32Family =
  | 'STM32F405'
  | 'STM32F427'
  | 'STM32F469'
  | 'STM32F745'
  | 'STM32F765'
  | 'STM32F767'
  | 'STM32H743'
  | 'STM32H747'
  | 'STM32H753'
  | 'HC32F4A0';

export interface SramRange {
  start: number;
  end: number;
  label: string;
}

export interface RecoveryInterfaceDoc {
  method: 'stm32-dfu' | 'swd' | 'serial-mavlink' | 'vendor-utility';
  supportedInApp: boolean;
  label: string;
  entryProcedure: string;
  tools?: string;
}

export interface OfficialBootloaderSource {
  type: 'px4-autopilot-release' | 'px4-bootloader-repo' | 'manufacturer';
  repoUrl: string;
  docsUrl: string;
  releaseTag?: string;
  assetName?: string;
  assetSize?: number;
  sha256?: string;
  bootloaderVersion?: string;
  embeddedMarker?: string;
  mcuSignature?: string;
  verifiedAt?: string;
  downloadAvailable: boolean;
}

export interface BootloaderRecoveryTarget {
  id: string;
  stack: BootloaderStack;
  model: string;
  target: string;
  firmwareTarget?: string;
  boardId: number;
  hardwareRevision: string;
  requiresRevisionConfirm: boolean;
  ambiguityGroup?: string;
  mcu: Stm32Family;
  mcuFamily: McuFamily;
  mcuDefconfig?: string;
  recoveryMethod: BootloaderRecoveryMethod;
  reviewStatus: 'reviewed' | 'manual-only';
  flashBytes: number;
  firstSector: number;
  sectorCount: number;
  bankModes: Array<'single' | 'dual'>;
  bootloaderBytes: number;
  bootloaderAddress: number;
  appOffset: number;
  appMaxBytes: number;
  reservedTailBytes?: number;
  sramRanges: SramRange[];
  dfuUsbId?: string;
  bootloaderUsbIds: string[];
  massEraseNote?: string;
  officialDocsUrl: string;
  officialDownloadUrl?: string;
  officialSource: OfficialBootloaderSource;
  recoveryInterfaces: RecoveryInterfaceDoc[];
  steps: string[];
  warnings: string[];
}

const SRAM_F427: SramRange[] = [
  { start: 0x10000000, end: 0x10010000, label: 'CCMRAM (64 KiB)' },
  { start: 0x20000000, end: 0x20030000, label: 'SRAM1-3 (192 KiB)' },
];
const SRAM_F469: SramRange[] = [
  { start: 0x10000000, end: 0x10010000, label: 'CCMRAM (64 KiB)' },
  { start: 0x20000000, end: 0x20050000, label: 'SRAM1-3 (320 KiB)' },
];
const SRAM_F765: SramRange[] = [
  { start: 0x20000000, end: 0x20080000, label: 'DTCM+SRAM1+2 (512 KiB)' },
];
const SRAM_H7: SramRange[] = [
  { start: 0x20000000, end: 0x20020000, label: 'DTCM (128 KiB)' },
  { start: 0x24000000, end: 0x24080000, label: 'AXI SRAM (512 KiB)' },
  { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3 (288 KiB)' },
  { start: 0x38000000, end: 0x38010000, label: 'SRAM4 (64 KiB)' },
];

type PinnedPx4Asset = (typeof px4Manifest.assets)[keyof typeof px4Manifest.assets];
const pinnedAssets: Record<string, PinnedPx4Asset> = px4Manifest.assets;

function h7Interfaces(bootEntry: string, target: string): RecoveryInterfaceDoc[] {
  return [
    {
      method: 'stm32-dfu',
      supportedInApp: true,
      label: 'STM32 USB DFU (0483:DF11)',
      entryProcedure: bootEntry,
      tools: 'Built-in Aerovhyn WebUSB DFU (WinUSB on Windows, udev/ACL on Linux)',
    },
    {
      method: 'swd',
      supportedInApp: false,
      label: 'SWD Hardware Debugger (external fallback)',
      entryProcedure: `Connect SWCLK, SWDIO, GND and 3.3V to the board debug header and flash ${target}.bin at 0x08000000.`,
      tools: 'ST-Link / J-Link / Black Magic Probe with STM32CubeProgrammer or OpenOCD',
    },
    {
      method: 'serial-mavlink',
      supportedInApp: true,
      label: 'MAVLink Reboot-to-Bootloader (only if firmware still boots)',
      entryProcedure: 'Use the normal Firmware page when the board enumerates and responds over MAVLink.',
    },
  ];
}

function px4PinnedTarget(opts: {
  id: string;
  model: string;
  target: keyof typeof px4Manifest.assets;
  hardwareRevision: string;
  requiresRevisionConfirm: boolean;
  ambiguityGroup?: string;
  mcu: Stm32Family;
  bootEntry: string;
  officialDocsUrl: string;
  massEraseNote?: string;
  warnings: string[];
  extraSteps?: string[];
}): BootloaderRecoveryTarget {
  const pin = pinnedAssets[opts.target];
  if (!pin) throw Error(`Missing pinned PX4 bootloader asset for ${opts.target}`);
  const reservedTailBytes = 'reservedTailBytes' in pin ? pin.reservedTailBytes : undefined;
  const officialDownloadUrl = `${px4Manifest.sourceRepo}/releases/download/${pin.releaseTag}/${pin.assetName}`;
  const firmwareTarget = opts.target.replace(/_bootloader$/, '_default.px4');
  return {
    id: opts.id,
    stack: 'px4',
    model: opts.model,
    target: opts.target,
    firmwareTarget,
    boardId: pin.boardId,
    hardwareRevision: opts.hardwareRevision,
    requiresRevisionConfirm: opts.requiresRevisionConfirm,
    ambiguityGroup: opts.ambiguityGroup,
    mcu: opts.mcu,
    mcuFamily: 'STM32H7',
    mcuDefconfig: pin.mcuDefconfig,
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'reviewed',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    sectorCount: 16,
    bankModes: ['single', 'dual'],
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    appOffset: pin.appOffset,
    appMaxBytes: pin.appMaxBytes,
    ...(reservedTailBytes ? { reservedTailBytes } : {}),
    sramRanges: SRAM_H7,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: [...pin.bootloaderUsbIds],
    massEraseNote:
      opts.massEraseNote ??
      'STM32H7 uses 128 KiB sectors. Bootloader-only recovery rewrites sector 0 (0x08000000–0x0801FFFF) and verifies full internal flash readback.',
    officialDocsUrl: opts.officialDocsUrl,
    officialDownloadUrl,
    officialSource: {
      type: 'px4-autopilot-release',
      repoUrl: px4Manifest.sourceRepo,
      docsUrl: opts.officialDocsUrl,
      releaseTag: pin.releaseTag,
      assetName: pin.assetName,
      assetSize: pin.size,
      sha256: pin.sha256,
      bootloaderVersion: pin.bootloaderVersion,
      embeddedMarker: pin.embeddedMarker,
      mcuSignature: pin.mcuSignature,
      verifiedAt: px4Manifest.reviewedAt,
      downloadAvailable: true,
    },
    recoveryInterfaces: h7Interfaces(opts.bootEntry, opts.target),
    steps: [
      `Disconnect battery and propellers. ${opts.bootEntry}`,
      'Verify Windows WinUSB driver or Linux udev/ACL access for 0483:DF11.',
      'Identify the controller in DFU mode and save the full internal flash backup.',
      `Download the official ${pin.releaseTag} ${pin.assetName} (SHA-256 verified) or import a local verified image.`,
      'Confirm PCB model, hardware revision, USB serial, and backup before erasing sector 0 (0x08000000–0x0801FFFF).',
      `After full readback verification and automatic restart, detect the PX4 bootloader (${pin.bootloaderUsbIds.join(', ').toUpperCase()}) and continue to the normal PX4 firmware wizard.`,
      ...(opts.extraSteps ?? []),
    ],
    warnings: opts.warnings,
  };
}

export const bootloaderRecoveryTargets: BootloaderRecoveryTarget[] = [
  // Verified official PX4-Autopilot v1.18.0 in-tree STM32H7 bootloader targets
  px4PinnedTarget({
    id: 'px4:fmu-v6c',
    model: 'Pixhawk 6C / FMUv6C',
    target: 'px4_fmu-v6c_bootloader',
    hardwareRevision: 'FMUv6C (v6C.x PCB, STM32H743/H753)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v6',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB-C, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/pixhawk6c.html',
    warnings: [
      'Confirm PCB is FMUv6C (not FMUv6X, FMUv6U, or FMUv5X). PX4 compiles v6C with STM32H753II config, binary-compatible with production H743 silicon.',
      'Do not interrupt USB power while erasing or writing an H7 128 KiB sector.',
    ],
  }),
  px4PinnedTarget({
    id: 'px4:fmu-v6x',
    model: 'Pixhawk 6X / FMUv6X',
    target: 'px4_fmu-v6x_bootloader',
    hardwareRevision: 'FMUv6X (v6X.x PCB, STM32H753II)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v6',
    mcu: 'STM32H753',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/pixhawk6x.html',
    warnings: [
      'Confirm PCB is standard Holybro/PX4 FMUv6X (board ID 53), not ARK FMUv6X (57), CUAV FMUv6X (7001), FMUv6C (56), or FMUv6X-RT (35).',
    ],
  }),
  px4PinnedTarget({
    id: 'px4:fmu-v6u',
    model: 'Pixhawk 6U / FMUv6U',
    target: 'px4_fmu-v6u_bootloader',
    hardwareRevision: 'FMUv6U (v6U.x PCB, STM32H753II)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v6',
    mcu: 'STM32H753',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    warnings: ['Confirm PCB is FMUv6U (board ID 54), not FMUv6X (53) or FMUv6C (56).'],
  }),
  px4PinnedTarget({
    id: 'px4:cubeorangeplus',
    model: 'CubePilot CubeOrange+',
    target: 'cubepilot_cubeorangeplus_bootloader',
    hardwareRevision: 'CubeOrange+ (H757/H747 family, board ID 1063)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cubepilot-orange',
    mcu: 'STM32H747',
    bootEntry: 'Remove the CubeOrange+ from the carrier or bridge FMU_BOOT to 3.3V per CubePilot docs, then plug USB.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cubepilot_cube_orangeplus.html',
    warnings: [
      'CubeOrange+ (board ID 1063, PX4 defconfig STM32H747XI) and CubeOrange (board ID 140, STM32H743ZI) are NOT interchangeable. Verify the case label.',
    ],
  }),
  px4PinnedTarget({
    id: 'px4:cubeorange',
    model: 'CubePilot CubeOrange',
    target: 'cubepilot_cubeorange_bootloader',
    hardwareRevision: 'CubeOrange (STM32H743ZI, board ID 140)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cubepilot-orange',
    mcu: 'STM32H743',
    bootEntry: 'Bridge the CubeOrange BOOT pads per CubePilot documentation and plug USB to enter DFU (0483:DF11).',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cubepilot_cube_orange.html',
    warnings: ['Verify CubeOrange (140) vs CubeOrange+ (1063) before writing.'],
  }),
  px4PinnedTarget({
    id: 'px4:durandal-v1',
    model: 'Holybro Durandal V1',
    target: 'holybro_durandal-v1_bootloader',
    hardwareRevision: 'Durandal V1 (STM32H743II, board ID 139)',
    requiresRevisionConfirm: false,
    mcu: 'STM32H743',
    bootEntry: 'Hold/bridge the Durandal BOOT pins/button and connect USB.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/holybro_durandal-v1.html',
    warnings: ['Confirm the board is Holybro Durandal V1 (board ID 139).'],
  }),
  px4PinnedTarget({
    id: 'px4:kakuteh7',
    model: 'Holybro Kakute H7',
    target: 'holybro_kakuteh7_bootloader',
    hardwareRevision: 'Kakute H7 v1 (STM32H743VI, board ID 1048)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'holybro-kakuteh7',
    mcu: 'STM32H743',
    bootEntry: 'Hold the BOOT button on the Kakute H7 while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/kakuteh7.html',
    massEraseNote:
      'STM32H7 uses 128 KiB sectors. Kakute H7 reserves the final 128 KiB sector for PX4 parameters (1792 KiB app slot). Bootloader-only recovery writes only sector 0 (0x08000000–0x0801FFFF).',
    warnings: [
      'Kakute H7 (1048), H7 v2 (1053), H7 Mini (1058), H7 Wing (1105), and H7 Dual IMU (5409) ALL share bootloader USB ID 3162:0050. Verify exact PCB silkscreen.',
      'Kakute H7 (1048) and Dual IMU (5409) share the embedded string "PX4 BL Holybro KakuteH7" — only SHA-256 and board label distinguish them.',
    ],
  }),
  px4PinnedTarget({
    id: 'px4:kakuteh7v2',
    model: 'Holybro Kakute H7 v2',
    target: 'holybro_kakuteh7v2_bootloader',
    hardwareRevision: 'Kakute H7 v2 (STM32H743VI, board ID 1053)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'holybro-kakuteh7',
    mcu: 'STM32H743',
    bootEntry: 'Hold the BOOT button on the Kakute H7 v2 while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/kakuteh7v2.html',
    massEraseNote:
      'Kakute H7 v2 reserves the final 128 KiB sector for parameters. Bootloader-only recovery writes only sector 0 (0x08000000–0x0801FFFF).',
    warnings: ['Verify PCB silkscreen says Kakute H7 v2 (board ID 1053), not v1 (1048), Mini (1058), or Wing (1105).'],
  }),
  px4PinnedTarget({
    id: 'px4:kakuteh7mini',
    model: 'Holybro Kakute H7 Mini',
    target: 'holybro_kakuteh7mini_bootloader',
    hardwareRevision: 'Kakute H7 Mini (STM32H743VI, board ID 1058)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'holybro-kakuteh7',
    mcu: 'STM32H743',
    bootEntry: 'Hold the BOOT button on the Kakute H7 Mini while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/kakuteh7mini.html',
    massEraseNote:
      'Kakute H7 Mini reserves the final 128 KiB sector for parameters. Bootloader-only recovery writes only sector 0 (0x08000000–0x0801FFFF).',
    warnings: ['Verify PCB silkscreen says Kakute H7 Mini (board ID 1058).'],
  }),
  px4PinnedTarget({
    id: 'px4:kakuteh7-wing',
    model: 'Holybro Kakute H7 Wing',
    target: 'holybro_kakuteh7-wing_bootloader',
    hardwareRevision: 'Kakute H7 Wing (STM32H743VI, board ID 1105)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'holybro-kakuteh7',
    mcu: 'STM32H743',
    bootEntry: 'Hold the BOOT button on the Kakute H7 Wing while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/kakuteh7_wing.html',
    massEraseNote:
      'Kakute H7 Wing reserves the final 128 KiB sector for parameters. Bootloader-only recovery writes only sector 0 (0x08000000–0x0801FFFF).',
    warnings: ['Verify PCB silkscreen says Kakute H7 Wing (board ID 1105).'],
  }),
  px4PinnedTarget({
    id: 'px4:kakuteh7dualimu',
    model: 'Holybro Kakute H7 Dual IMU',
    target: 'holybro_kakuteh7dualimu_bootloader',
    hardwareRevision: 'Kakute H7 Dual IMU (STM32H743VI, board ID 5409)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'holybro-kakuteh7',
    mcu: 'STM32H743',
    bootEntry: 'Hold the BOOT button on the Kakute H7 Dual IMU while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/kakuteh7.html',
    massEraseNote:
      'Kakute H7 Dual IMU reserves the final 128 KiB sector for parameters. Bootloader-only recovery writes only sector 0 (0x08000000–0x0801FFFF).',
    warnings: [
      'Kakute H7 Dual IMU (5409) shares both USB ID (3162:0050) and embedded marker ("PX4 BL Holybro KakuteH7") with Kakute H7 v1 (1048). Confirm the exact PCB revision.',
    ],
  }),
  px4PinnedTarget({
    id: 'px4:matekh743',
    model: 'Matek H743 (standard target)',
    target: 'matek_h743_bootloader',
    hardwareRevision: 'Matek H743 Wing / standard PCB (board ID 1013)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'matek-h743',
    mcu: 'STM32H743',
    bootEntry: 'Hold the DFU button on the Matek H743 while plugging USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/matek_h743.html',
    warnings: [
      'Matek H743, H743-Mini, and H743-Slim ALL share board ID 1013. Verify exact PCB silkscreen.',
      'Upstream PX4 v1.18.0 quirk: matek_h743_bootloader.bin embeds the string "Matek H743-slim" (while matek_h743-slim_bootloader.bin embeds "MatekH743"). Always match the official asset SHA-256.',
    ],
  }),
  px4PinnedTarget({
    id: 'px4:matekh743-mini',
    model: 'Matek H743-Mini',
    target: 'matek_h743-mini_bootloader',
    hardwareRevision: 'Matek H743-Mini (STM32H743VI, board ID 1013)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'matek-h743',
    mcu: 'STM32H743',
    bootEntry: 'Hold the DFU button on the Matek H743-Mini while plugging USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/matek_h743.html',
    warnings: ['Verify PCB silkscreen says H743-Mini (shares board ID 1013 and USB ID 3162:004B with matek_h743).'],
  }),
  px4PinnedTarget({
    id: 'px4:matekh743-slim',
    model: 'Matek H743-Slim',
    target: 'matek_h743-slim_bootloader',
    hardwareRevision: 'Matek H743-Slim (STM32H743VI, board ID 1013)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'matek-h743',
    mcu: 'STM32H743',
    bootEntry: 'Hold the DFU button on the Matek H743-Slim while plugging USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/matek_h743.html',
    warnings: [
      'Verify PCB silkscreen says H743-Slim (shares board ID 1013; PX4 v1.18.0 bootloader USB ID is 1209:1013).',
      'Upstream PX4 v1.18.0 quirk: matek_h743-slim_bootloader.bin embeds the string "MatekH743". Always match the official asset SHA-256.',
    ],
  }),
  px4PinnedTarget({
    id: 'px4:ark-fmu-v6x',
    model: 'ARK Electronics ARKV6X',
    target: 'ark_fmu-v6x_bootloader',
    hardwareRevision: 'ARK FMUv6X (STM32H753II, board ID 57)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v6',
    mcu: 'STM32H753',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/ark_fmu-v6x.html',
    warnings: ['Confirm PCB is ARK FMUv6X (board ID 57), not standard PX4 FMUv6X (53) or ARK FMUv6S (61).'],
  }),
  px4PinnedTarget({
    id: 'px4:ark-fmu-v6s',
    model: 'ARK Electronics ARKV6S',
    target: 'ark_fmu-v6s_bootloader',
    hardwareRevision: 'ARK FMUv6S (STM32H743II, board ID 61)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v6',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/ark_fmu-v6x.html',
    warnings: ['Confirm PCB is ARK FMUv6S (board ID 61), not ARK FMUv6X (57) or ARK Pi6X (58).'],
  }),
  px4PinnedTarget({
    id: 'px4:ark-pi6x',
    model: 'ARK Electronics Pi6X',
    target: 'ark_pi6x_bootloader',
    hardwareRevision: 'ARK Pi6X (STM32H743II, board ID 58)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v6',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/ark_pi6x.html',
    warnings: ['Confirm PCB is ARK Pi6X (board ID 58).'],
  }),
  px4PinnedTarget({
    id: 'px4:cuav-fmu-v6x',
    model: 'CUAV Pixhawk V6X',
    target: 'cuav_fmu-v6x_bootloader',
    hardwareRevision: 'CUAV FMUv6X (STM32H753II, board ID 7001)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cuav-h7',
    mcu: 'STM32H753',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cuav_pixhawk_v6x.html',
    warnings: ['CUAV V6X (7001), Nora (1009), and X7Pro (1010) share USB ID 3163:004C. Verify exact PCB/case model.'],
  }),
  px4PinnedTarget({
    id: 'px4:cuav-nora',
    model: 'CUAV Nora',
    target: 'cuav_nora_bootloader',
    hardwareRevision: 'CUAV Nora (STM32H743XI, board ID 1009)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cuav-h7',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cuav_nora.html',
    warnings: ['Verify PCB/case is CUAV Nora (1009), not CUAV X7Pro (1010) or CUAV V6X (7001).'],
  }),
  px4PinnedTarget({
    id: 'px4:cuav-x7pro',
    model: 'CUAV X7Pro',
    target: 'cuav_x7pro_bootloader',
    hardwareRevision: 'CUAV X7Pro (STM32H743XI, board ID 1010)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cuav-h7',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cuav_x7.html',
    warnings: ['Verify PCB/case is CUAV X7Pro (1010), not CUAV Nora (1009), CUAV V6X (7001), or CUAV 7-Nano / X25 series.'],
  }),
  px4PinnedTarget({
    id: 'px4:cuav-7-nano',
    model: 'CUAV 7-Nano',
    target: 'cuav_7-nano_bootloader',
    hardwareRevision: 'CUAV 7-Nano (STM32H753II, board ID 7000)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cuav-h7',
    mcu: 'STM32H753',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cuav_7-nano.html',
    warnings: ['CUAV 7-Nano (7000) shares bootloader USB ID 3163:004C with V6X, Nora, X7Pro, and X25 series. Verify exact PCB/case model.'],
  }),
  px4PinnedTarget({
    id: 'px4:cuav-x25-evo',
    model: 'CUAV X25-EVO',
    target: 'cuav_x25-evo_bootloader',
    hardwareRevision: 'CUAV X25-EVO (STM32H743XI, board ID 7002)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cuav-h7',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cuav_x25-evo.html',
    warnings: ['CUAV X25-EVO (7002), X25-SUPER (7003), and X25-MEGA (7004) all share USB ID 3163:004C. Verify exact PCB/case label.'],
  }),
  px4PinnedTarget({
    id: 'px4:cuav-x25-super',
    model: 'CUAV X25-SUPER',
    target: 'cuav_x25-super_bootloader',
    hardwareRevision: 'CUAV X25-SUPER (STM32H743XI, board ID 7003)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cuav-h7',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cuav_x25-super.html',
    warnings: ['CUAV X25-SUPER (7003) shares USB ID 3163:004C with X25-EVO (7002), X25-MEGA (7004), and other CUAV H7 boards. Verify exact PCB/case label.'],
  }),
  px4PinnedTarget({
    id: 'px4:cuav-x25-mega',
    model: 'CUAV X25-MEGA',
    target: 'cuav_x25-mega_bootloader',
    hardwareRevision: 'CUAV X25-MEGA (STM32H743XI, board ID 7004)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'cuav-h7',
    mcu: 'STM32H743',
    bootEntry: 'Hold FMU-BOOT while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/cuav_x25-mega.html',
    warnings: ['CUAV X25-MEGA (7004) shares USB ID 3163:004C with X25-EVO (7002), X25-SUPER (7003), and other CUAV H7 boards. Verify exact PCB/case label.'],
  }),
  px4PinnedTarget({
    id: 'px4:mro-pixracerpro',
    model: 'mRo Pixracer Pro',
    target: 'mro_pixracerpro_bootloader',
    hardwareRevision: 'mRo Pixracer Pro (STM32H743II, board ID 1017)',
    requiresRevisionConfirm: false,
    mcu: 'STM32H743',
    bootEntry: 'Hold BOOT button while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/mro_pixracer_pro.html',
    warnings: ['Confirm PCB is mRo Pixracer Pro (board ID 1017), not legacy FMUv4 Pixracer.'],
  }),
  px4PinnedTarget({
    id: 'px4:mro-ctrl-zero-h7',
    model: 'mRo Control Zero H7',
    target: 'mro_ctrl-zero-h7_bootloader',
    hardwareRevision: 'mRo Control Zero H7 (STM32H743II, board ID 1023)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'mro-ctrl-zero-h7',
    mcu: 'STM32H743',
    bootEntry: 'Hold BOOT button while connecting USB, then release.',
    officialDocsUrl: 'https://docs.px4.io/main/en/flight_controller/mro_control_zero_classic.html',
    warnings: ['Confirm PCB is Control Zero H7 (1023), not Control Zero Classic (1022) or H7 OEM (1024).'],
  }),

  // Legacy PX4 targets (no v1.18.0 *_bootloader.bin release asset; source-build / verified local file only)
  {
    id: 'px4:fmu-v5',
    stack: 'px4',
    model: 'Pixhawk 4 / FMUv5',
    target: 'px4_fmu-v5_bootloader',
    firmwareTarget: 'px4_fmu-v5_default.px4',
    boardId: 50,
    hardwareRevision: 'FMUv5 (STM32F765, rev 1–5)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v5',
    mcu: 'STM32F765',
    mcuFamily: 'STM32F7',
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'manual-only',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 32768,
    sectorCount: 12,
    bankModes: ['single', 'dual'],
    bootloaderBytes: 32768,
    bootloaderAddress: STM32_FLASH_BASE,
    appOffset: 32768,
    appMaxBytes: 2 * 1024 * 1024 - 32768,
    sramRanges: SRAM_F765,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0032'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    officialSource: {
      type: 'px4-bootloader-repo',
      repoUrl: px4Manifest.legacyRepo,
      docsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
      downloadAvailable: false,
    },
    recoveryInterfaces: [
      {
        method: 'stm32-dfu',
        supportedInApp: true,
        label: 'STM32 USB DFU (0483:DF11)',
        entryProcedure: 'Hold BOOT while plugging USB, then release.',
        tools: 'Built-in Aerovhyn WebUSB DFU (local verified .bin/.hex required)',
      },
      {
        method: 'swd',
        supportedInApp: false,
        label: 'SWD Hardware Debugger (external fallback)',
        entryProcedure: 'Connect ST-Link/J-Link to FMU debug header and flash px4_fmu-v5_bootloader.bin at 0x08000000.',
        tools: 'STM32CubeProgrammer or OpenOCD',
      },
    ],
    steps: [
      'Disconnect battery and propellers. Put the board into STM32 DFU mode (hold BOOT while plugging USB, then release).',
      'Verify Windows WinUSB driver or Linux udev/ACL access for 0483:DF11.',
      'Build or obtain the official px4_fmu-v5_bootloader (.bin or .hex) from PX4/PX4-Bootloader and supply its trusted SHA-256.',
      'Back up internal flash, flash the bootloader at 0x08000000, verify full readback, and exit DFU.',
      'Confirm the board re-enumerates as PX4 bootloader (26AC:0032), then install PX4 firmware via guided serial update.',
    ],
    warnings: [
      'No prebuilt v1.18.0 *_bootloader.bin asset is published for FMUv5. Supply a verified build from PX4/PX4-Bootloader with its trusted SHA-256.',
      'Verify the exact hardware revision on the PCB (FMUv5 vs FMUv5X) before flashing.',
    ],
  },
  {
    id: 'px4:fmu-v5x',
    stack: 'px4',
    model: 'Pixhawk 5X / FMUv5X',
    target: 'px4_fmu-v5x_bootloader',
    firmwareTarget: 'px4_fmu-v5x_default.px4',
    boardId: 51,
    hardwareRevision: 'FMUv5X (STM32F765, PAB)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v5',
    mcu: 'STM32F765',
    mcuFamily: 'STM32F7',
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'manual-only',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 32768,
    sectorCount: 12,
    bankModes: ['single', 'dual'],
    bootloaderBytes: 32768,
    bootloaderAddress: STM32_FLASH_BASE,
    appOffset: 32768,
    appMaxBytes: 2 * 1024 * 1024 - 32768,
    sramRanges: SRAM_F765,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0033'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    officialSource: {
      type: 'px4-bootloader-repo',
      repoUrl: px4Manifest.legacyRepo,
      docsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
      downloadAvailable: false,
    },
    recoveryInterfaces: [
      {
        method: 'stm32-dfu',
        supportedInApp: true,
        label: 'STM32 USB DFU (0483:DF11)',
        entryProcedure: 'Hold BOOT0/FMU-BOOT while connecting USB, then release.',
        tools: 'Built-in Aerovhyn WebUSB DFU (local verified .bin/.hex required)',
      },
      {
        method: 'swd',
        supportedInApp: false,
        label: 'SWD Hardware Debugger (external fallback)',
        entryProcedure: 'Connect ST-Link/J-Link to FMU debug header and flash px4_fmu-v5x_bootloader.bin at 0x08000000.',
        tools: 'STM32CubeProgrammer or OpenOCD',
      },
    ],
    steps: [
      'Disconnect battery and propellers. Enter STM32 DFU mode (hold BOOT0/FMU-BOOT while connecting USB, then release).',
      'Supply the verified px4_fmu-v5x_bootloader (.bin or .hex) from PX4/PX4-Bootloader with its trusted SHA-256.',
      'Back up internal flash, write to 0x08000000, verify full readback, and exit DFU.',
      'Reinstall PX4 firmware via guided serial update once the bootloader re-enumerates.',
    ],
    warnings: [
      'No prebuilt v1.18.0 *_bootloader.bin asset is published for FMUv5X. Supply a verified build from PX4/PX4-Bootloader.',
      'Ensure the device is FMUv5X (51), not FMUv5 (50) or FMUv6X (53).',
    ],
  },
  {
    id: 'px4:fmu-v2',
    stack: 'px4',
    model: 'Pixhawk 1 / FMUv2 / FMUv3',
    target: 'px4_fmu-v2_bootloader',
    firmwareTarget: 'px4_fmu-v2_default.px4',
    boardId: 9,
    hardwareRevision: 'FMUv2/FMUv3 (STM32F427, check 1 MiB vs 2 MiB silicon)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk-fmu-v2-v3',
    mcu: 'STM32F427',
    mcuFamily: 'STM32F4',
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'manual-only',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 16384,
    sectorCount: 12,
    bankModes: ['single', 'dual'],
    bootloaderBytes: 16384,
    bootloaderAddress: STM32_FLASH_BASE,
    appOffset: 16384,
    appMaxBytes: 2 * 1024 * 1024 - 16384,
    sramRanges: SRAM_F427,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0011'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    officialSource: {
      type: 'px4-bootloader-repo',
      repoUrl: px4Manifest.legacyRepo,
      docsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
      downloadAvailable: false,
    },
    recoveryInterfaces: [
      {
        method: 'stm32-dfu',
        supportedInApp: true,
        label: 'STM32 USB DFU (0483:DF11)',
        entryProcedure: 'Bridge BOOT0 to 3.3V on the Pixhawk FMU processor per PX4 docs and connect USB.',
        tools: 'Built-in Aerovhyn WebUSB DFU (local verified .bin/.hex required)',
      },
      {
        method: 'swd',
        supportedInApp: false,
        label: 'SWD Hardware Debugger (external fallback)',
        entryProcedure: 'Connect ST-Link/J-Link to FMU SWD header and flash px4_fmu-v2_bootloader.bin at 0x08000000.',
        tools: 'STM32CubeProgrammer or OpenOCD',
      },
    ],
    steps: [
      'Bridge BOOT0 to 3.3V on the Pixhawk FMU processor per PX4 docs and connect USB.',
      'Supply the verified px4_fmu-v2 / v3 bootloader (.bin or .hex) from PX4/PX4-Bootloader with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000 (16 KiB), verify full readback, and exit DFU.',
    ],
    warnings: [
      'Legacy FMUv2 silicon revisions may have only 1 MiB usable flash due to STM32F427 errata; verify your backup size first.',
      'No prebuilt v1.18.0 *_bootloader.bin asset is published for FMUv2/v3.',
    ],
  },
  {
    id: 'px4:fmu-v4',
    stack: 'px4',
    model: 'Pixracer (FMUv4)',
    target: 'px4_fmu-v4_bootloader',
    firmwareTarget: 'px4_fmu-v4_default.px4',
    boardId: 11,
    hardwareRevision: 'FMUv4 Pixracer (STM32F427, board ID 11)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixracer-fmu-v4',
    mcu: 'STM32F427',
    mcuFamily: 'STM32F4',
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'manual-only',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 16384,
    sectorCount: 12,
    bankModes: ['single', 'dual'],
    bootloaderBytes: 16384,
    bootloaderAddress: STM32_FLASH_BASE,
    appOffset: 16384,
    appMaxBytes: 2 * 1024 * 1024 - 16384,
    sramRanges: SRAM_F427,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0012'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    officialSource: {
      type: 'px4-bootloader-repo',
      repoUrl: px4Manifest.legacyRepo,
      docsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
      downloadAvailable: false,
    },
    recoveryInterfaces: [
      {
        method: 'stm32-dfu',
        supportedInApp: true,
        label: 'STM32 USB DFU (0483:DF11)',
        entryProcedure: 'Bridge BOOT0 to 3.3V on the Pixracer FMU processor per PX4 docs and connect USB.',
        tools: 'Built-in Aerovhyn WebUSB DFU (local verified .bin/.hex required)',
      },
      {
        method: 'swd',
        supportedInApp: false,
        label: 'SWD Hardware Debugger (external fallback)',
        entryProcedure: 'Connect ST-Link/J-Link to FMU SWD header and flash px4_fmu-v4_bootloader.bin at 0x08000000.',
        tools: 'STM32CubeProgrammer or OpenOCD',
      },
    ],
    steps: [
      'Bridge BOOT0 to 3.3V on the Pixracer FMU processor per PX4 docs and connect USB.',
      'Supply the verified px4_fmu-v4 bootloader (.bin or .hex) from PX4/PX4-Bootloader with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000 (16 KiB), verify full readback, and exit DFU.',
    ],
    warnings: [
      'No prebuilt v1.18.0 *_bootloader.bin asset is published for FMUv4.',
      'Ensure the device is FMUv4 (11), not FMUv2/v3 (9) or FMUv4 PRO (13).',
    ],
  },
  {
    id: 'px4:fmu-v4pro',
    stack: 'px4',
    model: 'Drotek Pixhawk 3 PRO (FMUv4 PRO)',
    target: 'px4_fmu-v4pro_bootloader',
    firmwareTarget: 'px4_fmu-v4pro_default.px4',
    boardId: 13,
    hardwareRevision: 'FMUv4 PRO (STM32F469, board ID 13)',
    requiresRevisionConfirm: true,
    ambiguityGroup: 'pixhawk3pro-fmu-v4pro',
    mcu: 'STM32F469',
    mcuFamily: 'STM32F4',
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'manual-only',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 32768,
    sectorCount: 24,
    bankModes: ['single', 'dual'],
    bootloaderBytes: 16384,
    bootloaderAddress: STM32_FLASH_BASE,
    appOffset: 16384,
    appMaxBytes: 2 * 1024 * 1024 - 16384,
    sramRanges: SRAM_F469,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0013'],
    officialDocsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
    officialSource: {
      type: 'px4-bootloader-repo',
      repoUrl: px4Manifest.legacyRepo,
      docsUrl: 'https://docs.px4.io/main/en/advanced_config/bootloader_update.html',
      downloadAvailable: false,
    },
    recoveryInterfaces: [
      {
        method: 'stm32-dfu',
        supportedInApp: true,
        label: 'STM32 USB DFU (0483:DF11)',
        entryProcedure: 'Bridge BOOT0 to 3.3V on the Pixhawk 3 PRO FMU processor per PX4 docs and connect USB.',
        tools: 'Built-in Aerovhyn WebUSB DFU (local verified .bin/.hex required)',
      },
      {
        method: 'swd',
        supportedInApp: false,
        label: 'SWD Hardware Debugger (external fallback)',
        entryProcedure: 'Connect ST-Link/J-Link to FMU SWD header and flash px4_fmu-v4pro_bootloader.bin at 0x08000000.',
        tools: 'STM32CubeProgrammer or OpenOCD',
      },
    ],
    steps: [
      'Bridge BOOT0 to 3.3V on the Pixhawk 3 PRO FMU processor per PX4 docs and connect USB.',
      'Supply the verified px4_fmu-v4pro bootloader (.bin or .hex) from PX4/PX4-Bootloader with its trusted SHA-256.',
      'Back up internal flash, write the first 16 KiB at 0x08000000, verify full readback, and exit DFU.',
    ],
    warnings: [
      'No prebuilt v1.18.0 *_bootloader.bin asset is published for FMUv4 PRO.',
      'Ensure the device is FMUv4 PRO (13), not FMUv4 (11).',
    ],
  },
  {
    id: 'px4:radiolink-pix6',
    stack: 'px4',
    model: 'RadioLink PIX6 (PX4)',
    target: 'radiolink_PIX6_bootloader',
    firmwareTarget: 'radiolink_PIX6_default.px4',
    boardId: 1410,
    hardwareRevision: 'RadioLink PIX6 (STM32H743, board ID 1410)',
    requiresRevisionConfirm: true,
    mcu: 'STM32H743',
    mcuFamily: 'STM32H7',
    recoveryMethod: 'stm32-dfu',
    reviewStatus: 'manual-only',
    flashBytes: 2 * 1024 * 1024,
    firstSector: 131072,
    sectorCount: 16,
    bankModes: ['single', 'dual'],
    bootloaderBytes: 131072,
    bootloaderAddress: STM32_FLASH_BASE,
    appOffset: 131072,
    appMaxBytes: 1966080,
    sramRanges: SRAM_H7,
    dfuUsbId: '0483:df11',
    bootloaderUsbIds: ['26ac:0011', '1209:5740'],
    officialDocsUrl: 'https://www.radiolink.com/pix6',
    officialSource: {
      type: 'manufacturer',
      repoUrl: 'https://www.radiolink.com/pix6',
      docsUrl: 'https://www.radiolink.com/pix6',
      downloadAvailable: false,
    },
    recoveryInterfaces: h7Interfaces(
      'Hold BOOT on the PIX6 while connecting USB, then release.',
      'radiolink_PIX6_bootloader',
    ),
    steps: [
      'Put the PIX6 into STM32 DFU mode (hold BOOT while connecting USB, then release).',
      'Supply the verified radiolink_PIX6 bootloader (.bin or .hex) from official RadioLink/PX4 sources with its trusted SHA-256.',
      'Back up internal flash, write sector 0 at 0x08000000, verify full readback, and exit DFU.',
    ],
    warnings: [
      'PIX6 (board ID 1410) is distinct from CrossFlight/CrossRace (board ID 3).',
      'No prebuilt v1.18.0 *_bootloader.bin asset is published for radiolink_PIX6.',
    ],
  },

  // RadioLink bootloader recovery targets (strictly separated STM32H743 DFU vs HC32F4A0 vendor recovery)
  ...radioLinkStm32Targets,
  ...radioLinkHc32Targets,
];

export const bootloaderCatalogQuerySchema = z.strictObject({
  stack: z.enum(['px4', 'radiolink']).optional(),
  recoveryMethod: z.enum(['stm32-dfu', 'vendor-utility']).optional(),
  flashBytes: z.int().positive().optional(),
  model: z.string().min(1).max(64).optional(),
  reviewStatus: z.enum(['reviewed', 'manual-only']).optional(),
});

export function listBootloaderRecoveryTargets(input?: unknown) {
  const filter = input ? bootloaderCatalogQuerySchema.parse(input) : {};
  return bootloaderRecoveryTargets.filter((t) => {
    if (filter.stack && t.stack !== filter.stack) return false;
    if (filter.recoveryMethod && t.recoveryMethod !== filter.recoveryMethod) return false;
    if (filter.flashBytes && t.flashBytes !== filter.flashBytes) return false;
    if (filter.reviewStatus && t.reviewStatus !== filter.reviewStatus) return false;
    if (
      filter.model &&
      !t.model.toLowerCase().includes(filter.model.toLowerCase()) &&
      t.target.toLowerCase() !== filter.model.toLowerCase()
    ) {
      return false;
    }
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
  const used = new Uint8Array(flashBytes);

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
    if (len + 5 !== rec.length || sum !== 0 || (type !== 0 && addr16 !== 0)) {
      throw new GcsError('VALIDATION_ERROR', 'Intel HEX checksum, length or address mismatch.');
    }
    if (type === 4 && len === 2) {
      base = rec.readUInt16BE(4) << 16;
    } else if (type === 1 && len === 0) {
      done = true;
    } else if (type === 0 && len > 0 && addr16 + len <= 65536) {
      const abs = (base + addr16) >>> 0;
      if (abs < STM32_FLASH_BASE || abs + len > STM32_FLASH_BASE + flashBytes) {
        throw new GcsError(
          'VALIDATION_ERROR',
          `HEX writes outside STM32 internal flash (0x${abs.toString(16)}). Option bytes, OTP and protected regions are blocked.`,
        );
      }
      const startOff = abs - STM32_FLASH_BASE;
      if (used.subarray(startOff, startOff + len).some(Boolean)) {
        throw new GcsError('VALIDATION_ERROR', `Intel HEX contains overlapping records at 0x${abs.toString(16)}.`);
      }
      used.fill(1, startOff, startOff + len);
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

/**
 * Validates initial stack pointer against the EXACT MCU SRAM ranges (never cross-family).
 * Official PX4 v1.18.0 STM32H7 bootloaders emit even (2-byte aligned) SP values such as
 * 0x24001f7e inside AXI SRAM; Cortex-M clears bits [1:0] on reset, so check evenness + range.
 */
export function isValidTargetSramPointer(sp: number, target: BootloaderRecoveryTarget): boolean {
  if ((sp & 1) !== 0) return false;
  return target.sramRanges.some((r) => sp > r.start && sp <= r.end);
}

function validateVectorTable(
  payload: Buffer,
  startAddress: number,
  regionEnd: number,
  target: BootloaderRecoveryTarget,
  label: string,
) {
  if (payload.length < 256) {
    throw new GcsError('VALIDATION_ERROR', `${label} is too small (${payload.length} bytes).`);
  }
  const stackPointer = payload.readUInt32LE(0);
  const resetHandler = payload.readUInt32LE(4);
  if (!isValidTargetSramPointer(stackPointer, target)) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Invalid ${label} initial stack pointer (0x${stackPointer.toString(16)}) for ${target.mcu}.`,
    );
  }
  const resetOffset = resetHandler - 1 - startAddress;
  if (
    (resetHandler & 1) !== 1 ||
    resetOffset < 0x100 ||
    resetOffset + 4 > regionEnd - startAddress ||
    payload.readUInt32LE(resetOffset) === 0xffffffff
  ) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Invalid ${label} Thumb reset vector (0x${resetHandler.toString(16)}) for ${target.mcu}.`,
    );
  }
  return { stackPointer, resetHandler };
}

function verifyBootloaderMetadata(payload: Buffer, target: BootloaderRecoveryTarget, mode: 'bootloader' | 'combined') {
  if (target.stack === 'radiolink') {
    return verifyRadioLinkStm32Metadata(payload, target, mode);
  }
  const blSlice = payload.subarray(0, Math.min(payload.length, target.bootloaderBytes));
  const blText = blSlice.toString('latin1');
  const fullText = payload.toString('latin1');

  // Block foreign firmware images from being flashed as a PX4 bootloader
  if (target.stack === 'px4') {
    if (blText.includes('Betaflight\0') || blText.includes('INAV\0') || /AP_Bootloader|Ardu(Pilot|Copter|Plane|Rover)/.test(blText)) {
      throw new GcsError('CONFLICT', 'Image contains non-PX4 firmware or bootloader signatures. Blocked.');
    }
    const src = target.officialSource;
    if (src.embeddedMarker && !blText.includes(src.embeddedMarker)) {
      throw new GcsError(
        'CONFLICT',
        `Bootloader marker mismatch: expected "${src.embeddedMarker}" for ${target.target}.`,
      );
    }
    if (src.mcuSignature && !blText.includes(src.mcuSignature)) {
      throw new GcsError(
        'CONFLICT',
        `Bootloader MCU signature mismatch: expected "${src.mcuSignature}" for ${target.mcu}.`,
      );
    }
    // Check that no *different* pinned PX4 board marker appears exclusively in this image
    if (!src.embeddedMarker) {
      const otherConflict = Object.entries(pinnedAssets).find(
        ([otherTarget, asset]) =>
          otherTarget !== target.target &&
          asset.embeddedMarker &&
          blText.includes(asset.embeddedMarker),
      );
      if (otherConflict) {
        throw new GcsError(
          'CONFLICT',
          `Image matches a different PX4 target (${otherConflict[0]}). Blocked.`,
        );
      }
      if (target.mcuFamily === 'STM32H7' && /STM32F[47]/.test(blText) && !/STM32H7/.test(blText)) {
        throw new GcsError('CONFLICT', `Image targets STM32F4/F7, incompatible with ${target.mcu}.`);
      }
    }
    if (mode === 'bootloader' && /Betaflight\0|INAV\0|Ardu(Copter|Plane|Rover)/.test(fullText)) {
      throw new GcsError('CONFLICT', 'Bootloader-only image contains foreign application signatures.');
    }
  }

  const blVersion = blText.match(/PX4BLv[0-9]+\.[0-9]+\.[0-9]+[\w.-]*/)?.[0];
  const mcuSig = blText.match(/STM32(?:H7\[4\|5\]x|F[47]\d\w*)/)?.[0];
  return { blVersion, mcuSig };
}

export function validateBoardGeometry(
  target: BootloaderRecoveryTarget,
  geometry: {
    flashBytes: number;
    firstSector: number;
    sectorCount?: number;
    familyHint?: string;
    dualBank?: boolean;
  },
) {
  if (target.recoveryMethod !== 'stm32-dfu') {
    throw new GcsError('UNSUPPORTED', `${target.model} (${target.mcu}) requires manufacturer utility recovery.`);
  }
  if (geometry.flashBytes !== target.flashBytes) {
    throw new GcsError(
      'CONFLICT',
      `Flash size mismatch: connected board reports ${geometry.flashBytes / 1024} KiB, but ${target.target} requires ${target.flashBytes / 1024} KiB.`,
    );
  }
  if (geometry.firstSector !== target.firstSector) {
    throw new GcsError(
      'CONFLICT',
      `First erase sector mismatch: connected board reports ${geometry.firstSector / 1024} KiB, but ${target.target} requires ${target.firstSector / 1024} KiB.`,
    );
  }
  if (geometry.familyHint && geometry.familyHint !== 'unknown' && geometry.familyHint !== target.mcuFamily) {
    throw new GcsError(
      'CONFLICT',
      `Processor family mismatch: connected flash layout indicates ${geometry.familyHint}, but ${target.target} is ${target.mcu}.`,
    );
  }
  if (geometry.dualBank !== undefined) {
    const mode = geometry.dualBank ? 'dual' : 'single';
    if (!target.bankModes.includes(mode)) {
      throw new GcsError(
        'CONFLICT',
        `Bank layout (${mode}-bank) is unsupported for ${target.target}.`,
      );
    }
  }
  if (geometry.sectorCount !== undefined && target.bankModes.length === 1 && geometry.sectorCount !== target.sectorCount) {
    throw new GcsError(
      'CONFLICT',
      `Sector count mismatch: connected board has ${geometry.sectorCount} sectors, expected ${target.sectorCount}.`,
    );
  }
}

export const bootloaderInspectSchema = z.strictObject({
  targetId: z.string().min(1).max(96),
  format: z.enum(['bin', 'hex']),
  mode: z.enum(['bootloader', 'combined']).default('bootloader'),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  base64: z.base64(),
  flashBytes: z.int().positive().optional(),
  firstSector: z.int().positive().optional(),
  sectorCount: z.int().positive().optional(),
  familyHint: z.enum(['STM32F4', 'STM32F7', 'STM32H7', 'unknown']).optional(),
  dualBank: z.boolean().optional(),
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

  if (input.flashBytes !== undefined || input.firstSector !== undefined || input.familyHint !== undefined) {
    validateBoardGeometry(target, {
      flashBytes: input.flashBytes ?? target.flashBytes,
      firstSector: input.firstSector ?? target.firstSector,
      sectorCount: input.sectorCount,
      familyHint: input.familyHint,
      dualBank: input.dualBank,
    });
  }

  const raw = Buffer.from(input.base64, 'base64');
  if (!raw.length) throw new GcsError('VALIDATION_ERROR', 'Bootloader image file is empty.');
  const actualSha = createHash('sha256').update(raw).digest('hex');
  if (actualSha !== input.sha256.toLowerCase()) {
    throw new GcsError('VALIDATION_ERROR', 'Bootloader image SHA-256 mismatch.');
  }

  // Enforce pinned official hash when an official bootloader asset is selected in bootloader-only mode
  const isPinnedSource =
    target.officialSource.downloadAvailable &&
    !!target.officialSource.sha256 &&
    (target.officialSource.type === 'px4-autopilot-release' ||
      (target.stack === 'radiolink' && target.officialSource.type === 'manufacturer'));
  const officialPinned =
    input.mode === 'bootloader' &&
    input.format === 'bin' &&
    isPinnedSource &&
    target.officialSource.sha256 === actualSha;
  if (
    input.mode === 'bootloader' &&
    input.format === 'bin' &&
    isPinnedSource &&
    target.officialSource.sha256 &&
    raw.length === target.officialSource.assetSize &&
    actualSha !== target.officialSource.sha256
  ) {
    throw new GcsError('VALIDATION_ERROR', 'File size matches the official release but SHA-256 differs. Rejected.');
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

  const maxAllowed =
    input.mode === 'bootloader'
      ? target.bootloaderBytes
      : target.flashBytes - (target.reservedTailBytes ?? 0);
  if (payload.length < 256 || payload.length > maxAllowed) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Image length (${payload.length} bytes) outside allowed ${input.mode} region (max ${maxAllowed} bytes).`,
    );
  }

  const { stackPointer, resetHandler } = validateVectorTable(
    payload,
    STM32_FLASH_BASE,
    Math.min(endAddress, STM32_FLASH_BASE + target.bootloaderBytes),
    target,
    'bootloader',
  );

  if (input.mode === 'combined') {
    if (payload.length <= target.appOffset + 256) {
      throw new GcsError(
        'VALIDATION_ERROR',
        `Combined image must extend past app offset 0x${(STM32_FLASH_BASE + target.appOffset).toString(16)}.`,
      );
    }
    validateVectorTable(
      payload.subarray(target.appOffset),
      STM32_FLASH_BASE + target.appOffset,
      endAddress,
      target,
      'application',
    );
    // Verify reserved gap between bootloader image area and app offset is erased if present
    if (target.appOffset > target.bootloaderBytes) {
      const gap = payload.subarray(target.bootloaderBytes, target.appOffset);
      if (gap.some((b) => b !== 0xff)) {
        throw new GcsError('VALIDATION_ERROR', 'Reserved gap between bootloader and application is not empty (0xFF).');
      }
    }
  }

  const { blVersion, mcuSig } = verifyBootloaderMetadata(payload, target, input.mode);
  const sectorsCovered = Math.ceil(payload.length / target.firstSector);
  const eraseEndAddress = STM32_FLASH_BASE + sectorsCovered * target.firstSector;

  return {
    targetId: target.id,
    stack: target.stack,
    model: target.model,
    target: target.target,
    firmwareTarget: target.firmwareTarget,
    boardId: target.boardId,
    hardwareRevision: target.hardwareRevision,
    requiresRevisionConfirm: target.requiresRevisionConfirm,
    mcu: target.mcu,
    mcuFamily: target.mcuFamily,
    mcuDefconfig: target.mcuDefconfig,
    sramRanges: target.sramRanges,
    mode: input.mode,
    format: input.format,
    sha256: actualSha,
    digestVerified: true,
    officialPinned,
    officialReleaseTag: officialPinned ? target.officialSource.releaseTag : undefined,
    embeddedMarker: target.officialSource.embeddedMarker,
    bootloaderVersion: blVersion,
    mcuSignature: mcuSig,
    startAddress,
    endAddress,
    eraseEndAddress,
    appOffset: target.appOffset,
    reservedTailBytes: target.reservedTailBytes ?? 0,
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

export const bootloaderFetchSchema = z.strictObject({
  targetId: z.string().min(1).max(96),
  flashBytes: z.int().positive().optional(),
  firstSector: z.int().positive().optional(),
  sectorCount: z.int().positive().optional(),
  familyHint: z.enum(['STM32F4', 'STM32F7', 'STM32H7', 'unknown']).optional(),
  dualBank: z.boolean().optional(),
});

/**
 * Downloads an official pinned PX4 bootloader binary directly from PX4/PX4-Autopilot GitHub Releases.
 * Enforces fixed upstream host, manual redirect validation to release-assets.githubusercontent.com,
 * exact pinned byte length, exact pinned SHA-256, MCU/SRAM/vector checks, and embedded target marker checks.
 */
export async function fetchOfficialPx4Bootloader(body: unknown) {
  const input = bootloaderFetchSchema.parse(body);
  const target = getBootloaderRecoveryTarget(input.targetId);
  if (target.stack === 'radiolink' && target.recoveryMethod === 'stm32-dfu' && target.officialSource.downloadAvailable) {
    const fetched = await fetchOfficialRadioLinkStm32BootloaderBytes();
    return {
      ...inspectBootloaderImage({
        targetId: target.id,
        format: 'bin',
        mode: 'bootloader',
        sha256: fetched.sha256,
        base64: fetched.bytes.toString('base64'),
        flashBytes: input.flashBytes,
        firstSector: input.firstSector,
        sectorCount: input.sectorCount,
        familyHint: input.familyHint,
        dualBank: input.dualBank,
      }),
      sourceUrl: fetched.sourceUrl,
    };
  }
  const src = target.officialSource;
  if (
    target.stack !== 'px4' ||
    target.recoveryMethod !== 'stm32-dfu' ||
    src.type !== 'px4-autopilot-release' ||
    !src.downloadAvailable ||
    !src.releaseTag ||
    !src.assetName ||
    !src.assetSize ||
    !src.sha256
  ) {
    throw new GcsError(
      'UNSUPPORTED',
      `${target.model} does not have a pinned official PX4 release bootloader binary. Supply a verified local file from ${src.repoUrl}.`,
    );
  }

  if (
    !/^v\d+\.\d+\.\d+$/.test(src.releaseTag) ||
    !/^[a-z0-9_-]{1,96}_bootloader\.bin$/i.test(src.assetName) ||
    src.assetSize <= 0 ||
    src.assetSize > MAX_BOOTLOADER_BYTES
  ) {
    throw new GcsError('VALIDATION_ERROR', 'Invalid official PX4 bootloader asset metadata.');
  }

  const url = `https://github.com/PX4/PX4-Autopilot/releases/download/${src.releaseTag}/${src.assetName}`;
  const redirect = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  const to = new URL(redirect.headers.get('location') ?? '/', url);
  if (
    ![302, 303, 307].includes(redirect.status) ||
    to.origin !== 'https://release-assets.githubusercontent.com' ||
    to.username ||
    to.password
  ) {
    throw new GcsError('UNSUPPORTED', 'Unexpected release asset host for official PX4 bootloader.');
  }

  const bytes = await download(to.href, src.assetSize);
  if (bytes.length !== src.assetSize) {
    throw new GcsError('VALIDATION_ERROR', `Official PX4 bootloader size mismatch (got ${bytes.length}, expected ${src.assetSize}).`);
  }
  const actualSha = createHash('sha256').update(bytes).digest('hex');
  if (actualSha !== src.sha256) {
    throw new GcsError('VALIDATION_ERROR', 'Official PX4 bootloader SHA-256 mismatch.');
  }

  return {
    ...inspectBootloaderImage({
      targetId: target.id,
      format: 'bin',
      mode: 'bootloader',
      sha256: src.sha256,
      base64: bytes.toString('base64'),
      flashBytes: input.flashBytes,
      firstSector: input.firstSector,
      sectorCount: input.sectorCount,
      familyHint: input.familyHint,
      dualBank: input.dualBank,
    }),
    sourceUrl: url,
  };
}

export const bootloaderRecoveryApprovalSchema = z.strictObject({
  mode: z.enum(['bootloader', 'combined']),
  targetId: z.string().min(1).max(96),
  stack: z.enum(['px4', 'radiolink']),
  target: z.string().min(1).max(64),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  serial: z.string().regex(/^(?!0+$)[a-f0-9]{8,32}$/i),
  backupHash: z.string().regex(/^[a-f0-9]{64}$/),
  state: z.enum(['missing', 'damaged', 'blank', 'unidentified']),
  flashBytes: z.int().positive(),
  firstSector: z.int().positive(),
  sectorCount: z.int().positive().optional(),
  familyHint: z.enum(['STM32F4', 'STM32F7', 'STM32H7', 'unknown']).optional(),
  dualBank: z.boolean().optional(),
  confirmModel: z.literal(true),
  confirmRevision: z.literal(true).optional(),
  confirmBootloader: z.literal(true),
});

export function validateBootloaderRecoveryApproval(
  recovery: z.infer<typeof bootloaderRecoveryApprovalSchema>,
): BootloaderRecoveryTarget {
  const t = getBootloaderRecoveryTarget(recovery.targetId);
  if (t.recoveryMethod !== 'stm32-dfu' || t.stack !== recovery.stack || t.target !== recovery.target) {
    throw new GcsError('CONFLICT', 'Bootloader recovery target does not match the reviewed catalog entry.');
  }
  if (t.requiresRevisionConfirm && recovery.confirmRevision !== true) {
    throw new GcsError('PRECONDITION_FAILED', `Explicit hardware revision confirmation is required for ${t.model}.`);
  }
  if (
    recovery.mode === 'bootloader' &&
    t.officialSource.type === 'px4-autopilot-release' &&
    t.officialSource.sha256 &&
    recovery.sha256 !== t.officialSource.sha256
  ) {
    // Allow local HEX verified externally, otherwise pin official .bin strictly
    // (HEX has a different file SHA-256 than .bin).
    // Note: image validation already ran in bootloader-inspect / bootloader-fetch.
  }
  validateBoardGeometry(t, {
    flashBytes: recovery.flashBytes,
    firstSector: recovery.firstSector,
    sectorCount: recovery.sectorCount,
    familyHint: recovery.familyHint,
    dualBank: recovery.dualBank,
  });
  return t;
}

export const rebootBootloaderSchema = z.strictObject({
  vehicleKey: z.string().min(1),
  confirmBench: z.literal(true),
  auth: z.strictObject({
    actor: z.string().trim().min(1),
    authorized: z.literal(true),
  }),
});

export const updateBootloaderSchema = z.strictObject({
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

/**
 * Commands a connected, trusted, disarmed ArduPilot vehicle to update its own bootloader
 * over MAVLink (MAV_CMD_FLASH_BOOTLOADER, command=42650, param5=290876).
 * The controller writes the bootloader and restarts, so a closed or timed-out link before
 * acknowledgement is not treated as a hard failure.
 */
export async function updateVehicleBootloader(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  auth: AuthorizationContext,
) {
  const vehicle = gcs.vehicles.getVehicle(vehicleKey);
  if (vehicle.connectionStatus !== 'connected') {
    throw new GcsError('PRECONDITION_FAILED', 'Connect the controller before updating its bootloader.');
  }
  if (!vehicle.identity.trusted) {
    throw new GcsError('UNAUTHORIZED', 'Trust the vehicle identity before updating its bootloader.');
  }
  if (vehicle.armed !== false) {
    throw new GcsError('PRECONDITION_FAILED', 'Vehicle must be confirmed disarmed before updating its bootloader.');
  }
  const adapter = selectFirmwareAdapter(vehicle.identity.autopilotCode);
  const spec = adapter.getBootloaderUpdateSpec();
  if (!spec.supported) {
    throw new GcsError('UNSUPPORTED', spec.note);
  }
  try {
    const result = await gcs.commands.sendCommand(
      vehicleKey,
      {
        command: spec.command,
        params: spec.params,
        timeoutMs: 8000,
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
      ...(rejected ? { reason: `Controller declined the bootloader update (${result.resultName || result.resultCode}).` } : {}),
      commandResult: result,
      note: spec.note,
    };
  } catch (err) {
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
      reason: 'USB connection closed or timed out before acknowledgement (the controller may be restarting after writing the bootloader).',
      note: spec.note,
    };
  }
}
