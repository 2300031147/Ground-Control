import type { StorageDatabase } from '../database/index.js';
import type { FirmwareLibraryPackageRecord, FirmwareLibraryRepository } from '../../services/firmware-library.js';

export interface ParameterBackupRecord {
  backupId: string;
  vehicleKey: string;
  label: string;
  createdAtMs: number;
  paramCount: number;
  params: Record<string, { value: number; wireType: number }>;
  /** Formatted firmware version captured at backup time; null for pre-v2 backups. */
  firmwareVersion?: string | null;
  /** Firmware family (e.g. 'ardupilot' | 'px4') captured at backup time; null for pre-v2 backups. */
  firmwareFamily?: string | null;
  /** Physical controller USB serial captured at backup time; links backups across reconnects. */
  deviceSerial?: string | null;
  /** Verified firmware installation this backup was captured for, when recorded. */
  installSessionId?: string | null;
  /** APJ board ID observed by the backend on the controller at backup time. */
  boardId?: number | null;
  /** Validated PX4 board ID observed at backup time (reviewed USB-PID
   *  mapping; null for ArduPilot, ambiguous/unreviewed boards, and
   *  pre-v13 backups — never invented). */
  px4BoardId?: number | null;
  /** Hardware revision observed on the controller at backup time; null for
   *  pre-v15 backups or when not genuinely reported — never invented. */
  hardwareRevision?: string | null;
  /** Hardware board model observed on the controller at backup time; null for
   *  pre-v15 backups or when not genuinely reported — never invented. */
  boardModel?: string | null;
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

export interface FirmwareInstallSessionRecord {
  sessionId: string;
  kind: string;
  stack: string;
  target: string | null;
  boardId: string | null;
  controllerSerial: string | null;
  firmwareSha256: string;
  firmwareVersion: string | null;
  vehicleType: string | null;
  manufacturer: string | null;
  hardwareRevision: string | null;
  applicationSerial: string | null;
  /** Additional verified USB serial identities for this controller (e.g. the
   *  pre-flash application serial superseded by a changed post-reboot serial),
   *  preserved so restoration/recovery can recognize the same controller. */
  serialAliases?: string[] | null;
  /** Offline firmware-library package this install was staged from, when known. */
  libraryPackageId?: string | null;
  /** Validated RadioLink model for radiolink-stack installs (see radiolink.ts
   *  radioLinkModels), persisted independently of the generic container
   *  description so interruption/recovery/startup verification keep the
   *  exact hardware identity. Null for other stacks and legacy sessions. */
  radioLinkModel?: string | null;
  flashVerifiedAtMs: number | null;
  bootRequested?: boolean | null;
  bootAcknowledged?: boolean | null;
  rebootOutcome?: 'acknowledged' | 'requested' | 'failed' | null;
  bootError?: string | null;
  interruptedFromPhase: string | null;
  phase: string;
  verificationStatus: string | null;
  lastError: string | null;
  createdAtMs: number;
  updatedAtMs: number;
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

export class StorageRepositories implements FirmwareLibraryRepository {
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
      INSERT INTO parameter_backups (backup_id, vehicle_key, label, created_at_ms, param_count, payload_json, firmware_version, firmware_family, device_serial, install_session_id, board_id, px4_board_id, hardware_revision, board_model)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      rec.backupId,
      rec.vehicleKey,
      rec.label,
      rec.createdAtMs,
      rec.paramCount,
      JSON.stringify(rec.params),
      rec.firmwareVersion ?? null,
      rec.firmwareFamily ?? null,
      rec.deviceSerial ?? null,
      rec.installSessionId ?? null,
      rec.boardId ?? null,
      rec.px4BoardId ?? null,
      rec.hardwareRevision ?? null,
      rec.boardModel ?? null,
    );
  }

