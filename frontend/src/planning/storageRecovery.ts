import { DfuTransport, digest, pointer, type DfuUsbDevice, type Restart } from './dfuse.ts';
import { BOARD_FLASH_PROFILES, type BoardFlashProfile } from './hardwareProfiles.ts';

export type { BoardFlashProfile };

export const STM32_INTERNAL_BASE = 0x08000000;
export const STM32_QSPI_BASE = 0x90000000;
export const STM32_OSPI_BASE = 0x70000000;
const MAX_EXTERNAL_BYTES = 256 * 1024 * 1024;
const MAX_HEX_BYTES = 16 * 1024 * 1024;

export type StorageKind =
  | 'internal-single-bank'
  | 'internal-dual-bank'
  | 'external-qspi-dfu'
  | 'external-ospi-dfu'
  | 'external-spi-dfu'
  | 'blocked-system';

export type BankTopology =
  | 'single-bank'
  | 'dual-bank-f4-2m'
  | 'dual-bank-f7-2m'
  | 'dual-bank-h7-2m'
  | 'external-linear'
  | 'system-blocked';

export interface DfuStorageSector {
  address: number;
  bytes: number;
  perm: string;
}

export interface DfuStorageRegion {
  interfaceNumber: number;
  alternate: number;
  name: string;
  rawDescriptor: string;
  kind: StorageKind;
  bankTopology: BankTopology;
  baseAddress: number;
  size: number;
  sectors: DfuStorageSector[];
  readable: boolean;
  erasable: boolean;
  writable: boolean;
  protectedFlags: string[];
  bankSummary?: {
    bankCount: 1 | 2;
    bank1Range: [number, number];
    bank2Range?: [number, number];
    bank1Sectors: number;
    bank2Sectors?: number;
  };
  blockReason?: string;
}

export interface DfuStorageDetection {
  internal: DfuStorageRegion[];
  external: DfuStorageRegion[];
  blocked: DfuStorageRegion[];
  hasDualBank: boolean;
  hasExternalFlash: boolean;
  summary: string;
}

export interface ReservedRange {
  destination: 'internal' | 'external';
  startAddress: number;
  endAddress: number;
  label: string;
}

export interface MandatoryFlashProtection {
  /** Verified processor geometry the detection matched. */
  processor: string;
  /** Exact reviewed board profile resolved for this layout. */
  board: BoardFlashProfile;
  /** All reviewed board candidates for this geometry (for UI display). */
  candidates: BoardFlashProfile[];
  /** Mandatory reserved ranges derived from the board profile. */
  reserved: ReservedRange[];
  /** Bootloader reservation size in KiB (the board's application offset). */
  bootloaderKiB: number;
}

/** Operator-confirmed exact board (and revision, when the profile requires it). */
export interface BoardSelection {
  boardId: string;
  revision?: string;
}

/**
 * Mandatory flash protection for a detected DFU layout, resolved against
 * the reviewed board profiles from the hardware compatibility database:
 * the exact board's application offset (bootloader region) and any
 * manufacturer-reserved tail are protected. Ambiguous geometries (several
 * reviewed boards share one flash geometry) require an operator-confirmed
 * board selection; layouts matching no reviewed board are blocked rather
 * than guessed at with a hand-entered reservation.
 */
export function mandatoryFlashProtection(
  detection: DfuStorageDetection,
  selection?: BoardSelection,
): MandatoryFlashProtection | { error: string; candidates?: BoardFlashProfile[] } {
  const region = detection.internal.find((r) => r.baseAddress === STM32_INTERNAL_BASE);
  if (!region) {
    return { error: 'No internal flash region at 0x08000000 was detected; the memory layout cannot be verified, so programming is blocked.' };
  }
  if (!region.readable || !region.erasable || !region.writable || region.protectedFlags.length > 0) {
    return { error: `Internal flash region "${region.name}" is not fully programmable (${region.blockReason ?? 'protection active'}); programming is blocked.` };
  }
  const sectors = [...region.sectors].sort((a, b) => a.address - b.address);
  if (!sectors.length || sectors[0]!.address !== STM32_INTERNAL_BASE) {
    return { error: 'Internal flash sector map does not start at 0x08000000; the memory layout cannot be verified, so programming is blocked.' };
  }
  // Total physical capacity from the detected sector maps themselves.
  // A dual-bank region's sector list already spans BOTH banks (region.size
  // is the combined total), so banks must never be multiplied in again.
  const flashBytes = detection.internal.reduce(
    (sum, r) => sum + r.sectors.reduce((a, s) => a + s.bytes, 0),
    0,
  );
  const firstSectorBytes = sectors[0]!.bytes;
  const candidates = BOARD_FLASH_PROFILES.filter(
    (b) => b.flashBytes === flashBytes && b.firstSectorBytes === firstSectorBytes,
  );
  if (!candidates.length) {
    return {
      error: `Flash geometry (${flashBytes} bytes, first sector ${firstSectorBytes} bytes) matches no reviewed board profile; mandatory bootloader protection cannot be established, so programming is blocked.`,
    };
  }
  let board: BoardFlashProfile | undefined;
  if (selection?.boardId) {
    board = candidates.find((b) => b.id === selection.boardId);
    if (!board) {
      return {
        error: `Selected board '${selection.boardId}' is not a reviewed profile for this flash geometry; programming is blocked.`,
        candidates,
      };
    }
    if (board.requiresRevisionConfirm && !selection.revision) {
      return {
        error: `Board ${board.manufacturer} ${board.model} requires hardware revision confirmation before programming.`,
        candidates: [board],
      };
    }
    if (selection.revision && !board.revisions.includes(selection.revision)) {
      return {
        error: `Revision '${selection.revision}' is not a reviewed revision of ${board.model}; programming is blocked.`,
        candidates: [board],
      };
    }
  } else if (candidates.length === 1) {
    board = candidates[0];
    // A profile that mandates revision confirmation requires it even when it
    // lists a single revision (e.g. CubeBlack): the operator must confirm the
    // printed model/revision; geometry alone never auto-accepts the board.
    if (board!.requiresRevisionConfirm) {
      return {
        error: `Board ${board!.manufacturer} ${board!.model} requires hardware revision confirmation before programming.`,
        candidates,
      };
    }
  } else {
    return {
      error: `Ambiguous flash geometry: ${candidates.length} reviewed boards share this layout (${flashBytes} bytes, first sector ${firstSectorBytes} bytes). Select the exact printed model and revision to continue; programming is blocked until then.`,
      candidates,
    };
  }
  const bootloaderKiB = board!.appOffset / 1024;
  const reserved: ReservedRange[] = [{
    destination: 'internal',
    startAddress: STM32_INTERNAL_BASE,
    endAddress: STM32_INTERNAL_BASE + board!.appOffset,
    label: `Mandatory bootloader protection (${board!.manufacturer} ${board!.model}, ${board!.processor}, first ${bootloaderKiB} KiB from verified hardware profile)`,
  }];
  if (board!.reservedTailBytes) {
    reserved.push({
      destination: 'internal',
      startAddress: STM32_INTERNAL_BASE + flashBytes - board!.reservedTailBytes,
      endAddress: STM32_INTERNAL_BASE + flashBytes,
      label: `Mandatory manufacturer-reserved tail protection (${board!.manufacturer} ${board!.model}, last ${board!.reservedTailBytes / 1024} KiB from verified hardware profile)`,
    });
  }
  return {
    processor: board!.processor,
    board: board!,
    candidates,
    bootloaderKiB,
    reserved,
  };
}

