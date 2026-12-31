import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { GcsError } from '../models/index.js';
import { offlinePackageIdentityKey } from './firmware-flash/compatibility.js';

// Self-contained offline firmware library. Persistence is behind the narrow
// FirmwareLibraryRepository interface below (parent implements it over
// SQLite); this service owns only validation, on-disk layout, atomic
// writes, hashing/verification and quota/dedupe policy.

export const FIRMWARE_STACKS = ['ardupilot', 'px4', 'radiolink', 'betaflight', 'inav'] as const;
export type FirmwareStack = (typeof FIRMWARE_STACKS)[number];

export const DEFAULT_MAX_PACKAGE_BYTES = 32 * 1024 * 1024;
export const DEFAULT_MAX_TOTAL_BYTES = 512 * 1024 * 1024;

export const TARGET_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;
export const VERSION_RE = /^\d+\.\d+\.\d+$/;
export const SHA256_RE = /^[0-9a-f]{64}$/;
const SHA256_INPUT_RE = /^[0-9a-fA-F]{64}$/;
const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;

export interface FirmwareLibraryPackageRecord {
  packageId: string;
  stack: FirmwareStack;
  manufacturer?: string;
  target: string;
  version: string;
  /** Numeric board identifier (ArduPilot APJ / PX4 board id; 3 for RadioLink), when recorded. */
  boardId?: number;
  /** Hardware revision string (e.g. PX4 FMU revision, INAV hardware revision), when recorded. */
  hardwareRevision?: string;
  /** Vehicle type/family (e.g. ArduPilot Copter/Plane/Rover), when recorded. */
  vehicleType?: string;
  /** MCU family (e.g. STM32F405), when recorded — hardware compatibility information. */
  mcu?: string;
  fileName: string;
  sha256: string;
  byteCount: number;
  sourceUrl?: string;
  /** Path relative to the library dir: <stack>/<target>/<version>/<sha256>-<fileName>. */
  storedPath: string;
  addedAtMs: number;
  lastUsedAtMs: number;
}

export interface FirmwareLibraryListFilter {
  stack?: FirmwareStack;
  target?: string;
}

/**
 * Narrow persistence port. The parent integrates this over SQLite:
 * savePackage must upsert by packageId, getPackage returns null when
 * absent, listPackages honours the optional stack/target filter,
 * deletePackage returns whether a row existed, touchPackage updates
 * only lastUsedAtMs. Implementations may be sync-backed; wrap them in
 * async methods (signatures here return Promises).
 */
export interface FirmwareLibraryRepository {
  savePackage(rec: FirmwareLibraryPackageRecord): Promise<void>;
  getPackage(packageId: string): Promise<FirmwareLibraryPackageRecord | null>;
  listPackages(filter?: FirmwareLibraryListFilter): Promise<FirmwareLibraryPackageRecord[]>;
  deletePackage(packageId: string): Promise<boolean>;
  touchPackage(packageId: string, atMs: number): Promise<void>;
}

// ---------------------------------------------------------------------------
// Zod schemas (house style: strictObject). Routes parse request bodies with
// these; the service re-validates defensively so direct TS callers cannot
// bypass traversal / size / hash checks.
// ---------------------------------------------------------------------------

export const firmwareStackSchema = z.enum(FIRMWARE_STACKS);
export const sha256Schema = z
  .string()
  .regex(SHA256_INPUT_RE)
  .transform((s) => s.toLowerCase());
export const firmwareTargetSchema = z.string().regex(TARGET_RE);
export const firmwareVersionSchema = z.string().regex(VERSION_RE);
export const firmwareFileNameSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(FILENAME_RE)
  .refine((s) => !s.includes('..'), 'fileName must not contain ..');
