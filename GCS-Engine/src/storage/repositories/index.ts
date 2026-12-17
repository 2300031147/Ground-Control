import type { StorageDatabase } from '../database/index.js';

export interface ParameterBackupRecord {
  backupId: string;
  vehicleKey: string;
  label: string;
  createdAtMs: number;
  paramCount: number;
  params: Record<string, { value: number; wireType: number }>;
}

export interface ParameterHistoryRecord {
  id: number;
  vehicleKey: string;
  paramName: string;
  oldValue: number | null;
  newValue: number;
  source: string;
  actor: string;
  changedAtMs: number;
}

export interface AuditLogRecord {
  id: number;
  action: string;
  vehicleKey: string | null;
  actor: string;
  authorized: boolean;
  outcome: string;
  details: Record<string, unknown>;
  createdAtMs: number;
}

export interface RecordingRecord {
  recordingId: string;
  vehicleKey: string | null;
  filePath: string;
  format: string;
  startedAtMs: number;
  endedAtMs: number | null;
  packetCount: number;
  byteCount: number;
  metadata: Record<string, unknown>;
}

export class StorageRepositories {
  constructor(private readonly storage: StorageDatabase) {}

  upsertVehicle(v: {
    vehicleKey: string;
    linkId: string;
    systemId: number;
    componentId: number;
    autopilot: string;
    vehicleType: string;
    firmwareVersion: string | null;
    trusted: boolean;
    firstSeenMs: number;
    lastSeenMs: number;
  }): void {
    this.storage.enqueueWrite((db) => {
      db.prepare(`
        INSERT INTO vehicles (vehicle_key, link_id, system_id, component_id, autopilot, vehicle_type, firmware_version, trusted, first_seen_ms, last_seen_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(vehicle_key) DO UPDATE SET
          autopilot=excluded.autopilot,
          firmware_version=COALESCE(excluded.firmware_version, vehicles.firmware_version),
          trusted=excluded.trusted,
          last_seen_ms=excluded.last_seen_ms
      `).run(
        v.vehicleKey,
        v.linkId,
        v.systemId,
        v.componentId,
        v.autopilot,
        v.vehicleType,
        v.firmwareVersion,
        v.trusted ? 1 : 0,
        v.firstSeenMs,
        v.lastSeenMs,
      );
    });
  }