export interface MultiRegionPayload {
  id: string;
  destination: 'internal' | 'external';
  alternate?: number;
  address: number;
  size: number;
  bytes: Uint8Array<ArrayBuffer>;
  sha256: string;
  /**
   * Defined byte runs relative to `address` (sparse HEX gaps excluded).
   * Execution overlays ONLY these runs onto the device backup, preserving
   * original controller contents in address gaps. Absent = whole span defined.
   */
  segments?: { offset: number; bytes: Uint8Array }[];
}

/** Defined runs of a payload: sparse segments when recorded, else the whole span. */
export function payloadDefinedRuns(payload: MultiRegionPayload): { offset: number; bytes: Uint8Array }[] {
  return payload.segments?.length ? payload.segments : [{ offset: 0, bytes: payload.bytes }];
}

export interface PlannedRegion {
  region: DfuStorageRegion;
  /** Merged payload (template with 0xFF gaps); execution overlays `payloads` onto the verified device backup. */
  payload: MultiRegionPayload;
  /** Every original payload merged into this entry (shared erase sectors are programmed once, together). */
  payloads: MultiRegionPayload[];
  adapter: DfuStorageAdapter;
  affectedSectors: DfuStorageSector[];
  /** Template bytes (0xFF outside payloads); execution replaces gaps with backed-up device contents before writing. */
  expectedBytes: Uint8Array<ArrayBuffer>;
}

export type RegionStateStatus = 'pending' | 'backed-up' | 'erased' | 'written' | 'verified' | 'failed';

export interface RegionOutcome {
  regionId: string;
  regionName: string;
  destination: 'internal' | 'external';
  address: number;
  size: number;
  status: RegionStateStatus;
  backupHash?: string;
  /** True when the pre-erase backup was persisted via the onBackup hook before any erase. */
  backupPersisted?: boolean;
  /** True once any erase/write for this region has been issued; a phase-1 'failed' stays false. */
  flashModified?: boolean;
  verifiedHash?: string;
  error?: string;
}

export interface MultiRegionExecutionResult {
  overallStatus: 'complete-verified' | 'failed-before-erase' | 'partial-interrupted';
  regions: RegionOutcome[];
  restart?: Restart;
  recoveryGuidance: string;
}

export interface DfuStorageAdapter {
  readonly kind: StorageKind;
  readonly label: string;
  readonly programOrder: number; // lower executes first (external before internal)
  validate(
    region: DfuStorageRegion,
    payload: MultiRegionPayload,
    reserved: ReservedRange[],
  ): { ok: boolean; errors: string[]; affectedSectors: DfuStorageSector[] };
}

const DFU_PERM: Record<string, { r: boolean; e: boolean; w: boolean; label: string }> = {
  a: { r: true, e: false, w: false, label: 'read-only' },
  b: { r: false, e: true, w: false, label: 'erase-only' },
  c: { r: false, e: false, w: true, label: 'write-only' },
  d: { r: true, e: true, w: false, label: 'read+erase only' },
  e: { r: true, e: false, w: true, label: 'read+write only' },
  f: { r: false, e: true, w: true, label: 'erase+write only (possible RDP)' },
  g: { r: true, e: true, w: true, label: 'read+erase+write' },
};

function isSystemName(name: string, baseAddress: number): boolean {
  if (/option\s*bytes|otp|device\s*feature|system\s*memory|config|uid/i.test(name)) return true;
  return baseAddress >= 0x1ff00000 && baseAddress < 0x20000000;
}

function classifyInternal(
  baseAddress: number,
  sectors: DfuStorageSector[],
  totalSize: number,
  groupSpec: string,
): { kind: StorageKind; bankTopology: BankTopology; bankSummary: DfuStorageRegion['bankSummary'] } {
  const unit = sectors[0]?.bytes ?? 0;
  const f4Dual =
    unit === 16384 &&
    sectors.length === 24 &&
    totalSize === 2 * 1024 * 1024 &&
    sectors.every((s, i) => s.bytes === unit * (i % 12 < 4 ? 1 : i % 12 === 4 ? 4 : 8));
  if (f4Dual) {
    return {
      kind: 'internal-dual-bank',
      bankTopology: 'dual-bank-f4-2m',
      bankSummary: {
        bankCount: 2,
        bank1Range: [baseAddress, baseAddress + 1024 * 1024],
        bank2Range: [baseAddress + 1024 * 1024, baseAddress + 2 * 1024 * 1024],
        bank1Sectors: 12,
        bank2Sectors: 12,
      },
    };
  }
  const f7Dual =
    unit === 32768 &&
    sectors.length === 16 &&
    totalSize === 2 * 1024 * 1024 &&
    sectors.every((s, i) => s.bytes === unit * (i % 8 < 4 ? 1 : i % 8 === 4 ? 4 : 8));
  if (f7Dual) {
    return {
      kind: 'internal-dual-bank',
      bankTopology: 'dual-bank-f7-2m',
      bankSummary: {
        bankCount: 2,
        bank1Range: [baseAddress, baseAddress + 1024 * 1024],
        bank2Range: [baseAddress + 1024 * 1024, baseAddress + 2 * 1024 * 1024],
        bank1Sectors: 8,
        bank2Sectors: 8,
      },
    };
  }
  const h7Dual =
    unit === 131072 &&
    sectors.length === 16 &&
    totalSize === 2 * 1024 * 1024 &&
    groupSpec.includes(',') &&
    sectors.every((s) => s.bytes === 131072);
  if (h7Dual) {
    return {
      kind: 'internal-dual-bank',
      bankTopology: 'dual-bank-h7-2m',
      bankSummary: {
        bankCount: 2,
        bank1Range: [baseAddress, baseAddress + 1024 * 1024],
        bank2Range: [baseAddress + 1024 * 1024, baseAddress + 2 * 1024 * 1024],
        bank1Sectors: 8,
        bank2Sectors: 8,
      },
    };
  }
  return {
    kind: 'internal-single-bank',
    bankTopology: 'single-bank',
    bankSummary: {
      bankCount: 1,
      bank1Range: [baseAddress, baseAddress + totalSize],
      bank1Sectors: sectors.length,
    },
  };
}

