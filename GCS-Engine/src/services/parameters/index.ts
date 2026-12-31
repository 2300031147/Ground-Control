import { parameterFile, planImport, validateValue } from './transfer.js';
import crypto from 'node:crypto';
import type { ManagedService } from '../../core/index.js';
import type { ParameterMetadata } from '../../firmware/index.js';
import type {
  ExtParamAckResult,
  FileTransferMicroservice,
  ParameterMicroservice,
  WireExtParamValue,
  WireParamValue,
} from '../../microservices/index.js';
import { ComponentParameterMetadataStore } from './component-metadata.js';
import {
  buildRestorePlan,
  classifyRestoreParameter,
  countRestorePlanStatuses,
  hashRestorePlan,
  RESTORE_VALUE_EPSILON,
  type BuildRestorePlanOptions,
  type RestoreParameterCategory,
  type RestorePlanCounts,
  type RestorePlanEntry,
} from './restore.js';
import { parseParameterXmlCatalog } from './xml-catalog.js';
import {
  ParameterMetadataRetriever,
  type DetectedFirmware,
  type MetadataFirmwareFamily,
  type MetadataSelection,
  type ParameterCatalogDescriptor,
} from './metadata-retrieval.js';
import { catalogFamily } from './reference.js';
import {
  canonicalFirmwareVersion,
  firmwareVersionCompatibleWithLimitedEvidence,
  sessionSerialMatches,
  STARTUP_VERIFIED_STATUS_PREFIX,
} from '../firmware-flash/install-sessions.js';
import { evaluateBackupHardwareIdentity } from '../firmware-flash/compatibility.js';

type LiveHardwareIdentity = {
  apjBoardId?: number;
  px4BoardId?: number;
  hardwareRevision?: string | number | null;
  boardModel?: string | null;
  model?: string | null;
};

export {
  classifyRestoreParameter,
  buildRestorePlan,
  hashRestorePlan,
  computeRestoreRevision,
  countRestorePlanStatuses,
  DEFAULT_RESTORE_CATEGORIES,
  RESTORE_VALUE_EPSILON,
} from './restore.js';
export type {
  BuildRestorePlanOptions,
  ParameterClassification,
  RestoreParameterCategory,
  RestorePlanCounts,
  RestorePlanEntry,
  RestorePlanStatus,
} from './restore.js';
export {
  ParameterMetadataRetriever,
  type DetectedFirmware,
  type MetadataFirmwareFamily,
  type MetadataSelection,
  type ParameterCatalogDescriptor,
} from './metadata-retrieval.js';
import {
  GcsError,
  type AuthorizationContext,
  type ServiceHealth,
  type VehicleKey,
} from '../../models/index.js';
import type { SecurityManager } from '../../security/index.js';
import type {
  ParameterBackupRecord,
  ParameterHistoryRecord,
  StorageRepositories,
} from '../../storage/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export interface EnrichedParameter {
  name: string;
  value: number;
  wireType: number;
  index: number;
  count: number;
  updatedAtMs: number;
  metadata?: ParameterMetadata;
}

export interface ParameterSyncSummary {
  vehicleKey: VehicleKey;
  totalExpected: number;
  receivedCount: number;
  missingIndices: number[];
  complete: boolean;
}

export interface ParameterDiffEntry {
  name: string;
  valueA: number | null;
  valueB: number | null;
  status: 'changed' | 'added_in_b' | 'removed_in_b';
}

export interface RestorePreview {
  backupId: string;
  vehicleKey: VehicleKey;
  entries: RestorePlanEntry[];
  counts: RestorePlanCounts;
  /** Subset of `entries` whose status is `excluded`. */
  excluded: RestorePlanEntry[];
  /**
   * Revision over the selection-independent base plan (values, categories and
   * statuses without `selectedNames`), so selecting a subset at apply time
   * does not invalidate a revision obtained from a full preview.
   */
  revision: string;
  backupFirmwareVersion: string | null;
  currentFirmwareVersion: string | null;
  backupFamily: string | null;
  currentFamily: string | null;
  /** Physical USB serial stamped on the backup, when recorded. */
  backupDeviceSerial?: string | null;
  /** False when a backup parameter is absent from current firmware or the firmware family differs. */
  compatible: boolean;
  /** Board identity verification status from backend-observed telemetry. */
  boardIdentityStatus: 'matched' | 'mismatch' | 'unverified' | 'not-recorded';
  /** Explicit warnings when the backup recorded board IDs that live telemetry did not report. */
  boardIdentityWarnings: string[];
  note: string;
}

export interface RestorationReportEntry {
  name: string;
  previousValue?: number;
  requestedValue?: number;
  verifiedValue?: number;
  verified: boolean;
  status: 'restored' | 'failed' | 'skipped-excluded' | 'skipped-unchanged' | 'skipped-missing' | 'skipped-not-selected';
  error?: string;
}

export interface RestorationReport {
  backupId: string;
  vehicleKey: VehicleKey;
  safetyBackupId: string;
  startedAtMs: number;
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

export class ParameterService implements ManagedService {
  public readonly name = 'svc-parameters';
  private readonly componentMetadataByVehicle = new WeakMap<object, ComponentParameterMetadataStore>();
  private readonly loadedCatalogs = new Map<string, ParameterCatalogDescriptor>();
  private readonly metadataRetriever: ParameterMetadataRetriever;

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly msParams: ParameterMicroservice,
    private readonly security: SecurityManager,
    private readonly repos: StorageRepositories,
    private readonly msFiles?: FileTransferMicroservice,
    /**
     * Backend-derived live controller identity: resolves the vehicle's
     * current USB serial from its own link/device state (never from a
     * client-supplied string). Return contract:
     * - string: the live device's USB serial, resolved by the backend.
     * - null: the link is not a local physical serial device (TCP /
     *   simulator); no backend USB identity exists to compare, so only
     *   the presented-serial check applies.
     * - undefined: the link IS a local serial device but its serial
     *   could not be resolved. Restoration of a backup that recorded a
     *   device serial is blocked in this case.
     */
    private readonly liveDeviceSerialResolver?: (vehicleKey: VehicleKey) => Promise<string | null | undefined>,
    /**
     * Optional parameter metadata catalog loader (Task 046). When supplied,
     * retrieveMetadata validates family/vehicle/version strictly via
     * ParameterMetadataRetriever and caches matched catalogs without ever
     * substituting incompatible releases.
     */
    private readonly metadataLoader?: (detected: DetectedFirmware) => Promise<ParameterCatalogDescriptor | null>,
  ) {
    this.metadataRetriever = new ParameterMetadataRetriever(async (detected) => {
      const key = `${detected.family}:${detected.vehicle}:${detected.version.trim().replace(/^v/i, '').toLowerCase()}`;
      const loaded = this.loadedCatalogs.get(key) ?? null;
      if (!this.metadataLoader) return loaded;
      return (await this.metadataLoader(detected)) ?? loaded;
    });
  }