export const firmwareManufacturerSchema = z.string().trim().min(1).max(128);
export const firmwareBoardIdSchema = z.number().int().positive().max(1_000_000_000);
export const firmwareHardwareRevisionSchema = z.string().trim().min(1).max(64);
export const firmwareVehicleTypeSchema = z.string().trim().min(1).max(64);
export const firmwareMcuSchema = z.string().trim().min(1).max(64);
export const firmwareSourceUrlSchema = z
  .string()
  .max(2048)
  .refine((s) => {
    try {
      return new URL(s).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'sourceUrl must be an https URL');

const importFields = {
  stack: firmwareStackSchema,
  manufacturer: firmwareManufacturerSchema.optional(),
  target: firmwareTargetSchema,
  version: firmwareVersionSchema,
  boardId: firmwareBoardIdSchema.optional(),
  hardwareRevision: firmwareHardwareRevisionSchema.optional(),
  vehicleType: firmwareVehicleTypeSchema.optional(),
  mcu: firmwareMcuSchema.optional(),
  fileName: firmwareFileNameSchema,
  sha256: sha256Schema.optional(),
  sourceUrl: firmwareSourceUrlSchema.optional(),
};

export const libraryImportBytesSchema = z.strictObject({
  ...importFields,
  bytes: z.custom<Buffer>((v) => Buffer.isBuffer(v), 'bytes must be a Buffer'),
});
export type FirmwareLibraryImportBytesInput = z.infer<typeof libraryImportBytesSchema>;

export const libraryImportBase64Schema = z.strictObject({
  ...importFields,
  base64: z.base64(),
});
export type FirmwareLibraryImportBase64Input = z.infer<typeof libraryImportBase64Schema>;
/** Primary route-facing import schema (JSON carries base64, not raw bytes). */
export const libraryImportSchema = libraryImportBase64Schema;

export const libraryListSchema = z.strictObject({
  stack: firmwareStackSchema.optional(),
  target: firmwareTargetSchema.optional(),
});
export type FirmwareLibraryListInput = z.infer<typeof libraryListSchema>;

export const libraryPackageIdSchema = z.strictObject({ packageId: z.string().uuid() });
export const libraryVerifySchema = libraryPackageIdSchema;
export const libraryRemoveSchema = libraryPackageIdSchema;
export type FirmwareLibraryPackageIdInput = z.infer<typeof libraryPackageIdSchema>;

export const libraryFindCompatibleSchema = z.strictObject({
  stack: firmwareStackSchema,
  target: firmwareTargetSchema,
  manufacturer: firmwareManufacturerSchema.optional(),
  boardId: firmwareBoardIdSchema.optional(),
  hardwareRevision: firmwareHardwareRevisionSchema.optional(),
  vehicleType: firmwareVehicleTypeSchema.optional(),
  mcu: firmwareMcuSchema.optional(),
});
export type FirmwareLibraryFindCompatibleInput = z.infer<typeof libraryFindCompatibleSchema>;

export const firmwareLibraryPackageRecordSchema = z.strictObject({
  packageId: z.string().min(1),
  stack: firmwareStackSchema,
  manufacturer: firmwareManufacturerSchema.optional(),
  target: firmwareTargetSchema,
  version: firmwareVersionSchema,
  boardId: firmwareBoardIdSchema.optional(),
  hardwareRevision: firmwareHardwareRevisionSchema.optional(),
  vehicleType: firmwareVehicleTypeSchema.optional(),
  mcu: firmwareMcuSchema.optional(),
  fileName: firmwareFileNameSchema,
  sha256: z.string().regex(SHA256_RE),
  byteCount: z.number().int().positive(),
  sourceUrl: firmwareSourceUrlSchema.optional(),
  storedPath: z.string().min(1),
  addedAtMs: z.number().int().nonnegative(),
  lastUsedAtMs: z.number().int().nonnegative(),
});
export type FirmwareLibraryPackageRecordInput = z.infer<typeof firmwareLibraryPackageRecordSchema>;

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export interface FirmwareLibraryListResult {
  packages: FirmwareLibraryPackageRecord[];
  totalBytes: number;
  count: number;
}

export interface FirmwareLibraryTargetGroup {
  stack: FirmwareStack;
  manufacturer?: string;
  target: string;
  /** Unique versions, newest first. */
  versions: string[];
  latestVersion: string;
  packages: FirmwareLibraryPackageRecord[];
  count: number;
  totalBytes: number;
}

export type FirmwareVerifyStatus = 'ok' | 'missing' | 'corrupt' | 'size-mismatch';

export interface FirmwareVerifyResult {
  packageId: string;
  status: FirmwareVerifyStatus;
  expectedSha256: string;
  actualSha256?: string;
  byteCount?: number;
  actualBytes?: number;
}

export interface FirmwareScanResult {
  tempRemoved: number;
  filesOnDisk: number;
}

export interface FirmwareUsage {
  totalBytes: number;
  count: number;
  byStack: Record<FirmwareStack, { count: number; bytes: number }>;
}

export interface FirmwareLibraryServiceOptions {
  now?: () => number;
  maxPackageBytes?: number;
  maxTotalBytes?: number;
}

// ---------------------------------------------------------------------------
// Validation / version helpers (exported for parent route + test reuse)
// ---------------------------------------------------------------------------

function validation(message: string, details?: Record<string, unknown>): GcsError {
  return new GcsError('VALIDATION_ERROR', message, details ? { details } : undefined);
}

function isFirmwareStack(v: unknown): v is FirmwareStack {
  return typeof v === 'string' && (FIRMWARE_STACKS as readonly string[]).includes(v);
}

function assertSafeSegment(value: string, label: string): void {
  if (
    !value ||
    value === '.' ||
    value === '..' ||
    value.includes('/') ||
    value.includes('\\') ||
    value.includes('..') ||
    value.includes('\0')
  ) {
    throw validation(`${label} must not be empty or contain path separators: ${JSON.stringify(value)}`, { label, value });
  }
}

function assertTarget(target: unknown): asserts target is string {
  if (typeof target !== 'string' || !TARGET_RE.test(target)) {
    assertSafeSegment(String(target ?? ''), 'target');
    throw validation(`target must match ${TARGET_RE}: ${JSON.stringify(target)}`, { target });
  }
}

function assertVersion(version: unknown): asserts version is string {
  if (typeof version !== 'string' || !VERSION_RE.test(version)) {
    throw validation(`version must be MAJOR.MINOR.PATCH numeric: ${JSON.stringify(version)}`, { version });
  }
}

function assertManufacturer(manufacturer: unknown): asserts manufacturer is string | undefined {
  if (manufacturer === undefined) return;
  if (typeof manufacturer !== 'string' || manufacturer.trim().length === 0 || manufacturer.length > 128) {
    throw validation('manufacturer must be a non-empty string of at most 128 chars', { manufacturer });
  }
  assertSafeSegment(manufacturer, 'manufacturer');
}

function assertBoardId(boardId: unknown): asserts boardId is number | undefined {
  if (boardId === undefined) return;
  if (typeof boardId !== 'number' || !Number.isInteger(boardId) || boardId <= 0 || boardId > 1_000_000_000) {
    throw validation('boardId must be a positive integer', { boardId });
  }
}

function assertOptionalLabel(value: unknown, label: string): asserts value is string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 64) {
    throw validation(`${label} must be a non-empty string of at most 64 chars`, { [label]: value });
  }
  assertSafeSegment(value, label);
}