export function parseDfuAlternateDescriptor(
  interfaceNumber: number,
  alternate: number,
  rawDescriptor: string,
): DfuStorageRegion {
  const trimmed = rawDescriptor?.trim() ?? '';
  const match = /^@([^/]+?)\s*\/(0x[\da-f]+)\/(.+)$/i.exec(trimmed);
  if (!match) {
    return {
      interfaceNumber,
      alternate,
      name: trimmed || `Alternate ${alternate}`,
      rawDescriptor: trimmed,
      kind: 'blocked-system',
      bankTopology: 'system-blocked',
      baseAddress: 0,
      size: 0,
      sectors: [],
      readable: false,
      erasable: false,
      writable: false,
      protectedFlags: ['malformed descriptor'],
      blockReason: `Unrecognized DFU descriptor: ${trimmed || '(empty)'}`,
    };
  }
  const name = match[1]!.trim();
  const baseAddress = Number.parseInt(match[2]!, 16);
  const groupSpec = match[3]!.trim();
  const sectors: DfuStorageSector[] = [];
  const protectedFlags: string[] = [];
  let cursor = baseAddress;
  let allR = true;
  let allE = true;
  let allW = true;

  for (const raw of groupSpec.split(',')) {
    const part = /^\s*(\d{1,5})\*(\d{1,4})(B|K|M)([a-g])\s*$/i.exec(raw);
    if (!part) {
      return {
        interfaceNumber,
        alternate,
        name,
        rawDescriptor: trimmed,
        kind: 'blocked-system',
        bankTopology: 'system-blocked',
        baseAddress,
        size: 0,
        sectors: [],
        readable: false,
        erasable: false,
        writable: false,
        protectedFlags: [`invalid group: ${raw.trim()}`],
        blockReason: `Unsupported sector syntax in ${name}: ${raw.trim()}`,
      };
    }
    const count = Number(part[1]);
    const scale = part[3]!.toUpperCase() === 'M' ? 1024 * 1024 : part[3]!.toUpperCase() === 'K' ? 1024 : 1;
    const bytes = Number(part[2]) * scale;
    const perm = part[4]!.toLowerCase();
    const info = DFU_PERM[perm]!;
    if (!info.r) allR = false;
    if (!info.e) allE = false;
    if (!info.w) allW = false;
    if (perm !== 'g') protectedFlags.push(`${count}*${part[2]}${part[3]}${perm} (${info.label})`);
    for (let i = 0; i < count; i++) {
      sectors.push({ address: cursor, bytes, perm });
      cursor += bytes;
    }
  }
  const size = cursor - baseAddress;
  if (isSystemName(name, baseAddress)) {
    return {
      interfaceNumber,
      alternate,
      name,
      rawDescriptor: trimmed,
      kind: 'blocked-system',
      bankTopology: 'system-blocked',
      baseAddress,
      size,
      sectors,
      readable: allR,
      erasable: false,
      writable: false,
      protectedFlags,
      blockReason: `${name} is a protected system region and cannot be erased or written during recovery.`,
    };
  }
  if (/^internal\s*flash/i.test(name) && baseAddress === STM32_INTERNAL_BASE) {
    const cls = classifyInternal(baseAddress, sectors, size, groupSpec);
    return {
      interfaceNumber,
      alternate,
      name,
      rawDescriptor: trimmed,
      kind: cls.kind,
      bankTopology: cls.bankTopology,
      baseAddress,
      size,
      sectors,
      readable: allR,
      erasable: allE,
      writable: allW,
      protectedFlags,
      bankSummary: cls.bankSummary,
      ...(protectedFlags.length ? { blockReason: `Protection active (${protectedFlags.join('; ')}).` } : {}),
    };
  }
  if (
    /(external|quad\s*spi|qspi|octo\s*spi|ospi|spi|nor)\s*flash/i.test(name) ||
    baseAddress === STM32_QSPI_BASE ||
    baseAddress === STM32_OSPI_BASE
  ) {
    const kind: StorageKind = /octo\s*spi|ospi/i.test(name) || baseAddress === STM32_OSPI_BASE
      ? 'external-ospi-dfu'
      : /quad\s*spi|qspi/i.test(name) || baseAddress === STM32_QSPI_BASE
        ? 'external-qspi-dfu'
        : 'external-spi-dfu';
    return {
      interfaceNumber,
      alternate,
      name,
      rawDescriptor: trimmed,
      kind,
      bankTopology: 'external-linear',
      baseAddress,
      size,
      sectors,
      readable: allR,
      erasable: allE,
      writable: allW,
      protectedFlags,
      ...(protectedFlags.length ? { blockReason: `External protection active (${protectedFlags.join('; ')}).` } : {}),
    };
  }
  return {
    interfaceNumber,
    alternate,
    name,
    rawDescriptor: trimmed,
    kind: 'blocked-system',
    bankTopology: 'system-blocked',
    baseAddress,
    size,
    sectors,
    readable: allR,
    erasable: false,
    writable: false,
    protectedFlags,
    blockReason: `Unrecognized storage region "${name}" at 0x${baseAddress.toString(16)}.`,
  };
}

export function detectDfuStorageLayout(
  interfaces: Array<{
    interfaceNumber: number;
    alternates: Array<{
      alternateSetting: number;
      interfaceClass: number;
      interfaceSubclass: number;
      interfaceProtocol: number;
      interfaceName?: string;
    }>;
  }>,
): DfuStorageDetection {
  const internal: DfuStorageRegion[] = [];
  const external: DfuStorageRegion[] = [];
  const blocked: DfuStorageRegion[] = [];
  for (const iface of interfaces) {
    for (const alt of iface.alternates) {
      if (alt.interfaceClass !== 254 || alt.interfaceSubclass !== 1 || alt.interfaceProtocol !== 2) continue;
      const parsed = parseDfuAlternateDescriptor(iface.interfaceNumber, alt.alternateSetting, alt.interfaceName ?? '');
      if (parsed.kind === 'blocked-system' || parsed.blockReason) blocked.push(parsed);
      else if (parsed.kind === 'internal-single-bank' || parsed.kind === 'internal-dual-bank') internal.push(parsed);
      else external.push(parsed);
    }
  }
  const hasDualBank = internal.some((r) => r.kind === 'internal-dual-bank');
  const hasExternalFlash = external.length > 0;
  const parts: string[] = [];
  if (internal.length) parts.push(`Internal ${internal[0]!.size / 1024} KiB (${internal[0]!.bankTopology})`);
  if (external.length) parts.push(`External: ${external.map((r) => `${r.name} ${r.size / 1024} KiB`).join(', ')}`);
  if (blocked.length) parts.push(`${blocked.length} protected/system region(s) blocked`);
  return {
    internal,
    external,
    blocked,
    hasDualBank,
    hasExternalFlash,
    summary: parts.length ? parts.join(' · ') : 'No supported DFU storage regions detected.',
  };
}

