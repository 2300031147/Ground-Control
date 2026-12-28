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
import { parseParameterXmlCatalog } from './xml-catalog.js';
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

export class ParameterService implements ManagedService {
  public readonly name = 'svc-parameters';
  private readonly componentMetadataByVehicle = new WeakMap<object, ComponentParameterMetadataStore>();

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly msParams: ParameterMicroservice,
    private readonly security: SecurityManager,
    private readonly repos: StorageRepositories,
    private readonly msFiles?: FileTransferMicroservice,
  ) {}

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
    return count;
  }

  loadParameterXmlCatalog(vehicleKey: VehicleKey, xmlText: string): number {
    const session=this.vehicles.getSession(vehicleKey);
    const entries = parseParameterXmlCatalog(xmlText);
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

  createBackup(vehicleKey: VehicleKey, label = 'snapshot'): ParameterBackupRecord {
    const session = this.vehicles.getSession(vehicleKey);
    const params: Record<string, { value: number; wireType: number }> = {};
    for (const p of session.parameterCache.values()) {
      params[p.name] = { value: p.value, wireType: p.wireType };
    }
    const rec: ParameterBackupRecord = {
      backupId: crypto.randomUUID(),
      vehicleKey,
      label,
      createdAtMs: Date.now(),
      paramCount: Object.keys(params).length,
      params,
    };
    this.repos.saveParameterBackup(rec);
    return rec;
  }

  listBackups(vehicleKey?: VehicleKey) {
    return this.repos.listParameterBackups(vehicleKey);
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
  ): Promise<{ restored: string[]; skippedReadOnly: string[]; failed: Array<{ name: string; error: string }> }> {
    this.security.assertAuthorized(auth, `param_restore:${backupId}`, vehicleKey);
    const backup = this.repos.getParameterBackup(backupId);
    if (!backup) {
      throw new GcsError('VALIDATION_ERROR', `Parameter backup '${backupId}' not found`);
    }
    const session = this.vehicles.getSession(vehicleKey);

    if (backup.vehicleKey !== vehicleKey) throw new GcsError('VALIDATION_ERROR', 'Backup belongs to another vehicle');
    const restored: string[] = [];
    const skippedReadOnly: string[] = [];
    const failed: Array<{ name: string; error: string }> = [];

    for (const [name, entry] of Object.entries(backup.params)) {
      const meta = session.adapter.getParameterMetadata(name);
      if (meta?.readOnly) {
        skippedReadOnly.push(name);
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

    return { restored, skippedReadOnly, failed };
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
