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
  private readonly componentMetadataByVehicle = new Map<VehicleKey, ComponentParameterMetadataStore>();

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
    this.vehicles.getSession(vehicleKey);
    const store = this.componentMetadataByVehicle.get(vehicleKey) ?? new ComponentParameterMetadataStore();
    const count = store.loadFromBytes(rawJsonOrGzip);
    this.componentMetadataByVehicle.set(vehicleKey, store);
    return count;
  }

  loadParameterXmlCatalog(vehicleKey: VehicleKey, xmlText: string): number {
    this.vehicles.getSession(vehicleKey);
    const entries = parseParameterXmlCatalog(xmlText);
    const store = this.componentMetadataByVehicle.get(vehicleKey) ?? new ComponentParameterMetadataStore();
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
    this.componentMetadataByVehicle.set(vehicleKey, store);
    return entries.length;
  }

  private resolveMetadata(vehicleKey: VehicleKey, paramName: string): ParameterMetadata | undefined {
    const session = this.vehicles.getSession(vehicleKey);
    return this.componentMetadataByVehicle.get(vehicleKey)?.lookup(paramName) ?? session.adapter.getParameterMetadata(paramName);
  }

  async syncParameters(vehicleKey: VehicleKey, options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<ParameterSyncSummary> {
    const session = this.vehicles.getSession(vehicleKey);
    const res = await this.msParams.syncAll({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
    });

    session.parameterCountExpected = res.totalExpected;
    const now = Date.now();
    for (const p of res.params) {
      session.parameterCache.set(p.name, {
        name: p.name,
        value: session.adapter.decodeParamWireValue(p.value, p.wireType),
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

  async setParameter(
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

    if (meta?.readOnly) {
      throw new GcsError('PRECONDITION_FAILED', `Parameter '${name}' is read-only`);
    }
    if (meta?.min !== undefined && newValue < meta.min) {
      throw new GcsError('VALIDATION_ERROR', `Parameter '${name}' value ${newValue} < min ${meta.min}`);
    }
    if (meta?.max !== undefined && newValue > meta.max) {
      throw new GcsError('VALIDATION_ERROR', `Parameter '${name}' value ${newValue} > max ${meta.max}`);
    }

    const wireType = existing?.wireType ?? 9; // MAV_PARAM_TYPE_REAL32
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

    const decodedConfirmed = session.adapter.decodeParamWireValue(confirmed.value, confirmed.wireType);
    const tolerance = Math.max(1e-4, Math.abs(newValue) * 1e-4);
    if (Math.abs(decodedConfirmed - newValue) > tolerance) {
      throw new GcsError(
        'COMMAND_REJECTED',
        `Vehicle returned ${decodedConfirmed} for '${name}' instead of requested ${newValue}`,
      );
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
      index: confirmed.index,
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