function validateBounds(
  region: DfuStorageRegion,
  payload: MultiRegionPayload,
  reserved: ReservedRange[],
  expectedDest: 'internal' | 'external',
) {
  const errors: string[] = [];
  if (payload.destination !== expectedDest) {
    errors.push(`Destination mismatch (${payload.destination} vs ${expectedDest}).`);
  }
  if (!region.readable || !region.erasable || !region.writable || region.protectedFlags.length > 0) {
    errors.push(region.blockReason ?? `${region.name} is not readable/erasable/writable.`);
  }
  const end = payload.address + payload.size;
  if (payload.size <= 0 || payload.bytes.length !== payload.size) {
    errors.push(`Invalid payload length for ${region.name}.`);
  }
  if (payload.address < region.baseAddress || end > region.baseAddress + region.size) {
    errors.push(
      `Payload 0x${payload.address.toString(16)}–0x${(end - 1).toString(16)} exceeds ${region.name} capacity (${region.size} bytes).`,
    );
  }
  const affectedSectors = region.sectors.filter((s) => s.address < end && s.address + s.bytes > payload.address);
  if (!affectedSectors.length && !errors.length) {
    errors.push(`Payload maps to no erase sectors in ${region.name}.`);
  }
  for (const r of reserved) {
    if (r.destination !== expectedDest) continue;
    if (affectedSectors.some((s) => s.address < r.endAddress && s.address + s.bytes > r.startAddress)) {
      errors.push(`Erase/write overlaps reserved region "${r.label}" (0x${r.startAddress.toString(16)}–0x${(r.endAddress - 1).toString(16)}).`);
    }
  }
  return { errors, affectedSectors };
}

export class InternalSingleBankDfuAdapter implements DfuStorageAdapter {
  readonly kind = 'internal-single-bank' as const;
  readonly label = 'Internal single-bank flash';
  readonly programOrder = 20;
  validate(region: DfuStorageRegion, payload: MultiRegionPayload, reserved: ReservedRange[]) {
    const { errors, affectedSectors } = validateBounds(region, payload, reserved, 'internal');
    if (region.kind !== this.kind) errors.push(`Expected single-bank internal flash, got ${region.kind}.`);
    return { ok: errors.length === 0, errors, affectedSectors };
  }
}

export class InternalDualBankDfuAdapter implements DfuStorageAdapter {
  readonly kind = 'internal-dual-bank' as const;
  readonly label = 'Internal dual-bank flash';
  readonly programOrder = 20;
  validate(region: DfuStorageRegion, payload: MultiRegionPayload, reserved: ReservedRange[]) {
    const { errors, affectedSectors } = validateBounds(region, payload, reserved, 'internal');
    if (region.kind !== this.kind || region.bankSummary?.bankCount !== 2) {
      errors.push(`Expected dual-bank internal flash, got ${region.kind}.`);
    }
    return { ok: errors.length === 0, errors, affectedSectors };
  }
}

export class ExternalFlashDfuAdapter implements DfuStorageAdapter {
  readonly kind: 'external-qspi-dfu' | 'external-ospi-dfu' | 'external-spi-dfu';
  readonly label: string;
  readonly programOrder = 10;
  constructor(kind: 'external-qspi-dfu' | 'external-ospi-dfu' | 'external-spi-dfu') {
    this.kind = kind;
    this.label =
      kind === 'external-ospi-dfu'
        ? 'External OSPI DFU flash'
        : kind === 'external-qspi-dfu'
          ? 'External QSPI DFU flash'
          : 'External SPI/NOR DFU flash';
  }
  validate(region: DfuStorageRegion, payload: MultiRegionPayload, reserved: ReservedRange[]) {
    const { errors, affectedSectors } = validateBounds(region, payload, reserved, 'external');
    if (region.kind !== this.kind) errors.push(`Expected ${this.kind}, got ${region.kind}.`);
    if (region.size > MAX_EXTERNAL_BYTES) errors.push(`External flash exceeds ${MAX_EXTERNAL_BYTES} byte safety cap.`);
    if (affectedSectors.length > 0 && payload.address !== affectedSectors[0]!.address) {
      errors.push(
        `External payload start 0x${payload.address.toString(16)} must align to sector start 0x${affectedSectors[0]!.address.toString(16)}.`,
      );
    }
    return { ok: errors.length === 0, errors, affectedSectors };
  }
}

export type RecoveryMethod = 'single-region' | 'multi-region' | 'blocked';

export interface RecoveryMethodSelection {
  method: RecoveryMethod;
  reasons: string[];
}

/**
 * Automatically selects the recovery method from the verified detected layout and
 * the parsed package, before any erase:
 * - 'blocked' when no writable region exists, the package is empty, or a payload
 *   targets blocked/unsupported storage;
 * - 'multi-region' when external flash, dual-bank internal flash, multiple payloads,
 *   or a payload spanning both banks is involved (per-region adapters then validate,
 *   program external-before-internal, and verify every region);
 * - 'single-region' only for one internal single-bank payload on a single-bank region.
 */