  private registerLoadedCatalog(input: {
    family: MetadataFirmwareFamily;
    vehicle: string;
    version: string;
    source: ParameterCatalogDescriptor['source'];
    sha256: string;
    parameterCount: number;
  }): void {
    const key = `${input.family}:${input.vehicle}:${input.version.trim().replace(/^v/i, '').toLowerCase()}`;
    this.loadedCatalogs.set(key, {
      id: `loaded-${input.sha256.slice(0, 16)}`,
      ...input,
      loadedAtMs: Date.now(),
    });
  }

  /**
   * Detect firmware identity for a connected vehicle and retrieve validated
   * parameter catalog metadata via ParameterMetadataRetriever (Task 046).
   * Never substitutes metadata from a mismatched family, vehicle or version.
   */
  async retrieveMetadata(
    vehicleKey: VehicleKey,
    overrideLoader?: (detected: DetectedFirmware) => Promise<ParameterCatalogDescriptor | null>,
  ): Promise<MetadataSelection> {
    const session = this.vehicles.getSession(vehicleKey);
    const family = session.adapter.family ?? session.identity.firmwareFamily;
    if (family !== 'ardupilot' && family !== 'px4') {
      return {
        outcome: 'unavailable',
        problem: `Metadata retrieval is only supported for ArduPilot and PX4 (detected: ${String(family ?? 'unknown')})`,
      };
    }
    const version = session.identity.firmwareVersion?.formatted?.trim();
    if (!version) {
      return {
        outcome: 'unavailable',
        problem: 'Firmware version not yet reported; refusing to select metadata without exact release identity',
      };
    }
    let vehicle = 'unknown';
    if (family === 'ardupilot') {
      try {
        vehicle = catalogFamily(session.identity.mavType);
      } catch {
        return {
          outcome: 'unavailable',
          problem: `Unknown ArduPilot vehicle class for MAV_TYPE ${session.identity.mavType}`,
        };
      }
    } else {
      vehicle = `px4-${session.identity.mavType}`;
    }
    const detected: DetectedFirmware = { family: family as MetadataFirmwareFamily, vehicle, version };
    if (overrideLoader) {
      const transient = new ParameterMetadataRetriever(overrideLoader);
      return transient.retrieve(detected);
    }
    return this.metadataRetriever.retrieve(detected);
  }

  getMetadataCacheDigest(): string {
    return this.metadataRetriever.cacheDigest();
  }

  async loadComponentMetadataFromMavftp(vehicleKey: VehicleKey, mftpUriOrPath: string): Promise<number> {
    if (!this.msFiles) {
      throw new GcsError('UNSUPPORTED', 'FileTransferMicroservice not configured');
    }
    const session = this.vehicles.getSession(vehicleKey);
    const cleanPath = mftpUriOrPath.startsWith('mftp://') ? mftpUriOrPath.slice('mftp://'.length) : mftpUriOrPath;
    const raw = await this.msFiles.downloadFile({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      remotePath: cleanPath,
    });
    return this.loadComponentMetadataBytes(vehicleKey, raw);
  }

  loadComponentMetadataBytes(vehicleKey: VehicleKey, rawJsonOrGzip: Uint8Array): number {
    const session=this.vehicles.getSession(vehicleKey);
    const store = new ComponentParameterMetadataStore();
    const count = store.loadFromBytes(rawJsonOrGzip);
    this.componentMetadataByVehicle.set(session, store);
    const identity = session.identity;
    const version = identity.firmwareVersion?.formatted?.trim();
    if (identity.firmwareFamily === 'px4' && version && count > 0) {
      this.registerLoadedCatalog({
        family: 'px4',
        vehicle: `px4-${identity.mavType}`,
        version,
        source: 'onboard',
        sha256: crypto.createHash('sha256').update(rawJsonOrGzip).digest('hex'),
        parameterCount: count,
      });
    }
    return count;
  }

  loadParameterXmlCatalog(vehicleKey: VehicleKey, xmlText: string): number {
    const session=this.vehicles.getSession(vehicleKey);
    const entries = parseParameterXmlCatalog(xmlText);
    const identity = session.identity;
    const version = identity.firmwareVersion?.formatted?.trim();
    if (identity.firmwareFamily === 'ardupilot' && version && entries.length > 0) {
      try {
        this.registerLoadedCatalog({
          family: 'ardupilot',
          vehicle: catalogFamily(identity.mavType),
          version,
          source: /git tag (?:Copter|Plane|Rover|ArduSub|AntennaTracker|Blimp)-/.test(xmlText) ? 'official-download' : 'bundled',
          sha256: crypto.createHash('sha256').update(xmlText, 'utf8').digest('hex'),
          parameterCount: entries.length,
        });
      } catch {
        // Unknown vehicle class: metadata stays usable by name but is not registered for automatic retrieval.
      }
    }
    const store = new ComponentParameterMetadataStore();
    const compJson = Buffer.from(
      JSON.stringify({
        version: 3,
        parameters: entries.map((e) => ({
          name: e.name,
          shortDesc: e.description,
          units: e.units,
          min: e.min,
          max: e.max,
          default: e.defaultValue,
          increment: e.step,
          readOnly: e.readOnly,
          rebootRequired: e.rebootRequired,
          values: e.enumValues
            ? Object.entries(e.enumValues).map(([v, d]) => ({ value: Number(v), description: d }))
            : undefined,
          bitmask: e.bitmaskFlags
            ? Object.entries(e.bitmaskFlags).map(([idx, d]) => ({ index: Number(idx), description: d }))
            : undefined,
        })),
      }),
      'utf8',
    );
    store.loadFromBytes(compJson);
    this.componentMetadataByVehicle.set(session, store);
    return entries.length;
  }

  private resolveMetadata(vehicleKey: VehicleKey, paramName: string): ParameterMetadata | undefined {
    const session = this.vehicles.getSession(vehicleKey);
    const builtin = session.adapter.getParameterMetadata(paramName);
    const extra = this.componentMetadataByVehicle.get(session)?.lookup(paramName);
    if (!extra || !builtin) return extra ?? builtin;
    return {
      ...builtin, ...Object.fromEntries(Object.entries(extra).filter(([,v]) => v !== undefined)),
      readOnly: builtin.readOnly || extra.readOnly,
      safetyCritical: builtin.safetyCritical || extra.safetyCritical,
    };
  }

