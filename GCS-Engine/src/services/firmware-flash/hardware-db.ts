import { z } from 'zod';
import rawDb from './hardware-compatibility-db.json' with { type: 'json' };
import px4BootloaderManifest from './px4-bootloaders.json' with { type: 'json' };
import radioLinkBootloaderManifest from './radiolink-bootloaders.json' with { type: 'json' };

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

export const sramRangeSchema = z.strictObject({
  start: z.int().nonnegative(),
  end: z.int().positive(),
  label: z.string().min(1),
});

export const processorSchema = z.strictObject({
  family: z.enum(['STM32F4', 'STM32F7', 'STM32H7', 'AT32F4', 'HC32F4A0']),
  flashBytes: z.int().positive(),
  firstSector: z.int().positive(),
  sectorCount: z.int().positive().optional(),
  sectorLayout: z.string().min(1),
  bankModes: z.array(z.enum(['single', 'dual'])).min(1),
  dfuCapable: z.boolean(),
  sramRanges: z.array(sramRangeSchema).optional(),
  blockReason: z.string().min(1).optional(),
});

const bfTargetSchema = z.strictObject({
  target: z.string().min(1),
  mcu: z.string().min(1),
  manufacturer: z.string().length(4),
  version: z.string().min(1),
  file: z.string().min(1),
  bytes: z.int().positive(),
  sha256: sha256Schema,
});

const inavTargetSchema = z.strictObject({
  target: z.string().min(1),
  version: z.string().min(1),
  file: z.string().min(1),
  bytes: z.int().positive(),
  sha256: sha256Schema,
  // INAV TARGET_BOARD_IDENTIFIER from the official 9.1.0 target definitions
  // (MSP_BOARD_INFO board identifier); absent for targets dropped/renamed in 9.1.0.
  boardIdentifier: z.string().regex(/^[A-Z0-9]{4}$/).optional(),
});

const apFamilySchema = z.strictObject({
  family: z.enum(['Copter', 'Plane', 'Rover']),
  version: z.string().min(1),
  file: z.string().min(1),
  bytes: z.int().positive(),
  end: z.int().positive(),
  sha256: sha256Schema,
  applicationSha256: sha256Schema,
});

const apTargetSchema = z.strictObject({
  target: z.string().min(1),
  boardId: z.int().positive(),
  offset: z.int().positive(),
  reservedTailBytes: z.int().positive().optional(),
  families: z.array(apFamilySchema).min(1),
});

const px4TargetSchema = z.strictObject({
  target: z.string().min(1),
  boardId: z.int().positive(),
  bootloaderTarget: z.string().min(1).optional(),
});

const radiolinkTargetSchema = z.strictObject({
  target: z.string().min(1),
  boardId: z.int().positive(),
  hardwareRevision: z.string().min(1),
  recoveryMethod: z.enum(['stm32-dfu', 'vendor-utility']),
  bootloaderAsset: z.string().min(1),
  mcu: z.string().min(1),
  appOffset: z.int().positive(),
  appMaxBytes: z.int().positive(),
});

export const boardEntrySchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+:[a-z0-9-]+$/),
  manufacturer: z.string().min(1),
  model: z.string().min(1),
  revisions: z.array(z.string().min(1)).min(1),
  requiresRevisionConfirm: z.boolean(),
  ambiguityGroup: z.string().min(1).optional(),
  processor: z.string().min(1),
  flashBytes: z.int().positive(),
  firstSector: z.int().positive(),
  recoveryStatus: z.enum(['supported', 'blocked']),
  // Validation provenance (Tasks 018/019/026). Absent means the combination
  // is only software-reviewed against official release metadata; it must
  // never be presented as physically validated.
  validationStatus: z.enum(['documented', 'software-reviewed', 'physically-validated']).optional(),
  blockReason: z.string().min(1).optional(),
  docsUrl: z.url(),
  bootloader: z.strictObject({
    required: z.boolean(),
    mechanism: z.enum(['dfu-combined-hex', 'dfu-direct-app', 'vendor-utility', 'blocked']),
    boardId: z.int().positive().optional(),
    appOffset: z.int().positive().optional(),
    reservedTailBytes: z.int().positive().optional(),
    note: z.string().min(1),
  }),
  targets: z.strictObject({
    betaflight: bfTargetSchema.optional(),
    inav: inavTargetSchema.optional(),
    ardupilot: apTargetSchema.optional(),
    px4: px4TargetSchema.optional(),
    radiolink: radiolinkTargetSchema.optional(),
  }),
  warnings: z.array(z.string().min(1)).optional(),
});