export function selectRecoveryMethod(
  detection: DfuStorageDetection,
  payloads: readonly MultiRegionPayload[],
): RecoveryMethodSelection {
  const writable = [...detection.internal, ...detection.external];
  if (!payloads.length) {
    return { method: 'blocked', reasons: ['No firmware payload supplied.'] };
  }
  if (!writable.length) {
    return {
      method: 'blocked',
      reasons: ['No readable, erasable, writable DFU storage region detected. Unsupported memory layout — recovery blocked.'],
    };
  }
  for (const payload of payloads) {
    const blockedHit = detection.blocked.find(
      (b) => payload.address >= b.baseAddress && payload.address < b.baseAddress + b.size,
    );
    if (blockedHit) {
      return { method: 'blocked', reasons: [`Payload ${payload.id} targets blocked storage "${blockedHit.name}": ${blockedHit.blockReason}`] };
    }
    const routed = writable.some(
      (r) => payload.address >= r.baseAddress && payload.address < r.baseAddress + r.size &&
        ((payload.destination === 'internal') === (r.kind === 'internal-single-bank' || r.kind === 'internal-dual-bank')),
    );
    if (!routed) {
      return { method: 'blocked', reasons: [`No supported ${payload.destination} storage region detected for payload ${payload.id}.`] };
    }
  }

  const reasons: string[] = [];
  if (detection.hasExternalFlash) reasons.push('External flash detected — multi-region programming (external first, internal last) required.');
  if (detection.hasDualBank) reasons.push('Dual-bank internal flash detected — bank-aware multi-region validation required.');
  if (payloads.length > 1) reasons.push(`${payloads.length} payload regions supplied — each validated and verified independently.`);
  if (payloads.some((p) => p.destination === 'external')) reasons.push('Package contains an external-flash payload.');
  const spansBanks = detection.internal.some((r) => {
    const bank2 = r.bankSummary?.bank2Range;
    if (!bank2) return false;
    return payloads.some(
      (p) => p.destination === 'internal' && p.address < bank2[1] && p.address + p.size > bank2[0],
    );
  });
  if (spansBanks) reasons.push('Internal payload spans both flash banks — dual-bank handling required.');

  if (reasons.length) return { method: 'multi-region', reasons };
  return {
    method: 'single-region',
    reasons: ['Single internal single-bank region and one internal payload — single-region application flow applies.'],
  };
}

export function selectDfuStorageAdapter(region: DfuStorageRegion): DfuStorageAdapter {
  if (region.kind === 'internal-single-bank') return new InternalSingleBankDfuAdapter();
  if (region.kind === 'internal-dual-bank') return new InternalDualBankDfuAdapter();
  if (region.kind === 'external-qspi-dfu' || region.kind === 'external-ospi-dfu' || region.kind === 'external-spi-dfu') {
    return new ExternalFlashDfuAdapter(region.kind);
  }
  throw Error(region.blockReason ?? `Unsupported DFU region: ${region.name}`);
}

function destinationForAddress(addr: number): 'internal' | 'external' {
  if (addr >= 0x1ff00000 && addr < 0x20000000) throw Error(`Option bytes / OTP address 0x${addr.toString(16)} is blocked.`);
  if (addr >= STM32_INTERNAL_BASE && addr < STM32_INTERNAL_BASE + 16 * 1024 * 1024) return 'internal';
  if (
    (addr >= STM32_QSPI_BASE && addr < STM32_QSPI_BASE + MAX_EXTERNAL_BYTES) ||
    (addr >= STM32_OSPI_BASE && addr < STM32_OSPI_BASE + MAX_EXTERNAL_BYTES) ||
    (addr >= 0x60000000 && addr < 0x70000000)
  ) {
    return 'external';
  }
  throw Error(`Unsupported memory address 0x${addr.toString(16)}.`);
}

export async function parseMultiRegionHex(file: Uint8Array): Promise<MultiRegionPayload[]> {
  if (!file.length || file.length > MAX_HEX_BYTES || file.some((b) => b > 127)) {
    throw Error('Expected an ASCII Intel HEX file up to 16 MB.');
  }
  let base = 0;
  let done = false;
  const segments: Array<{ addr: number; data: Uint8Array }> = [];
  const text = new TextDecoder('ascii').decode(file).trimEnd();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (done || !/^:(?:[\da-f]{2}){5,260}$/i.test(line)) throw Error('Invalid Intel HEX record.');
    const rec = new Uint8Array((line.length - 1) / 2);
    let sum = 0;
    for (let i = 0; i < rec.length; i++) {
      rec[i] = Number.parseInt(line.slice(1 + 2 * i, 3 + 2 * i), 16);
      sum += rec[i]!;
    }
    const len = rec[0]!;
    const view = new DataView(rec.buffer);
    const addr16 = view.getUint16(1);
    const type = rec[3]!;
    if (len + 5 !== rec.length || sum % 256 || (type !== 0 && addr16 !== 0)) {
      throw Error('Invalid Intel HEX checksum, length, or address.');
    }
    if (type === 4 && len === 2) base = view.getUint16(4) * 65536;
    else if (type === 1 && len === 0) done = true;
    else if (type === 0 && len > 0 && addr16 + len <= 65536) {
      const addr = (base + addr16) >>> 0;
      destinationForAddress(addr);
      destinationForAddress(addr + len - 1);
      segments.push({ addr, data: rec.slice(4, 4 + len) });
    } else if (type !== 5) {
      throw Error(`Unsupported Intel HEX record type ${type}.`);
    }
  }
  if (!done || !segments.length) throw Error('Intel HEX is empty or missing EOF record.');

  const buckets = new Map<'internal' | 'external', Array<{ addr: number; data: Uint8Array }>>();
  for (const seg of segments) {
    const dest = destinationForAddress(seg.addr);
    const list = buckets.get(dest) ?? [];
    list.push(seg);
    buckets.set(dest, list);
  }
  const out: MultiRegionPayload[] = [];
  for (const [destination, list] of buckets) {
    list.sort((a, b) => a.addr - b.addr);
    for (let i = 1; i < list.length; i++) {
      if (list[i - 1]!.addr + list[i - 1]!.data.length > list[i]!.addr) {
        throw Error(`Overlapping Intel HEX records in ${destination} region.`);
      }
    }
    const start = list[0]!.addr;
    const end = list.at(-1)!.addr + list.at(-1)!.data.length;
    const bytes = new Uint8Array(end - start).fill(0xff) as Uint8Array<ArrayBuffer>;
    for (const seg of list) bytes.set(seg.data, seg.addr - start);
    // Sparse gaps stay undefined: execution must preserve the controller's
    // original bytes there instead of writing the 0xFF template fill.
    const segments: { offset: number; bytes: Uint8Array }[] = [];
    for (const seg of list) {
      const offset = seg.addr - start;
      const last = segments.at(-1);
      if (last && last.offset + last.bytes.length === offset) {
        const joined = new Uint8Array(last.bytes.length + seg.data.length);
        joined.set(last.bytes);
        joined.set(seg.data, last.bytes.length);
        segments[segments.length - 1] = { offset: last.offset, bytes: joined };
      } else {
        segments.push({ offset, bytes: seg.data });
      }
    }
    out.push({
      id: `${destination}@0x${start.toString(16)}`,
      destination,
      address: start,
      size: bytes.length,
      bytes,
      sha256: await digest(bytes),
      ...(segments.length !== 1 || segments[0]!.offset !== 0 || segments[0]!.bytes.length !== bytes.length
        ? { segments }
        : {}),
    });
  }
  return out;
}

