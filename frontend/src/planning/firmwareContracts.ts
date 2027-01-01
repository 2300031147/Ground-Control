// Strict runtime contracts for firmware installation / recovery API
// responses. Every parser here treats its input as `unknown` and returns
// either a validated domain value or a discriminated validation failure —
// callers must never cast an API response into a trusted shape. Parsers
// are intentionally conservative: an entry that fails validation is
// dropped (lists) or fails the whole parse (single-object contracts),
// never coerced into a plausible-looking success.

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] };

import type { InspectionReview } from './firmwareReview.ts';
import type { Device } from './firmwareUpdate.ts';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(value: unknown, list: readonly T[]): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function reqString(rec: Record<string, unknown>, key: string, errors: string[]): string | undefined {
  const v = rec[key];
  if (typeof v !== 'string' || v.length === 0) {
    errors.push(`${key} must be a non-empty string`);
    return undefined;
  }
  return v;
}

function optString(rec: Record<string, unknown>, key: string, errors: string[]): string | undefined {
  const v = rec[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') {
    errors.push(`${key} must be a string`);
    return undefined;
  }
  return v;
}

function nullableString(rec: Record<string, unknown>, key: string, errors: string[]): string | null {
  const v = rec[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') {
    errors.push(`${key} must be a string or null`);
    return null;
  }
  return v;
}

function reqBool(rec: Record<string, unknown>, key: string, errors: string[]): boolean | undefined {
  const v = rec[key];
  if (typeof v !== 'boolean') {
    errors.push(`${key} must be a boolean`);
    return undefined;
  }
  return v;
}

function optNumber(rec: Record<string, unknown>, key: string, errors: string[]): number | undefined {
  const v = rec[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    errors.push(`${key} must be a finite number`);
    return undefined;
  }
  return v;
}

const SHA256_RE = /^[0-9a-f]{64}$/i;
export function isSha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256_RE.test(value);
}

function fail<T>(errors: string[]): ValidationResult<T> {
  return { ok: false, errors: errors.length ? errors : ['invalid response'] };
}

// --- DFU inspect report (POST firmware/inspect for .dfu packages) ---

export interface DfuSeTarget {
  alternate: number;
  address: number;
  size: number;
}

export interface DfuSeReport {
  format: 'DfuSe' | 'DFU';
  dfuVersion: string;
  vendorId: string;
  productId: string;
  crcChecked: boolean;
  digestChecked: boolean;
  sha256: string;
  targets: DfuSeTarget[];
}

export function parseDfuSeReport(value: unknown): ValidationResult<DfuSeReport> {
  if (!isRecord(value)) return fail(['DFU inspect response must be an object']);
  const errors: string[] = [];
  const format = value.format === 'DfuSe' || value.format === 'DFU' ? value.format : undefined;
  if (!format) errors.push('format must be DfuSe or DFU');
  const dfuVersion = reqString(value, 'dfuVersion', errors);
  const vendorId = reqString(value, 'vendorId', errors);
  const productId = reqString(value, 'productId', errors);
  const crcChecked = reqBool(value, 'crcChecked', errors);
  const digestChecked = reqBool(value, 'digestChecked', errors);
  const sha256 = isSha256(value.sha256) ? value.sha256 : undefined;
  if (!sha256) errors.push('sha256 must be 64 hex characters');
  const rawTargets = value.targets;
  if (!Array.isArray(rawTargets)) errors.push('targets must be an array');
  const targets: DfuSeTarget[] = [];
  if (Array.isArray(rawTargets)) {
    for (const [i, t] of rawTargets.entries()) {
      if (!isRecord(t)) {
        errors.push(`targets[${i}] must be an object`);
        continue;
      }
      const alternate = t.alternate;
      const address = t.address;
      const size = t.size;
      if (
        typeof alternate !== 'number' || !Number.isSafeInteger(alternate) || alternate < 0 ||
        typeof address !== 'number' || !Number.isSafeInteger(address) || address < 0 ||
        typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0
      ) {
        errors.push(`targets[${i}] requires integer alternate>=0, address>=0, size>0`);
        continue;
      }
      targets.push({ alternate, address, size });
    }
  }
  if (errors.length || !format || !dfuVersion || !vendorId || !productId || crcChecked === undefined || digestChecked === undefined || !sha256) {
    return fail(errors);
  }
  return {
    ok: true,
    value: { format, dfuVersion, vendorId, productId, crcChecked, digestChecked, sha256, targets },
  };
}

// --- Offline library packages (GET firmware/library/compatible) ---

export interface CompatibleLibraryPackage {
  packageId: string;
  stack: string;
  target: string;
  version: string;
  fileName: string;
  sha256: string;
  byteCount?: number;
  boardId?: number;
  hardwareRevision?: string;
  vehicleType?: string;
  mcu?: string;
  manufacturer?: string;
  sourceUrl?: string;
}

function parseCompatiblePackage(value: unknown): CompatibleLibraryPackage | null {
  if (!isRecord(value)) return null;
  const errors: string[] = [];
  const packageId = reqString(value, 'packageId', errors);
  const target = reqString(value, 'target', errors);
  const version = reqString(value, 'version', errors);
  const fileName = reqString(value, 'fileName', errors);
  const sha256 = isSha256(value.sha256) ? value.sha256 : undefined;
  if (!sha256) return null;
  const byteCount = optNumber(value, 'byteCount', errors);
  const boardId = optNumber(value, 'boardId', errors);
  const stack = reqString(value, 'stack', errors);
  const hardwareRevision = optString(value, 'hardwareRevision', errors);
  const vehicleType = optString(value, 'vehicleType', errors);
  const mcu = optString(value, 'mcu', errors);
  const manufacturer = optString(value, 'manufacturer', errors);
  const sourceUrl = optString(value, 'sourceUrl', errors);
  if (errors.length || !packageId || !target || !version || !fileName || !stack) return null;
  return {
    packageId, stack, target, version, fileName, sha256,
    ...(byteCount !== undefined ? { byteCount } : {}),
    ...(boardId !== undefined ? { boardId } : {}),
    ...(hardwareRevision !== undefined ? { hardwareRevision } : {}),
    ...(vehicleType !== undefined ? { vehicleType } : {}),
    ...(mcu !== undefined ? { mcu } : {}),
    ...(manufacturer !== undefined ? { manufacturer } : {}),
    ...(sourceUrl !== undefined ? { sourceUrl } : {}),
  };
}

