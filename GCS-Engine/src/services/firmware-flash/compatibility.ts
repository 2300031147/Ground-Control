import { GcsError } from '../../models/index.js';
import type { SerialDeviceInfo } from '../../transport/index.js';
import type { RadioLinkModel } from './radiolink.js';
import { hardwareCompatibilityDb } from './hardware-db.js';

// RadioLink CrossFlight/CrossFlight-CE/CrossRace (HC32F4A0), CrossRace-Pro (STM32H743),
// and ArduPilot mini-pix (STM32F405) all report APJ board ID 3. Neither the ID nor a
// successful CRC identifies the CPU. RadioLink's HC32F4A0 Crossflight_bl.bin also reports
// USB string "minipix-v2-BL" on 1209:5741 — never treat minipix-v2 as upstream mini-pix!
// https://www.radiolink.com/crossflight_firmware
export function usbFirmwareModel(device: SerialDeviceInfo) {
  const label = [device.manufacturer, device.friendlyName, device.pnpId].join(' ');
  const usb = [device.vendorId, device.productId].map(v => v?.replace(/^0x/i, '')).join(':');
  const minipixV2 = /(?:^|[^a-z0-9])mini[ _-]*pix[ _-]*v2(?:$|[^a-z0-9])/i.test(label);
  const mini = !minipixV2 && /(?:^|[^a-z0-9])mini[ _-]*pix(?:$|[^a-z0-9])/i.test(label);
  const race = usb === '8836:1718' || /VID_8836[&+]PID_1718/i.test(label);
  if (race || /cross[ _-]*race/i.test(label)) {
    const pro = /cross[ _-]*race[ _-]*pro(?:$|[^a-z0-9])/i.test(label);
    if (mini || minipixV2 || /cross[ _-]*flight/i.test(label) || (pro && race) || (!pro && usb === '8836:1717'))
      return 'conflict';
    return pro ? 'CrossRace-Pro' : 'CrossRace';
  }
  if (usb === '8836:1717' || minipixV2 || /cross[ _-]*flight|VID_8836[&+]PID_1717/i.test(label)) {
    if (mini) return 'conflict';
    return /cross[ _-]*flight[ _-]*ce(?:$|[^a-z0-9])/i.test(label) ? 'CrossFlight-CE' : 'CrossFlight';
  }
  if (mini) return 'mini-pix';
  return undefined;
}

export function radioLinkIdentity(device: SerialDeviceInfo, initial?: ReturnType<typeof usbFirmwareModel>) {
  const models = [initial, usbFirmwareModel(device)];
  const specific = models.filter(m => m === 'CrossRace' || m === 'CrossRace-Pro' || m === 'CrossFlight-CE');
  const family = specific[0] ?? (models.includes('CrossFlight') ? 'CrossFlight' : undefined);
  if (models.includes('conflict') || (family && models.includes('mini-pix')) || new Set(specific).size > 1 ||
      (family === 'CrossRace' && models.includes('CrossFlight')) ||
      (family === 'CrossRace-Pro' && /cross[ _-]*flight/i.test([device.friendlyName, device.manufacturer].join(' '))))
    throw new GcsError('CONFLICT', 'Conflicting USB model labels. Identify the controller again.');
  return family;
}

export function assertUsbFirmwareTarget(device: SerialDeviceInfo | undefined, boardId?: number, vendor?: RadioLinkModel) {
  const model = device && usbFirmwareModel(device);
  if (vendor) {
    if (!device?.serialNumber || !device.vendorId || boardId !== 3 || radioLinkIdentity(device, vendor) !== vendor)
      throw new GcsError('CONFLICT', 'RadioLink USB identity changed. Identify the controller again.');
    return;
  }
  if (model && model !== 'mini-pix')
    throw new GcsError('UNSUPPORTED', model + ' requires RadioLink firmware. Use the guided USB update.');
  if (boardId === 3 && model !== 'mini-pix')
    throw new GcsError('UNSUPPORTED', 'Board ID 3 is shared by CrossFlight and Mini Pix. USB model unconfirmed. Use the manufacturer’s updater.');
  if (model === 'mini-pix' && boardId !== undefined && boardId !== 3)
    throw new GcsError('CONFLICT', 'Mini Pix USB identity conflicts with the firmware board ID.');
}

/**
 * Reviewed cross-name target aliases (normalized): the same hardware known
 * by its marketing name in one source and its PX4/Autopilot target name in
 * another. Substring similarity is NEVER an alias — 'Pixhawk4' must not
 * match 'Pixhawk4Mini'.
 */
const REVIEWED_TARGET_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = [
  ['pixhawk4', 'px4fmuv5'],
  ['pixhawk6c', 'px4fmuv6c'],
  ['pixhawk6x', 'px4fmuv6x'],
  ['cubeorangeplus', 'cubeorange+'],
  ['pixhawk5x', 'px4fmuv5x'],
];