export const hardwareDbSchema = z.strictObject({
  schemaVersion: z.literal(1),
  reviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  releases: z.strictObject({
    betaflight: z.string().min(1),
    inav: z.string().min(1),
    ardupilot: z.string().min(1),
    px4: z.string().min(1),
  }),
  processors: z.record(z.string(), processorSchema),
  boards: z.array(boardEntrySchema).min(1),
});

export type HardwareDb = z.infer<typeof hardwareDbSchema>;
export type HardwareBoard = z.infer<typeof boardEntrySchema>;
export type ProcessorSpec = z.infer<typeof processorSchema>;

interface RadioLinkBootloaderAsset {
  model: string;
  target: string;
  boardId: number;
  mcu: string;
  flashBytes: number;
  firstSector: number;
  appOffset: number;
  appMaxBytes: number;
  recoveryMethod: string;
  hardwareRevision: string;
}

const radioLinkBootloaderAssets = radioLinkBootloaderManifest.assets as Record<string, RadioLinkBootloaderAsset>;
const px4BootloaderAssets = px4BootloaderManifest.assets as Record<string, { boardId: number }>;

function loadAndValidateDb(): HardwareDb {
  const db = hardwareDbSchema.parse(rawDb);
  const ids = new Set<string>();
  const models = new Set<string>();
  for (const b of db.boards) {
    if (ids.has(b.id)) throw Error(`Duplicate hardware DB board id: ${b.id}`);
    ids.add(b.id);
    if (models.has(b.model)) throw Error(`Duplicate hardware DB model name: ${b.model}`);
    models.add(b.model);
    const proc = db.processors[b.processor];
    if (!proc) throw Error(`Unknown processor ${b.processor} referenced by ${b.id}`);
    if (b.flashBytes !== proc.flashBytes || b.firstSector !== proc.firstSector) {
      throw Error(`Flash geometry mismatch between ${b.id} and processor ${b.processor}`);
    }
    if (b.recoveryStatus === 'blocked') {
      if (!b.blockReason) throw Error(`Blocked board ${b.id} missing blockReason`);
    } else {
      if (!proc.dfuCapable && b.bootloader.mechanism !== 'vendor-utility') {
        throw Error(`Supported DFU board ${b.id} references non-DFU processor ${b.processor}`);
      }
      const hasRecoveryPkg = !!(b.targets.betaflight || b.targets.inav || b.targets.ardupilot || b.targets.px4 || b.targets.radiolink);
      if (!hasRecoveryPkg) throw Error(`Supported board ${b.id} has no verified recovery packages`);
      if (b.targets.ardupilot) {
        const ap = b.targets.ardupilot;
        if (ap.offset < b.firstSector || ap.offset % b.firstSector !== 0) {
          throw Error(`Invalid ArduPilot offset ${ap.offset} for ${b.id} (firstSector ${b.firstSector})`);
        }
        for (const fam of ap.families) {
          if (fam.end <= ap.offset || fam.end > b.flashBytes) {
            throw Error(`Invalid ArduPilot end address ${fam.end} for ${b.id}/${fam.family}`);
          }
        }
      }
      if (b.targets.radiolink) {
        const rl = b.targets.radiolink;
        if (rl.appOffset < b.firstSector || rl.appOffset % b.firstSector !== 0) {
          throw Error(`Invalid RadioLink app offset ${rl.appOffset} for ${b.id} (firstSector ${b.firstSector})`);
        }
        if (rl.appOffset + rl.appMaxBytes > b.flashBytes) {
          throw Error(`Invalid RadioLink app slot end for ${b.id}`);
        }
        if (rl.mcu.replace(/xx$/, '') !== b.processor) {
          throw Error(`RadioLink target processor ${rl.mcu} does not match ${b.id} (${b.processor})`);
        }
        const asset = radioLinkBootloaderAssets[rl.bootloaderAsset];
        if (!asset) throw Error(`Unknown RadioLink bootloader asset ${rl.bootloaderAsset} referenced by ${b.id}`);
        if (asset.model !== b.model || asset.target !== rl.target || asset.boardId !== rl.boardId ||
            asset.mcu !== b.processor || asset.flashBytes !== b.flashBytes || asset.firstSector !== b.firstSector ||
            asset.appOffset !== rl.appOffset || asset.appMaxBytes !== rl.appMaxBytes ||
            asset.hardwareRevision !== rl.hardwareRevision || asset.recoveryMethod !== rl.recoveryMethod) {
          throw Error(`RadioLink bootloader manifest disagrees with hardware DB entry ${b.id}`);
        }
      }
    }
    if (b.targets.px4?.bootloaderTarget) {
      const asset = px4BootloaderAssets[b.targets.px4.bootloaderTarget];
      if (!asset) throw Error(`Unknown PX4 bootloader target ${b.targets.px4.bootloaderTarget} referenced by ${b.id}`);
      if (asset.boardId !== b.targets.px4.boardId) throw Error(`PX4 bootloader board ID mismatch for ${b.id}`);
    }
  }
  for (const [assetKey, asset] of Object.entries(radioLinkBootloaderAssets)) {
    if (asset.target !== assetKey || !db.boards.some((b) => b.targets.radiolink?.bootloaderAsset === assetKey)) {
      throw Error(`RadioLink bootloader asset ${assetKey} has no consistent hardware DB board entry`);
    }
  }
  return db;
}