/** Validates one library package record (import/download responses). */
export function parseLibraryPackageRecord(value: unknown): ValidationResult<CompatibleLibraryPackage> {
  const parsed = parseCompatiblePackage(value);
  return parsed ? { ok: true, value: parsed } : fail(['library package record failed validation']);
}

/** Invalid entries are dropped: a malformed record must never claim a
 *  digest identity (libraryVersionForSha) or be offered for install. */
export function parseCompatiblePackages(value: unknown): CompatibleLibraryPackage[] {
  if (!isRecord(value) || !Array.isArray(value.packages)) return [];
  return value.packages.flatMap((p) => {
    const parsed = parseCompatiblePackage(p);
    return parsed ? [parsed] : [];
  });
}

// --- PX4 catalog / firmware image downloads ---

export interface CatalogImage {
  file: string;
  sha256?: string;
}

export interface Px4Catalog {
  release: string;
  images: CatalogImage[];
}

export function parseCatalogImages(value: unknown): CatalogImage[] {
  if (!Array.isArray(value)) return [];
  const out: CatalogImage[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.file !== 'string' || !item.file) continue;
    const sha256 = isSha256(item.sha256) ? item.sha256 : undefined;
    out.push({ file: item.file, ...(sha256 ? { sha256 } : {}) });
  }
  return out;
}

export function parsePx4Catalog(value: unknown): ValidationResult<Px4Catalog> {
  if (!isRecord(value)) return fail(['PX4 catalog response must be an object']);
  const errors: string[] = [];
  const release = reqString(value, 'release', errors);
  if (!Array.isArray(value.images)) errors.push('images must be an array');
  if (errors.length || !release) return fail(errors);
  return { ok: true, value: { release, images: parseCatalogImages(value.images) } };
}

export interface FirmwareImageDownload {
  base64: string;
  sha256: string;
  boardId?: number;
  url?: string;
  version?: string;
}

/** Validates a station firmware download response before any board-ID /
 *  digest comparison or package hand-off. */
export function parseFirmwareImageDownload(value: unknown): ValidationResult<FirmwareImageDownload> {
  if (!isRecord(value)) return fail(['firmware image response must be an object']);
  const errors: string[] = [];
  const base64 = reqString(value, 'base64', errors);
  const sha256 = isSha256(value.sha256) ? value.sha256 : undefined;
  if (!sha256) errors.push('sha256 must be 64 hex characters');
  const boardId = optNumber(value, 'boardId', errors);
  const url = optString(value, 'url', errors);
  const version = optString(value, 'version', errors);
  if (errors.length || !base64 || !sha256) return fail(errors);
  return {
    ok: true,
    value: {
      base64, sha256,
      ...(boardId !== undefined ? { boardId } : {}),
      ...(url !== undefined ? { url } : {}),
      ...(version !== undefined ? { version } : {}),
    },
  };
}

/** Shape handed from FirmwareLibrary to the manual-install workflow. */
export interface FirmwareLibraryImage {
  base64: string;
  sha256: string;
  boardId?: number;
  version?: string;
  family?: string;
  manufacturer?: string;
  hardwareRevision?: string;
  stack?: string;
  target?: string;
  libraryPackageId?: string;
}

// --- Install sessions + recovery assessment ---

export type FirmwareInstallIdentityStatus =
  | 'matched' | 'mismatch' | 'unconfirmed' | 'not-recorded' | 'confirmed-changed';

export type FirmwareInstallRecoveryAction =
  | 'blocked-different-controller'
  | 'identity-confirmation-required'
  | 'verify-startup'
  | 'controlled-reinstall'
  | 'inspect-then-fresh-install'
  | 'already-cleared';

const IDENTITY_STATUSES: readonly FirmwareInstallIdentityStatus[] = [
  'matched', 'mismatch', 'unconfirmed', 'not-recorded', 'confirmed-changed',
];
const RECOVERY_ACTIONS: readonly FirmwareInstallRecoveryAction[] = [
  'blocked-different-controller', 'identity-confirmation-required', 'verify-startup',
  'controlled-reinstall', 'inspect-then-fresh-install', 'already-cleared',
];

export interface InstallSessionSummary {
  sessionId: string;
  kind: string;
  stack: string;
  target: string | null;
  boardId: string | null;
  controllerSerial: string | null;
  applicationSerial: string | null;
  serialAliases: string[] | null;
  firmwareSha256: string;
  firmwareVersion: string | null;
  vehicleType: string | null;
  radioLinkModel: string | null;
  libraryPackageId: string | null;
  phase: string;
  verificationStatus: string | null;
  lastError: string | null;
  recoveryGuidance: string;
  /** Persisted post-flash reboot evidence (Task 015), when reported by backend. */
  bootRequested?: boolean | null;
  bootAcknowledged?: boolean | null;
  rebootOutcome?: 'acknowledged' | 'requested' | 'failed' | 'unsupported' | 'unknown' | null;
  bootError?: string | null;
}

const REBOOT_OUTCOMES = ['acknowledged', 'requested', 'failed', 'unsupported', 'unknown'] as const;