function normalizeTargetName(value?: string): string {
  return value?.trim().toLowerCase().replace(/[^a-z0-9+]+/g, '') ?? '';
}

export type FirmwareTargetMatchLevel = 'match' | 'mismatch' | 'unknown';

/**
 * Exact hardware-target comparison for offline-library package binding:
 * normalized equality, the record manufacturer's name optionally wrapping
 * the model ('Holybro Pixhawk4' vs image 'Pixhawk4'), or a reviewed alias
 * group above. Similar-but-different model names never match
 * ('Pixhawk4' ≠ 'Pixhawk4Mini').
 *
 * A missing name on either side is 'unknown', never a vacuous match:
 * callers must then require independent hardware evidence
 * (independentTargetEvidence) before the comparison may authorize
 * anything destructive.
 */
export function firmwareTargetMatchLevel(a?: string, b?: string, manufacturer?: string): FirmwareTargetMatchLevel {
  const na = normalizeTargetName(a);
  const nb = normalizeTargetName(b);
  if (!na || !nb) return 'unknown';
  if (na === nb) return 'match';
  const mfr = normalizeTargetName(manufacturer);
  const stripManufacturer = (v: string) =>
    mfr && v.startsWith(mfr) ? v.slice(mfr.length) : mfr && v.endsWith(mfr) ? v.slice(0, -mfr.length) : v;
  if (stripManufacturer(na) === stripManufacturer(nb)) return 'match';
  const canonical = (v: string) => {
    const stripped = stripManufacturer(v);
    return REVIEWED_TARGET_ALIAS_GROUPS.find((group) => group.includes(stripped) || group.includes(v))?.[0] ?? v;
  };
  return canonical(na) === canonical(nb) ? 'match' : 'mismatch';
}

/** Strict boolean form: true only on a confirmed match ('unknown' is false). */
export function firmwareTargetMatches(a?: string, b?: string, manufacturer?: string): boolean {
  return firmwareTargetMatchLevel(a, b, manufacturer) === 'match';
}

/**
 * APJ/PX4 board IDs shared by more than one hardware model (Task 011).
 * Derived directly from the validated hardware compatibility database,
 * plus board ID 3 (shared by ArduPilot mini-pix and the RadioLink
 * CrossFlight/CrossRace family). Board-ID equality alone can never
 * uniquely identify hardware for any ID in this set.
 */
function deriveAmbiguousSharedBoardIds(): ReadonlySet<number> {
  const ownersById = new Map<number, Set<string>>();
  const addOwner = (id: number | undefined, owner: string) => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return;
    let owners = ownersById.get(id);
    if (!owners) {
      owners = new Set();
      ownersById.set(id, owners);
    }
    owners.add(owner);
  };
  addOwner(3, 'ardupilot:mini-pix');
  addOwner(3, 'radiolink:crossflight-family');
  for (const board of hardwareCompatibilityDb.boards) {
    addOwner(board.bootloader.boardId, board.id);
    addOwner(board.targets.ardupilot?.boardId, board.id);
    addOwner(board.targets.px4?.boardId, board.id);
  }
  const shared = new Set<number>();
  for (const [id, owners] of ownersById) {
    if (owners.size > 1) shared.add(id);
  }
  return shared;
}

export const AMBIGUOUS_SHARED_BOARD_IDS: ReadonlySet<number> = deriveAmbiguousSharedBoardIds();

export function isAmbiguousSharedBoardId(boardId: number): boolean {
  return AMBIGUOUS_SHARED_BOARD_IDS.has(boardId);
}

/**
 * Independent hardware evidence that may authorize a library-record/image
 * binding when the target-name comparison is 'unknown' (a name is missing
 * on one side): either the image itself names its hardware (the parsed
 * container summary — primary evidence from the exact bytes being
 * flashed), or the record's declared board ID agrees with the image
 * header board ID and that ID is not shared between models. A
 * self-claimed record name with neither image evidence nor a matching
 * non-shared board ID proves nothing.
 */
export function independentTargetEvidence(
  imageModel: string | undefined,
  candidateBoardId: number | undefined,
  imageBoardId: number,
): boolean {
  if (imageModel?.trim()) return true;
  return candidateBoardId !== undefined && candidateBoardId === imageBoardId &&
    !isAmbiguousSharedBoardId(imageBoardId);
}