export const hardwareCompatibilityDb: HardwareDb = loadAndValidateDb();

export type FirmwareFamilyKey = 'ardupilot' | 'px4' | 'betaflight' | 'inav' | 'radiolink';

export interface BoardAvailableVersion {
  stack: FirmwareFamilyKey;
  target: string;
  version: string;
  family?: string;
  /** 'pinned' = exact version pinned on the board entry; 'reviewed-catalog' = reviewed baseline from releases map. */
  source: 'pinned' | 'reviewed-catalog';
}

export function listBoardFirmwareFamilies(board: HardwareBoard): FirmwareFamilyKey[] {
  const families: FirmwareFamilyKey[] = [];
  if (board.targets.betaflight) families.push('betaflight');
  if (board.targets.inav) families.push('inav');
  if (board.targets.ardupilot) families.push('ardupilot');
  if (board.targets.px4) families.push('px4');
  if (board.targets.radiolink) families.push('radiolink');
  return families;
}

export function listSupportedTargetLabels(board: HardwareBoard): string[] {
  const labels: string[] = [];
  if (board.targets.betaflight) labels.push(`Betaflight: ${board.targets.betaflight.target}`);
  if (board.targets.inav) labels.push(`INAV: ${board.targets.inav.target}`);
  if (board.targets.ardupilot) labels.push(`ArduPilot: ${board.targets.ardupilot.target}`);
  if (board.targets.px4) labels.push(`PX4: ${board.targets.px4.target}`);
  if (board.targets.radiolink) labels.push(`RadioLink: ${board.targets.radiolink.target}`);
  return labels;
}

/** Canonical installation methods derived from the board's reviewed targets and bootloader mechanism (deduplicated). */
export function listBoardInstallationMethods(board: HardwareBoard): string[] {
  if (board.recoveryStatus === 'blocked') {
    return board.bootloader.mechanism === 'vendor-utility' ? ['vendor-utility (external)'] : ['blocked'];
  }
  const proc = hardwareCompatibilityDb.processors[board.processor];
  const methods = new Set<string>();
  if (board.targets.ardupilot || board.targets.px4) {
    methods.add('usb-serial-bootloader');
  }
  if (proc?.dfuCapable && (board.targets.betaflight || board.targets.inav || board.bootloader.mechanism === 'dfu-combined-hex' || board.bootloader.mechanism === 'dfu-direct-app')) {
    methods.add('usb-dfu');
  }
  if (board.bootloader.mechanism === 'vendor-utility') {
    methods.add('vendor-utility');
  }
  return [...methods];
}

/** Canonical recovery methods derived from the board's reviewed recovery status and processor spec. */
export function listBoardRecoveryMethods(board: HardwareBoard): string[] {
  if (board.recoveryStatus !== 'supported') return [];
  const proc = hardwareCompatibilityDb.processors[board.processor];
  const methods = new Set<string>([board.bootloader.mechanism]);
  if (proc?.dfuCapable) methods.add('dfu');
  return [...methods];
}

