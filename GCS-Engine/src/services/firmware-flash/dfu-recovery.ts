import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import {
  getBlockedRecoveryBoards,
  getHardwareBoardByModel,
  getHardwareDbSummary,
  hardwareCompatibilityDb,
  listSupportedTargetLabels,
  type HardwareBoard,
} from './hardware-db.js';

export type SupportedDfuCpu =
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

function buildProfilesForBoard(board: HardwareBoard) {
  if (board.recoveryStatus !== 'supported') return [];
  const proc = hardwareCompatibilityDb.processors[board.processor]!;
  const base = {
    boardIdRef: board.id,
    brand: board.manufacturer,
    model: board.model,
    revisions: board.revisions,
    requiresRevisionConfirm: board.requiresRevisionConfirm,
    ...(board.ambiguityGroup ? { ambiguityGroup: board.ambiguityGroup } : {}),
    cpu: board.processor as SupportedDfuCpu,
    flashBytes: board.flashBytes,
    firstSector: board.firstSector,
    bootloaderRequirement: board.bootloader.note,
    docsUrl: board.docsUrl,
    supportedTargets: listSupportedTargetLabels(board),
    ...(board.warnings?.length ? { warnings: board.warnings } : {}),
    ...(proc.sramRanges?.length ? { sramRanges: proc.sramRanges } : {}),
  };

  const out: Array<Record<string, unknown>> = [];
  if (board.targets.betaflight) {
    const bf = board.targets.betaflight;
    out.push({
      ...base,
      stack: 'betaflight' as const,
      version: bf.version,
      target: bf.target,
      mcu: bf.mcu,
      manufacturer: bf.manufacturer,
      file: bf.file,
      bytes: bf.bytes,
      sha256: bf.sha256,
    });
  }
  if (board.targets.inav) {
    const inav = board.targets.inav;
    out.push({
      ...base,
      stack: 'inav' as const,
      version: inav.version,
      target: inav.target,
      manufacturer: board.manufacturer,
      ...(inav.boardIdentifier ? { boardIdentifier: inav.boardIdentifier } : {}),
      file: inav.file,
      bytes: inav.bytes,
      sha256: inav.sha256,
    });
  }
  if (board.targets.ardupilot) {
    const ap = board.targets.ardupilot;
    for (const fam of ap.families) {
      out.push({
        ...base,
        stack: 'ardupilot' as const,
        family: fam.family,
        version: fam.version,
        target: ap.target,
        boardId: ap.boardId,
        offset: ap.offset,
        end: fam.end,
        file: fam.file,
        bytes: fam.bytes,
        sha256: fam.sha256,
        applicationSha256: fam.applicationSha256,
        ...(ap.reservedTailBytes ? { reservedTailBytes: ap.reservedTailBytes } : {}),
      });
    }
  }
  return out;
}

export interface RecoveryImageEntry {
  boardIdRef: string;
  brand: string;
  model: string;
  revisions: string[];
  requiresRevisionConfirm: boolean;
  ambiguityGroup?: string;
  cpu: SupportedDfuCpu;
  flashBytes: number;
  firstSector: number;
  bootloaderRequirement: string;
  docsUrl: string;
  supportedTargets: string[];
  warnings?: string[];
  sramRanges?: Array<{ start: number; end: number; label: string }>;
  stack: 'betaflight' | 'inav' | 'ardupilot';
  version: string;
  target: string;
  mcu?: string;
  manufacturer?: string;
  /** INAV MSP_BOARD_INFO board identifier (TARGET_BOARD_IDENTIFIER), when recorded. */
  boardIdentifier?: string;
  file: string;
  bytes: number;
  sha256: string;
  family?: 'Copter' | 'Plane' | 'Rover';
  boardId?: number;
  offset?: number;
  end?: number;
  applicationSha256?: string;
  reservedTailBytes?: number;
}

// Derived purely from the validated hardware-compatibility-db.json catalog.
// A blank STM32 identifies its memory layout, never the PCB model or revision.
export const recoveryImages: RecoveryImageEntry[] = hardwareCompatibilityDb.boards.flatMap(
  (b) => buildProfilesForBoard(b) as unknown as RecoveryImageEntry[],
);

/** Reviewed INAV identity for a catalog target: MSP board identifier + manufacturer display name. */
export function inavTargetIdentity(target: string): { boardIdentifier?: string; manufacturer?: string } {
  const entry = recoveryImages.find((r) => r.stack === 'inav' && r.target === target.toUpperCase());
  if (!entry) return {};
  return {
    ...(entry.boardIdentifier ? { boardIdentifier: entry.boardIdentifier } : {}),
    ...(entry.manufacturer ? { manufacturer: entry.manufacturer } : {}),
  };
}

export const blockedRecoveryBoards = getBlockedRecoveryBoards();
export const hardwareDbSummary = getHardwareDbSummary();

export const recoverySelection = z.strictObject({
  model: z.string().min(1).max(64),
  stack: z.enum(['betaflight', 'inav', 'ardupilot']),
  target: z.string().min(1).max(64),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  flashBytes: z.int().positive(),
  firstSector: z.int().positive(),
});

export function recoveryImage(selection: z.infer<typeof recoverySelection>) {
  const board = getHardwareBoardByModel(selection.model);
  if (board?.recoveryStatus === 'blocked') {
    throw new GcsError('UNSUPPORTED', `${board.manufacturer} ${board.model} is blocked from DFU recovery: ${board.blockReason}`);
  }
  const image = recoveryImages.find(
    (r) =>
      r.model === selection.model &&
      r.target === selection.target &&
      r.stack === selection.stack &&
      r.sha256 === selection.sha256 &&
      r.flashBytes === selection.flashBytes &&
      r.firstSector === selection.firstSector,
  );
  if (!image) throw new GcsError('CONFLICT', 'No reviewed recovery image for this board, target and flash layout.');
  return image;
}