  getParameterBackup(backupId: string): ParameterBackupRecord | null {
    const db = this.storage.getConnection();
    const row = db
      .prepare('SELECT backup_id, vehicle_key, label, created_at_ms, param_count, payload_json, firmware_version, firmware_family, device_serial, install_session_id, board_id, px4_board_id, hardware_revision, board_model FROM parameter_backups WHERE backup_id = ?')
      .get(backupId) as (ParameterBackupMetaRow & { payload_json: string }) | undefined;
    if (!row) return null;
    return {
      ...parameterBackupMetaFromRow(row),
      params: JSON.parse(row.payload_json) as Record<string, { value: number; wireType: number }>,
    };
  }

  listParameterBackups(vehicleKey?: string): Array<Omit<ParameterBackupRecord, 'params'>> {
    const db = this.storage.getConnection();
    const rows = (
      vehicleKey
        ? db
            .prepare('SELECT backup_id, vehicle_key, label, created_at_ms, param_count, firmware_version, firmware_family, device_serial, install_session_id, board_id, px4_board_id, hardware_revision, board_model FROM parameter_backups WHERE vehicle_key = ? ORDER BY created_at_ms DESC')
            .all(vehicleKey)
        : db
            .prepare('SELECT backup_id, vehicle_key, label, created_at_ms, param_count, firmware_version, firmware_family, device_serial, install_session_id, board_id, px4_board_id, hardware_revision, board_model FROM parameter_backups ORDER BY created_at_ms DESC')
            .all()
    ) as ParameterBackupMetaRow[];
    return rows.map(parameterBackupMetaFromRow);
  }

  /** Backups captured against a physical USB serial, across link/vehicle-key changes. */
  listParameterBackupsByDevice(deviceSerial: string): Array<Omit<ParameterBackupRecord, 'params'>> {
    const db = this.storage.getConnection();
    const rows = db
      .prepare('SELECT backup_id, vehicle_key, label, created_at_ms, param_count, firmware_version, firmware_family, device_serial, install_session_id, board_id, px4_board_id, hardware_revision, board_model FROM parameter_backups WHERE lower(device_serial) = lower(?) ORDER BY created_at_ms DESC')
      .all(deviceSerial) as ParameterBackupMetaRow[];
    return rows.map(parameterBackupMetaFromRow);
  }