function parseInstallSession(value: unknown): InstallSessionSummary | null {
  if (!isRecord(value)) return null;
  const errors: string[] = [];
  const sessionId = reqString(value, 'sessionId', errors);
  const kind = optString(value, 'kind', errors) ?? '';
  const stack = reqString(value, 'stack', errors);
  const phase = reqString(value, 'phase', errors);
  if (errors.length || !sessionId || !stack || !phase) return null;
  const aliasesRaw = value.serialAliases;
  const serialAliases = Array.isArray(aliasesRaw)
    ? aliasesRaw.filter((s): s is string => typeof s === 'string')
    : null;
  const bootRequested = typeof value.bootRequested === 'boolean' ? value.bootRequested : undefined;
  const bootAcknowledged = typeof value.bootAcknowledged === 'boolean' ? value.bootAcknowledged : undefined;
  const rebootOutcome = isOneOf(value.rebootOutcome, REBOOT_OUTCOMES) ? value.rebootOutcome : undefined;
  const bootError = nullableString(value, 'bootError', errors);
  return {
    sessionId, kind, stack, phase,
    target: nullableString(value, 'target', errors),
    boardId: nullableString(value, 'boardId', errors),
    controllerSerial: nullableString(value, 'controllerSerial', errors),
    applicationSerial: nullableString(value, 'applicationSerial', errors),
    serialAliases,
    firmwareSha256: optString(value, 'firmwareSha256', errors) ?? '',
    firmwareVersion: nullableString(value, 'firmwareVersion', errors),
    vehicleType: nullableString(value, 'vehicleType', errors),
    radioLinkModel: nullableString(value, 'radioLinkModel', errors),
    libraryPackageId: nullableString(value, 'libraryPackageId', errors),
    verificationStatus: nullableString(value, 'verificationStatus', errors),
    lastError: nullableString(value, 'lastError', errors),
    recoveryGuidance: optString(value, 'recoveryGuidance', errors) ?? '',
    ...(bootRequested !== undefined ? { bootRequested } : {}),
    ...(bootAcknowledged !== undefined ? { bootAcknowledged } : {}),
    ...(rebootOutcome !== undefined ? { rebootOutcome } : {}),
    ...(bootError ? { bootError } : {}),
  };
}

/** Sessions without a usable identity are dropped, never shown as
 *  recoverable installs attributed to a guessed controller. */
export function parseInstallSessions(value: unknown): InstallSessionSummary[] {
  if (!isRecord(value) || !Array.isArray(value.sessions)) return [];
  return value.sessions.flatMap((s) => {
    const parsed = parseInstallSession(s);
    return parsed ? [parsed] : [];
  });
}

export interface InstallSessionAssessment {
  sessionId: string;
  phase: string;
  identityStatus: FirmwareInstallIdentityStatus;
  action: FirmwareInstallRecoveryAction;
  guidance: string;
  steps: string[];
  canCompleteOnStartupVerification: boolean;
  neverResumeErase: true;
}

export function parseInstallSessionAssessment(value: unknown): ValidationResult<InstallSessionAssessment> {
  if (!isRecord(value)) return fail(['assessment response must be an object']);
  const errors: string[] = [];
  const sessionId = reqString(value, 'sessionId', errors);
  const phase = reqString(value, 'phase', errors);
  const guidance = reqString(value, 'guidance', errors);
  const identityStatus = isOneOf(value.identityStatus, IDENTITY_STATUSES) ? value.identityStatus : undefined;
  if (!identityStatus) errors.push('identityStatus is not a known status');
  const action = isOneOf(value.action, RECOVERY_ACTIONS) ? value.action : undefined;
  if (!action) errors.push('action is not a known recovery action');
  const canComplete = reqBool(value, 'canCompleteOnStartupVerification', errors);
  if (value.neverResumeErase !== true) errors.push('neverResumeErase must be true');
  const steps = Array.isArray(value.steps)
    ? value.steps.filter((s): s is string => typeof s === 'string')
    : undefined;
  if (!steps) errors.push('steps must be an array');
  if (errors.length || !sessionId || !phase || !guidance || !identityStatus || !action || canComplete === undefined || !steps) {
    return fail(errors);
  }
  return {
    ok: true,
    value: { sessionId, phase, identityStatus, action, guidance, steps, canCompleteOnStartupVerification: canComplete, neverResumeErase: true },
  };
}

// --- Parameter backups + guided restore (post-install configuration) ---

export interface ParameterBackupSummary {
  backupId: string;
  label?: string;
  deviceSerial: string | null;
  installSessionId: string | null;
}

/** Backups without a usable id can never be previewed/applied — dropped. */
export function parseParameterBackups(value: unknown): ParameterBackupSummary[] {
  if (!isRecord(value) || !Array.isArray(value.backups)) return [];
  const out: ParameterBackupSummary[] = [];
  for (const item of value.backups) {
    if (!isRecord(item) || typeof item.backupId !== 'string' || !item.backupId) continue;
    const errors: string[] = [];
    out.push({
      backupId: item.backupId,
      label: optString(item, 'label', errors),
      deviceSerial: nullableString(item, 'deviceSerial', errors),
      installSessionId: nullableString(item, 'installSessionId', errors),
    });
  }
  return out;
}

export type RestoreParameterCategory = 'identity' | 'calibration' | 'actuator' | 'safety' | 'general';
export type RestorePlanStatus = 'restorable' | 'unchanged' | 'excluded' | 'missing-in-current' | 'not-selected';

const RESTORE_CATEGORIES: readonly RestoreParameterCategory[] = ['identity', 'calibration', 'actuator', 'safety', 'general'];
const RESTORE_STATUSES: readonly RestorePlanStatus[] = ['restorable', 'unchanged', 'excluded', 'missing-in-current', 'not-selected'];

export interface RestorePlanEntry {
  name: string;
  status: RestorePlanStatus;
  category: RestoreParameterCategory;
  backupValue?: number;
  currentValue?: number;
  reason?: string;
}

function parseRestorePlanEntry(value: unknown): RestorePlanEntry | null {
  if (!isRecord(value) || typeof value.name !== 'string' || !value.name) return null;
  if (!isOneOf(value.status, RESTORE_STATUSES)) return null;
  const errors: string[] = [];
  const category = isOneOf(value.category, RESTORE_CATEGORIES) ? value.category : undefined;
  if (!category) return null;
  const backupValue = optNumber(value, 'backupValue', errors);
  const currentValue = optNumber(value, 'currentValue', errors);
  const reason = optString(value, 'reason', errors);
  if (errors.length) return null;
  return {
    name: value.name,
    status: value.status,
    category,
    ...(backupValue !== undefined ? { backupValue } : {}),
    ...(currentValue !== undefined ? { currentValue } : {}),
    ...(reason !== undefined ? { reason } : {}),
  };
}

export interface RestorePlanCounts {
  restorable?: number;
  unchanged?: number;
  excluded?: number;
  'missing-in-current'?: number;
  'not-selected'?: number;
  total?: number;
}

export interface RestorePlan {
  backupId: string;
  revision: string;
  entries: RestorePlanEntry[];
  excluded: RestorePlanEntry[];
  counts: RestorePlanCounts;
  backupFirmwareVersion: string | null;
  currentFirmwareVersion: string | null;
  backupFamily: string | null;
  currentFamily: string | null;
  backupDeviceSerial: string | null;
  compatible: boolean;
  note: string;
}