/** Available firmware versions per stack/target/family for a board (Task 026). */
export function listBoardAvailableVersions(board: HardwareBoard): BoardAvailableVersion[] {
  const out: BoardAvailableVersion[] = [];
  if (board.targets.betaflight) {
    out.push({
      stack: 'betaflight',
      target: board.targets.betaflight.target,
      version: board.targets.betaflight.version,
      source: 'pinned',
    });
  }
  if (board.targets.inav) {
    out.push({
      stack: 'inav',
      target: board.targets.inav.target,
      version: board.targets.inav.version,
      source: 'pinned',
    });
  }
  if (board.targets.ardupilot) {
    for (const fam of board.targets.ardupilot.families) {
      out.push({
        stack: 'ardupilot',
        target: board.targets.ardupilot.target,
        version: fam.version,
        family: fam.family,
        source: 'pinned',
      });
    }
  }
  if (board.targets.px4) {
    out.push({
      stack: 'px4',
      target: board.targets.px4.target,
      version: hardwareCompatibilityDb.releases.px4,
      source: 'reviewed-catalog',
    });
  }
  return out;
}

export function getHardwareBoardById(id: string): HardwareBoard | undefined {
  return hardwareCompatibilityDb.boards.find((b) => b.id === id);
}

export function getHardwareBoardByModel(model: string): HardwareBoard | undefined {
  return hardwareCompatibilityDb.boards.find((b) => b.model === model);
}

/** Canonical case-insensitive lookup by firmware stack + target name (Task 025). */
export function getHardwareBoardByTarget(stack: FirmwareFamilyKey, target: string): HardwareBoard | undefined {
  const wanted = target.trim().toUpperCase();
  if (!wanted) return undefined;
  return hardwareCompatibilityDb.boards.find((b) => {
    const entry = b.targets[stack];
    return !!entry && entry.target.trim().toUpperCase() === wanted;
  });
}

/** Family-specific board lookup by numeric APJ or PX4 board ID (Task 016/025). */
export function getHardwareBoardByStackBoardId(
  stack: 'ardupilot' | 'px4',
  boardId: number,
): HardwareBoard | undefined {
  if (!Number.isSafeInteger(boardId) || boardId <= 0) return undefined;
  return hardwareCompatibilityDb.boards.find((b) => b.targets[stack]?.boardId === boardId);
}

/** Canonical lookup of every board associated with a numeric APJ/PX4/bootloader board ID (Task 025). */
export function getHardwareBoardsByBoardId(boardId: number): HardwareBoard[] {
  if (!Number.isSafeInteger(boardId) || boardId <= 0) return [];
  return hardwareCompatibilityDb.boards.filter(
    (b) =>
      b.bootloader.boardId === boardId ||
      b.targets.ardupilot?.boardId === boardId ||
      b.targets.px4?.boardId === boardId ||
      b.targets.radiolink?.boardId === boardId,
  );
}

/** Canonical target metadata lookup for one board + firmware stack (Task 025). */
export function getTargetMetadataForBoard(board: HardwareBoard, stack: FirmwareFamilyKey) {
  if (stack === 'betaflight' && board.targets.betaflight) {
    return {
      stack,
      target: board.targets.betaflight.target,
      version: board.targets.betaflight.version,
      manufacturer: board.targets.betaflight.manufacturer,
      mcu: board.targets.betaflight.mcu,
      sha256: board.targets.betaflight.sha256,
    };
  }
  if (stack === 'inav' && board.targets.inav) {
    return {
      stack,
      target: board.targets.inav.target,
      version: board.targets.inav.version,
      manufacturer: board.manufacturer,
      boardIdentifier: board.targets.inav.boardIdentifier,
      sha256: board.targets.inav.sha256,
    };
  }
  if (stack === 'ardupilot' && board.targets.ardupilot) {
    return {
      stack,
      target: board.targets.ardupilot.target,
      boardId: board.targets.ardupilot.boardId,
      offset: board.targets.ardupilot.offset,
      families: board.targets.ardupilot.families,
    };
  }
  if (stack === 'px4' && board.targets.px4) {
    return {
      stack,
      target: board.targets.px4.target,
      boardId: board.targets.px4.boardId,
      bootloaderTarget: board.targets.px4.bootloaderTarget,
    };
  }
  if (stack === 'radiolink' && board.targets.radiolink) {
    const rl = board.targets.radiolink;
    return {
      stack,
      target: rl.target,
      boardId: rl.boardId,
      hardwareRevision: rl.hardwareRevision,
      recoveryMethod: rl.recoveryMethod,
      bootloaderAsset: rl.bootloaderAsset,
      mcu: rl.mcu,
      appOffset: rl.appOffset,
      appMaxBytes: rl.appMaxBytes,
    };
  }
  return undefined;
}