  saveParameterBackup(rec: ParameterBackupRecord): void {
    const db = this.storage.getConnection();
    db.prepare(`
      INSERT INTO parameter_backups (backup_id, vehicle_key, label, created_at_ms, param_count, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      rec.backupId,
      rec.vehicleKey,
      rec.label,
      rec.createdAtMs,
      rec.paramCount,
      JSON.stringify(rec.params),
    );
  }

  getParameterBackup(backupId: string): ParameterBackupRecord | null {
    const db = this.storage.getConnection();
    const row = db
      .prepare('SELECT backup_id, vehicle_key, label, created_at_ms, param_count, payload_json FROM parameter_backups WHERE backup_id = ?')
      .get(backupId) as
      | {
          backup_id: string;
          vehicle_key: string;
          label: string;
          created_at_ms: number;
          param_count: number;
          payload_json: string;
        }
      | undefined;
    if (!row) return null;
    return {
      backupId: row.backup_id,
      vehicleKey: row.vehicle_key,
      label: row.label,
      createdAtMs: row.created_at_ms,
      paramCount: row.param_count,
      params: JSON.parse(row.payload_json) as Record<string, { value: number; wireType: number }>,
    };
  }

  listParameterBackups(vehicleKey?: string): Array<Omit<ParameterBackupRecord, 'params'>> {
    const db = this.storage.getConnection();
    const rows = (
      vehicleKey
        ? db
            .prepare('SELECT backup_id, vehicle_key, label, created_at_ms, param_count FROM parameter_backups WHERE vehicle_key = ? ORDER BY created_at_ms DESC')
            .all(vehicleKey)
        : db
            .prepare('SELECT backup_id, vehicle_key, label, created_at_ms, param_count FROM parameter_backups ORDER BY created_at_ms DESC')
            .all()
    ) as Array<{
      backup_id: string;
      vehicle_key: string;
      label: string;
      created_at_ms: number;
      param_count: number;
    }>;
    return rows.map((r) => ({
      backupId: r.backup_id,
      vehicleKey: r.vehicle_key,
      label: r.label,
      createdAtMs: r.created_at_ms,
      paramCount: r.param_count,
    }));
  }

  appendParameterHistory(entry: Omit<ParameterHistoryRecord, 'id'>): void {
    const db = this.storage.getConnection();
    db.prepare(`
      INSERT INTO parameter_history (vehicle_key, param_name, old_value, new_value, source, actor, changed_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      entry.vehicleKey,
      entry.paramName,
      entry.oldValue,
      entry.newValue,
      entry.source,
      entry.actor,
      entry.changedAtMs,
    );
  }

  getParameterHistory(vehicleKey: string, paramName?: string): ParameterHistoryRecord[] {
    const db = this.storage.getConnection();
    const rows = (
      paramName
        ? db
            .prepare('SELECT * FROM parameter_history WHERE vehicle_key = ? AND param_name = ? ORDER BY changed_at_ms DESC LIMIT 200')
            .all(vehicleKey, paramName)
        : db
            .prepare('SELECT * FROM parameter_history WHERE vehicle_key = ? ORDER BY changed_at_ms DESC LIMIT 200')
            .all(vehicleKey)
    ) as Array<{
      id: number;
      vehicle_key: string;
      param_name: string;
      old_value: number | null;
      new_value: number;
      source: string;
      actor: string;
      changed_at_ms: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      vehicleKey: r.vehicle_key,
      paramName: r.param_name,
      oldValue: r.old_value,
      newValue: r.new_value,
      source: r.source,
      actor: r.actor,
      changedAtMs: r.changed_at_ms,
    }));
  }

  saveCalibrationRecord(rec: {
    sessionId: string;
    vehicleKey: string;
    calType: string;
    state: string;
    startedAtMs: number;
    endedAtMs: number | null;
    result: Record<string, unknown>;
  }): void {
    const db = this.storage.getConnection();
    db.prepare(`
      INSERT INTO calibration_history (session_id, vehicle_key, cal_type, state, started_at_ms, ended_at_ms, result_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        state=excluded.state,
        ended_at_ms=excluded.ended_at_ms,
        result_json=excluded.result_json
    `).run(
      rec.sessionId,
      rec.vehicleKey,
      rec.calType,
      rec.state,
      rec.startedAtMs,
      rec.endedAtMs,
      JSON.stringify(rec.result),
    );
  }

  appendDiagnostic(rec: {
    vehicleKey: string;
    severity: string;
    code: string;
    source: string;
    message: string;
    evidence: Record<string, unknown>;
    createdAtMs: number;
  }): void {
    this.storage.enqueueWrite((db) => {
      db.prepare(`
        INSERT INTO diagnostics_log (vehicle_key, severity, code, source, message, evidence_json, created_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        rec.vehicleKey,
        rec.severity,
        rec.code,
        rec.source,
        rec.message,
        JSON.stringify(rec.evidence),
        rec.createdAtMs,
      );
    });
  }

  appendAudit(entry: Omit<AuditLogRecord, 'id'>): void {
    const db = this.storage.getConnection();
    db.prepare(`
      INSERT INTO audit_log (action, vehicle_key, actor, authorized, outcome, details_json, created_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      entry.action,
      entry.vehicleKey,
      entry.actor,
      entry.authorized ? 1 : 0,
      entry.outcome,
      JSON.stringify(entry.details),
      entry.createdAtMs,
    );
  }

  getAuditLogs(vehicleKey?: string, limit = 100): AuditLogRecord[] {
    const db = this.storage.getConnection();
    const rows = (
      vehicleKey
        ? db.prepare('SELECT * FROM audit_log WHERE vehicle_key = ? ORDER BY id DESC LIMIT ?').all(vehicleKey, limit)
        : db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit)
    ) as Array<{
      id: number;
      action: string;
      vehicle_key: string | null;
      actor: string;
      authorized: number;
      outcome: string;
      details_json: string;
      created_at_ms: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      action: r.action,
      vehicleKey: r.vehicle_key,
      actor: r.actor,
      authorized: r.authorized === 1,
      outcome: r.outcome,
      details: JSON.parse(r.details_json) as Record<string, unknown>,
      createdAtMs: r.created_at_ms,
    }));
  }

  saveRecording(rec: RecordingRecord): void {
    const db = this.storage.getConnection();
    db.prepare(`
      INSERT INTO recordings (recording_id, vehicle_key, file_path, format, started_at_ms, ended_at_ms, packet_count, byte_count, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(recording_id) DO UPDATE SET
        ended_at_ms=excluded.ended_at_ms,
        packet_count=excluded.packet_count,
        byte_count=excluded.byte_count,
        metadata_json=excluded.metadata_json
    `).run(
      rec.recordingId,
      rec.vehicleKey,
      rec.filePath,
      rec.format,
      rec.startedAtMs,
      rec.endedAtMs,
      rec.packetCount,
      rec.byteCount,
      JSON.stringify(rec.metadata),
    );
  }

  getRecording(recordingId: string): RecordingRecord | null {
    const db = this.storage.getConnection();
    const r = db.prepare('SELECT * FROM recordings WHERE recording_id = ?').get(recordingId) as
      | {
          recording_id: string;
          vehicle_key: string | null;
          file_path: string;
          format: string;
          started_at_ms: number;
          ended_at_ms: number | null;
          packet_count: number;
          byte_count: number;
          metadata_json: string;
        }
      | undefined;
    if (!r) return null;
    return {
      recordingId: r.recording_id,
      vehicleKey: r.vehicle_key,
      filePath: r.file_path,
      format: r.format,
      startedAtMs: r.started_at_ms,
      endedAtMs: r.ended_at_ms,
      packetCount: r.packet_count,
      byteCount: r.byte_count,
      metadata: JSON.parse(r.metadata_json) as Record<string, unknown>,
    };
  }

  listRecordings(): RecordingRecord[] {
    const db = this.storage.getConnection();
    const rows = db.prepare('SELECT * FROM recordings ORDER BY started_at_ms DESC').all() as Array<{
      recording_id: string;
      vehicle_key: string | null;
      file_path: string;
      format: string;
      started_at_ms: number;
      ended_at_ms: number | null;
      packet_count: number;
      byte_count: number;
      metadata_json: string;
    }>;
    return rows.map((r) => ({
      recordingId: r.recording_id,
      vehicleKey: r.vehicle_key,
      filePath: r.file_path,
      format: r.format,
      startedAtMs: r.started_at_ms,
      endedAtMs: r.ended_at_ms,
      packetCount: r.packet_count,
      byteCount: r.byte_count,
      metadata: JSON.parse(r.metadata_json) as Record<string, unknown>,
    }));
  }
}