/** A restore plan drives parameter writes, so a malformed shape fails the
 *  whole parse (no partial plan is ever applied) and a non-hex revision
 *  is rejected outright. Malformed individual entries are dropped. */
export function parseRestorePlan(value: unknown): ValidationResult<RestorePlan> {
  if (!isRecord(value)) return fail(['restore preview response must be an object']);
  const errors: string[] = [];
  const backupId = reqString(value, 'backupId', errors);
  const revision = typeof value.revision === 'string' && /^[0-9a-f]{64}$/i.test(value.revision)
    ? value.revision
    : undefined;
  if (!revision) errors.push('revision must be a 64-hex plan revision');
  const compatible = reqBool(value, 'compatible', errors);
  const note = reqString(value, 'note', errors);
  if (!Array.isArray(value.entries)) errors.push('entries must be an array');
  if (errors.length || !backupId || !revision || compatible === undefined || !note) return fail(errors);
  const rawEntries: unknown[] = Array.isArray(value.entries) ? value.entries : [];
  const entries = rawEntries.flatMap((e) => {
    const parsed = parseRestorePlanEntry(e);
    return parsed ? [parsed] : [];
  });
  const excluded = Array.isArray(value.excluded)
    ? value.excluded.flatMap((e: unknown) => {
        const parsed = parseRestorePlanEntry(e);
        return parsed && parsed.status === 'excluded' ? [parsed] : [];
      })
    : entries.filter((e) => e.status === 'excluded');
  const counts: RestorePlanCounts = {};
  if (isRecord(value.counts)) {
    for (const key of [...RESTORE_STATUSES, 'total'] as const) {
      const n = value.counts[key];
      if (typeof n === 'number' && Number.isFinite(n)) counts[key] = n;
    }
  }
  return {
    ok: true,
    value: {
      backupId, revision, entries, excluded, counts, compatible, note,
      backupFirmwareVersion: nullableString(value, 'backupFirmwareVersion', errors),
      currentFirmwareVersion: nullableString(value, 'currentFirmwareVersion', errors),
      backupFamily: nullableString(value, 'backupFamily', errors),
      currentFamily: nullableString(value, 'currentFamily', errors),
      backupDeviceSerial: nullableString(value, 'backupDeviceSerial', errors),
    },
  };
}

export type RestorationReportStatus =
  | 'restored' | 'failed' | 'skipped-excluded' | 'skipped-unchanged' | 'skipped-missing' | 'skipped-not-selected';

const REPORT_STATUSES: readonly RestorationReportStatus[] = [
  'restored', 'failed', 'skipped-excluded', 'skipped-unchanged', 'skipped-missing', 'skipped-not-selected',
];

export interface RestorationReportEntry {
  name: string;
  status: RestorationReportStatus;
  verified: boolean;
  error?: string;
  previousValue?: number;
  requestedValue?: number;
  verifiedValue?: number;
}

export interface RestorationReport {
  backupId: string;
  safetyBackupId: string;
  entries: RestorationReportEntry[];
  counts: {
    restored: number;
    failed: number;
    skippedExcluded: number;
    skippedUnchanged: number;
    skippedMissing: number;
    skippedNotSelected: number;
    total: number;
  };
  complete: boolean;
}

function reqCount(rec: Record<string, unknown>, key: string, errors: string[]): number {
  const v = rec[key];
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    errors.push(`counts.${key} must be a non-negative number`);
    return 0;
  }
  return v;
}

export function parseRestorationReport(value: unknown): ValidationResult<RestorationReport> {
  if (!isRecord(value)) return fail(['restore report response must be an object']);
  const errors: string[] = [];
  const backupId = reqString(value, 'backupId', errors);
  const safetyBackupId = reqString(value, 'safetyBackupId', errors);
  const complete = reqBool(value, 'complete', errors);
  if (!Array.isArray(value.entries)) errors.push('entries must be an array');
  if (!isRecord(value.counts)) errors.push('counts must be an object');
  if (errors.length || !backupId || !safetyBackupId || complete === undefined) return fail(errors);
  const countsRec: Record<string, unknown> = isRecord(value.counts) ? value.counts : {};
  const counts = {
    restored: reqCount(countsRec, 'restored', errors),
    failed: reqCount(countsRec, 'failed', errors),
    skippedExcluded: reqCount(countsRec, 'skippedExcluded', errors),
    skippedUnchanged: reqCount(countsRec, 'skippedUnchanged', errors),
    skippedMissing: reqCount(countsRec, 'skippedMissing', errors),
    skippedNotSelected: reqCount(countsRec, 'skippedNotSelected', errors),
    total: reqCount(countsRec, 'total', errors),
  };
  if (errors.length) return fail(errors);
  const entries: RestorationReportEntry[] = [];
  const rawReportEntries: unknown[] = Array.isArray(value.entries) ? value.entries : [];
  for (const item of rawReportEntries) {
    if (!isRecord(item) || typeof item.name !== 'string' || !item.name) continue;
    if (!isOneOf(item.status, REPORT_STATUSES)) continue;
    const eErrors: string[] = [];
    entries.push({
      name: item.name,
      status: item.status,
      verified: item.verified === true,
      error: optString(item, 'error', eErrors),
      previousValue: optNumber(item, 'previousValue', eErrors),
      requestedValue: optNumber(item, 'requestedValue', eErrors),
      verifiedValue: optNumber(item, 'verifiedValue', eErrors),
    });
  }
  return { ok: true, value: { backupId, safetyBackupId, entries, counts, complete } };
}

// --- Discovery / link summaries used for isolation checks ---

export interface DiscoveryPort {
  path: string;
  serialNumber?: string;
  linkId?: string;
  radio?: boolean;
  state?: string;
  detail?: string;
}

export function parseDiscoveryPorts(value: unknown): DiscoveryPort[] {
  if (!isRecord(value) || !Array.isArray(value.ports)) return [];
  const out: DiscoveryPort[] = [];
  for (const item of value.ports) {
    if (!isRecord(item) || typeof item.path !== 'string' || !item.path) continue;
    const errors: string[] = [];
    out.push({
      path: item.path,
      serialNumber: optString(item, 'serialNumber', errors),
      linkId: optString(item, 'linkId', errors),
      radio: typeof item.radio === 'boolean' ? item.radio : undefined,
      state: optString(item, 'state', errors),
      detail: optString(item, 'detail', errors),
    });
  }
  return out;
}