function sanitizeFileName(fileName: unknown): string {
  if (typeof fileName !== 'string') throw validation('fileName must be a string', { fileName });
  assertSafeSegment(fileName, 'fileName');
  if (!FILENAME_RE.test(fileName)) {
    throw validation(`fileName contains unsupported characters: ${JSON.stringify(fileName)}`, { fileName });
  }
  return fileName.replace(/[^A-Za-z0-9._-]/g, '_');
}

function normalizeExpectedSha256(sha256: unknown): string | undefined {
  if (sha256 === undefined) return undefined;
  if (typeof sha256 !== 'string' || !SHA256_INPUT_RE.test(sha256)) {
    throw validation('sha256 must be 64 hex characters', { sha256 });
  }
  return sha256.toLowerCase();
}

function assertSourceUrl(sourceUrl: unknown): asserts sourceUrl is string | undefined {
  if (sourceUrl === undefined) return;
  if (typeof sourceUrl !== 'string' || sourceUrl.length > 2048) {
    throw validation('sourceUrl must be a string of at most 2048 chars', { sourceUrl });
  }
  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw validation(`sourceUrl is not a valid URL: ${JSON.stringify(sourceUrl)}`, { sourceUrl });
  }
  if (url.protocol !== 'https:') {
    throw validation('sourceUrl must use https', { sourceUrl });
  }
}