  async syncParameters(vehicleKey: VehicleKey, options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<ParameterSyncSummary> {
    const session = this.vehicles.getSession(vehicleKey);
    const res = await this.msParams.syncAll({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      timeoutMs: options?.timeoutMs,
      signal: options?.signal ? AbortSignal.any([session.lifetime.signal, options.signal]) : session.lifetime.signal,
    });

    session.lifetime.signal.throwIfAborted();
    session.parameterCountExpected = res.totalExpected;
    if (res.complete) session.parameterCache.clear();
    const now = Date.now();
    for (const p of res.params) {
      session.parameterCache.set(p.name, {
        name: p.name,
        value: session.adapter.decodeParamWireValue(p.value, p.wireType, p.rawValue),
        wireType: p.wireType,
        index: p.index,
        count: p.count,
        updatedAtMs: now,
      });
    }

    return {
      vehicleKey,
      totalExpected: res.totalExpected,
      receivedCount: res.receivedCount,
      missingIndices: res.missingIndices,
      complete: res.complete,
    };
  }

  listParameters(vehicleKey: VehicleKey): EnrichedParameter[] {
    const session = this.vehicles.getSession(vehicleKey);
    return [...session.parameterCache.values()]
      .map((p) => ({
        ...p,
        metadata: this.resolveMetadata(vehicleKey, p.name),
      }))
      .sort((a, b) => a.index - b.index);
  }

  getParameter(vehicleKey: VehicleKey, name: string): EnrichedParameter | null {
    const session = this.vehicles.getSession(vehicleKey);
    const p = session.parameterCache.get(name);
    if (!p) return null;
    return {
      ...p,
      metadata: this.resolveMetadata(vehicleKey, p.name),
    };
  }

  /** Synchronized parameter name→value map for telemetry snapshots (no metadata resolution). */
  parameterValues(vehicleKey: VehicleKey): Record<string, number> {
    const session = this.vehicles.getSession(vehicleKey);
    const out: Record<string, number> = {};
    for (const [name, p] of session.parameterCache) out[name] = p.value;
    return out;
  }

  async refreshParameter(key: VehicleKey, name: string) {
    const vehicle = this.vehicles.getSession(key);
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) throw new GcsError('VALIDATION_ERROR', 'Invalid parameter name');
    const p = await this.msParams.readParameter({
      vehicleKey: key, linkId: vehicle.identity.linkId, targetSystem: vehicle.identity.systemId,
      targetComponent: vehicle.identity.componentId, name,
    });
    vehicle.lifetime.signal.throwIfAborted();
    const previous = vehicle.parameterCache.get(name);
    vehicle.parameterCache.set(name, {
      name, value: vehicle.adapter.decodeParamWireValue(p.value, p.wireType, p.rawValue),
      count: p.count, index: p.index === 65535 && previous ? previous.index : p.index,
      wireType: p.wireType, updatedAtMs: Date.now(),
    });
    return this.getParameter(key, name)!;
  }

  private checkWrite(key: VehicleKey) {
    this.security.assertBenchIdle(key);
    const vehicle = this.vehicles.getSession(key);
    if (vehicle.connectionStatus !== 'connected' || vehicle.state.armed !== false ||
        Date.now() - vehicle.lastHeartbeatAtMs > 5000) {
      throw new GcsError('PRECONDITION_FAILED', 'A live disarmed vehicle is required');
    }
  }

  exportFile(key: VehicleKey) {
    const id = this.vehicles.getSession(key).identity;
    return parameterFile(id.systemId, id.componentId, this.listParameters(key));
  }

  previewFile(key: VehicleKey, text: string) {
    const vehicle = this.vehicles.getSession(key);
    const id = vehicle.identity;
    const params = this.listParameters(key);
    const plan = planImport(key, id.systemId, id.componentId, params, text);
    if (!params.length || params.length !== vehicle.parameterCountExpected ||
        params.some((p,i) => p.index !== i || p.count !== params.length)) {
      plan.errors.push('Complete a parameter sync before importing');
    }
    const revision = crypto.createHash('sha256').update(JSON.stringify([vehicle.firstSeenAtMs, plan])).digest('hex');
    return { ...plan, revision };
  }

  private readonly importing = new Set<VehicleKey>();

  async applyFile(key: VehicleKey, text: string, revision: string, auth: AuthorizationContext) {
    this.security.assertAuthorized(auth, 'parameter_import', key);
    this.checkWrite(key);
    const plan = this.previewFile(key, text);
    if (plan.errors.length) throw new GcsError('VALIDATION_ERROR', plan.errors.join(', '));
    if (plan.revision !== revision || this.importing.has(key)) {
      throw new GcsError('CONFLICT', 'Review the current parameter changes before applying');
    }
    const applied: string[] = [];
    const backupId = this.createBackup(key, 'Before parameter import').backupId;
    this.importing.add(key);
    try {
      for (const change of plan.changes) {
        try {
          const current = await this.refreshParameter(key, change.name);
          if (current?.value !== change.previous || current.wireType !== change.wireType) {
            throw new GcsError('CONFLICT', 'Parameter changed since preview');
          }
          await this.setParameter(key, change.name, change.value, auth);
          applied.push(change.name);
        } catch (e) {
          return { complete: false, backupId, applied, failed: change.name, error: (e as Error).message };
        }
      }
      return { complete: true, backupId, applied };
    } finally {
      this.importing.delete(key);
    }
  }

  async scheduleEscCalibration(key: VehicleKey, mode: 1 | 2 | 3, auth: AuthorizationContext,
    confirmations: { propellersRemoved: true; confirmNextBoot: true }) {
    const vehicle = this.vehicles.getSession(key);
    if (!this.security.getPolicy().allowBenchOutputs || !this.security.isVehicleTrusted(key) ||
        confirmations.propellersRemoved !== true || confirmations.confirmNextBoot !== true) {
      throw new GcsError('UNAUTHORIZED', 'ESC startup calibration requires dedicated bench approval');
    }
    if (vehicle.adapter.family !== 'ardupilot' || ![1,2,3].includes(mode)) {
      throw new GcsError('UNSUPPORTED', 'Invalid ESC startup mode or firmware');
    }
    return this.writeParameter(key, 'ESC_CALIBRATION', mode, auth);
  }

  async setParameter(key: VehicleKey, name: string, value: number, auth: AuthorizationContext) {
    if (name === 'ESC_CALIBRATION' && ![0,9].includes(value)) {
      throw new GcsError('UNAUTHORIZED', 'ESC startup calibration requires dedicated bench approval');
    }
    return this.writeParameter(key, name, value, auth);
  }