export interface LinkStateSummary {
  state?: string;
}

export function parseLinkStates(value: unknown): LinkStateSummary[] {
  if (!isRecord(value) || !Array.isArray(value.links)) return [];
  const out: LinkStateSummary[] = [];
  for (const item of value.links) {
    if (!isRecord(item)) continue;
    out.push({ state: typeof item.state === 'string' ? item.state : undefined });
  }
  return out;
}

export interface VehicleConnectionSummary {
  connectionStatus?: string;
}

export function parseVehicleConnections(value: unknown): VehicleConnectionSummary[] {
  if (!isRecord(value) || !Array.isArray(value.vehicles)) return [];
  const out: VehicleConnectionSummary[] = [];
  for (const item of value.vehicles) {
    if (!isRecord(item)) continue;
    out.push({ connectionStatus: typeof item.connectionStatus === 'string' ? item.connectionStatus : undefined });
  }
  return out;
}

// --- ArduPilot bootloader update over MAVLink (POST recovery/update-bootloader) ---

export interface BootloaderUpdateResult {
  acknowledged: boolean;
  fallbackRequired: boolean;
  methodLabel: string;
  reason?: string;
  note?: string;
}

/** Validates the bootloader update response. A missing acknowledgement flag is
 *  treated as a failure so the UI never reports an unconfirmed update as sent. */
export function parseBootloaderUpdateResult(value: unknown): BootloaderUpdateResult {
  if (!isRecord(value)) throw Error('Bootloader update returned no result.');
  if (typeof value.acknowledged !== 'boolean' || typeof value.fallbackRequired !== 'boolean')
    throw Error('Bootloader update result is missing the acknowledgement fields.');
  return {
    acknowledged: value.acknowledged,
    fallbackRequired: value.fallbackRequired,
    methodLabel: typeof value.methodLabel === 'string' ? value.methodLabel : 'MAV_CMD_FLASH_BOOTLOADER',
    ...(typeof value.reason === 'string' && value.reason ? { reason: value.reason } : {}),
    ...(typeof value.note === 'string' && value.note ? { note: value.note } : {}),
  };
}

// --- ArduPilot SD-card firmware install (POST files/sdcard-firmware) ---

export interface SdcardFirmwareResult {
  path: string;
  bytes: number;
  md5: string;
  gitVersion?: string;
  previousFlashMarker: boolean;
}

/** Validates the SD-card install response. The upload and readback flags plus
 *  the digest must all be present, otherwise the bootloader would boot with an
 *  unverified or partly written image. */
export function parseSdcardFirmwareResult(value: unknown): SdcardFirmwareResult {
  if (!isRecord(value)) throw Error('SD-card firmware install returned no result.');
  if (typeof value.path !== 'string' || !/^\/[\w.-]+$/.test(value.path) || value.uploaded !== true || value.readbackVerified !== true)
    throw Error('SD-card firmware install did not confirm the verified upload and readback.');
  if (typeof value.bytes !== 'number' || !Number.isInteger(value.bytes) || value.bytes <= 0)
    throw Error('SD-card firmware install result is missing the image size.');
  if (typeof value.md5 !== 'string' || !/^[0-9a-f]{32}$/.test(value.md5))
    throw Error('SD-card firmware install result has no verified MD5 digest.');
  return {
    path: value.path,
    bytes: value.bytes,
    md5: value.md5,
    ...(typeof value.gitVersion === 'string' && value.gitVersion ? { gitVersion: value.gitVersion } : {}),
    previousFlashMarker: value.previousFlashMarker === true,
  };
}

// --- recovery/inspect review ticket ---

/** Validates the inspection response and binds it to the operator-confirmed
 *  device identity. A review without a ticket, geometry or digest can never
 *  arm an erase, so the whole parse fails rather than defaulting fields. */
export function parseInspectionReview(
  value: unknown,
  binding: { port: string; serial: string; vendorId?: string; productId?: string },
): ValidationResult<InspectionReview> {
  if (!isRecord(value)) return fail(['inspection response must be an object']);
  const errors: string[] = [];
  const ticket = reqString(value, 'ticket', errors);
  const expires = optNumber(value, 'expires', errors);
  const boardId = optNumber(value, 'boardId', errors);
  const boardRev = optNumber(value, 'boardRev', errors);
  const flashSize = optNumber(value, 'flashSize', errors);
  const imageSize = optNumber(value, 'imageSize', errors);
  const format = optString(value, 'format', errors);
  const sha256 = isSha256(value.sha256) ? value.sha256 : undefined;
  if (!sha256) errors.push('sha256 must be 64 hex characters');
  if (expires === undefined) errors.push('expires must be a finite number');
  if (boardId === undefined) errors.push('boardId must be a finite number');
  if (boardRev === undefined) errors.push('boardRev must be a finite number');
  if (flashSize === undefined) errors.push('flashSize must be a finite number');
  if (imageSize === undefined) errors.push('imageSize must be a finite number');
  if (errors.length || !ticket || !sha256) return fail(errors);
  return {
    ok: true,
    value: {
      ticket, expires: expires!, boardId: boardId!, boardRev: boardRev!,
      flashSize: flashSize!, imageSize: imageSize!, sha256,
      port: binding.port,
      serial: binding.serial,
      ...(binding.vendorId !== undefined ? { vendorId: binding.vendorId } : {}),
      ...(binding.productId !== undefined ? { productId: binding.productId } : {}),
      ...(format !== undefined ? { format } : {}),
    },
  };
}

// --- Recovery USB devices (GET recovery/devices) ---

/** Validates one backend-reported USB device into the strict Device shape
 *  (path, serial number and vendor id are mandatory identity fields). */
