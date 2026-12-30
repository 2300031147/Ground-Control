import { z } from 'zod';
import rawDb from './hardware-compatibility-db.json' with { type: 'json' };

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
      if (!proc.dfuCapable) throw Error(`Supported DFU board ${b.id} references non-DFU processor ${b.processor}`);
      const hasRecoveryPkg = !!(b.targets.betaflight || b.targets.inav || b.targets.ardupilot);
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
    }
  }
  return db;
}

export const hardwareCompatibilityDb: HardwareDb = loadAndValidateDb();

export function listSupportedTargetLabels(board: HardwareBoard): string[] {
  const labels: string[] = [];
  if (board.targets.betaflight) labels.push(`Betaflight: ${board.targets.betaflight.target}`);
  if (board.targets.inav) labels.push(`INAV: ${board.targets.inav.target}`);
  if (board.targets.ardupilot) labels.push(`ArduPilot: ${board.targets.ardupilot.target}`);
  if (board.targets.px4) labels.push(`PX4: ${board.targets.px4.target}`);
  return labels;
}

export function getHardwareBoardById(id: string): HardwareBoard | undefined {
  return hardwareCompatibilityDb.boards.find((b) => b.id === id);
}

export function getHardwareBoardByModel(model: string): HardwareBoard | undefined {
  return hardwareCompatibilityDb.boards.find((b) => b.model === model);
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