  private async writeParameter(
    vehicleKey: VehicleKey,
    name: string,
    newValue: number,
    auth: AuthorizationContext,
  ): Promise<EnrichedParameter> {
    this.security.assertAuthorized(auth, `param_set:${name}`, vehicleKey);
    if (!Number.isFinite(newValue)) {
      throw new GcsError('VALIDATION_ERROR', `Parameter value for ${name} must be finite`);
    }

    const session = this.vehicles.getSession(vehicleKey);
    const existing = session.parameterCache.get(name);
    const meta = this.resolveMetadata(vehicleKey, name);

    this.checkWrite(vehicleKey);
    if (!existing) throw new GcsError('PRECONDITION_FAILED', 'Sync parameters before editing ' + name);
    validateValue({ ...existing, metadata: meta }, newValue);
    const wireType = existing.wireType;
    if (session.adapter.family !== 'px4' && wireType !== 9 && Math.fround(newValue) !== newValue) {
      throw new GcsError('VALIDATION_ERROR', 'Integer would lose precision on this link');
    }
    const wireVal = session.adapter.encodeParamWireValue(newValue, wireType);

    const confirmed: WireParamValue = await this.msParams.setParameter({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      name,
      wireValue: wireVal,
      wireType,
    });

    const decodedConfirmed = session.adapter.decodeParamWireValue(confirmed.value, confirmed.wireType, confirmed.rawValue);
    if (confirmed.wireType !== wireType || decodedConfirmed !== (wireType === 9 ? Math.fround(newValue) : newValue)) {
      throw new GcsError(
        'COMMAND_REJECTED',
        `Vehicle returned ${decodedConfirmed} for '${name}' instead of requested ${newValue}`,
      );
    }

    // A PARAM_VALUE echo alone does not prove a subsequent read agrees.
    session.lifetime.signal.throwIfAborted();
    const readback = await this.refreshParameter(vehicleKey, name).catch((cause: unknown) => {
      throw new GcsError('PRECONDITION_FAILED', 'Write acknowledged but unverified for ' + name +
        '. Refresh before retrying. ' + (cause instanceof Error ? cause.message : 'Read failed'));
    });
    if (readback.wireType !== wireType || readback.value !== decodedConfirmed) {
      throw new GcsError('COMMAND_REJECTED', 'Independent readback failed for ' + name);
    }
    const now = Date.now();
    this.repos.appendParameterHistory({
      vehicleKey,
      paramName: name,
      oldValue: existing?.value ?? null,
      newValue: decodedConfirmed,
      source: 'gcs_write',
      actor: auth.actor,
      changedAtMs: now,
    });

    session.parameterCache.set(name, {
      name,
      value: decodedConfirmed,
      wireType: confirmed.wireType,
      index: confirmed.index === 65535 ? existing.index : confirmed.index,
      count: confirmed.count,
      updatedAtMs: now,
    });

    return {
      ...session.parameterCache.get(name)!,
      metadata: meta,
    };
  }

  /**
   * A backup is only a successful backup when the parameter cache holds the
   * complete synchronized set: expected count known, every index received,
   * counts consistent. Empty or partial caches are rejected outright so an
   * incomplete capture can never masquerade as a restorable backup.
   */
  private assertCompleteSyncForBackup(vehicleKey: VehicleKey): void {
    const session = this.vehicles.getSession(vehicleKey);
    const entries = [...session.parameterCache.values()].sort((a, b) => a.index - b.index);
    const expected = session.parameterCountExpected;
    const contiguous = entries.every((p, i) => p.index === i && (p.count === 0 || p.count === entries.length));
    if (!entries.length || expected == null || entries.length !== expected || !contiguous) {
      const expectedText = expected == null ? 'unknown' : String(expected);
      const missingText = expected == null ? 'unknown' : String(Math.max(0, expected - entries.length));
      throw new GcsError(
        'PRECONDITION_FAILED',
        `Complete a parameter sync before creating a backup (expected ${expectedText} parameter(s), received ${entries.length}, missing approximately ${missingText} index(es))`,
      );
    }
  }

  createBackup(vehicleKey: VehicleKey, label = 'snapshot', opts?: { deviceSerial?: string }): ParameterBackupRecord {
    this.assertCompleteSyncForBackup(vehicleKey);
    const session = this.vehicles.getSession(vehicleKey);
    const params: Record<string, { value: number; wireType: number }> = {};
    for (const p of session.parameterCache.values()) {
      params[p.name] = { value: p.value, wireType: p.wireType };
    }
    const liveHardware = session.identity.hardware as LiveHardwareIdentity | undefined;
    const rawHardwareRevision = liveHardware?.hardwareRevision;
    const hardwareRevision =
      rawHardwareRevision === undefined || rawHardwareRevision === null
        ? null
        : String(rawHardwareRevision).trim() || null;
    const boardModel = (liveHardware?.boardModel ?? liveHardware?.model)?.trim() || null;
    const rec: ParameterBackupRecord = {
      backupId: crypto.randomUUID(),
      vehicleKey,
      label,
      createdAtMs: Date.now(),
      paramCount: Object.keys(params).length,
      params,
      firmwareVersion: session.identity.firmwareVersion?.formatted ?? null,
      firmwareFamily: session.adapter.family ?? session.identity.firmwareFamily ?? null,
      deviceSerial: opts?.deviceSerial ?? null,
      // Backend-observed board identity from live telemetry (not client input).
      boardId: session.identity.hardware?.apjBoardId ?? null,
      // Validated PX4 board identity (Prompt 16): the registry only sets
      // px4BoardId when the reviewed USB-PID mapping is unambiguous, so
      // null here honestly means unknown — never inferred.
      px4BoardId: session.identity.hardware?.px4BoardId ?? null,
      // Hardware revision & board model (Task 016): persisted only when
      // genuinely reported by live telemetry — never invented.
      hardwareRevision,
      boardModel,
    };
    this.repos.saveParameterBackup(rec);
    return rec;
  }

  listBackups(vehicleKey?: VehicleKey) {
    return this.repos.listParameterBackups(vehicleKey);
  }

  /**
   * Record that a backup belongs to a firmware installation (called after
   * the install session begins). From then on, restoration of this backup
   * requires binding to that verified session.
   */
  attachBackupInstallSession(
    auth: AuthorizationContext,
    vehicleKey: VehicleKey,
    backupId: string,
    installSessionId: string,
  ): void {
    this.security.assertAuthorized(auth, `param_backup_attach:${backupId}`, vehicleKey);
    const backup = this.repos.getParameterBackup(backupId);
    if (!backup) throw new GcsError('VALIDATION_ERROR', `Parameter backup '${backupId}' not found`);
    if (backup.vehicleKey !== vehicleKey && !backup.deviceSerial) {
      throw new GcsError('VALIDATION_ERROR', 'Backup belongs to another vehicle');
    }
    // The installation session must be a real firmware install-session
    // record (recovery/begin session IDs are a different namespace and
    // must never be bound here).
    if (!this.repos.getFirmwareInstallSession(installSessionId)) {
      throw new GcsError('VALIDATION_ERROR', `Firmware installation session '${installSessionId}' not found`);
    }
    this.repos.updateParameterBackupInstallSession(backupId, installSessionId);
  }

  /** Backups captured against a physical controller USB serial, newest first. */
  listBackupsForDevice(deviceSerial: string) {
    return this.repos.listParameterBackupsByDevice(deviceSerial);
  }

  /**
   * A backup belongs to the current vehicle when vehicle keys match, or when the
   * presented physical USB serial matches the serial stamped at backup time (the
   * same controller under a new link/vehicle key after firmware installation).
   */
  private assertBackupIdentity(
    backup: ParameterBackupRecord,
    vehicleKey: VehicleKey,
    deviceSerial?: string,
    installSessionId?: string,
  ): void {
    if (backup.vehicleKey === vehicleKey) return;
    if (backup.deviceSerial && deviceSerial &&
        backup.deviceSerial.trim().toLowerCase() === deviceSerial.trim().toLowerCase()) return;
    // Changed-serial alias (Prompt 4): after a reinstall the vehicle key
    // and USB serial may both differ from backup time. The presented
    // serial qualifies only when it is a verified identity bound to the
    // backup's (or presented) backend-completed install session — an
    // unrelated controller's serial never matches a session record.
    const sessionId = installSessionId ?? backup.installSessionId;
    if (sessionId && !(installSessionId && backup.installSessionId && installSessionId !== backup.installSessionId) &&
        deviceSerial) {
      const ses = this.repos.getFirmwareInstallSession(sessionId);
      if (ses && ses.phase === 'completed-verified' &&
          !!ses.verificationStatus?.startsWith(STARTUP_VERIFIED_STATUS_PREFIX) &&
          sessionSerialMatches(ses, deviceSerial)) return;
    }
    throw new GcsError('VALIDATION_ERROR', 'Backup belongs to another vehicle');
  }