export async function parseMultiRegionDfuSe(file: Uint8Array): Promise<MultiRegionPayload[]> {
  const end = file.length - 16;
  if (end <= 11 || new TextDecoder('ascii').decode(file.subarray(0, 5)) !== 'DfuSe') {
    throw Error('Expected a valid DfuSe (.dfu) file.');
  }
  if (new TextDecoder('ascii').decode(file.subarray(end + 8, end + 11)) !== 'UFD' || file[end + 11] !== 16) {
    throw Error('Invalid DfuSe suffix.');
  }
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file[5] !== 1 || view.getUint32(6, true) !== end || file[10]! === 0) {
    throw Error('Invalid DfuSe prefix.');
  }
  const out: MultiRegionPayload[] = [];
  let pos = 11;
  for (let n = 0; n < file[10]!; n++) {
    if (pos + 274 > end || new TextDecoder('ascii').decode(file.subarray(pos, pos + 6)) !== 'Target') {
      throw Error('Invalid DfuSe target header.');
    }
    const alternate = file[pos + 6]!;
    const targetSize = view.getUint32(pos + 266, true);
    const count = view.getUint32(pos + 270, true);
    pos += 274;
    const limit = pos + targetSize;
    if (limit > end || count === 0) throw Error('Invalid DfuSe target element count/size.');
    for (let i = 0; i < count; i++) {
      if (pos + 8 > limit) throw Error('Truncated DfuSe element.');
      const address = view.getUint32(pos, true);
      const size = view.getUint32(pos + 4, true);
      pos += 8;
      if (size === 0 || pos + size > limit) throw Error('Invalid DfuSe element bounds.');
      const destination = destinationForAddress(address);
      destinationForAddress(address + size - 1);
      if (out.some((o) => o.alternate === alternate && address < o.address + o.size && o.address < address + size)) {
        throw Error('Overlapping DfuSe regions.');
      }
      const bytes = file.slice(pos, pos + size) as Uint8Array<ArrayBuffer>;
      out.push({
        id: `${destination}-alt${alternate}@0x${address.toString(16)}`,
        destination,
        alternate,
        address,
        size,
        bytes,
        sha256: await digest(bytes),
      });
      pos += size;
    }
    if (pos !== limit) throw Error('DfuSe target size mismatch.');
  }
  if (pos !== end) throw Error('Unexpected DfuSe trailing bytes.');
  return out;
}

/** Reserved ranges must fit the detected hardware layout: inside a writable
 * region, aligned to erase-sector boundaries, so protecting them can never
 * silently shift onto unrelated flash. */
function validateReservedRanges(
  detection: DfuStorageDetection,
  reserved: ReservedRange[],
  errors: string[],
): void {
  const writable = [...detection.internal, ...detection.external];
  for (const r of reserved) {
    if (r.endAddress <= r.startAddress) {
      errors.push(`Reserved region "${r.label}" is empty or inverted.`);
      continue;
    }
    const region = writable.find(
      (w) => w.baseAddress <= r.startAddress && r.endAddress <= w.baseAddress + w.size &&
        ((r.destination === 'internal') === (w.kind === 'internal-single-bank' || w.kind === 'internal-dual-bank')),
    );
    if (!region) {
      errors.push(`Reserved region "${r.label}" (0x${r.startAddress.toString(16)}–0x${(r.endAddress - 1).toString(16)}) does not fit any detected ${r.destination} storage region.`);
      continue;
    }
    if (r.startAddress !== region.baseAddress && !region.sectors.some((s) => s.address === r.startAddress)) {
      errors.push(`Reserved region "${r.label}" must start at the ${region.name} base or a sector boundary.`);
    }
    if (!region.sectors.some((s) => s.address + s.bytes === r.endAddress)) {
      errors.push(`Reserved region "${r.label}" must end on a ${region.name} sector boundary.`);
    }
  }
}

export function buildMultiRegionPlan(
  detection: DfuStorageDetection,
  payloads: MultiRegionPayload[],
  reserved: ReservedRange[] = [],
): { ok: boolean; plan: PlannedRegion[]; errors: string[] } {
  const errors: string[] = [];
  validateReservedRanges(detection, reserved, errors);
  const plan: PlannedRegion[] = [];
  const writable = [...detection.internal, ...detection.external];

  for (const payload of payloads) {
    const region = writable.find((r) => {
      if (payload.alternate !== undefined && r.alternate !== payload.alternate) return false;
      const isInt = r.kind === 'internal-single-bank' || r.kind === 'internal-dual-bank';
      if ((payload.destination === 'internal') !== isInt) return false;
      return payload.address >= r.baseAddress && payload.address < r.baseAddress + r.size;
    });
    if (!region) {
      const blocked = detection.blocked.find(
        (b) => payload.address >= b.baseAddress && payload.address < b.baseAddress + b.size,
      );
      errors.push(
        blocked
          ? `Region ${payload.id} targets blocked storage "${blocked.name}": ${blocked.blockReason}`
          : `No matching ${payload.destination} storage region detected for ${payload.id}.`,
      );
      continue;
    }
    const adapter = selectDfuStorageAdapter(region);
    const check = adapter.validate(region, payload, reserved);
    if (!check.ok) {
      errors.push(...check.errors.map((e) => `[${region.name}] ${e}`));
      continue;
    }
    const spanStart = check.affectedSectors[0]!.address;
    const spanEnd = check.affectedSectors.at(-1)!.address + check.affectedSectors.at(-1)!.bytes;
    const expectedBytes = new Uint8Array(spanEnd - spanStart).fill(0xff) as Uint8Array<ArrayBuffer>;
    expectedBytes.set(payload.bytes, payload.address - spanStart);
    plan.push({ region, payload, payloads: [payload], adapter, affectedSectors: check.affectedSectors, expectedBytes });
  }

  // Merge entries that share erase sectors in the same detected region:
  // programming them separately would erase the earlier payload's sector.
  // Overlapping payload bytes with different values are a hard error.
  const merged: PlannedRegion[] = [];
  const regionKey = (r: DfuStorageRegion) => `${r.interfaceNumber}/${r.alternate}/${r.baseAddress}/${r.name}`;
  const sorted = [...plan].sort((a, b) =>
    regionKey(a.region).localeCompare(regionKey(b.region)) || a.payload.address - b.payload.address);
  for (const entry of sorted) {
    const start = entry.affectedSectors[0]!.address;
    const end = entry.affectedSectors.at(-1)!.address + entry.affectedSectors.at(-1)!.bytes;
    const prev = merged.at(-1);
    const prevEnd = prev
      ? prev.affectedSectors.at(-1)!.address + prev.affectedSectors.at(-1)!.bytes
      : -1;
    if (!prev || regionKey(prev.region) !== regionKey(entry.region) || start > prevEnd) {
      merged.push(entry);
      continue;
    }
    const spanStart = prev.affectedSectors[0]!.address;
    const spanEnd = Math.max(prevEnd, end);
    const template = new Uint8Array(spanEnd - spanStart).fill(0xff) as Uint8Array<ArrayBuffer>;
    let conflict = false;
    for (const p of [...prev.payloads, ...entry.payloads]) {
      for (const run of payloadDefinedRuns(p)) {
        const off = p.address - spanStart + run.offset;
        for (let i = 0; i < run.bytes.length; i++) {
          const cur = template[off + i]!;
          const next = run.bytes[i]!;
          if (cur !== 0xff && cur !== next) conflict = true;
          template[off + i] = next;
        }
      }
    }
    if (conflict) {
      errors.push(`Payloads ${prev.payloads.map((p) => p.id).join(' + ')} and ${entry.payloads.map((p) => p.id).join(' + ')} disagree on shared flash bytes.`);
      continue;
    }
    const sectors = [...prev.affectedSectors, ...entry.affectedSectors]
      .filter((s, i, arr) => arr.findIndex((x) => x.address === s.address) === i)
      .sort((a, b) => a.address - b.address);
    const allPayloads = [...prev.payloads, ...entry.payloads];
    prev.payloads = allPayloads;
    prev.affectedSectors = sectors;
    prev.expectedBytes = template;
    prev.payload = {
      id: allPayloads.map((p) => p.id).join('+'),
      destination: prev.payload.destination,
      ...(prev.payload.alternate !== undefined ? { alternate: prev.payload.alternate } : {}),
      address: spanStart,
      size: template.length,
      bytes: template,
      sha256: prev.payload.sha256,
    };
  }

  // Manufacturer-documented sequence: external flash FIRST, internal flash LAST.
  merged.sort((a, b) => a.adapter.programOrder - b.adapter.programOrder || a.payload.address - b.payload.address);
  return { ok: errors.length === 0, plan: merged, errors };
}