/**
 * Fail-closed revision verification helper (Task 016): when a board requires
 * hardware revision confirmation, a missing or unlisted revision blocks.
 */
export function checkBoardRevisionRequirement(
  boardOrModel: HardwareBoard | string | undefined,
  revision: string | undefined,
): { required: boolean; ok: boolean; reason?: string } {
  const board = typeof boardOrModel === 'string' ? getHardwareBoardByModel(boardOrModel) : boardOrModel;
  if (!board) return { required: false, ok: true };
  if (!board.requiresRevisionConfirm) return { required: false, ok: true };
  const trimmed = revision?.trim();
  if (!trimmed) {
    return {
      required: true,
      ok: false,
      reason: `Hardware revision is required for ${board.manufacturer} ${board.model} (known revisions: ${board.revisions.join(', ')}).`,
    };
  }
  const norm = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9.]+/g, '');
  if (!board.revisions.some((r) => norm(r) === norm(trimmed))) {
    return {
      required: true,
      ok: false,
      reason: `Hardware revision '${trimmed}' is not a reviewed revision for ${board.manufacturer} ${board.model} (expected one of: ${board.revisions.join(', ')}).`,
    };
  }
  return { required: true, ok: true };
}

export function listHardwareBoards(filter?: {
  manufacturer?: string;
  processor?: string;
  flashBytes?: number;
  firstSector?: number;
  recoveryStatus?: 'supported' | 'blocked';
  stack?: 'betaflight' | 'inav' | 'ardupilot' | 'px4';
}): HardwareBoard[] {
  return hardwareCompatibilityDb.boards.filter((b) => {
    if (filter?.manufacturer && b.manufacturer.toLowerCase() !== filter.manufacturer.toLowerCase()) return false;
    if (filter?.processor && b.processor.toUpperCase() !== filter.processor.toUpperCase()) return false;
    if (filter?.flashBytes && b.flashBytes !== filter.flashBytes) return false;
    if (filter?.firstSector && b.firstSector !== filter.firstSector) return false;
    if (filter?.recoveryStatus && b.recoveryStatus !== filter.recoveryStatus) return false;
    if (filter?.stack && !b.targets[filter.stack]) return false;
    return true;
  });
}

export function getBlockedRecoveryBoards() {
  return hardwareCompatibilityDb.boards
    .filter((b) => b.recoveryStatus === 'blocked')
    .map((b) => ({
      id: b.id,
      brand: b.manufacturer,
      model: b.model,
      revisions: b.revisions,
      processor: b.processor,
      flashBytes: b.flashBytes,
      firstSector: b.firstSector,
      blockReason: b.blockReason!,
      docsUrl: b.docsUrl,
      bootloaderRequirement: b.bootloader.note,
    }));
}

export function getHardwareDbSummary() {
  const byManufacturer: Record<string, { supported: number; blocked: number }> = {};
  const byProcessor: Record<string, number> = {};
  let supported = 0;
  let blocked = 0;
  for (const b of hardwareCompatibilityDb.boards) {
    const slot = (byManufacturer[b.manufacturer] ??= { supported: 0, blocked: 0 });
    if (b.recoveryStatus === 'supported') {
      supported++;
      slot.supported++;
    } else {
      blocked++;
      slot.blocked++;
    }
    byProcessor[b.processor] = (byProcessor[b.processor] ?? 0) + 1;
  }
  return {
    schemaVersion: hardwareCompatibilityDb.schemaVersion,
    reviewedAt: hardwareCompatibilityDb.reviewedAt,
    releases: hardwareCompatibilityDb.releases,
    totalBoards: hardwareCompatibilityDb.boards.length,
    supportedBoards: supported,
    blockedBoards: blocked,
    byManufacturer,
    byProcessor,
  };
}