  /**
   * Identity establishment for the read-only preview: the synchronous
   * presented-evidence check first; when it fails, fall back to the
   * backend-resolved live serial (the same evidence the write paths use),
   * matched against the backup serial or its verified session aliases.
   */
  private async assertBackupIdentityWithLiveFallback(
    backup: ParameterBackupRecord,
    vehicleKey: VehicleKey,
    deviceSerial?: string,
    installSessionId?: string,
  ): Promise<void> {
    try {
      this.assertBackupIdentity(backup, vehicleKey, deviceSerial, installSessionId);
      return;
    } catch (err) {
      if (!this.liveDeviceSerialResolver) throw err;
      const liveSerial = await this.liveDeviceSerialResolver(vehicleKey).catch(() => undefined);
      if (typeof liveSerial !== 'string') throw err;
      this.assertBackupIdentity(backup, vehicleKey, liveSerial, installSessionId);
    }
  }

  /**
   * Backend-enforced live identity gate shared by every restoration write
   * path (guided applyRestore and the legacy restoreBackup). When the
   * backup recorded a device serial, the backend must establish that the
   * currently connected controller is that same physical device:
   * - resolved and different -> blocked (CONFLICT);
   * - serial link but serial unresolvable -> blocked (PRECONDITION_FAILED);
   * - non-serial link (resolver null) or no resolver wired -> the
   *   presented-serial check in assertBackupIdentity is the only evidence.
   * Backups without a recorded serial have no device identity to enforce.
   */
  private async assertLiveRestoreIdentity(
    vehicleKey: VehicleKey,
    backup: ParameterBackupRecord,
    installSessionId?: string,
  ): Promise<string | null | undefined> {
    if (!backup.deviceSerial || !this.liveDeviceSerialResolver) return undefined;
    const liveSerial = await this.liveDeviceSerialResolver(vehicleKey).catch(() => undefined);
    if (liveSerial === null) return null;
    if (liveSerial === undefined) {
      throw new GcsError(
        'PRECONDITION_FAILED',
        `Live controller identity cannot be established for serial device '${backup.deviceSerial}'. Restoration blocked.`,
      );
    }
    if (liveSerial.toLowerCase() !== backup.deviceSerial.toLowerCase()) {
      // Changed-serial alias: the live serial may instead match a verified
      // USB identity preserved on the bound install session (bootloader
      // serial, pre-flash application serial, or the post-reboot serial
      // noted at startup verification). Only a backend-verified session
      // (completed-verified + startup-verified) can confer an alias, and
      // assertPostFirmwareRestoreBinding re-checks the same binding —
      // unrelated controllers still block here.
      const aliasSessionId = installSessionId ?? backup.installSessionId;
      const aliasSession = aliasSessionId
        ? this.repos.getFirmwareInstallSession(aliasSessionId)
        : null;
      const aliasVerified = !!aliasSession &&
        aliasSession.phase === 'completed-verified' &&
        !!aliasSession.verificationStatus?.startsWith(STARTUP_VERIFIED_STATUS_PREFIX);
      if (!aliasVerified || !sessionSerialMatches(aliasSession!, liveSerial)) {
        throw new GcsError(
          'CONFLICT',
          `Live controller serial '${liveSerial}' does not match the backup device serial '${backup.deviceSerial}'. Restoration blocked.`,
        );
      }
    }
    return liveSerial;
  }

  /**
   * Post-firmware restoration binding: when the backup was taken under a
   * different firmware version than the one now running, restoration is
   * only allowed against a backend-verified installation session for the
   * same physical controller. Same-firmware restoration (the normal
   * authorized workflow) needs no session. The verified-session record is
   * backend-held evidence — serial at install time, firmware identity and
   * startup verification result — independent of any client assertion.
   */
  private assertPostFirmwareRestoreBinding(
    vehicleKey: VehicleKey,
    backup: ParameterBackupRecord,
    installSessionId?: string,
    liveSerial?: string | null | undefined,
    presentedSerial?: string,
  ): void {
    const backupVersion = canonicalFirmwareVersion(backup.firmwareVersion);
    const session = this.vehicles.getSession(vehicleKey);
    const liveVersion = canonicalFirmwareVersion(session.identity.firmwareVersion?.formatted);
    // Telemetry cannot report a fourth version component (Prompt 17):
    // a recorded '4.3.7.6' vs live '4.3.7' is series-compatible, not a
    // firmware change.
    const backupVersionMismatch = !!backupVersion &&
      !firmwareVersionCompatibleWithLimitedEvidence(backup.firmwareVersion, session.identity.firmwareVersion?.formatted);
    // Ordinary restoration (no install session presented, backup recorded
    // under the same firmware now running) keeps the normal authorized
    // workflow. Binding is REQUIRED when: a session is presented (this is
    // a post-installation restore, including same-version reinstalls), the
    // backup firmware differs from the running firmware, or the backup has
    // no recorded firmware version but does record a controller serial.
    const sessionRequired =
      !!installSessionId ||
      !!backup.installSessionId ||
      backupVersionMismatch ||
      (!backupVersion && !!backup.deviceSerial);
    if (!sessionRequired) return;
    const block = (reason: string) => {
      throw new GcsError('PRECONDITION_FAILED', `${reason} Post-firmware restoration blocked.`);
    };
    if (backup.installSessionId && installSessionId && backup.installSessionId !== installSessionId) {
      block(`Presented installation session '${installSessionId}' does not match the session recorded on this backup ('${backup.installSessionId}').`);
    }
    const effectiveSessionId = installSessionId ?? backup.installSessionId;
    if (!effectiveSessionId) {
      block(backupVersion
        ? `Backup firmware '${backup.firmwareVersion}' differs from the running firmware '${session.identity.firmwareVersion?.formatted ?? 'unknown'}' and no verified installation session was presented.`
        : 'Backup firmware version is not recorded and no verified installation session was presented.');
    }
    const rec = this.repos.getFirmwareInstallSession(effectiveSessionId!);
    if (!rec) block(`Verified installation session '${effectiveSessionId}' was not found.`);
    if (rec!.phase !== 'completed-verified' || !rec!.verificationStatus?.startsWith(STARTUP_VERIFIED_STATUS_PREFIX)) {
      block(`Installation session '${effectiveSessionId}' is not backend-verified (phase ${rec!.phase}).`);
    }
    if (backup.deviceSerial && !sessionSerialMatches(rec!, backup.deviceSerial)) {
      block(`Backup controller serial '${backup.deviceSerial}' does not match the verified installation session controller '${rec!.controllerSerial ?? rec!.applicationSerial ?? 'unknown'}'.`);
    }
    if (typeof liveSerial === 'string' && (rec!.controllerSerial || rec!.applicationSerial) &&
        !sessionSerialMatches(rec!, liveSerial)) {
      block(`Live controller serial '${liveSerial}' does not match the verified installation session controller '${rec!.controllerSerial ?? rec!.applicationSerial}'.`);
    }
    if (!backup.deviceSerial && presentedSerial && !sessionSerialMatches(rec!, presentedSerial)) {
      block(`Presented controller serial '${presentedSerial}' does not match the verified installation session controller '${rec!.controllerSerial ?? rec!.applicationSerial ?? 'unknown'}'.`);
    }
    if (!backup.deviceSerial && !presentedSerial && typeof liveSerial !== 'string' &&
        (rec!.controllerSerial || rec!.applicationSerial)) {
      block('Controller identity cannot be independently established for this post-firmware restoration (no backup serial, no presented serial, and no backend-resolved live serial).');
    }
    const recVersion = canonicalFirmwareVersion(rec!.firmwareVersion);
    if (recVersion && !liveVersion) {
      block(`Verified installation session firmware '${rec!.firmwareVersion}' cannot be confirmed because the running firmware version is unavailable.`);
    }
    if (recVersion && liveVersion &&
        !firmwareVersionCompatibleWithLimitedEvidence(rec!.firmwareVersion, session.identity.firmwareVersion?.formatted)) {
      block(`Verified installation session firmware '${rec!.firmwareVersion}' does not match the running firmware.`);
    }
  }

