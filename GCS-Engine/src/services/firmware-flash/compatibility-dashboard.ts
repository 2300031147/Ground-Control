/**
 * Hardware compatibility dashboard derivation (Tasks 025/026).
 *
 * Every row is generated from the reviewed hardware compatibility
 * database — the same source the installation and recovery paths use —
 * so the dashboard can never claim compatibility the installer would
 * reject. Validation status distinguishes documented, software-reviewed
 * and physically validated combinations; absent evidence is reported as
 * software-reviewed at best, never upgraded.
 */
import {
  hardwareCompatibilityDb,
  listBoardAvailableVersions,
  listBoardFirmwareFamilies,
  listBoardInstallationMethods,
  listBoardRecoveryMethods,
  listSupportedTargetLabels,
  type BoardAvailableVersion,
  type HardwareBoard,
} from './hardware-db.js';

export type BoardValidationStatus = 'documented' | 'software-reviewed' | 'physically-validated' | 'blocked';

export interface CompatibilityDashboardRow {
  boardId: string;
  manufacturer: string;
  model: string;
  revisions: string[];
  processor: string;
  processorFamily: string;
  flashBytes: number;
  firmwareFamilies: string[];
  /** Firmware target labels resolved from the DB (ardupilot/px4/betaflight/inav). */
  targets: string[];
  /** Available versions per stack/target/family (pinned vs reviewed-catalog baseline). */
  availableVersions: BoardAvailableVersion[];
  installationMethods: string[];
  recoveryMethods: string[];
  recoveryStatus: HardwareBoard['recoveryStatus'];
  validationStatus: BoardValidationStatus;
  requiresRevisionConfirm: boolean;
  bootloaderNote: string;
  ambiguityGroup?: string;
  blockReason?: string;
  docsUrl: string;
}

export function boardValidationStatus(board: HardwareBoard): BoardValidationStatus {
  if (board.recoveryStatus === 'blocked') return 'blocked';
  return board.validationStatus ?? 'software-reviewed';
}

export function compatibilityDashboardRows(
  boards: readonly HardwareBoard[] = hardwareCompatibilityDb.boards,
): CompatibilityDashboardRow[] {
  return boards
    .map((b) => {
      const proc = hardwareCompatibilityDb.processors[b.processor];
      return {
        boardId: b.id,
        manufacturer: b.manufacturer,
        model: b.model,
        revisions: [...b.revisions],
        processor: b.processor,
        processorFamily: proc?.family ?? 'unknown',
        flashBytes: b.flashBytes,
        firmwareFamilies: listBoardFirmwareFamilies(b),
        targets: listSupportedTargetLabels(b),
        availableVersions: listBoardAvailableVersions(b),
        installationMethods: listBoardInstallationMethods(b),
        recoveryMethods: listBoardRecoveryMethods(b),
        recoveryStatus: b.recoveryStatus,
        validationStatus: boardValidationStatus(b),
        requiresRevisionConfirm: b.requiresRevisionConfirm,
        bootloaderNote: b.bootloader.note,
        ...(b.ambiguityGroup ? { ambiguityGroup: b.ambiguityGroup } : {}),
        ...(b.blockReason ? { blockReason: b.blockReason } : {}),
        docsUrl: b.docsUrl,
      } satisfies CompatibilityDashboardRow;
    })
    .sort((a, b2) => a.manufacturer.localeCompare(b2.manufacturer) || a.model.localeCompare(b2.model));
}

export function compatibilityDashboardSummary(
  boards: readonly HardwareBoard[] = hardwareCompatibilityDb.boards,
) {
  const rows = compatibilityDashboardRows(boards);
  const byValidation: Record<BoardValidationStatus, number> = {
    documented: 0,
    'software-reviewed': 0,
    'physically-validated': 0,
    blocked: 0,
  };
  for (const r of rows) byValidation[r.validationStatus]++;
  return {
    reviewedAt: hardwareCompatibilityDb.reviewedAt,
    releases: hardwareCompatibilityDb.releases,
    totalBoards: rows.length,
    byValidationStatus: byValidation,
    rows,
  };
}