  /** Record which firmware installation a backup belongs to (pre-update capture). */
  updateParameterBackupInstallSession(backupId: string, installSessionId: string): void {
    const db = this.storage.getConnection();
    db.prepare('UPDATE parameter_backups SET install_session_id = ? WHERE backup_id = ?')
      .run(installSessionId, backupId);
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

  saveFirmwareInstallSession(rec: FirmwareInstallSessionRecord): void {
    const db = this.storage.getConnection();
    db.prepare(`
      INSERT INTO firmware_install_sessions (
        session_id, kind, stack, target, board_id, controller_serial,
        firmware_sha256, firmware_version, vehicle_type, manufacturer, hardware_revision,
        application_serial, serial_aliases, radio_link_model, library_package_id, flash_verified_at_ms,
        boot_requested, boot_acknowledged, reboot_outcome, boot_error,
        interrupted_from_phase, phase, verification_status,
        last_error, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        kind=excluded.kind,
        stack=excluded.stack,
        target=excluded.target,
        board_id=excluded.board_id,
        controller_serial=excluded.controller_serial,
        firmware_sha256=excluded.firmware_sha256,
        firmware_version=excluded.firmware_version,
        vehicle_type=excluded.vehicle_type,
        manufacturer=excluded.manufacturer,
        hardware_revision=excluded.hardware_revision,
        application_serial=excluded.application_serial,
        serial_aliases=excluded.serial_aliases,
        radio_link_model=excluded.radio_link_model,
        library_package_id=excluded.library_package_id,
        flash_verified_at_ms=excluded.flash_verified_at_ms,
        boot_requested=excluded.boot_requested,
        boot_acknowledged=excluded.boot_acknowledged,
        reboot_outcome=excluded.reboot_outcome,
        boot_error=excluded.boot_error,
        interrupted_from_phase=excluded.interrupted_from_phase,
        phase=excluded.phase,
        verification_status=excluded.verification_status,
        last_error=excluded.last_error,
        updated_at_ms=excluded.updated_at_ms
    `).run(
      rec.sessionId,
      rec.kind,
      rec.stack,
      rec.target,
      rec.boardId,
      rec.controllerSerial,
      rec.firmwareSha256,
      rec.firmwareVersion,
      rec.vehicleType,
      rec.manufacturer,
      rec.hardwareRevision,
      rec.applicationSerial,
      rec.serialAliases?.length ? JSON.stringify(rec.serialAliases) : null,
      rec.radioLinkModel ?? null,
      rec.libraryPackageId ?? null,
      rec.flashVerifiedAtMs,
      rec.bootRequested == null ? null : rec.bootRequested ? 1 : 0,
      rec.bootAcknowledged == null ? null : rec.bootAcknowledged ? 1 : 0,
      rec.rebootOutcome ?? null,
      rec.bootError ?? null,
      rec.interruptedFromPhase,
      rec.phase,
      rec.verificationStatus,
      rec.lastError,
      rec.createdAtMs,
      rec.updatedAtMs,
    );
  }

  updateFirmwareInstallSession(
    sessionId: string,
    patch: {
      phase?: string;
      verificationStatus?: string | null;
      lastError?: string | null;
      interruptedFromPhase?: string | null;
      applicationSerial?: string | null;
      serialAliases?: string[] | null;
      flashVerifiedAtMs?: number | null;
      bootRequested?: boolean | null;
      bootAcknowledged?: boolean | null;
      rebootOutcome?: 'acknowledged' | 'requested' | 'failed' | null;
      bootError?: string | null;
      updatedAtMs?: number;
    },
  ): void {
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    if (patch.phase !== undefined) {
      sets.push('phase = ?');
      values.push(patch.phase);
    }
    if (patch.verificationStatus !== undefined) {
      sets.push('verification_status = ?');
      values.push(patch.verificationStatus);
    }
    if (patch.lastError !== undefined) {
      sets.push('last_error = ?');
      values.push(patch.lastError);
    }
    if (patch.interruptedFromPhase !== undefined) {
      sets.push('interrupted_from_phase = ?');
      values.push(patch.interruptedFromPhase);
    }
    if (patch.applicationSerial !== undefined) {
      sets.push('application_serial = ?');
      values.push(patch.applicationSerial);
    }
    if (patch.serialAliases !== undefined) {
      sets.push('serial_aliases = ?');
      values.push(patch.serialAliases?.length ? JSON.stringify(patch.serialAliases) : null);
    }
    if (patch.flashVerifiedAtMs !== undefined) {
      sets.push('flash_verified_at_ms = ?');
      values.push(patch.flashVerifiedAtMs);
    }
    if (patch.bootRequested !== undefined) {
      sets.push('boot_requested = ?');
      values.push(patch.bootRequested == null ? null : patch.bootRequested ? 1 : 0);
    }
    if (patch.bootAcknowledged !== undefined) {
      sets.push('boot_acknowledged = ?');
      values.push(patch.bootAcknowledged == null ? null : patch.bootAcknowledged ? 1 : 0);
    }
    if (patch.rebootOutcome !== undefined) {
      sets.push('reboot_outcome = ?');
      values.push(patch.rebootOutcome);
    }
    if (patch.bootError !== undefined) {
      sets.push('boot_error = ?');
      values.push(patch.bootError);
    }
    sets.push('updated_at_ms = ?');
    values.push(patch.updatedAtMs ?? Date.now());
    values.push(sessionId);
    const db = this.storage.getConnection();
    db.prepare(`UPDATE firmware_install_sessions SET ${sets.join(', ')} WHERE session_id = ?`).run(...values);
  }

  getFirmwareInstallSession(sessionId: string): FirmwareInstallSessionRecord | null {
    const db = this.storage.getConnection();
    const row = db
      .prepare(`
        SELECT session_id, kind, stack, target, board_id, controller_serial,
          firmware_sha256, firmware_version, vehicle_type, manufacturer, hardware_revision,
          application_serial, serial_aliases, radio_link_model, library_package_id, flash_verified_at_ms,
          boot_requested, boot_acknowledged, reboot_outcome, boot_error,
          interrupted_from_phase, phase, verification_status,
          last_error, created_at_ms, updated_at_ms
        FROM firmware_install_sessions WHERE session_id = ?
      `)
      .get(sessionId) as
      | {
          session_id: string;
          kind: string;
          stack: string;
          target: string | null;
          board_id: string | null;
          controller_serial: string | null;
          firmware_sha256: string;
          firmware_version: string | null;
          vehicle_type: string | null;
          manufacturer: string | null;
          hardware_revision: string | null;
          application_serial: string | null;
          serial_aliases: string | null;
            radio_link_model: string | null;
          library_package_id: string | null;
          flash_verified_at_ms: number | null;
          boot_requested: number | null;
          boot_acknowledged: number | null;
          reboot_outcome: string | null;
          boot_error: string | null;
          interrupted_from_phase: string | null;
          phase: string;
          verification_status: string | null;
          last_error: string | null;
          created_at_ms: number;
          updated_at_ms: number;
        }
      | undefined;
    if (!row) return null;
    return firmwareInstallSessionFromRow(row);
  }

  listFirmwareInstallSessions(opts?: { incompleteOnly?: boolean }): FirmwareInstallSessionRecord[] {
    const db = this.storage.getConnection();
    const rows = (
      opts?.incompleteOnly
        ? db
            .prepare(`
              SELECT session_id, kind, stack, target, board_id, controller_serial,
                firmware_sha256, firmware_version, vehicle_type, manufacturer, hardware_revision,
                application_serial, serial_aliases, radio_link_model, library_package_id, flash_verified_at_ms,
                boot_requested, boot_acknowledged, reboot_outcome, boot_error,
                interrupted_from_phase, phase, verification_status,
                last_error, created_at_ms, updated_at_ms
              FROM firmware_install_sessions
              WHERE phase NOT IN ('completed-verified', 'failed-before-erase', 'cleared')
              ORDER BY created_at_ms DESC
            `)
            .all()
        : db
            .prepare(`
              SELECT session_id, kind, stack, target, board_id, controller_serial,
                firmware_sha256, firmware_version, vehicle_type, manufacturer, hardware_revision,
                application_serial, serial_aliases, radio_link_model, library_package_id, flash_verified_at_ms,
                boot_requested, boot_acknowledged, reboot_outcome, boot_error,
                interrupted_from_phase, phase, verification_status,
                last_error, created_at_ms, updated_at_ms
              FROM firmware_install_sessions
              ORDER BY created_at_ms DESC
            `)
            .all()
    ) as Array<{
      session_id: string;
      kind: string;
      stack: string;
      target: string | null;
      board_id: string | null;
      controller_serial: string | null;
      firmware_sha256: string;
      firmware_version: string | null;
      vehicle_type: string | null;
      manufacturer: string | null;
      hardware_revision: string | null;
      application_serial: string | null;
      serial_aliases: string | null;
            radio_link_model: string | null;
      library_package_id: string | null;
      flash_verified_at_ms: number | null;
      boot_requested: number | null;
      boot_acknowledged: number | null;
      reboot_outcome: string | null;
      boot_error: string | null;
      interrupted_from_phase: string | null;
      phase: string;
      verification_status: string | null;
      last_error: string | null;
      created_at_ms: number;
      updated_at_ms: number;
    }>;
    return rows.map(firmwareInstallSessionFromRow);
  }

  deleteFirmwareInstallSession(sessionId: string): void {
    const db = this.storage.getConnection();
    db.prepare('DELETE FROM firmware_install_sessions WHERE session_id = ?').run(sessionId);
  }

  // Offline firmware library (Prompt 14): synchronous SQLite wrapped in the async
  // FirmwareLibraryRepository port consumed by FirmwareLibraryService.
  async savePackage(rec: FirmwareLibraryPackageRecord): Promise<void> {
    const db = this.storage.getConnection();
    db.prepare(`
      INSERT INTO firmware_library_packages
        (package_id, stack, manufacturer, target, version, board_id, hardware_revision, vehicle_type, mcu, file_name, sha256, byte_count, source_url, stored_path, added_at_ms, last_used_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(package_id) DO UPDATE SET
        stack = excluded.stack,
        manufacturer = excluded.manufacturer,
        target = excluded.target,
        version = excluded.version,
        board_id = excluded.board_id,
        hardware_revision = excluded.hardware_revision,
        vehicle_type = excluded.vehicle_type,
        mcu = excluded.mcu,
        file_name = excluded.file_name,
        sha256 = excluded.sha256,
        byte_count = excluded.byte_count,
        source_url = excluded.source_url,
        stored_path = excluded.stored_path,
        added_at_ms = excluded.added_at_ms,
        last_used_at_ms = excluded.last_used_at_ms
    `).run(
      rec.packageId, rec.stack, rec.manufacturer ?? null, rec.target, rec.version,
      rec.boardId ?? null, rec.hardwareRevision ?? null, rec.vehicleType ?? null, rec.mcu ?? null,
      rec.fileName, rec.sha256, rec.byteCount, rec.sourceUrl ?? null, rec.storedPath,
      rec.addedAtMs, rec.lastUsedAtMs,
    );
  }

  async getPackage(packageId: string): Promise<FirmwareLibraryPackageRecord | null> {
    const db = this.storage.getConnection();
    const row = db
      .prepare('SELECT * FROM firmware_library_packages WHERE package_id = ?')
      .get(packageId) as Record<string, unknown> | undefined;
    return row ? firmwareLibraryPackageFromRow(row) : null;
  }

  async listPackages(filter?: { stack?: string; target?: string }): Promise<FirmwareLibraryPackageRecord[]> {
    const db = this.storage.getConnection();
    const where: string[] = [];
    const args: string[] = [];
    if (filter?.stack) { where.push('stack = ?'); args.push(filter.stack); }
    if (filter?.target) { where.push('target = ?'); args.push(filter.target); }
    const sql = `SELECT * FROM firmware_library_packages${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY added_at_ms DESC`;
    const rows = db.prepare(sql).all(...args) as Array<Record<string, unknown>>;
    return rows.map(firmwareLibraryPackageFromRow);
  }

  async deletePackage(packageId: string): Promise<boolean> {
    const db = this.storage.getConnection();
    const result = db.prepare('DELETE FROM firmware_library_packages WHERE package_id = ?').run(packageId);
    return Number(result.changes) > 0;
  }

  async touchPackage(packageId: string, atMs: number): Promise<void> {
    const db = this.storage.getConnection();
    db.prepare('UPDATE firmware_library_packages SET last_used_at_ms = ? WHERE package_id = ?').run(atMs, packageId);
  }
}

type ParameterBackupMetaRow = {
  backup_id: string;
  vehicle_key: string;
  label: string;
  created_at_ms: number;
  param_count: number;
  firmware_version?: string | null;
  firmware_family?: string | null;
  device_serial?: string | null;
  install_session_id?: string | null;
  board_id?: number | null;
  px4_board_id?: number | null;
  hardware_revision?: string | null;
  board_model?: string | null;
};

function parameterBackupMetaFromRow(row: ParameterBackupMetaRow): Omit<ParameterBackupRecord, 'params'> {
  return {
    backupId: row.backup_id,
    vehicleKey: row.vehicle_key,
    label: row.label,
    createdAtMs: row.created_at_ms,
    paramCount: row.param_count,
    firmwareVersion: row.firmware_version ?? null,
    firmwareFamily: row.firmware_family ?? null,
    deviceSerial: row.device_serial ?? null,
    installSessionId: row.install_session_id ?? null,
    boardId: row.board_id ?? null,
    px4BoardId: row.px4_board_id ?? null,
    hardwareRevision: row.hardware_revision ?? null,
    boardModel: row.board_model ?? null,
  };
}

function firmwareLibraryPackageFromRow(row: Record<string, unknown>): FirmwareLibraryPackageRecord {
  return {
    packageId: String(row.package_id),
    stack: String(row.stack) as FirmwareLibraryPackageRecord['stack'],
    ...(typeof row.manufacturer === 'string' ? { manufacturer: row.manufacturer } : {}),
    target: String(row.target),
    version: String(row.version),
    ...(typeof row.board_id === 'number' ? { boardId: row.board_id } : {}),
    ...(typeof row.hardware_revision === 'string' ? { hardwareRevision: row.hardware_revision } : {}),
    ...(typeof row.vehicle_type === 'string' ? { vehicleType: row.vehicle_type } : {}),
    ...(typeof row.mcu === 'string' ? { mcu: row.mcu } : {}),
    fileName: String(row.file_name),
    sha256: String(row.sha256),
    byteCount: Number(row.byte_count),
    ...(typeof row.source_url === 'string' ? { sourceUrl: row.source_url } : {}),
    storedPath: String(row.stored_path),
    addedAtMs: Number(row.added_at_ms),
    lastUsedAtMs: Number(row.last_used_at_ms),
  };
}

function parseSerialAliases(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const aliases = parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    return aliases.length ? aliases : null;
  } catch {
    return null;
  }
}

