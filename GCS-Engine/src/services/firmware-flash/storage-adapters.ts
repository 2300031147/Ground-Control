import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { GcsError } from '../../models/index.js';
import { extractDfuRegions } from './dfu.js';
import { externalImage, externalTransfer } from './external.js';

export const STM32_INTERNAL_BASE = 0x08000000;
export const STM32_QSPI_BASE = 0x90000000;
export const STM32_OSPI_BASE = 0x70000000;

export type StorageKind =
  | 'internal-single-bank'
  | 'internal-dual-bank'
  | 'external-qspi-dfu'
  | 'external-ospi-dfu'
  | 'external-spi-dfu'
  | 'external-bootloader-serial'
  | 'blocked-system';

export type BankTopology =
  | 'single-bank'
  | 'dual-bank-f4-2m'
  | 'dual-bank-f7-2m'
  | 'dual-bank-h7-2m'
  | 'external-linear'
  | 'system-blocked';

export interface StorageSector {
  address: number;
  bytes: number;
  perm: string;
}

export interface StorageBankSummary {
  bankCount: 1 | 2;
  bank1Range: [number, number];
  bank2Range?: [number, number];
  bank1Sectors: number;
  bank2Sectors?: number;
}

export interface StorageRegionDescriptor {
  alternate: number;
  name: string;
  rawDescriptor: string;
  kind: StorageKind;
  bankTopology: BankTopology;
  baseAddress: number;
  size: number;
  sectors: StorageSector[];
  readable: boolean;
  erasable: boolean;
  writable: boolean;
  protectedFlags: string[];
  bankSummary?: StorageBankSummary;
  blockReason?: string;
}

export interface StorageDetectionReport {
  internal: StorageRegionDescriptor[];
  external: StorageRegionDescriptor[];
  blocked: StorageRegionDescriptor[];
  hasDualBank: boolean;
  hasExternalFlash: boolean;
  summary: string;
}

export interface ReservedRegionRule {
  destination: 'internal' | 'external';
  startAddress: number;
  endAddress: number;
  label: string;
}

export interface PackageRegionPayload {
  id: string;
  destination: 'internal' | 'external';
  alternate?: number;
  address: number;
  size: number;
  bytes: Buffer;
  crc32: number;
  sha256: string;
}

export interface MultiRegionPackage {
  format: 'dfuse' | 'hex' | 'apj';
  regions: PackageRegionPayload[];
  totalBytes: number;
  sha256: string;
}

export type RegionWriteStatus = 'pending' | 'backed-up' | 'erased' | 'written' | 'verified' | 'failed';

export interface RegionExecutionState {
  regionId: string;
  destination: 'internal' | 'external';
  address: number;
  status: RegionWriteStatus;
  error?: string;
}

export interface StorageValidationResult {
  ok: boolean;
  adapterKind: StorageKind;
  errors: string[];
  affectedSectors: StorageSector[];
}

export interface StorageAdapter {
  readonly kind: StorageKind;
  readonly label: string;
  readonly programOrder: number; // lower executes first (external before internal)
  validateRegion(
    region: StorageRegionDescriptor,
    payload: PackageRegionPayload,
    reserved: ReservedRegionRule[],
  ): StorageValidationResult;
}

const DFU_PERM_INFO: Record<string, { r: boolean; e: boolean; w: boolean; label: string }> = {
  a: { r: true, e: false, w: false, label: 'read-only' },
  b: { r: false, e: true, w: false, label: 'erase-only' },
  c: { r: false, e: false, w: true, label: 'write-only' },
  d: { r: true, e: true, w: false, label: 'read+erase only' },
  e: { r: true, e: false, w: true, label: 'read+write only' },
  f: { r: false, e: true, w: true, label: 'erase+write only (possible RDP)' },
  g: { r: true, e: true, w: true, label: 'read+erase+write' },
};