  /**
   * Backend-observed board identity comparison (shared by the throwing
   * restoration gate and the non-throwing preview): delegates to
   * `evaluateBackupHardwareIdentity` for every recorded identity field
   * (APJ board ID, validated PX4 board ID, hardware revision, board model).
   * Any mismatch blocks restoration with CONFLICT; missing live evidence
   * does not block preview and is surfaced explicitly as 'unverified' with
   * warnings. Every recorded field is checked independently so a missing
   * earlier field cannot mask a mismatch in a later field.
   */
  /**
   * Fill a validated board model/revision from the reviewed compatibility
   * database when telemetry reports only the numeric board ID (Task 016).
   * Revision is only derived when the board has one unambiguous revision and
   * does not require operator confirmation.
   */
  private backupBoardIdentityStatus(
    backup: ParameterBackupRecord,
    rawHardware: LiveHardwareIdentity | undefined,
  ): {
    status: 'matched' | 'mismatch' | 'unverified' | 'not-recorded';
    mismatch?: string;
    missingEvidence: string[];
  } {
    const hardware = rawHardware;
    const normText = (v: string | number | null | undefined) =>
      v === null || v === undefined ? '' : String(v).trim().toLowerCase().replace(/[^a-z0-9.]+/g, '');
    const liveRevRaw = hardware?.hardwareRevision;
    const liveRev = liveRevRaw === undefined || liveRevRaw === null
      ? undefined
      : String(liveRevRaw).trim() || undefined;
    const liveModel = (hardware?.boardModel ?? hardware?.model)?.trim() || undefined;
    const liveIdentity = {
      ...(hardware?.apjBoardId !== undefined ? { boardId: hardware.apjBoardId } : {}),
      ...(hardware?.px4BoardId !== undefined ? { px4BoardId: hardware.px4BoardId } : {}),
      ...(liveRev !== undefined ? { hardwareRevision: liveRev } : {}),
      ...(liveModel !== undefined ? { model: liveModel } : {}),
    };

    const checks: Array<{
      recorded: boolean;
      backupSlice: {
        boardId?: number | null;
        px4BoardId?: number | null;
        hardwareRevision?: string | number | null;
        model?: string | null;
      };
      unavailableMessage: string;
    }> = [
      {
        recorded: backup.boardId !== undefined && backup.boardId !== null,
        backupSlice: { boardId: backup.boardId },
        unavailableMessage: `Live APJ board ID unavailable; cannot verify match against backup board ID '${backup.boardId}'`,
      },
      {
        recorded: backup.px4BoardId !== undefined && backup.px4BoardId !== null,
        backupSlice: { px4BoardId: backup.px4BoardId },
        unavailableMessage: `Live PX4 board ID unavailable; cannot verify match against backup PX4 board ID '${backup.px4BoardId}'`,
      },
      {
        recorded: normText(backup.hardwareRevision).length > 0,
        backupSlice: { hardwareRevision: backup.hardwareRevision?.trim() },
        unavailableMessage: `Live hardware revision unavailable; cannot verify match against backup hardware revision '${backup.hardwareRevision}'`,
      },
      {
        recorded: normText(backup.boardModel).length > 0,
        backupSlice: { model: backup.boardModel?.trim() },
        unavailableMessage: `Live hardware model unavailable; cannot verify match against backup hardware model '${backup.boardModel}'`,
      },
    ];

    const missingEvidence: string[] = [];
    let recordedAny = false;
    let matchedAny = false;

    for (const check of checks) {
      if (!check.recorded) continue;
      recordedAny = true;
      const verdict = evaluateBackupHardwareIdentity(check.backupSlice, liveIdentity);
      if (verdict.ok) {
        matchedAny = true;
      } else if (verdict.code === 'identity-missing') {
        missingEvidence.push(check.unavailableMessage);
      } else {
        const mismatch = (verdict.reason ?? 'Hardware identity mismatch').replace(/\.+$/, '');
        return { status: 'mismatch', mismatch, missingEvidence };
      }
    }

    if (!recordedAny) return { status: 'not-recorded', missingEvidence };
    if (missingEvidence.length > 0) return { status: 'unverified', missingEvidence };
    return { status: matchedAny ? 'matched' : 'not-recorded', missingEvidence };
  }

  private backupBoardIdentityMismatch(
    backup: ParameterBackupRecord,
    hardware: LiveHardwareIdentity | undefined,
  ): string | undefined {
    return this.backupBoardIdentityStatus(backup, hardware).mismatch;
  }

  private assertBackupBoardIdentity(vehicleKey: VehicleKey, backup: ParameterBackupRecord): void {
    const mismatch = this.backupBoardIdentityMismatch(
      backup, this.vehicles.getSession(vehicleKey).identity.hardware);
    if (mismatch) {
      throw new GcsError('CONFLICT', `${mismatch}. Restoration blocked.`);
    }
  }

  /** Firmware-family gate shared by every restoration write path. */
  private assertRestoreFamilyCompatible(vehicleKey: VehicleKey, backup: ParameterBackupRecord): void {
    const session = this.vehicles.getSession(vehicleKey);
    const currentFamily = session.adapter.family ?? session.identity.firmwareFamily ?? null;
    if (backup.firmwareFamily && currentFamily && backup.firmwareFamily !== currentFamily) {
      throw new GcsError(
        'PRECONDITION_FAILED',
        `Firmware compatibility cannot be established: backup firmware family '${backup.firmwareFamily}' differs from current '${currentFamily}'. Restoration blocked.`,
      );
    }
  }