export function parseRecoveryDevice(value: unknown): Device | null {
  if (!isRecord(value)) return null;
  const errors: string[] = [];
  const path = reqString(value, 'path', errors);
  const serialNumber = reqString(value, 'serialNumber', errors);
  const vendorId = reqString(value, 'vendorId', errors);
  if (errors.length || !path || !serialNumber || !vendorId) return null;
  const productId = optString(value, 'productId', errors);
  const friendlyName = optString(value, 'friendlyName', errors);
  const manufacturer = optString(value, 'manufacturer', errors);
  const pnpId = optString(value, 'pnpId', errors);
  const locationId = optString(value, 'locationId', errors);
  const radioAdapter = typeof value.radioAdapter === 'boolean' ? value.radioAdapter : undefined;
  const recoveryEligible = typeof value.recoveryEligible === 'boolean' ? value.recoveryEligible : undefined;
  const firmwareModelRaw = value.firmwareModel;
  const firmwareModel =
    firmwareModelRaw === 'CrossFlight' || firmwareModelRaw === 'CrossFlight-CE' ||
    firmwareModelRaw === 'CrossRace' || firmwareModelRaw === 'CrossRace-Pro' ||
    firmwareModelRaw === 'mini-pix' || firmwareModelRaw === 'conflict'
      ? firmwareModelRaw
      : undefined;
  return {
    path, serialNumber, vendorId,
    ...(productId !== undefined ? { productId } : {}),
    ...(friendlyName !== undefined ? { friendlyName } : {}),
    ...(manufacturer !== undefined ? { manufacturer } : {}),
    ...(pnpId !== undefined ? { pnpId } : {}),
    ...(locationId !== undefined ? { locationId } : {}),
    ...(radioAdapter !== undefined ? { radioAdapter } : {}),
    ...(recoveryEligible !== undefined ? { recoveryEligible } : {}),
    ...(firmwareModel !== undefined ? { firmwareModel } : {}),
  };
}

export function parseRecoveryDevices(value: unknown): Device[] {
  if (!isRecord(value) || !Array.isArray(value.devices)) return [];
  return value.devices.flatMap((d) => {
    const parsed = parseRecoveryDevice(d);
    return parsed ? [parsed] : [];
  });
}

// ---------------------------------------------------------------------------
// Task 117: Runtime validators for FPV/MSP/Cloud/Compatibility API responses
// ---------------------------------------------------------------------------

import type { MspStartupProbeResponse } from './betaflightStartup.ts';
import type { InavProbeResponse, InavSensorHealthState } from './inavStartup.ts';
import type { FpvRelease } from './fpvImage.ts';
import type { CloudBuildOption, CloudBuildOptionsCatalog } from './betaflightCloud.ts';

/** Validates POST firmware/install-sessions response before storing a session ID. */
export function parseInstallSessionCreatedResponse(value: unknown): ValidationResult<{ sessionId: string }> {
  if (!isRecord(value)) return fail(['install session response must be an object']);
  const errors: string[] = [];
  const sessionId = reqString(value, 'sessionId', errors);
  if (errors.length || !sessionId) return fail(errors);
  return { ok: true, value: { sessionId } };
}

const MSP_STATUS_VALUES = ['confirmed', 'mismatch', 'unconfirmed'] as const;
const SENSOR_HEALTH_VALUES = ['healthy', 'degraded', 'unconfirmed'] as const;

/** Validates POST firmware/fpv/msp-probe responses into the typed MspStartupProbeResponse shape. */
export function parseMspStartupProbeResponse(value: unknown): MspStartupProbeResponse {
  if (!isRecord(value)) {
    return { port: '', responded: false, status: 'unconfirmed', autoReflashAllowed: false, mismatchReason: 'Malformed MSP probe response.' };
  }
  const errors: string[] = [];
  const port = typeof value.port === 'string' ? value.port : '';
  const responded = value.responded === true;
  const status = isOneOf(value.status, MSP_STATUS_VALUES) ? value.status : undefined;
  const connectionReleased = typeof value.connectionReleased === 'boolean' ? value.connectionReleased : undefined;
  const variant = optString(value, 'variant', errors);
  const version = optString(value, 'version', errors);
  const apiVersion = optString(value, 'apiVersion', errors);
  const boardId = optString(value, 'boardId', errors);
  const hardwareRevision = optNumber(value, 'hardwareRevision', errors);
  const targetName = optString(value, 'targetName', errors);
  const boardName = optString(value, 'boardName', errors);
  const manufacturerId = optString(value, 'manufacturerId', errors);
  const buildInfo = optString(value, 'buildInfo', errors);
  const matchesExpected = typeof value.matchesExpected === 'boolean' ? value.matchesExpected : undefined;
  const mismatchReason = optString(value, 'mismatchReason', errors);
  return {
    port,
    responded,
    ...(status ? { status } : {}),
    ...(connectionReleased !== undefined ? { connectionReleased } : {}),
    ...(variant !== undefined ? { variant } : {}),
    ...(version !== undefined ? { version } : {}),
    ...(apiVersion !== undefined ? { apiVersion } : {}),
    ...(boardId !== undefined ? { boardId } : {}),
    ...(hardwareRevision !== undefined ? { hardwareRevision } : {}),
    ...(targetName !== undefined ? { targetName } : {}),
    ...(boardName !== undefined ? { boardName } : {}),
    ...(manufacturerId !== undefined ? { manufacturerId } : {}),
    ...(buildInfo !== undefined ? { buildInfo } : {}),
    ...(matchesExpected !== undefined ? { matchesExpected } : {}),
    ...(mismatchReason !== undefined ? { mismatchReason } : {}),
    autoReflashAllowed: false,
  };
}