function buildRecoveryGuidance(outcomes: RegionOutcome[]): {
  overallStatus: MultiRegionExecutionResult['overallStatus'];
  recoveryGuidance: string;
} {
  if (outcomes.length > 0 && outcomes.every((o) => o.status === 'verified')) {
    return {
      overallStatus: 'complete-verified',
      recoveryGuidance: 'All programmed regions passed full readback verification.',
    };
  }
  const modified = outcomes.some((o) => o.flashModified === true || ['erased', 'written', 'verified'].includes(o.status));
  const anyFailureAfterErase = outcomes.some((o) => o.status === 'erased' || o.status === 'written' || o.status === 'failed');
  if (!modified || !anyFailureAfterErase) {
    return {
      overallStatus: 'failed-before-erase',
      recoveryGuidance: 'No region was erased. Resolve the reported issue and retry safely.',
    };
  }
  const extTouched = outcomes.some((o) => o.destination === 'external' && o.status !== 'pending' && o.status !== 'backed-up');
  const intTouched = outcomes.some((o) => o.destination === 'internal' && o.status !== 'pending' && o.status !== 'backed-up');
  const failed = outcomes.filter((o) => o.status === 'failed').map((o) => `${o.regionName}: ${o.error || 'failed'}`);
  return {
    overallStatus: 'partial-interrupted',
    recoveryGuidance:
      'PARTIAL / INTERRUPTED INSTALLATION — DO NOT REBOOT OR DISCONNECT. ' +
      (extTouched && intTouched
        ? 'Both external and internal regions were modified. Keep DFU mode active and re-flash the complete multi-region package before restarting.'
        : extTouched
          ? 'External flash was modified before internal flash completed. Keep DFU mode active and re-flash the full package so both regions match.'
          : 'Internal flash write or verification failed. Keep DFU mode active and retry recovery with stable USB power.') +
      (failed.length ? ` Failed: ${failed.join('; ')}.` : ''),
  };
}

/**
 * Executes a validated multi-region DFU recovery sequence across separate alternates:
 * 1. Pre-backup EVERY affected region before ANY erase.
 * 2. Erase, write, and verify external flash regions FIRST.
 * 3. Erase, write (block 0 last for internal reset vector safety), internal flash LAST.
 * 4. Independently re-verify ALL programmed regions via full readback SHA-256.
 * 5. ONLY if every single region verified, call startVerified to exit DFU.
 * Any error marks partial-interrupted, blocks restart, and returns recovery guidance.
 */
export interface MultiRegionExecutionOptions {
  /**
   * Persist a pre-erase backup of one merged span and return its persisted
   * storage identifier. Awaited for EVERY span before ANY sector is erased;
   * a rejection or empty identifier aborts before erase. Backups are never
   * left only in memory.
   */
  onBackup?: (
    info: { regionName: string; destination: 'internal' | 'external'; address: number; size: number; sha256: string },
    bytes: Uint8Array,
  ) => Promise<string>;
  /**
   * Read back a persisted backup and confirm its digest. When provided, the
   * executor requires it to return true for every span before erasing.
   */
  verifyBackup?: (
    info: { regionName: string; destination: 'internal' | 'external'; address: number; size: number; sha256: string },
    persistedId: string,
  ) => Promise<boolean>;
  /** Reserved ranges re-validated against planned sectors before any backup/erase. */
  reserved?: ReservedRange[];
  /**
   * Fired the moment the first sector erase is issued. Lets callers record
   * the true erase state even when execution later throws out of the
   * executor (exceptions before this point never modified flash).
   */
  onFlashModified?: () => void;
}

export interface MultiRegionDfuDevice extends DfuUsbDevice {
  selectAlternateInterface(index: number, alternate: number): Promise<void>;
}