  compareParameters(
    sourceA: { vehicleKey?: VehicleKey; backupId?: string },
    sourceB: { vehicleKey?: VehicleKey; backupId?: string },
  ): ParameterDiffEntry[] {
    const mapA = this.resolveParamMap(sourceA);
    const mapB = this.resolveParamMap(sourceB);
    const allNames = new Set([...mapA.keys(), ...mapB.keys()]);
    const diffs: ParameterDiffEntry[] = [];

    for (const name of [...allNames].sort()) {
      const a = mapA.get(name);
      const b = mapB.get(name);
      if (a === undefined && b !== undefined) {
        diffs.push({ name, valueA: null, valueB: b, status: 'added_in_b' });
      } else if (a !== undefined && b === undefined) {
        diffs.push({ name, valueA: a, valueB: null, status: 'removed_in_b' });
      } else if (a !== undefined && b !== undefined && Math.abs(a - b) > 1e-5) {
        diffs.push({ name, valueA: a, valueB: b, status: 'changed' });
      }
    }
    return diffs;
  }

  async restoreBackup(
    vehicleKey: VehicleKey,
    backupId: string,
    auth: AuthorizationContext,
    deviceSerial?: string,
    installSessionId?: string,
  ): Promise<{ restored: string[]; skippedReadOnly: string[]; skippedExcluded: string[]; failed: Array<{ name: string; error: string }> }> {
    this.security.assertAuthorized(auth, `param_restore:${backupId}`, vehicleKey);
    const backup = this.repos.getParameterBackup(backupId);
    if (!backup) {
      throw new GcsError('VALIDATION_ERROR', `Parameter backup '${backupId}' not found`);
    }
    const session = this.vehicles.getSession(vehicleKey);

    this.assertBackupIdentity(backup, vehicleKey, deviceSerial, installSessionId);
    // Same backend gates as the guided restore path: firmware family must
    // match, the live controller identity must be established when the
    // backup recorded a device serial, and the current parameter set must
    // be completely synced before anything is written.
    this.assertRestoreFamilyCompatible(vehicleKey, backup);
    const liveSerial = await this.assertLiveRestoreIdentity(vehicleKey, backup, installSessionId);
    this.assertBackupBoardIdentity(vehicleKey, backup);
    this.assertPostFirmwareRestoreBinding(vehicleKey, backup, installSessionId, liveSerial, deviceSerial);
    this.assertCompleteSyncForBackup(vehicleKey);
    this.createBackup(vehicleKey, 'Before legacy parameter restore');
    const restored: string[] = [];
    const skippedReadOnly: string[] = [];
    const skippedExcluded: string[] = [];
    const failed: Array<{ name: string; error: string }> = [];

    for (const [name, entry] of Object.entries(backup.params)) {
      const meta = session.adapter.getParameterMetadata(name);
      if (meta?.readOnly) {
        skippedReadOnly.push(name);
        continue;
      }
      // Guided-restore policy applies here too: identity, calibration,
      // actuator and safety parameters are never written by a restore.
      if (classifyRestoreParameter(name).category !== 'general') {
        skippedExcluded.push(name);
        continue;
      }
      const cur = session.parameterCache.get(name);
      if (cur && Math.abs(cur.value - entry.value) <= 1e-5) {
        continue;
      }
      try {
        await this.setParameter(vehicleKey, name, entry.value, auth);
        restored.push(name);
      } catch (err) {
        failed.push({ name, error: err instanceof Error ? err.message : String(err) });
      }
    }

    return { restored, skippedReadOnly, skippedExcluded, failed };
  }

  /**
   * Guided-restore preview: classify and diff a persisted backup against the
   * vehicle's current (completely synced) parameters under the selective
   * policy in ./restore.ts. Writes nothing.
   */
  async previewRestore(
    vehicleKey: VehicleKey,
    backupId: string,
    opts?: BuildRestorePlanOptions & { deviceSerial?: string; installSessionId?: string },
  ): Promise<RestorePreview> {
    const backup = this.repos.getParameterBackup(backupId);
    if (!backup) {
      throw new GcsError('VALIDATION_ERROR', `Parameter backup '${backupId}' not found`);
    }
    await this.assertBackupIdentityWithLiveFallback(backup, vehicleKey, opts?.deviceSerial, opts?.installSessionId);
    const session = this.vehicles.getSession(vehicleKey);
    const params = this.listParameters(vehicleKey);
    if (!params.length || session.parameterCountExpected == null ||
        params.length !== session.parameterCountExpected ||
        params.some((p, i) => p.index !== i || p.count !== params.length)) {
      throw new GcsError('PRECONDITION_FAILED', 'Complete a parameter sync before previewing a restore');
    }

    const currentMap = new Map<string, number>(params.map((p) => [p.name, p.value]));
    const backupMap = new Map<string, number>(
      Object.entries(backup.params).map(([name, entry]) => [name, entry.value]),
    );
    const build = (planOpts: BuildRestorePlanOptions): RestorePlanEntry[] =>
      buildRestorePlan(currentMap, backupMap, planOpts).map((entry) =>
        entry.status === 'restorable' && this.resolveMetadata(vehicleKey, entry.name)?.readOnly
          ? { ...entry, status: 'excluded' as const, reason: 'Read-only parameter in current firmware metadata' }
          : entry,
      );

    const baseEntries = build({ includeCategories: opts?.includeCategories });
    const entries = opts?.selectedNames
      ? build({ selectedNames: opts.selectedNames, includeCategories: opts?.includeCategories })
      : baseEntries;
    const revision = hashRestorePlan(baseEntries);

    const backupFamily = backup.firmwareFamily ?? null;
    const currentFamily = session.adapter.family ?? session.identity.firmwareFamily ?? null;
    const missingCount = baseEntries.filter((e) => e.status === 'missing-in-current').length;
    const familyMismatch = backupFamily !== null && currentFamily !== null && backupFamily !== currentFamily;
    // Board identity (APJ + validated PX4, Prompt 16 / Task 050) is part of
    // preview compatibility, using the same comparison restoration enforces,
    // and missing live board evidence is surfaced explicitly as 'unverified'.
    const boardIdentity = this.backupBoardIdentityStatus(backup, session.identity.hardware);
    const boardMismatch = boardIdentity.mismatch;
    const compatible = missingCount === 0 && !familyMismatch && !boardMismatch;
    const baseNote = compatible
      ? backupFamily === null
        ? 'Backup predates firmware recording; compatibility checked by parameter presence only.'
        : 'Backup firmware family matches the current vehicle and all backup parameters exist in current firmware.'
      : [
          missingCount ? `${missingCount} backup parameter(s) absent from current firmware` : null,
          familyMismatch ? `Backup firmware family '${backupFamily}' differs from current '${currentFamily}'` : null,
          boardMismatch ?? null,
        ].filter(Boolean).join('; ');
    const note = boardIdentity.missingEvidence.length
      ? `${baseNote} WARNING: ${boardIdentity.missingEvidence.join('; ')}.`
      : baseNote;

    return {
      backupId,
      vehicleKey,
      entries,
      counts: countRestorePlanStatuses(entries),
      excluded: entries.filter((e) => e.status === 'excluded'),
      revision,
      backupFirmwareVersion: backup.firmwareVersion ?? null,
      currentFirmwareVersion: session.identity.firmwareVersion?.formatted ?? null,
      backupFamily,
      currentFamily,
      backupDeviceSerial: backup.deviceSerial ?? null,
      compatible,
      boardIdentityStatus: boardIdentity.status,
      boardIdentityWarnings: boardIdentity.missingEvidence,
      note,
    };
  }