/** Validates POST firmware/fpv/inav-probe responses into the typed InavProbeResponse shape. */
export function parseInavProbeResponse(value: unknown): InavProbeResponse {
  if (!isRecord(value)) {
    return {
      port: '',
      responded: false,
      firmware: { status: 'unconfirmed', mismatchReason: 'Malformed INAV probe response.', autoReflashAllowed: false },
      sensorHealth: { state: 'unconfirmed', available: [], faults: [] },
      autoReflashAllowed: false,
    };
  }
  const fwRec = isRecord(value.firmware) ? value.firmware : {};
  const shRec = isRecord(value.sensorHealth) ? value.sensorHealth : {};
  const errors: string[] = [];
  const firmwareStatus = isOneOf(fwRec.status, MSP_STATUS_VALUES) ? fwRec.status : undefined;
  const sensorState = isOneOf(shRec.state, SENSOR_HEALTH_VALUES) ? (shRec.state as InavSensorHealthState) : undefined;
  const strList = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  return {
    port: typeof value.port === 'string' ? value.port : '',
    responded: value.responded === true,
    ...(typeof value.connectionReleased === 'boolean' ? { connectionReleased: value.connectionReleased } : {}),
    firmware: {
      ...(firmwareStatus ? { status: firmwareStatus } : {}),
      ...(optString(fwRec, 'variant', errors) !== undefined ? { variant: fwRec.variant as string } : {}),
      ...(optString(fwRec, 'version', errors) !== undefined ? { version: fwRec.version as string } : {}),
      ...(optString(fwRec, 'apiVersion', errors) !== undefined ? { apiVersion: fwRec.apiVersion as string } : {}),
      ...(optString(fwRec, 'boardId', errors) !== undefined ? { boardId: fwRec.boardId as string } : {}),
      ...(optNumber(fwRec, 'hardwareRevision', errors) !== undefined ? { hardwareRevision: fwRec.hardwareRevision as number } : {}),
      ...(optString(fwRec, 'targetName', errors) !== undefined ? { targetName: fwRec.targetName as string } : {}),
      ...(optString(fwRec, 'boardName', errors) !== undefined ? { boardName: fwRec.boardName as string } : {}),
      ...(optString(fwRec, 'manufacturerId', errors) !== undefined ? { manufacturerId: fwRec.manufacturerId as string } : {}),
      ...(optString(fwRec, 'buildInfo', errors) !== undefined ? { buildInfo: fwRec.buildInfo as string } : {}),
      ...(typeof fwRec.matchesExpected === 'boolean' ? { matchesExpected: fwRec.matchesExpected } : {}),
      ...(optString(fwRec, 'mismatchReason', errors) !== undefined ? { mismatchReason: fwRec.mismatchReason as string } : {}),
      autoReflashAllowed: false,
    },
    sensorHealth: {
      ...(sensorState ? { state: sensorState } : {}),
      available: strList(shRec.available),
      faults: strList(shRec.faults),
      activeSensors: strList(shRec.activeSensors),
      ...(optString(shRec, 'detail', errors) !== undefined ? { detail: shRec.detail as string } : {}),
    },
    autoReflashAllowed: false,
  };
}

/** Validates POST firmware/fpv/catalog responses, dropping malformed release entries. */
export function parseFpvCatalogResponse(value: unknown): ValidationResult<{ releases: FpvRelease[] }> {
  if (!isRecord(value) || !Array.isArray(value.releases)) {
    return fail(['FPV catalog response must contain a releases array']);
  }
  const releases: FpvRelease[] = [];
  for (const item of value.releases) {
    if (!isRecord(item)) continue;
    const sha256 = isSha256(item.sha256) ? item.sha256 : undefined;
    if (
      !sha256 ||
      typeof item.version !== 'string' || !item.version ||
      typeof item.target !== 'string' || !item.target ||
      typeof item.file !== 'string' || !item.file
    ) continue;
    releases.push({
      version: item.version,
      target: item.target,
      file: item.file,
      sha256,
      ...(typeof item.mcu === 'string' && item.mcu ? { mcu: item.mcu } : {}),
      ...(typeof item.manufacturer === 'string' && item.manufacturer ? { manufacturer: item.manufacturer } : {}),
      ...(typeof item.boardIdentifier === 'string' && item.boardIdentifier ? { boardIdentifier: item.boardIdentifier } : {}),
    });
  }
  return { ok: true, value: { releases } };
}

export function parseFpvPackageResponse(value: unknown): ValidationResult<{ base64: string }> {
  if (!isRecord(value) || typeof value.base64 !== 'string' || !value.base64) {
    return fail(['FPV package response must contain non-empty base64 data']);
  }
  return { ok: true, value: { base64: value.base64 } };
}

export function parseLibraryPackageBytesResponse(value: unknown): ValidationResult<{ base64: string; sha256: string }> {
  if (!isRecord(value) || typeof value.base64 !== 'string' || !value.base64) {
    return fail(['library package bytes response must contain non-empty base64 data']);
  }
  if (!isRecord(value.package) || !isSha256(value.package.sha256)) {
    return fail(['library package bytes response must contain a valid package.sha256']);
  }
  return { ok: true, value: { base64: value.base64, sha256: value.package.sha256 } };
}

export function parseCloudTargetReleasesResponse(
  value: unknown,
): ValidationResult<{ releases: Array<{ release: string; type?: string; date?: string }> }> {
  if (!isRecord(value) || !Array.isArray(value.releases)) {
    return fail(['cloud target releases response must contain a releases array']);
  }
  const releases = value.releases.flatMap((r) => {
    if (!isRecord(r) || typeof r.release !== 'string' || !r.release) return [];
    return [{
      release: r.release,
      ...(typeof r.type === 'string' && r.type ? { type: r.type } : {}),
      ...(typeof r.date === 'string' && r.date ? { date: r.date } : {}),
    }];
  });
  return { ok: true, value: { releases } };
}

function parseCloudBuildOptionList(raw: unknown): CloudBuildOption[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!isRecord(item) || typeof item.value !== 'string' || typeof item.name !== 'string') return [];
    return [{
      value: item.value,
      name: item.name,
      default: item.default === true,
      ...(typeof item.includesTelemetry === 'boolean' ? { includesTelemetry: item.includesTelemetry } : {}),
    }];
  });
}

export function parseCloudBuildOptionsResponse(value: unknown): ValidationResult<CloudBuildOptionsCatalog> {
  if (!isRecord(value)) return fail(['cloud build options response must be an object']);
  return {
    ok: true,
    value: {
      release: typeof value.release === 'string' ? value.release : '',
      radioProtocols: parseCloudBuildOptionList(value.radioProtocols),
      telemetryProtocols: parseCloudBuildOptionList(value.telemetryProtocols),
      motorProtocols: parseCloudBuildOptionList(value.motorProtocols),
      generalOptions: parseCloudBuildOptionList(value.generalOptions),
    },
  };
}

export function parseCloudBuildStatusResponse(
  value: unknown,
): ValidationResult<{ state: string; target?: string; release?: string }> {
  if (!isRecord(value)) return fail(['cloud build status response must be an object']);
  return {
    ok: true,
    value: {
      state: typeof value.state === 'string' && value.state ? value.state : 'unknown',
      ...(typeof value.target === 'string' && value.target ? { target: value.target } : {}),
      ...(typeof value.release === 'string' && value.release ? { release: value.release } : {}),
    },
  };
}