/**
 * Startup-verification consistency between the RadioLink model validated
 * at install time (persisted on the session) and the model evidenced by
 * the reconnected controller's USB identity. Mirrors radioLinkProbe's
 * shared-family rule: a plain CrossFlight USB label cannot distinguish
 * CrossFlight-CE firmware (identified there by installed CRC), so a
 * recorded CrossFlight-CE is consistent with a plain CrossFlight label —
 * but an explicitly CE-labelled device never matches a recorded plain
 * CrossFlight, and CrossRace/CrossRace-Pro never match CrossFlight
 * labels. 'conflict'/'mini-pix' live labels contradict a RadioLink
 * record; no label at all is 'unknown' (evidence missing, fail-closed
 * at the caller, never a match).
 */
export function radioLinkModelConsistent(
  recorded: string,
  liveUsbModel: string | undefined,
): 'match' | 'mismatch' | 'unknown' {
  if (!liveUsbModel) return 'unknown';
  if (liveUsbModel === 'conflict' || liveUsbModel === 'mini-pix') return 'mismatch';
  if (liveUsbModel === recorded) return 'match';
  if (recorded === 'CrossFlight-CE' && liveUsbModel === 'CrossFlight') return 'match';
  return 'mismatch';
}

export function assertImageTarget(
  image: { boardId: number; format: string; model?: string; flashSize?: number; description?: string },
  flashSize: number,
) {
  if (image.boardId !== 3) return;
  if (image.format !== 'apj' || !/^mini-pix(?:-heli)?$/i.test(image.model ?? '') ||
      !/STM32F405/i.test(image.description ?? '') || image.flashSize !== 1032192 || flashSize !== image.flashSize)
    throw new GcsError(
      'CONFLICT',
      'Board ID 3 requires a matching Mini Pix model, processor and flash capacity. CrossFlight requires RadioLink recovery.',
      { details: { recoveryRequired: 'radiolink' } },
    );
}

// ---------------------------------------------------------------------------
// Task 010: Offline package identical-SHA conflict detection helpers
// ---------------------------------------------------------------------------

export interface OfflinePackageIdentityLike {
  packageId: string;
  sha256: string;
  stack: string;
  target: string;
  version: string;
  manufacturer?: string;
  hardwareRevision?: string;
  vehicleType?: string;
  boardId?: number;
  mcu?: string;
}

const OFFLINE_IDENTITY_FIELDS = [
  'stack',
  'target',
  'version',
  'manufacturer',
  'hardwareRevision',
  'vehicleType',
  'boardId',
  'mcu',
] as const;

function normMeta(v: string | number | undefined): string {
  if (v === undefined) return '';
  return String(v).trim().toLowerCase();
}

/** Normalized metadata identity key for comparing offline package records sharing identical bytes. */
export function offlinePackageIdentityKey(pkg: OfflinePackageIdentityLike): string {
  return OFFLINE_IDENTITY_FIELDS.map((field) => normMeta(pkg[field])).join('|');
}

export interface OfflinePackageConflictGroup<T extends OfflinePackageIdentityLike = OfflinePackageIdentityLike> {
  sha256: string;
  conflictingFields: Array<(typeof OFFLINE_IDENTITY_FIELDS)[number]>;
  records: T[];
}

/**
 * Returns every SHA-256 group where two or more offline package records carry
 * conflicting metadata (target, boardId, version, manufacturer, hardwareRevision,
 * vehicleType, mcu, or stack). Both records are always preserved — never collapsed.
 */
export function findOfflinePackageConflicts<T extends OfflinePackageIdentityLike>(
  packages: readonly T[],
): OfflinePackageConflictGroup<T>[] {
  const byHash = new Map<string, T[]>();
  for (const pkg of packages) {
    const hash = pkg.sha256.trim().toLowerCase();
    let bucket = byHash.get(hash);
    if (!bucket) {
      bucket = [];
      byHash.set(hash, bucket);
    }
    bucket.push(pkg);
  }
  const conflicts: OfflinePackageConflictGroup<T>[] = [];
  for (const [sha256, records] of byHash) {
    if (records.length < 2) continue;
    if (new Set(records.map(offlinePackageIdentityKey)).size <= 1) continue;
    const conflictingFields = OFFLINE_IDENTITY_FIELDS.filter(
      (field) => new Set(records.map((r) => normMeta(r[field]))).size > 1,
    );
    conflicts.push({ sha256, conflictingFields, records: [...records] });
  }
  return conflicts;
}

/** Human-readable summary of conflicting metadata fields across identical-byte offline package records. */
export function describeOfflinePackageConflict(
  records: readonly OfflinePackageIdentityLike[],
): { conflictingFields: Array<(typeof OFFLINE_IDENTITY_FIELDS)[number]>; summary: string } {
  const conflictingFields = OFFLINE_IDENTITY_FIELDS.filter(
    (field) => new Set(records.map((r) => normMeta(r[field]))).size > 1,
  );
  const labels = records.map((p) => {
    const meta = [
      p.target || 'target?',
      p.version || 'version?',
      ...(p.boardId !== undefined ? [`board ${p.boardId}`] : []),
      ...(p.manufacturer ? [p.manufacturer] : []),
      ...(p.hardwareRevision ? [`rev ${p.hardwareRevision}`] : []),
    ].join(' ');
    return `${p.packageId} (${meta})`;
  });
  const fieldsText = conflictingFields.length ? conflictingFields.join(', ') : 'metadata';
  return {
    conflictingFields,
    summary: `conflicting ${fieldsText}: ${labels.join(', ')}`,
  };
}