function parseVersionParts(version: string): [number, number, number] {
  const parts = version.split('.');
  return [parts[0] ? Number(parts[0]) : 0, parts[1] ? Number(parts[1]) : 0, parts[2] ? Number(parts[2]) : 0];
}

/** Numeric semver-ish comparison: positive when a is newer than b. */
export function compareFirmwareVersions(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function emptyByStack(): Record<FirmwareStack, { count: number; bytes: number }> {
  const out = {} as Record<FirmwareStack, { count: number; bytes: number }>;
  for (const s of FIRMWARE_STACKS) out[s] = { count: 0, bytes: 0 };
  return out;
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class FirmwareLibraryService {
  readonly libraryDir: string;
  readonly maxPackageBytes: number;
  readonly maxTotalBytes: number;
  private readonly repo: FirmwareLibraryRepository;
  private readonly now: () => number;

  constructor(repo: FirmwareLibraryRepository, libraryDir: string, opts?: FirmwareLibraryServiceOptions) {
    if (!repo) throw validation('FirmwareLibraryRepository is required');
    if (typeof libraryDir !== 'string' || libraryDir.trim().length === 0) {
      throw validation('libraryDir must be a non-empty path', { libraryDir });
    }
    this.repo = repo;
    this.libraryDir = path.resolve(libraryDir);
    this.now = opts?.now ?? Date.now;
    this.maxPackageBytes = opts?.maxPackageBytes ?? DEFAULT_MAX_PACKAGE_BYTES;
    this.maxTotalBytes = opts?.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
    if (!Number.isFinite(this.maxPackageBytes) || this.maxPackageBytes <= 0) {
      throw validation('maxPackageBytes must be positive', { maxPackageBytes: this.maxPackageBytes });
    }
    if (!Number.isFinite(this.maxTotalBytes) || this.maxTotalBytes <= 0) {
      throw validation('maxTotalBytes must be positive', { maxTotalBytes: this.maxTotalBytes });
    }
  }

  private resolveInside(storedPath: string): string {
    if (typeof storedPath !== 'string' || storedPath.length === 0 || path.isAbsolute(storedPath)) {
      throw validation(`storedPath must be a relative path inside the library: ${JSON.stringify(storedPath)}`, { storedPath });
    }
    const segments = storedPath.split(/[\\/]+/);
    if (segments.some((s) => s === '..' || s === '')) {
      throw validation(`storedPath escapes the library: ${JSON.stringify(storedPath)}`, { storedPath });
    }
    const abs = path.resolve(this.libraryDir, ...segments);
    const root = this.libraryDir.endsWith(path.sep) ? this.libraryDir : this.libraryDir + path.sep;
    if (abs !== this.libraryDir && !abs.startsWith(root)) {
      throw validation(`storedPath escapes the library: ${JSON.stringify(storedPath)}`, { storedPath });
    }
    return abs;
  }

  private async writeAtomically(absFinalPath: string, bytes: Buffer): Promise<void> {
    const dir = path.dirname(absFinalPath);
    await mkdir(dir, { recursive: true });
    const tmpName = `${path.basename(absFinalPath)}.tmp-${process.pid}-${randomUUID()}`;
    const tmpPath = path.join(dir, tmpName);
    try {
      const handle = await open(tmpPath, 'wx');
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(tmpPath, absFinalPath);
    } catch (err) {
      await rm(tmpPath, { force: true }).catch(() => undefined);
      if (err instanceof GcsError) throw err;
      throw new GcsError('STORAGE_ERROR', `Failed to store firmware package: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
  }

  private async requirePackage(packageId: string): Promise<FirmwareLibraryPackageRecord> {
    if (typeof packageId !== 'string' || packageId.length === 0) {
      throw validation('packageId must be a non-empty string', { packageId });
    }
    const rec = await this.repo.getPackage(packageId);
    if (!rec) throw validation(`Unknown firmware package: ${packageId}`, { packageId });
    return rec;
  }

  async importBytes(input: FirmwareLibraryImportBytesInput): Promise<FirmwareLibraryPackageRecord> {
    if (!input || typeof input !== 'object') throw validation('import input is required');
    if (!isFirmwareStack(input.stack)) {
      throw validation(`stack must be one of ${FIRMWARE_STACKS.join(', ')}: ${JSON.stringify(input.stack)}`, { stack: input.stack });
    }
    assertTarget(input.target);
    assertVersion(input.version);
    assertManufacturer(input.manufacturer);
    assertBoardId(input.boardId);
    assertOptionalLabel(input.hardwareRevision, 'hardwareRevision');
    assertOptionalLabel(input.vehicleType, 'vehicleType');
    assertOptionalLabel(input.mcu, 'mcu');
    assertSourceUrl(input.sourceUrl);
    const safeFileName = sanitizeFileName(input.fileName);
    const expectedSha256 = normalizeExpectedSha256(input.sha256);

    const bytes = input.bytes;
    if (!Buffer.isBuffer(bytes)) throw validation('bytes must be a Buffer');
    if (bytes.length === 0) throw validation('firmware package is empty (0 bytes)');
    if (bytes.length > this.maxPackageBytes) {
      throw validation(`firmware package exceeds max package size (${bytes.length} > ${this.maxPackageBytes} bytes)`, {
        byteCount: bytes.length,
        maxPackageBytes: this.maxPackageBytes,
      });
    }
    const sha256 = sha256Hex(bytes);
    if (expectedSha256 !== undefined && expectedSha256 !== sha256) {
      throw validation('sha256 mismatch: imported bytes do not match the expected checksum; nothing stored', {
        expectedSha256,
        actualSha256: sha256,
      });
    }

    // Task 010: dedupe only when BOTH bytes (sha256) AND identity metadata
    // match (stack, target, version, boardId, manufacturer, hardwareRevision,
    // vehicleType, mcu). Identical bytes with conflicting metadata are preserved
    // as separate records so operators can review the conflict explicitly.
    const incomingKey = offlinePackageIdentityKey({
      packageId: '',
      sha256,
      stack: input.stack,
      target: input.target,
      version: input.version,
      boardId: input.boardId,
      manufacturer: input.manufacturer,
      hardwareRevision: input.hardwareRevision,
      vehicleType: input.vehicleType,
      mcu: input.mcu,
    });
    const candidates = await this.repo.listPackages({ stack: input.stack, target: input.target });
    const existing = candidates.find(
      (p) =>
        p.sha256 === sha256 &&
        offlinePackageIdentityKey({
          packageId: p.packageId,
          sha256: p.sha256,
          stack: p.stack,
          target: p.target,
          version: p.version,
          boardId: p.boardId,
          manufacturer: p.manufacturer,
          hardwareRevision: p.hardwareRevision,
          vehicleType: p.vehicleType,
          mcu: p.mcu,
        }) === incomingKey,
    );
    if (existing) {
      const atMs = this.now();
      await this.repo.touchPackage(existing.packageId, atMs);
      return { ...existing, lastUsedAtMs: atMs };
    }

    const all = await this.repo.listPackages();
    const totalBytes = all.reduce((sum, p) => sum + p.byteCount, 0);
    if (totalBytes + bytes.length > this.maxTotalBytes) {
      throw new GcsError('CONFLICT', `firmware library quota exceeded: ${totalBytes} + ${bytes.length} > ${this.maxTotalBytes} bytes`, {
        details: { totalBytes, byteCount: bytes.length, maxTotalBytes: this.maxTotalBytes },
      });
    }

    // Distinguishing metadata (board ID, manufacturer, hardware revision,
    // vehicle type, MCU) is part of the stored file name so that two distinct
    // records with identical bytes cannot share a path and deleting one cannot
    // remove the file the other still requires.
    const hasDistinguishingMetadata =
      input.boardId !== undefined ||
      input.manufacturer !== undefined ||
      input.hardwareRevision !== undefined ||
      input.vehicleType !== undefined ||
      input.mcu !== undefined;
    const metadataTag = hasDistinguishingMetadata
      ? `${createHash('sha256').update(incomingKey).digest('hex').slice(0, 12)}-`
      : '';
    const storedPath = [input.stack, input.target, input.version, `${sha256}-${metadataTag}${safeFileName}`].join('/');
    const absPath = this.resolveInside(storedPath);
    await this.writeAtomically(absPath, bytes);

    const atMs = this.now();
    const record: FirmwareLibraryPackageRecord = {
      packageId: randomUUID(),
      stack: input.stack,
      ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer } : {}),
      target: input.target,
      version: input.version,
      ...(input.boardId !== undefined ? { boardId: input.boardId } : {}),
      ...(input.hardwareRevision !== undefined ? { hardwareRevision: input.hardwareRevision.trim() } : {}),
      ...(input.vehicleType !== undefined ? { vehicleType: input.vehicleType.trim() } : {}),
      ...(input.mcu !== undefined ? { mcu: input.mcu.trim() } : {}),
      fileName: input.fileName,
      sha256,
      byteCount: bytes.length,
      ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
      storedPath,
      addedAtMs: atMs,
      lastUsedAtMs: atMs,
    };
    try {
      await this.repo.savePackage(record);
    } catch (err) {
      await rm(absPath, { force: true }).catch(() => undefined);
      if (err instanceof GcsError) throw err;
      throw new GcsError('STORAGE_ERROR', `Failed to record firmware package: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
    return { ...record };
  }

  async importBase64(input: FirmwareLibraryImportBase64Input): Promise<FirmwareLibraryPackageRecord> {
    if (!input || typeof input !== 'object') throw validation('import input is required');
    if (typeof input.base64 !== 'string' || input.base64.length === 0) {
      throw validation('base64 must be a non-empty string');
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64) || input.base64.length % 4 !== 0) {
      throw validation('base64 is not well-formed');
    }
    const bytes = Buffer.from(input.base64, 'base64');
    const { base64: _ignored, ...rest } = input;
    return this.importBytes({ ...rest, bytes });
  }

  async list(filter?: FirmwareLibraryListFilter): Promise<FirmwareLibraryListResult> {
    if (filter?.stack !== undefined && !isFirmwareStack(filter.stack)) {
      throw validation(`stack must be one of ${FIRMWARE_STACKS.join(', ')}`, { stack: filter.stack });
    }
    if (filter?.target !== undefined) assertTarget(filter.target);
    const packages = await this.repo.listPackages(filter);
    const sorted = [...packages].sort(
      (a, b) =>
        a.stack.localeCompare(b.stack) ||
        a.target.localeCompare(b.target) ||
        compareFirmwareVersions(b.version, a.version) ||
        b.addedAtMs - a.addedAtMs,
    );
    return {
      packages: sorted.map((p) => ({ ...p })),
      totalBytes: sorted.reduce((sum, p) => sum + p.byteCount, 0),
      count: sorted.length,
    };
  }

  async groupedByTarget(): Promise<FirmwareLibraryTargetGroup[]> {
    const packages = await this.repo.listPackages();
    const groups = new Map<string, FirmwareLibraryTargetGroup>();
    for (const pkg of packages) {
      const key = `${pkg.stack}\0${pkg.manufacturer ?? ''}\0${pkg.target}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          stack: pkg.stack,
          ...(pkg.manufacturer !== undefined ? { manufacturer: pkg.manufacturer } : {}),
          target: pkg.target,
          versions: [],
          latestVersion: pkg.version,
          packages: [],
          count: 0,
          totalBytes: 0,
        };
        groups.set(key, group);
      }
      group.packages.push({ ...pkg });
      group.count += 1;
      group.totalBytes += pkg.byteCount;
    }
    const out = [...groups.values()];
    for (const group of out) {
      group.packages.sort((a, b) => compareFirmwareVersions(b.version, a.version) || b.addedAtMs - a.addedAtMs);
      group.versions = [...new Set(group.packages.map((p) => p.version))].sort((a, b) => compareFirmwareVersions(b, a));
      group.latestVersion = group.versions[0] ?? group.packages[0]?.version ?? '';
    }
    out.sort((a, b) => a.stack.localeCompare(b.stack) || a.target.localeCompare(b.target));
    return out;
  }

  async verify(packageId: string): Promise<FirmwareVerifyResult> {
    const rec = await this.requirePackage(packageId);
    const absPath = this.resolveInside(rec.storedPath);
    const hash = createHash('sha256');
    let actualBytes = 0;
    try {
      for await (const chunk of createReadStream(absPath)) {
        const buf = chunk as Buffer;
        actualBytes += buf.length;
        hash.update(buf);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return { packageId: rec.packageId, status: 'missing', expectedSha256: rec.sha256, byteCount: rec.byteCount };
      }
      throw new GcsError('STORAGE_ERROR', `Failed to read stored firmware: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
    const actualSha256 = hash.digest('hex');
    if (actualBytes !== rec.byteCount) {
      return { packageId: rec.packageId, status: 'size-mismatch', expectedSha256: rec.sha256, actualSha256, byteCount: rec.byteCount, actualBytes };
    }
    if (actualSha256 !== rec.sha256) {
      return { packageId: rec.packageId, status: 'corrupt', expectedSha256: rec.sha256, actualSha256, byteCount: rec.byteCount, actualBytes };
    }
    return { packageId: rec.packageId, status: 'ok', expectedSha256: rec.sha256, actualSha256, byteCount: rec.byteCount, actualBytes };
  }

  async getVerifiedBytes(packageId: string): Promise<Buffer> {
    const result = await this.verify(packageId);
    if (result.status !== 'ok') {
      throw new GcsError('CONFLICT', `firmware package ${packageId} failed verification (${result.status}); refusing to flash`, {
        details: { packageId, status: result.status, expectedSha256: result.expectedSha256, actualSha256: result.actualSha256 },
      });
    }
    const rec = await this.requirePackage(packageId);
    await this.repo.touchPackage(rec.packageId, this.now());
    try {
      const bytes = await readFile(this.resolveInside(rec.storedPath));
      if (bytes.length !== rec.byteCount || sha256Hex(bytes) !== rec.sha256) {
        throw new GcsError('CONFLICT', `firmware package ${packageId} changed during read; refusing to flash`, {
          details: { packageId, byteCount: rec.byteCount, actualBytes: bytes.length },
        });
      }
      return bytes;
    } catch (err) {
      if (err instanceof GcsError) throw err;
      throw new GcsError('STORAGE_ERROR', `Failed to read stored firmware: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
  }

  async remove(packageId: string): Promise<{ removed: true; packageId: string; bytesFreed: number }> {
    const rec = await this.requirePackage(packageId);
    const absPath = this.resolveInside(rec.storedPath);
    // A legacy record may share this stored file with another record; the
    // file is only removed once no other package record references it.
    const sharedWithAnotherRecord = (await this.repo.listPackages()).some(
      (p) => p.packageId !== rec.packageId && p.storedPath === rec.storedPath,
    );
    let bytesFreed = sharedWithAnotherRecord ? 0 : rec.byteCount;
    if (!sharedWithAnotherRecord) {
      try {
        bytesFreed = (await stat(absPath)).size;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw new GcsError('STORAGE_ERROR', `Failed to stat stored firmware: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
        }
      }
      try {
        await rm(absPath, { force: true });
      } catch (err) {
        throw new GcsError('STORAGE_ERROR', `Failed to delete stored firmware: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
    }
    await this.repo.deletePackage(rec.packageId);
    return { removed: true, packageId: rec.packageId, bytesFreed };
  }

  async usage(): Promise<FirmwareUsage> {
    const packages = await this.repo.listPackages();
    const byStack = emptyByStack();
    let totalBytes = 0;
    for (const pkg of packages) {
      totalBytes += pkg.byteCount;
      const bucket = byStack[pkg.stack];
      if (bucket) {
        bucket.count += 1;
        bucket.bytes += pkg.byteCount;
      }
    }
    return { totalBytes, count: packages.length, byStack };
  }

  async findCompatible(
    input: FirmwareLibraryFindCompatibleInput,
  ): Promise<Array<FirmwareLibraryPackageRecord & { matchClass: 'verified' | 'potential' }>> {
    if (!input || typeof input !== 'object') throw validation('findCompatible input is required');
    if (!isFirmwareStack(input.stack)) {
      throw validation(`stack must be one of ${FIRMWARE_STACKS.join(', ')}`, { stack: input.stack });
    }
    assertTarget(input.target);
    assertManufacturer(input.manufacturer);
    assertBoardId(input.boardId);
    assertOptionalLabel(input.hardwareRevision, 'hardwareRevision');
    assertOptionalLabel(input.vehicleType, 'vehicleType');
    assertOptionalLabel(input.mcu, 'mcu');
    // Target identity is normalized so catalog variant names (FMUv6) match
    // library targets derived from download file names (px4_fmu-v6) — that
    // normalized equality is the verified-alias check. A board ID match
    // alone NEVER qualifies a package whose recorded target conflicts with
    // the requested target: several products share one board ID (notably
    // RadioLink CrossFlight/CrossRace on board 3), so target identity is
    // required wherever a real target is known. Only the target-less
    // board-ID query (legacy sentinel 'unknown' from the guided picker
    // before model selection) qualifies by board ID alone, and there the
    // operator picks the exact model from the displayed target names.
    const normTarget = (t: string) =>
      t.toLowerCase().replace(/^px4_/, '').replace(/[^a-z0-9]/g, '');
    const wanted = normTarget(input.target);
    const targetlessQuery = wanted === '' || wanted === 'unknown';
    const packages = (await this.repo.listPackages({ stack: input.stack })).filter((p) =>
      normTarget(p.target) === wanted ||
      (targetlessQuery && input.boardId !== undefined && p.boardId === input.boardId));
    const sameLabel = (a: string | undefined, b: string | undefined) =>
      a === undefined || b === undefined || a.toLowerCase() === b.toLowerCase();
    // Recorded metadata that contradicts the connected controller excludes the
    // package; unrecorded (legacy) metadata keeps it eligible, ranked below
    // exact metadata matches.
    const filtered = packages.filter((p) =>
      (input.manufacturer === undefined || p.manufacturer === input.manufacturer) &&
      (input.boardId === undefined || p.boardId === undefined || p.boardId === input.boardId) &&
      sameLabel(input.hardwareRevision, p.hardwareRevision) &&
      sameLabel(input.vehicleType, p.vehicleType) &&
      sameLabel(input.mcu, p.mcu));
    const exactScore = (p: FirmwareLibraryPackageRecord) =>
      (input.boardId !== undefined && p.boardId === input.boardId ? 2 : 0) +
      (p.mcu !== undefined && input.mcu !== undefined && p.mcu.toLowerCase() === input.mcu.toLowerCase() ? 1 : 0) +
      (p.hardwareRevision !== undefined && input.hardwareRevision !== undefined &&
        p.hardwareRevision.toLowerCase() === input.hardwareRevision.toLowerCase() ? 1 : 0) +
      (p.vehicleType !== undefined && input.vehicleType !== undefined &&
        p.vehicleType.toLowerCase() === input.vehicleType.toLowerCase() ? 1 : 0);
    // Classification: 'verified' packages matched the exact requested
    // target identity (normalized alias) and, when a board ID was given,
    // the recorded board ID. 'potential' packages only matched by board ID
    // in a target-less query or lack recorded board identity — the
    // operator must confirm the exact printed model before using them.
    const matchClassOf = (p: FirmwareLibraryPackageRecord): 'verified' | 'potential' =>
      !targetlessQuery &&
      normTarget(p.target) === wanted &&
      (input.boardId === undefined || p.boardId === input.boardId)
        ? 'verified'
        : 'potential';
    return filtered
      .map((p) => ({ ...p, matchClass: matchClassOf(p) }))
      .sort((a, b) =>
        exactScore(b) - exactScore(a) ||
        compareFirmwareVersions(b.version, a.version) ||
        b.addedAtMs - a.addedAtMs ||
        a.packageId.localeCompare(b.packageId));
  }

  /** Deletes stray '*.tmp-*' atomic-write remnants anywhere under libraryDir. */
  async scan(): Promise<FirmwareScanResult> {
    let tempRemoved = 0;
    let filesOnDisk = 0;
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return;
        throw new GcsError('STORAGE_ERROR', `Failed to scan firmware library: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          if (entry.name.includes('.tmp-')) {
            await rm(full, { force: true });
            tempRemoved += 1;
          } else {
            filesOnDisk += 1;
          }
        }
      }
    };
    await walk(this.libraryDir);
    return { tempRemoved, filesOnDisk };
  }
}

export function createFirmwareLibraryService(
  repo: FirmwareLibraryRepository,
  libraryDir: string,
  opts?: FirmwareLibraryServiceOptions,
): FirmwareLibraryService {
  return new FirmwareLibraryService(repo, libraryDir, opts);
}