export function parseCloudBuildLogResponse(value: unknown): ValidationResult<{ log: string }> {
  if (!isRecord(value) || typeof value.log !== 'string') return fail(['cloud build log response must contain log string']);
  return { ok: true, value: { log: value.log } };
}

export function parseCloudBuildSubmitResponse(value: unknown): ValidationResult<{ buildKey: string; status: string }> {
  if (!isRecord(value)) return fail(['cloud build submit response must be an object']);
  const errors: string[] = [];
  const buildKey = reqString(value, 'buildKey', errors);
  const status = typeof value.status === 'string' ? value.status : 'queued';
  if (errors.length || !buildKey) return fail(errors);
  return { ok: true, value: { buildKey, status } };
}

export function parseCloudBuildHexResponse(
  value: unknown,
): ValidationResult<{ base64: string; sha256: string; bytes: number; libraryPackage?: unknown }> {
  if (!isRecord(value)) return fail(['cloud build hex response must be an object']);
  const errors: string[] = [];
  const base64 = reqString(value, 'base64', errors);
  const sha256 = isSha256(value.sha256) ? value.sha256 : undefined;
  if (!sha256) errors.push('sha256 must be 64 hex characters');
  const bytes = typeof value.bytes === 'number' && Number.isFinite(value.bytes) && value.bytes > 0 ? value.bytes : undefined;
  if (bytes === undefined) errors.push('bytes must be a positive number');
  if (errors.length || !base64 || !sha256 || bytes === undefined) return fail(errors);
  return {
    ok: true,
    value: {
      base64,
      sha256,
      bytes,
      ...(value.libraryPackage !== undefined ? { libraryPackage: value.libraryPackage } : {}),
    },
  };
}

// --- Hardware compatibility dashboard (GET firmware/compatibility, Task 026) ---

export interface CompatibilityDashboardVersion {
  stack: string;
  target: string;
  version: string;
  family?: string;
  source?: 'pinned' | 'reviewed-catalog';
}

export interface CompatibilityDashboardRow {
  boardId: string;
  manufacturer: string;
  model: string;
  revisions: string[];
  processor: string;
  processorFamily: string;
  flashBytes: number;
  firmwareFamilies: string[];
  targets: string[];
  availableVersions: CompatibilityDashboardVersion[];
  installationMethods: string[];
  recoveryMethods: string[];
  recoveryStatus: string;
  validationStatus: string;
  requiresRevisionConfirm: boolean;
  bootloaderNote?: string;
  ambiguityGroup?: string;
  blockReason?: string;
  docsUrl?: string;
}

export interface CompatibilityDashboardSummary {
  reviewedAt: string;
  releases: Record<string, string>;
  totalBoards: number;
  byValidationStatus: Record<string, number>;
  rows: CompatibilityDashboardRow[];
}

export function parseCompatibilityDashboardResponse(value: unknown): ValidationResult<CompatibilityDashboardSummary> {
  if (!isRecord(value) || !Array.isArray(value.rows)) {
    return fail(['compatibility dashboard response must contain a rows array']);
  }
  const strList = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const rows: CompatibilityDashboardRow[] = [];
  for (const item of value.rows) {
    if (!isRecord(item) || typeof item.manufacturer !== 'string' || typeof item.model !== 'string') continue;
    const versions: CompatibilityDashboardVersion[] = Array.isArray(item.availableVersions)
      ? item.availableVersions.flatMap((v) => {
          if (!isRecord(v) || typeof v.stack !== 'string' || typeof v.target !== 'string' || typeof v.version !== 'string') return [];
          return [{
            stack: v.stack,
            target: v.target,
            version: v.version,
            ...(typeof v.family === 'string' && v.family ? { family: v.family } : {}),
            ...(v.source === 'pinned' || v.source === 'reviewed-catalog' ? { source: v.source } : {}),
          }];
        })
      : [];
    rows.push({
      boardId: typeof item.boardId === 'string' ? item.boardId : `${item.manufacturer}:${item.model}`,
      manufacturer: item.manufacturer,
      model: item.model,
      revisions: strList(item.revisions),
      processor: typeof item.processor === 'string' ? item.processor : '',
      processorFamily: typeof item.processorFamily === 'string' ? item.processorFamily : '',
      flashBytes: typeof item.flashBytes === 'number' && Number.isFinite(item.flashBytes) ? item.flashBytes : 0,
      firmwareFamilies: strList(item.firmwareFamilies),
      targets: strList(item.targets),
      availableVersions: versions,
      installationMethods: strList(item.installationMethods),
      recoveryMethods: strList(item.recoveryMethods),
      recoveryStatus: typeof item.recoveryStatus === 'string' ? item.recoveryStatus : 'unknown',
      validationStatus: typeof item.validationStatus === 'string' ? item.validationStatus : 'software-reviewed',
      requiresRevisionConfirm: item.requiresRevisionConfirm === true,
      ...(typeof item.bootloaderNote === 'string' && item.bootloaderNote ? { bootloaderNote: item.bootloaderNote } : {}),
      ...(typeof item.ambiguityGroup === 'string' && item.ambiguityGroup ? { ambiguityGroup: item.ambiguityGroup } : {}),
      ...(typeof item.blockReason === 'string' && item.blockReason ? { blockReason: item.blockReason } : {}),
      ...(typeof item.docsUrl === 'string' && item.docsUrl ? { docsUrl: item.docsUrl } : {}),
    });
  }
  const releases: Record<string, string> = {};
  if (isRecord(value.releases)) {
    for (const [k, v] of Object.entries(value.releases)) {
      if (typeof v === 'string') releases[k] = v;
    }
  }
  const byValidationStatus: Record<string, number> = {};
  if (isRecord(value.byValidationStatus)) {
    for (const [k, v] of Object.entries(value.byValidationStatus)) {
      if (typeof v === 'number' && Number.isFinite(v)) byValidationStatus[k] = v;
    }
  }
  return {
    ok: true,
    value: {
      reviewedAt: typeof value.reviewedAt === 'string' ? value.reviewedAt : '',
      releases,
      totalBoards: typeof value.totalBoards === 'number' && Number.isFinite(value.totalBoards) ? value.totalBoards : rows.length,
      byValidationStatus,
      rows,
    },
  };
}