  /**
   * Guided selective restore, revision-bound like applyFile: the caller must
   * present the revision from the current preview. Creates a safety backup
   * before writing, writes only selected+restorable entries through
   * setParameter (which read-back verifies), never writes excluded/missing
   * entries, and collects per-entry failures instead of stopping.
   */
  async applyRestore(
    vehicleKey: VehicleKey,
    backupId: string,
    selectedNames: readonly string[] | undefined,
    revision: string,
    auth: AuthorizationContext,
    options?: { includeCategories?: readonly RestoreParameterCategory[]; deviceSerial?: string; installSessionId?: string },
  ): Promise<RestorationReport> {
    const startedAtMs = Date.now();
    this.security.assertAuthorized(auth, `param_restore:${backupId}`, vehicleKey);
    const fresh = await this.previewRestore(vehicleKey, backupId, {
      includeCategories: options?.includeCategories,
      deviceSerial: options?.deviceSerial,
      installSessionId: options?.installSessionId,
    });
    if (fresh.revision !== revision || this.importing.has(vehicleKey)) {
      throw new GcsError('CONFLICT', 'Review the current parameter changes before applying');
    }
    // Firmware compatibility must be established, not merely previewed:
    // a family mismatch blocks the write entirely.
    if (fresh.backupFamily && fresh.currentFamily && fresh.backupFamily !== fresh.currentFamily) {
      throw new GcsError(
        'PRECONDITION_FAILED',
        `Firmware compatibility cannot be established: backup firmware family '${fresh.backupFamily}' differs from current '${fresh.currentFamily}'. Restoration blocked.`,
      );
    }
    // Backend-derived live identity (shared with the legacy restore path):
    // a mismatch — or an unresolvable serial on a serial link — blocks.
    const backupRecord = this.repos.getParameterBackup(backupId);
    const liveSerial = backupRecord
      ? await this.assertLiveRestoreIdentity(vehicleKey, backupRecord, options?.installSessionId)
      : undefined;
    if (backupRecord) {
      this.assertBackupBoardIdentity(vehicleKey, backupRecord);
      this.assertPostFirmwareRestoreBinding(vehicleKey, backupRecord, options?.installSessionId, liveSerial, options?.deviceSerial);
    }
    this.checkWrite(vehicleKey);
    const safetyBackupId = this.createBackup(vehicleKey, 'Before guided parameter restore').backupId;
    const selected = selectedNames ? new Set(selectedNames) : null;

    const entries: RestorationReportEntry[] = [];
    const counts = {
      restored: 0, failed: 0, skippedExcluded: 0, skippedUnchanged: 0,
      skippedMissing: 0, skippedNotSelected: 0, total: fresh.entries.length,
    };

    this.importing.add(vehicleKey);
    try {
      for (const entry of fresh.entries) {
        const base: RestorationReportEntry = {
          name: entry.name,
          verified: false,
          status: 'failed',
        };
        if (entry.currentValue !== undefined) base.previousValue = entry.currentValue;
        if (entry.backupValue !== undefined) base.requestedValue = entry.backupValue;
        if (entry.reason) base.error = entry.reason;

        if (entry.status === 'missing-in-current') {
          entries.push({ ...base, status: 'skipped-missing' });
          counts.skippedMissing++;
          continue;
        }
        if (entry.status === 'excluded') {
          entries.push({ ...base, status: 'skipped-excluded' });
          counts.skippedExcluded++;
          continue;
        }
        if (entry.status === 'unchanged') {
          entries.push({ ...base, status: 'skipped-unchanged' });
          counts.skippedUnchanged++;
          continue;
        }
        if (selected && !selected.has(entry.name)) {
          entries.push({ ...base, status: 'skipped-not-selected' });
          counts.skippedNotSelected++;
          continue;
        }

        try {
          const verifiedParam = await this.setParameter(vehicleKey, entry.name, entry.backupValue!, auth);
          const verified = Math.abs(verifiedParam.value - entry.backupValue!) <= RESTORE_VALUE_EPSILON;
          entries.push({
            ...base,
            status: 'restored',
            verified,
            verifiedValue: verifiedParam.value,
            error: undefined,
          });
          counts.restored++;
        } catch (err) {
          entries.push({
            ...base,
            status: 'failed',
            verified: false,
            error: err instanceof Error ? err.message : String(err),
          });
          counts.failed++;
        }
      }
    } finally {
      this.importing.delete(vehicleKey);
    }

    return {
      backupId,
      vehicleKey,
      safetyBackupId,
      startedAtMs,
      entries,
      counts,
      complete: counts.failed === 0,
    };
  }

  getHistory(vehicleKey: VehicleKey, paramName?: string): ParameterHistoryRecord[] {
    return this.repos.getParameterHistory(vehicleKey, paramName);
  }

  async syncExtendedParameters(vehicleKey: VehicleKey): Promise<{ totalExpected: number; complete: boolean; params: WireExtParamValue[] }> {
    const session = this.vehicles.getSession(vehicleKey);
    return this.msParams.syncExtendedAll({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
    });
  }

  async setExtendedParameter(
    vehicleKey: VehicleKey,
    name: string,
    value: string,
    auth: AuthorizationContext,
    wireType = 11,
  ): Promise<ExtParamAckResult> {
    this.security.assertAuthorized(auth, `param_ext_set:${name}`, vehicleKey);
    const session = this.vehicles.getSession(vehicleKey);
    this.checkWrite(vehicleKey);
    return this.msParams.setExtendedParameter({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      name,
      value,
      wireType,
    });
  }

  private resolveParamMap(src: { vehicleKey?: VehicleKey; backupId?: string }): Map<string, number> {
    const out = new Map<string, number>();
    if (src.backupId) {
      const b = this.repos.getParameterBackup(src.backupId);
      if (!b) throw new GcsError('VALIDATION_ERROR', `Backup '${src.backupId}' not found`);
      for (const [k, v] of Object.entries(b.params)) out.set(k, v.value);
      return out;
    }
    if (src.vehicleKey) {
      const s = this.vehicles.getSession(src.vehicleKey);
      for (const p of s.parameterCache.values()) out.set(p.name, p.value);
      return out;
    }
    throw new GcsError('VALIDATION_ERROR', 'Either vehicleKey or backupId must be provided');
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: 'ready',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