const MAX_EXTERNAL_BYTES = 256 * 1024 * 1024;
const MAX_HEX_BYTES = 16 * 1024 * 1024;

function isBlockedSystemName(name: string, baseAddress: number): boolean {
  if (/option\s*bytes|otp|device\s*feature|system\s*memory|config|uid/i.test(name)) return true;
  if (baseAddress >= 0x1ff00000 && baseAddress < 0x20000000) return true;
  return false;
}

function classifyInternalBankTopology(
  baseAddress: number,
  sectors: StorageSector[],
  totalSize: number,
  rawGroups: string,
): { kind: StorageKind; bankTopology: BankTopology; bankSummary: StorageBankSummary } {
  const unit = sectors[0]?.bytes ?? 0;
  const isF4Dual2M =
    unit === 16384 &&
    sectors.length === 24 &&
    totalSize === 2 * 1024 * 1024 &&
    sectors.every((s, i) => {
      const bi = i % 12;
      return s.bytes === unit * (bi < 4 ? 1 : bi === 4 ? 4 : 8);
    });
  if (isF4Dual2M) {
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
  const isF7Dual2M =
    unit === 32768 &&
    sectors.length === 16 &&
    totalSize === 2 * 1024 * 1024 &&
    sectors.every((s, i) => {
      const bi = i % 8;
      return s.bytes === unit * (bi < 4 ? 1 : bi === 4 ? 4 : 8);
    });
  if (isF7Dual2M) {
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
  const isH7Dual2M =
    unit === 131072 &&
    sectors.length === 16 &&
    totalSize === 2 * 1024 * 1024 &&
    rawGroups.includes(',') &&
    sectors.every((s) => s.bytes === 131072);
  if (isH7Dual2M) {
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

/**
 * Parses any ST AN3156 DFU alternate descriptor into a typed StorageRegionDescriptor.
 * Separates internal single/dual-bank flash, external QSPI/OSPI/SPI flash, and blocked system regions.
 */
export function parseDfuStorageDescriptor(alternate: number, rawDescriptor: string): StorageRegionDescriptor {
  const trimmed = rawDescriptor?.trim() ?? '';
  const match = /^@([^/]+?)\s*\/(0x[\da-f]+)\/(.+)$/i.exec(trimmed);
  if (!match) {
    return {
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
      blockReason: `Unrecognized DFU descriptor format: ${trimmed || '(empty)'}`,
    };
  }
  const name = match[1]!.trim();
  const baseAddress = Number.parseInt(match[2]!, 16);
  const groupSpec = match[3]!.trim();
  const sectors: StorageSector[] = [];
  const protectedFlags: string[] = [];
  let cursor = baseAddress;
  let allR = true;
  let allE = true;
  let allW = true;

  for (const partRaw of groupSpec.split(',')) {
    const part = /^\s*(\d{1,5})\*(\d{1,4})(B|K|M)([a-g])\s*$/i.exec(partRaw);
    if (!part) {
      return {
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
        protectedFlags: [`invalid group: ${partRaw.trim()}`],
        blockReason: `Unsupported DFU sector syntax in ${name}: ${partRaw.trim()}`,
      };
    }
    const count = Number(part[1]);
    const scaleChar = part[3]!.toUpperCase();
    const scale = scaleChar === 'M' ? 1024 * 1024 : scaleChar === 'K' ? 1024 : 1;
    const bytes = Number(part[2]) * scale;
    const perm = part[4]!.toLowerCase();
    const pinfo = DFU_PERM_INFO[perm]!;
    if (!pinfo.r) allR = false;
    if (!pinfo.e) allE = false;
    if (!pinfo.w) allW = false;
    if (perm !== 'g') protectedFlags.push(`${count}*${part[2]}${part[3]}${perm} (${pinfo.label})`);
    if (count <= 0 || count > 4096 || bytes <= 0 || cursor + count * bytes > 0x100000000) {
      return {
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
        protectedFlags: ['geometry overflow'],
        blockReason: `Invalid sector count/size in ${name}.`,
      };
    }
    for (let i = 0; i < count; i++) {
      sectors.push({ address: cursor, bytes, perm });
      cursor += bytes;
    }
  }

  const size = cursor - baseAddress;
  if (isBlockedSystemName(name, baseAddress)) {
    return {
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
      blockReason: `${name} is a protected/system region and may never be erased or written during firmware recovery.`,
    };
  }

  if (/^internal\s*flash/i.test(name) && baseAddress === STM32_INTERNAL_BASE) {
    const cls = classifyInternalBankTopology(baseAddress, sectors, size, groupSpec);
    return {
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
      ...(protectedFlags.length ? { blockReason: `Memory protection active (${protectedFlags.join('; ')}).` } : {}),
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
      ...(protectedFlags.length ? { blockReason: `External flash reports protection (${protectedFlags.join('; ')}).` } : {}),
    };
  }

  return {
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
    blockReason: `Unrecognized storage region "${name}" at 0x${baseAddress.toString(16)}. Blocked from automatic writes.`,
  };
}

export function detectStorageRegions(
  alternates: Array<{ alternate: number; descriptor: string }>,
): StorageDetectionReport {
  const internal: StorageRegionDescriptor[] = [];
  const external: StorageRegionDescriptor[] = [];
  const blocked: StorageRegionDescriptor[] = [];

  for (const entry of alternates) {
    const parsed = parseDfuStorageDescriptor(entry.alternate, entry.descriptor);
    if (parsed.kind === 'blocked-system' || parsed.blockReason) {
      blocked.push(parsed);
    } else if (parsed.kind === 'internal-single-bank' || parsed.kind === 'internal-dual-bank') {
      internal.push(parsed);
    } else {
      external.push(parsed);
    }
  }

  const hasDualBank = internal.some((r) => r.kind === 'internal-dual-bank');
  const hasExternalFlash = external.length > 0;
  const parts: string[] = [];
  if (internal.length) {
    const r = internal[0]!;
    parts.push(`Internal ${r.size / 1024} KiB (${r.bankTopology})`);
  }
  if (external.length) {
    parts.push(`External: ${external.map((r) => `${r.name} ${r.size / 1024} KiB @0x${r.baseAddress.toString(16)}`).join(', ')}`);
  }
  if (blocked.length) {
    parts.push(`${blocked.length} protected/blocked region(s)`);
  }

  return {
    internal,
    external,
    blocked,
    hasDualBank,
    hasExternalFlash,
    summary: parts.length ? parts.join(' · ') : 'No supported storage regions detected.',
  };
}

function validateCommonBounds(
  region: StorageRegionDescriptor,
  payload: PackageRegionPayload,
  reserved: ReservedRegionRule[],
  expectedDestination: 'internal' | 'external',
): { errors: string[]; affectedSectors: StorageSector[] } {
  const errors: string[] = [];
  if (payload.destination !== expectedDestination) {
    errors.push(`Payload destination (${payload.destination}) does not match adapter (${expectedDestination}).`);
  }
  if (region.kind === 'blocked-system' || !region.readable || !region.erasable || !region.writable) {
    errors.push(region.blockReason ?? `${region.name} is not readable, erasable, and writable.`);
  }
  if (region.protectedFlags.length > 0) {
    errors.push(`${region.name} reports memory protection (${region.protectedFlags.join('; ')}).`);
  }
  const regionEnd = region.baseAddress + region.size;
  const payloadEnd = payload.address + payload.size;
  if (payload.size <= 0 || payload.bytes.length !== payload.size) {
    errors.push(`Payload size invalid or truncated for ${region.name}.`);
  }
  if (payload.address < region.baseAddress || payloadEnd > regionEnd) {
    errors.push(
      `Payload range 0x${payload.address.toString(16)}–0x${(payloadEnd - 1).toString(16)} exceeds ${region.name} (0x${region.baseAddress.toString(16)}–0x${(regionEnd - 1).toString(16)}).`,
    );
  }

  const affectedSectors = region.sectors.filter((s) => {
    const sEnd = s.address + s.bytes;
    return s.address < payloadEnd && sEnd > payload.address;
  });
  if (!affectedSectors.length && errors.length === 0) {
    errors.push(`Payload does not map to any erase sector in ${region.name}.`);
  }

  // Enforce reserved region preservation (including sectors touched by erase!)
  for (const rule of reserved) {
    if (rule.destination !== expectedDestination) continue;
    for (const s of affectedSectors) {
      const sEnd = s.address + s.bytes;
      if (s.address < rule.endAddress && sEnd > rule.startAddress) {
        errors.push(
          `Write/erase of sector 0x${s.address.toString(16)}–0x${(sEnd - 1).toString(16)} would overwrite reserved region "${rule.label}" (0x${rule.startAddress.toString(16)}–0x${(rule.endAddress - 1).toString(16)}).`,
        );
        break;
      }
    }
  }

  return { errors, affectedSectors };
}

export class InternalSingleBankAdapter implements StorageAdapter {
  readonly kind = 'internal-single-bank' as const;
  readonly label = 'Internal STM32 single-bank flash';
  readonly programOrder = 20;

  validateRegion(
    region: StorageRegionDescriptor,
    payload: PackageRegionPayload,
    reserved: ReservedRegionRule[],
  ): StorageValidationResult {
    const { errors, affectedSectors } = validateCommonBounds(region, payload, reserved, 'internal');
    if (region.kind !== 'internal-single-bank') {
      errors.push(`Expected single-bank internal flash, got ${region.kind}.`);
    }
    if (payload.address >= STM32_INTERNAL_BASE + region.size || payload.address < STM32_INTERNAL_BASE) {
      errors.push(`Internal flash payload must lie within 0x${STM32_INTERNAL_BASE.toString(16)}–0x${(STM32_INTERNAL_BASE + region.size - 1).toString(16)}.`);
    }
    return { ok: errors.length === 0, adapterKind: this.kind, errors, affectedSectors };
  }
}

export class InternalDualBankAdapter implements StorageAdapter {
  readonly kind = 'internal-dual-bank' as const;
  readonly label = 'Internal STM32 dual-bank flash';
  readonly programOrder = 20;

  validateRegion(
    region: StorageRegionDescriptor,
    payload: PackageRegionPayload,
    reserved: ReservedRegionRule[],
  ): StorageValidationResult {
    const { errors, affectedSectors } = validateCommonBounds(region, payload, reserved, 'internal');
    if (region.kind !== 'internal-dual-bank' || !region.bankSummary || region.bankSummary.bankCount !== 2) {
      errors.push(`Expected dual-bank internal flash descriptor, got ${region.kind}.`);
    } else {
      const [b1Start, b1End] = region.bankSummary.bank1Range;
      const [b2Start, b2End] = region.bankSummary.bank2Range!;
      const payloadEnd = payload.address + payload.size;
      const touchesB1 = payload.address < b1End && payloadEnd > b1Start;
      const touchesB2 = payload.address < b2End && payloadEnd > b2Start;
      if (!touchesB1 && !touchesB2) {
        errors.push(`Payload does not intersect either internal bank (Bank 1 / Bank 2).`);
      }
      // Every touched sector must have identical writable permission inside its bank.
      if (affectedSectors.some((s) => s.perm !== 'g')) {
        errors.push(`One or more target sectors across Bank 1 / Bank 2 are protected.`);
      }
    }
    return { ok: errors.length === 0, adapterKind: this.kind, errors, affectedSectors };
  }
}

export class ExternalDfuFlashAdapter implements StorageAdapter {
  readonly label: string;
  readonly programOrder = 10; // Always program and verify external flash BEFORE internal flash commit!

  constructor(readonly kind: 'external-qspi-dfu' | 'external-ospi-dfu' | 'external-spi-dfu') {
    this.label =
      kind === 'external-ospi-dfu'
        ? 'External OctoSPI (OSPI) DFU flash'
        : kind === 'external-qspi-dfu'
          ? 'External QuadSPI (QSPI) DFU flash'
          : 'External SPI/NOR DFU flash';
  }

  validateRegion(
    region: StorageRegionDescriptor,
    payload: PackageRegionPayload,
    reserved: ReservedRegionRule[],
  ): StorageValidationResult {
    const { errors, affectedSectors } = validateCommonBounds(region, payload, reserved, 'external');
    if (region.kind !== this.kind) {
      errors.push(`Expected ${this.kind}, got ${region.kind}.`);
    }
    if (region.size > MAX_EXTERNAL_BYTES) {
      errors.push(`External flash capacity (${region.size} bytes) exceeds safety limit (${MAX_EXTERNAL_BYTES} bytes).`);
    }
    if (affectedSectors.length > 0 && payload.address !== affectedSectors[0]!.address) {
      errors.push(
        `External flash payload start (0x${payload.address.toString(16)}) must align to erase sector boundary (0x${affectedSectors[0]!.address.toString(16)}).`,
      );
    }
    return { ok: errors.length === 0, adapterKind: this.kind, errors, affectedSectors };
  }
}

export class ExternalBootloaderSerialAdapter implements StorageAdapter {
  readonly kind = 'external-bootloader-serial' as const;
  readonly label = 'External serial bootloader flash (INFO_EXTF_SIZE / 0x34–0x37)';
  readonly programOrder = 10;

  validateRegion(
    region: StorageRegionDescriptor,
    payload: PackageRegionPayload,
    reserved: ReservedRegionRule[],
  ): StorageValidationResult {
    const errors: string[] = [];
    if (payload.destination !== 'external') {
      errors.push('External serial adapter accepts external payloads only.');
    }
    if (region.size <= 0 || region.size > MAX_EXTERNAL_BYTES) {
      errors.push(`External serial flash capacity missing or out of bounds (${region.size} bytes).`);
    }
    if (payload.size <= 0 || payload.size % 4 !== 0) {
      errors.push(`External serial payload size (${payload.size}) must be positive and 4-byte aligned.`);
    }
    if (payload.size > region.size) {
      errors.push(`External payload (${payload.size} bytes) exceeds reported capacity (${region.size} bytes).`);
    }
    for (const rule of reserved) {
      if (rule.destination !== 'external') continue;
      if (payload.address < rule.endAddress && payload.address + payload.size > rule.startAddress) {
        errors.push(`External payload overlaps reserved region "${rule.label}".`);
      }
    }
    return { ok: errors.length === 0, adapterKind: this.kind, errors, affectedSectors: [] };
  }

  createTransfer(
    bytes: Uint8Array,
    expectedCrc: number,
    io: {
      write: (bytes: Uint8Array) => Promise<void>;
      read: (length: number, timeout: number) => Promise<Uint8Array>;
      sync: (timeout?: number) => Promise<void>;
    },
  ) {
    return externalTransfer(bytes, expectedCrc, io);
  }
}

export function selectStorageAdapter(region: StorageRegionDescriptor): StorageAdapter {
  switch (region.kind) {
    case 'internal-single-bank':
      return new InternalSingleBankAdapter();
    case 'internal-dual-bank':
      return new InternalDualBankAdapter();
    case 'external-qspi-dfu':
    case 'external-ospi-dfu':
    case 'external-spi-dfu':
      return new ExternalDfuFlashAdapter(region.kind);
    case 'external-bootloader-serial':
      return new ExternalBootloaderSerialAdapter();
    case 'blocked-system':
      throw new GcsError('UNSUPPORTED', region.blockReason ?? `Storage region "${region.name}" is blocked.`);
  }
}

function classifyAddressDestination(address: number): 'internal' | 'external' {
  if (address >= 0x1ff00000 && address < 0x20000000) {
    throw new GcsError('VALIDATION_ERROR', `Option bytes / OTP address 0x${address.toString(16)} is blocked.`);
  }
  if (address >= STM32_INTERNAL_BASE && address < STM32_INTERNAL_BASE + 16 * 1024 * 1024) {
    return 'internal';
  }
  if (
    (address >= STM32_QSPI_BASE && address < STM32_QSPI_BASE + MAX_EXTERNAL_BYTES) ||
    (address >= STM32_OSPI_BASE && address < STM32_OSPI_BASE + MAX_EXTERNAL_BYTES) ||
    (address >= 0x60000000 && address < 0x70000000)
  ) {
    return 'external';
  }
  throw new GcsError('VALIDATION_ERROR', `Unsupported firmware memory address 0x${address.toString(16)}.`);
}

function parseMultiRegionHex(file: Buffer): PackageRegionPayload[] {
  if (!file.length || file.length > MAX_HEX_BYTES || file.some((b) => b > 127)) {
    throw new GcsError('VALIDATION_ERROR', 'Expected an ASCII Intel HEX file up to 16 MB.');
  }
  let base = 0;
  let done = false;
  const segments: Array<{ addr: number; data: Buffer }> = [];

  for (const rawLine of file.toString('ascii').trimEnd().split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (done || !/^:(?:[\da-f]{2}){5,260}$/i.test(line)) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid Intel HEX record.');
    }
    const rec = Buffer.from(line.slice(1), 'hex');
    const sum = rec.reduce((a, b) => (a + b) & 0xff, 0);
    const len = rec[0]!;
    const addr16 = rec.readUInt16BE(1);
    const type = rec[3]!;
    if (len + 5 !== rec.length || sum !== 0 || (type !== 0 && addr16 !== 0)) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid Intel HEX checksum, length, or address.');
    }
    if (type === 4 && len === 2) {
      base = rec.readUInt16BE(4) << 16;
    } else if (type === 1 && len === 0) {
      done = true;
    } else if (type === 0 && len > 0 && addr16 + len <= 65536) {
      const addr = (base + addr16) >>> 0;
      classifyAddressDestination(addr);
      classifyAddressDestination(addr + len - 1);
      segments.push({ addr, data: Buffer.from(rec.subarray(4, 4 + len)) });
    } else if (type !== 5) {
      throw new GcsError('VALIDATION_ERROR', `Unsupported Intel HEX record type ${type}.`);
    }
  }
  if (!done || !segments.length) {
    throw new GcsError('VALIDATION_ERROR', 'Intel HEX file is empty or missing EOF record.');
  }

  // Group segments by memory destination bucket (internal vs external) and check overlaps.
  const buckets = new Map<'internal' | 'external', Array<{ addr: number; data: Buffer }>>();
  for (const seg of segments) {
    const dest = classifyAddressDestination(seg.addr);
    const list = buckets.get(dest) ?? [];
    list.push(seg);
    buckets.set(dest, list);
  }

  const regions: PackageRegionPayload[] = [];
  for (const [destination, list] of buckets) {
    list.sort((a, b) => a.addr - b.addr);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]!;
      const curr = list[i]!;
      if (prev.addr + prev.data.length > curr.addr) {
        throw new GcsError('VALIDATION_ERROR', `Overlapping Intel HEX records in ${destination} region at 0x${curr.addr.toString(16)}.`);
      }
    }
    const start = list[0]!.addr;
    const end = list.at(-1)!.addr + list.at(-1)!.data.length;
    const span = end - start;
    if (span > MAX_EXTERNAL_BYTES) {
      throw new GcsError('VALIDATION_ERROR', `Intel HEX ${destination} span (${span} bytes) exceeds allowed limit.`);
    }
    const bytes = Buffer.alloc(span, 0xff);
    for (const seg of list) seg.data.copy(bytes, seg.addr - start);
    regions.push({
      id: `${destination}@0x${start.toString(16)}`,
      destination,
      address: start,
      size: bytes.length,
      bytes,
      crc32: crc32(bytes) >>> 0,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  return regions;
}

export function parseMultiRegionPackage(format: 'dfuse' | 'hex' | 'apj', rawBytes: Buffer): MultiRegionPackage {
  const pkgSha = createHash('sha256').update(rawBytes).digest('hex');
  if (format === 'dfuse') {
    const { summary, regions } = extractDfuRegions(rawBytes);
    if (summary.format !== 'DfuSe' || !regions.length) {
      throw new GcsError('VALIDATION_ERROR', 'Expected a multi-region DfuSe (.dfu) package.');
    }
    const mapped: PackageRegionPayload[] = regions.map((r) => {
      const destination = classifyAddressDestination(r.address);
      classifyAddressDestination(r.address + r.size - 1);
      return {
        id: `${destination}-alt${r.alternate}@0x${r.address.toString(16)}`,
        destination,
        alternate: r.alternate,
        address: r.address,
        size: r.size,
        bytes: r.bytes,
        crc32: r.crc32,
        sha256: r.sha256,
      };
    });
    return {
      format: 'dfuse',
      regions: mapped,
      totalBytes: mapped.reduce((n, r) => n + r.size, 0),
      sha256: pkgSha,
    };
  }
  if (format === 'hex') {
    const regions = parseMultiRegionHex(rawBytes);
    return {
      format: 'hex',
      regions,
      totalBytes: regions.reduce((n, r) => n + r.size, 0),
      sha256: pkgSha,
    };
  }
  // APJ JSON container (internal + optional extf_image external extension)
  const doc = JSON.parse(rawBytes.toString('utf8')) as Record<string, unknown>;
  const extBytes = externalImage(doc);
  if (typeof doc.image !== 'string' || !Number.isSafeInteger(Number(doc.board_id))) {
    throw new GcsError('VALIDATION_ERROR', 'Invalid APJ package.');
  }
  const intBytes = Buffer.from(doc.image, 'base64');
  // Note: for full inflated APJ bytes callers use parseFirmwareImage; here we validate multi-region structure.
  const regions: PackageRegionPayload[] = [
    {
      id: 'internal@apj',
      destination: 'internal',
      address: STM32_INTERNAL_BASE,
      size: intBytes.length,
      bytes: intBytes,
      crc32: crc32(intBytes) >>> 0,
      sha256: createHash('sha256').update(intBytes).digest('hex'),
    },
  ];
  if (extBytes) {
    regions.push({
      id: 'external@extf',
      destination: 'external',
      address: 0,
      size: extBytes.length,
      bytes: extBytes,
      crc32: crc32(extBytes) >>> 0,
      sha256: createHash('sha256').update(extBytes).digest('hex'),
    });
  }
  return {
    format: 'apj',
    regions,
    totalBytes: regions.reduce((n, r) => n + r.size, 0),
    sha256: pkgSha,
  };
}

export function validateMultiRegionPackage(
  pkg: MultiRegionPackage,
  detection: StorageDetectionReport,
  reserved: ReservedRegionRule[] = [],
): {
  ok: boolean;
  orderedPlan: Array<{ region: StorageRegionDescriptor; payload: PackageRegionPayload; adapter: StorageAdapter; affectedSectors: StorageSector[] }>;
  errors: string[];
} {
  const errors: string[] = [];
  const allWritable = [...detection.internal, ...detection.external];
  const orderedPlan: Array<{
    region: StorageRegionDescriptor;
    payload: PackageRegionPayload;
    adapter: StorageAdapter;
    affectedSectors: StorageSector[];
  }> = [];

  for (const payload of pkg.regions) {
    const match = allWritable.find((r) => {
      if (payload.alternate !== undefined && r.alternate !== payload.alternate) return false;
      const isInt = r.kind === 'internal-single-bank' || r.kind === 'internal-dual-bank';
      if ((payload.destination === 'internal') !== isInt) return false;
      if (r.kind === 'external-bootloader-serial') return payload.destination === 'external';
      return payload.address >= r.baseAddress && payload.address < r.baseAddress + r.size;
    });
    if (!match) {
      const blockedMatch = detection.blocked.find(
        (r) => payload.address >= r.baseAddress && payload.address < r.baseAddress + r.size,
      );
      errors.push(
        blockedMatch
          ? `Region ${payload.id} targets blocked storage "${blockedMatch.name}": ${blockedMatch.blockReason}`
          : `No compatible ${payload.destination} storage region detected for ${payload.id} (0x${payload.address.toString(16)}, ${payload.size} bytes).`,
      );
      continue;
    }
    const adapter = selectStorageAdapter(match);
    const check = adapter.validateRegion(match, payload, reserved);
    if (!check.ok) {
      errors.push(...check.errors.map((e) => `[${match.name}] ${e}`));
    }
    orderedPlan.push({ region: match, payload, adapter, affectedSectors: check.affectedSectors });
  }

  // Sort by manufacturer-documented order: external flash regions FIRST, internal flash LAST.
  orderedPlan.sort((a, b) => a.adapter.programOrder - b.adapter.programOrder || a.payload.address - b.payload.address);

  return { ok: errors.length === 0, orderedPlan, errors };
}

export function buildInterruptedRecoveryGuidance(states: RegionExecutionState[]): {
  overallStatus: 'complete-verified' | 'failed-before-erase' | 'partial-interrupted';
  recoveryGuidance: string;
} {
  if (states.length > 0 && states.every((s) => s.status === 'verified')) {
    return {
      overallStatus: 'complete-verified',
      recoveryGuidance: 'All programmed internal and external regions passed independent verification.',
    };
  }
  const touched = states.some((s) => s.status === 'erased' || s.status === 'written' || s.status === 'verified' || s.status === 'failed');
  const erasedOrWritten = states.filter((s) => s.status === 'erased' || s.status === 'written' || s.status === 'failed');
  const extTouched = states.some((s) => s.destination === 'external' && ['erased', 'written', 'verified', 'failed'].includes(s.status));
  const intTouched = states.some((s) => s.destination === 'internal' && ['erased', 'written', 'verified', 'failed'].includes(s.status));

  if (!touched || erasedOrWritten.length === 0) {
    return {
      overallStatus: 'failed-before-erase',
      recoveryGuidance: 'No storage region was erased. Check USB cables, device permissions, and image selection, then retry safely.',
    };
  }

  const lines: string[] = [
    'PARTIAL / INTERRUPTED INSTALLATION — DO NOT DISCONNECT OR REBOOT INTO FLIGHT MODE.',
  ];
  if (intTouched && extTouched) {
    lines.push(
      'Both internal and external flash were affected. Keep the controller in bootloader/DFU mode, save the current backup, and re-run recovery with the exact multi-region package before restarting.',
    );
  } else if (extTouched) {
    lines.push(
      'External flash was erased or partially written before internal flash completed. Keep the controller in bootloader/DFU mode and re-flash the complete multi-region package so internal and external images match.',
    );
  } else {
    lines.push(
      'Internal flash write or verification failed before completion. Keep the controller in bootloader/DFU mode and retry with a verified backup and stable USB power.',
    );
  }
  const failed = states.filter((s) => s.status === 'failed');
  if (failed.length) {
    lines.push('Failed region(s): ' + failed.map((f) => `${f.regionId} (${f.error || 'unconfirmed'})`).join('; ') + '.');
  }
  return {
    overallStatus: 'partial-interrupted',
    recoveryGuidance: lines.join(' '),
  };
}