function firmwareInstallSessionFromRow(row: {
  session_id: string;
  kind: string;
  stack: string;
  target: string | null;
  board_id: string | null;
  controller_serial: string | null;
  firmware_sha256: string;
  firmware_version: string | null;
  vehicle_type: string | null;
  manufacturer: string | null;
  hardware_revision: string | null;
  application_serial: string | null;
  serial_aliases: string | null;
            radio_link_model: string | null;
  library_package_id: string | null;
  flash_verified_at_ms: number | null;
  boot_requested: number | null;
  boot_acknowledged: number | null;
  reboot_outcome: string | null;
  boot_error: string | null;
  interrupted_from_phase: string | null;
  phase: string;
  verification_status: string | null;
  last_error: string | null;
  created_at_ms: number;
  updated_at_ms: number;
}): FirmwareInstallSessionRecord {
  const outcome =
    row.reboot_outcome === 'acknowledged' || row.reboot_outcome === 'requested' || row.reboot_outcome === 'failed'
      ? row.reboot_outcome
      : null;
  return {
    sessionId: row.session_id,
    kind: row.kind,
    stack: row.stack,
    target: row.target,
    boardId: row.board_id,
    controllerSerial: row.controller_serial,
    firmwareSha256: row.firmware_sha256,
    firmwareVersion: row.firmware_version,
    vehicleType: row.vehicle_type ?? null,
    manufacturer: row.manufacturer ?? null,
    hardwareRevision: row.hardware_revision ?? null,
    applicationSerial: row.application_serial ?? null,
    serialAliases: parseSerialAliases(row.serial_aliases),
    radioLinkModel: row.radio_link_model ?? null,
    libraryPackageId: row.library_package_id ?? null,
    flashVerifiedAtMs: row.flash_verified_at_ms ?? null,
    bootRequested: row.boot_requested == null ? null : row.boot_requested !== 0,
    bootAcknowledged: row.boot_acknowledged == null ? null : row.boot_acknowledged !== 0,
    rebootOutcome: outcome,
    bootError: row.boot_error ?? null,
    interruptedFromPhase: row.interrupted_from_phase ?? null,
    phase: row.phase,
    verificationStatus: row.verification_status,
    lastError: row.last_error,
    createdAtMs: row.created_at_ms,
    updatedAtMs: row.updated_at_ms,
  };
}