export async function executeMultiRegionDfu(
  device: MultiRegionDfuDevice,
  plan: PlannedRegion[],
  onProgress: (label: string, percent: number) => void = () => {},
  options: MultiRegionExecutionOptions = {},
): Promise<MultiRegionExecutionResult> {
  const outcomes: RegionOutcome[] = plan.map((p) => ({
    regionId: p.payload.id,
    regionName: p.region.name,
    destination: p.payload.destination,
    address: p.affectedSectors[0]!.address,
    size: p.expectedBytes.length,
    status: 'pending',
  }));
  // Final per-span contents: verified device backup with every merged
  // payload overlaid — bytes outside explicitly authorized payload regions
  // (bootloader gaps, configuration, unrelated data) are preserved exactly.
  const finalBytes = new Map<number, Uint8Array<ArrayBuffer>>();

  try {
    // Phase 0: re-validate reserved protection at execution time.
    for (const r of options.reserved ?? []) {
      for (const item of plan) {
        if (item.affectedSectors.some((s) => s.address < r.endAddress && s.address + s.bytes > r.startAddress)) {
          throw Error(`Planned erase sectors overlap reserved region "${r.label}"; refusing to erase.`);
        }
      }
    }
    // Phase 1: Backup ALL affected spans and PERSIST each backup before ANY erase occurs.
    for (let i = 0; i < plan.length; i++) {
      const item = plan[i]!;
      const outcome = outcomes[i]!;
      await device.selectAlternateInterface(item.region.interfaceNumber, item.region.alternate);
      const io = new DfuTransport(device, item.region.interfaceNumber);
      onProgress(`Backing up ${item.region.name}`, Math.round((i * 100) / plan.length));
      const snap = await io.backup({ address: outcome.address, size: outcome.size });
      if (snap.length !== outcome.size) {
        throw Error(`Backup readback size mismatch on ${item.region.name} (${snap.length} != ${outcome.size}). Refusing to erase.`);
      }
      outcome.backupHash = await digest(snap);
      const backupInfo = {
        regionName: item.region.name, destination: item.payload.destination,
        address: outcome.address, size: outcome.size, sha256: outcome.backupHash,
      };
      if (options.onBackup) {
        const persistedId = await options.onBackup(backupInfo, snap);
        if (typeof persistedId !== 'string' || !persistedId.trim()) {
          throw Error(`Backup for ${item.region.name} was not persisted (no storage identifier returned). Refusing to erase.`);
        }
        if (options.verifyBackup && !(await options.verifyBackup(backupInfo, persistedId))) {
          throw Error(`Persisted backup for ${item.region.name} failed read-back verification. Refusing to erase.`);
        }
        outcome.backupPersisted = true;
      }
      const merged = new Uint8Array(snap) as Uint8Array<ArrayBuffer>;
      for (const p of item.payloads) {
        // Overlay ONLY defined runs: sparse HEX gaps keep the controller's
        // original bytes from the verified backup.
        for (const run of payloadDefinedRuns(p)) {
          merged.set(run.bytes, p.address - outcome.address + run.offset);
        }
      }
      finalBytes.set(i, merged);
      outcome.status = 'backed-up';
    }

    // Phase 2: Program in adapter order (external BEFORE internal).
    for (let i = 0; i < plan.length; i++) {
      const item = plan[i]!;
      const outcome = outcomes[i]!;
      await device.selectAlternateInterface(item.region.interfaceNumber, item.region.alternate);
      const io = new DfuTransport(device, item.region.interfaceNumber);
      const startAddr = outcome.address;
      const isInternal = item.payload.destination === 'internal';
      try {
        const final = finalBytes.get(i)!;
        await io.idle();
        outcome.flashModified = true;
        options.onFlashModified?.();
        outcome.status = 'erased';
        for (const sector of item.affectedSectors) {
          onProgress(`Erasing ${item.region.name} @ 0x${sector.address.toString(16)}`, 20);
          await io.command(pointer(0x41, sector.address));
          for (let off = 0; off < sector.bytes; off += 1024) {
            const absOff = sector.address - startAddr + off;
            if (isInternal && absOff === 0) continue; // commit internal block 0 last!
            const block = final.subarray(absOff, absOff + 1024);
            if (block.some((b) => b !== 0xff)) {
              await io.command(pointer(0x21, sector.address + off));
              await io.command(block, 2);
            }
          }
        }
        if (isInternal) {
          await io.abort();
          await io.command(pointer(0x21, startAddr));
          await io.command(final.subarray(0, 1024), 2);
        }
        await io.abort();
        outcome.status = 'written';
      } catch (err) {
        outcome.status = 'failed';
        outcome.error = err instanceof Error ? err.message : 'Write failed';
        throw err;
      }
    }

    // Phase 3: Independent readback verification of EVERY programmed region before restart!
    for (let i = 0; i < plan.length; i++) {
      const item = plan[i]!;
      const outcome = outcomes[i]!;
      await device.selectAlternateInterface(item.region.interfaceNumber, item.region.alternate);
      const io = new DfuTransport(device, item.region.interfaceNumber);
      onProgress(`Verifying ${item.region.name}`, 85);
      try {
        const readback = await io.backup({ address: outcome.address, size: outcome.size });
        const [wantHash, gotHash] = await Promise.all([digest(finalBytes.get(i)!), digest(readback)]);
        if (wantHash !== gotHash) {
          throw Error(`Readback SHA-256 mismatch on ${item.region.name}`);
        }
        outcome.verifiedHash = gotHash;
        outcome.status = 'verified';
      } catch (err) {
        outcome.status = 'failed';
        outcome.error = err instanceof Error ? err.message : 'Verification failed';
        throw err;
      }
    }

    // Phase 4: ONLY after 100% of regions verified, request automatic restart from internal region (if present).
    const internalIdx = plan.findIndex((p) => p.payload.destination === 'internal');
    const internalItem = internalIdx >= 0 ? plan[internalIdx] : undefined;
    let restart: Restart | undefined;
    if (internalItem) {
      await device.selectAlternateInterface(internalItem.region.interfaceNumber, internalItem.region.alternate);
      const io = new DfuTransport(device, internalItem.region.interfaceNumber);
      onProgress('All regions verified. Requesting restart…', 100);
      restart = await io.startVerified(internalItem.affectedSectors[0]!.address, finalBytes.get(internalIdx)!);
    }

    return {
      overallStatus: 'complete-verified',
      regions: outcomes,
      restart,
      recoveryGuidance: 'All programmed internal and external regions passed full readback verification.',
    };
  } catch (err) {
    // Ensure any still-pending error is recorded cleanly without falsely reporting success.
    const msg = err instanceof Error ? err.message : 'Transfer failed';
    if (!outcomes.some((o) => o.status === 'failed')) {
      const firstUnverified = outcomes.find((o) => o.status !== 'verified') ?? outcomes[0];
      if (firstUnverified) {
        firstUnverified.status = 'failed';
        firstUnverified.error = msg;
      }
    }
    const { overallStatus, recoveryGuidance } = buildRecoveryGuidance(outcomes);
    return {
      overallStatus,
      regions: outcomes,
      recoveryGuidance,
    };
  }
}