// ---------------------------------------------------------------------------
// Task 016: Fail-closed backup hardware revision & identity comparison
// ---------------------------------------------------------------------------

export interface BackupHardwareIdentity {
  boardId?: number | null;
  px4BoardId?: number | null;
  hardwareRevision?: string | number | null;
  model?: string | null;
  requiresRevisionConfirm?: boolean;
}

export interface BackupHardwareIdentityVerdict {
  ok: boolean;
  reason?: string;
  code?: 'board-mismatch' | 'px4-board-mismatch' | 'revision-mismatch' | 'model-mismatch' | 'identity-missing';
}

/**
 * Compares backup and live controller hardware identities, failing closed when
 * a recorded revision/model/board differs OR when required identity evidence
 * is absent on the live controller.
 */
export function evaluateBackupHardwareIdentity(
  backup: BackupHardwareIdentity,
  live: BackupHardwareIdentity | undefined,
): BackupHardwareIdentityVerdict {
  const norm = (v: string | number | null | undefined) =>
    v === null || v === undefined ? '' : String(v).trim().toLowerCase().replace(/[^a-z0-9.]+/g, '');

  const hasExpectedBoard = backup.boardId !== undefined && backup.boardId !== null;
  const hasExpectedPx4 = backup.px4BoardId !== undefined && backup.px4BoardId !== null;
  const hasExpectedRev = backup.hardwareRevision !== undefined && backup.hardwareRevision !== null && norm(backup.hardwareRevision) !== '';
  const hasExpectedModel = backup.model !== undefined && backup.model !== null && norm(backup.model) !== '';

  if (backup.requiresRevisionConfirm && (!hasExpectedRev || !live || live.hardwareRevision === undefined || live.hardwareRevision === null || norm(live.hardwareRevision) === '')) {
    return {
      ok: false,
      code: 'identity-missing',
      reason: 'Hardware revision evidence is missing on the backup or live controller for a board that requires revision confirmation.',
    };
  }
  if (hasExpectedBoard) {
    if (live?.boardId === undefined || live.boardId === null) {
      return {
        ok: false,
        code: 'identity-missing',
        reason: `Backup records board ID '${backup.boardId}', but the live controller did not report a board ID.`,
      };
    }
    if (live.boardId !== backup.boardId) {
      return {
        ok: false,
        code: 'board-mismatch',
        reason: `Live controller board ID '${live.boardId}' does not match the backup board ID '${backup.boardId}'.`,
      };
    }
  }
  if (hasExpectedPx4) {
    if (live?.px4BoardId === undefined || live.px4BoardId === null) {
      return {
        ok: false,
        code: 'identity-missing',
        reason: `Backup records PX4 board ID '${backup.px4BoardId}', but the live controller did not report a PX4 board ID.`,
      };
    }
    if (live.px4BoardId !== backup.px4BoardId) {
      return {
        ok: false,
        code: 'px4-board-mismatch',
        reason: `Live controller PX4 board ID '${live.px4BoardId}' does not match the backup PX4 board ID '${backup.px4BoardId}'.`,
      };
    }
  }
  if (hasExpectedRev) {
    if (live?.hardwareRevision === undefined || live.hardwareRevision === null || norm(live.hardwareRevision) === '') {
      return {
        ok: false,
        code: 'identity-missing',
        reason: `Backup records hardware revision '${backup.hardwareRevision}', but the live controller did not report a hardware revision.`,
      };
    }
    if (norm(live.hardwareRevision) !== norm(backup.hardwareRevision)) {
      return {
        ok: false,
        code: 'revision-mismatch',
        reason: `Live controller hardware revision '${live.hardwareRevision}' does not match the backup hardware revision '${backup.hardwareRevision}'.`,
      };
    }
  }
  if (hasExpectedModel) {
    if (live?.model === undefined || live.model === null || norm(live.model) === '') {
      return {
        ok: false,
        code: 'identity-missing',
        reason: `Backup records hardware model '${backup.model}', but the live controller did not report a hardware model.`,
      };
    }
    if (norm(live.model) !== norm(backup.model)) {
      return {
        ok: false,
        code: 'model-mismatch',
        reason: `Live controller hardware model '${live.model}' does not match the backup hardware model '${backup.model}'.`,
      };
    }
  }
  return { ok: true };
}
