import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS vehicles (
        vehicle_key TEXT PRIMARY KEY,
        link_id TEXT NOT NULL,
        system_id INTEGER NOT NULL,
        component_id INTEGER NOT NULL,
        autopilot TEXT NOT NULL,
        vehicle_type TEXT NOT NULL,
        firmware_version TEXT,
        trusted INTEGER NOT NULL DEFAULT 0,
        first_seen_ms INTEGER NOT NULL,
        last_seen_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS flight_sessions (
        session_id TEXT PRIMARY KEY,
        vehicle_key TEXT NOT NULL,
        started_at_ms INTEGER NOT NULL,
        ended_at_ms INTEGER,
        link_id TEXT NOT NULL,
        notes TEXT
      );

      CREATE TABLE IF NOT EXISTS parameter_backups (
        backup_id TEXT PRIMARY KEY,
        vehicle_key TEXT NOT NULL,
        label TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        param_count INTEGER NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS parameter_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_key TEXT NOT NULL,
        param_name TEXT NOT NULL,
        old_value REAL,
        new_value REAL NOT NULL,
        source TEXT NOT NULL,
        actor TEXT NOT NULL,
        changed_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_param_hist_veh ON parameter_history(vehicle_key, param_name, changed_at_ms);

      CREATE TABLE IF NOT EXISTS calibration_history (
        session_id TEXT PRIMARY KEY,
        vehicle_key TEXT NOT NULL,
        cal_type TEXT NOT NULL,
        state TEXT NOT NULL,
        started_at_ms INTEGER NOT NULL,
        ended_at_ms INTEGER,
        result_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS diagnostics_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_key TEXT NOT NULL,
        severity TEXT NOT NULL,
        code TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_diag_veh ON diagnostics_log(vehicle_key, created_at_ms);

      CREATE TABLE IF NOT EXISTS recordings (
        recording_id TEXT PRIMARY KEY,
        vehicle_key TEXT,
        file_path TEXT NOT NULL,
        format TEXT NOT NULL,
        started_at_ms INTEGER NOT NULL,
        ended_at_ms INTEGER,
        packet_count INTEGER NOT NULL DEFAULT 0,
        byte_count INTEGER NOT NULL DEFAULT 0,
        metadata_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        vehicle_key TEXT,
        actor TEXT NOT NULL,
        authorized INTEGER NOT NULL,
        outcome TEXT NOT NULL,
        details_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(created_at_ms);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );
    `,
  },
  {
    // Merged v2 (never shipped as separate v2 entries): persistent install sessions,
    // parameter-backup firmware identity, and the offline firmware library catalog.
    version: 2,
    name: 'install_sessions_backup_identity_firmware_library',
    sql: `
      CREATE TABLE IF NOT EXISTS firmware_install_sessions (
        session_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        stack TEXT NOT NULL,
        target TEXT,
        board_id TEXT,
        controller_serial TEXT,
        firmware_sha256 TEXT NOT NULL,
        firmware_version TEXT,
        phase TEXT NOT NULL,
        verification_status TEXT,
        last_error TEXT,
        created_at_ms INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );

      ALTER TABLE parameter_backups ADD COLUMN firmware_version TEXT;
      ALTER TABLE parameter_backups ADD COLUMN firmware_family TEXT;

      CREATE TABLE IF NOT EXISTS firmware_library_packages (
        package_id TEXT PRIMARY KEY,
        stack TEXT NOT NULL,
        manufacturer TEXT,
        target TEXT NOT NULL,
        version TEXT NOT NULL,
        file_name TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        byte_count INTEGER NOT NULL,
        source_url TEXT,
        stored_path TEXT NOT NULL,
        added_at_ms INTEGER NOT NULL,
        last_used_at_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_fw_library_stack_target_sha
        ON firmware_library_packages (stack, target, sha256);
    `,
  },
  {
    version: 3,
    name: 'parameter_backup_device_serial',
    sql: `
      ALTER TABLE parameter_backups ADD COLUMN device_serial TEXT;
    `,
  },
  {
    // Hardware compatibility metadata on offline library packages: numeric
    // board id, hardware revision, vehicle type and MCU family, recorded
    // alongside checksums/source so compatible suggestions can rank matches.
    version: 4,
    name: 'firmware_library_hardware_metadata',
    sql: `
      ALTER TABLE firmware_library_packages ADD COLUMN board_id INTEGER;
      ALTER TABLE firmware_library_packages ADD COLUMN hardware_revision TEXT;
      ALTER TABLE firmware_library_packages ADD COLUMN vehicle_type TEXT;
      ALTER TABLE firmware_library_packages ADD COLUMN mcu TEXT;
    `,
  },
  {
    // Install-session fidelity: vehicle type recorded at begin(), and the
    // phase a session was actually in when an app restart interrupted it, so
    // recovery can distinguish interrupted programming from programmed
    // firmware awaiting startup verification.
    version: 5,
    name: 'install_session_vehicle_and_interrupted_phase',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN vehicle_type TEXT;
      ALTER TABLE firmware_install_sessions ADD COLUMN interrupted_from_phase TEXT;
    `,
  },
  {
    // Reviewed-package provenance (manufacturer / hardware revision) recorded
    // at begin() so an interrupted offline-library install can be matched to
    // the exact package after an app restart.
    version: 6,
    name: 'install_session_manufacturer_hardware_revision',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN manufacturer TEXT;
      ALTER TABLE firmware_install_sessions ADD COLUMN hardware_revision TEXT;
    `,
  },
  {
    // Dual USB identities: a controller's DFU/bootloader USB serial often
    // differs from its application-mode serial after reboot. Both are
    // preserved so interrupted-install recovery and post-install
    // verification can recognize the same physical controller either way.
    version: 7,
    name: 'install_session_application_serial',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN application_serial TEXT;
    `,
  },
  {
    // Programming-completion timestamp: when flash readback finished and
    // the session entered restart-requested. Startup verification requires
    // telemetry first seen AFTER this moment, never a pre-install session.
    version: 8,
    name: 'install_session_flash_verified_at',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN flash_verified_at_ms INTEGER;
    `,
  },
  {
    // Parameter-backup provenance: which verified firmware installation a
    // backup belongs to (pre-update capture), and the APJ board ID the
    // backend observed on the controller at backup time, so restoration
    // can establish identity from telemetry rather than client assertions.
    version: 9,
    name: 'parameter_backup_install_session_board',
    sql: `
      ALTER TABLE parameter_backups ADD COLUMN install_session_id TEXT;
      ALTER TABLE parameter_backups ADD COLUMN board_id INTEGER;
    `,
  },
  {
    version: 10,
    name: 'firmware_install_session_library_package',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN library_package_id TEXT;
    `,
  },
  {
    // Verified USB identity aliases (JSON array): every application-mode
    // serial observed for the controller is preserved alongside the current
    // applicationSerial, so a serial that changed across reboot does not
    // erase the identity parameter backups were taken under.
    version: 11,
    name: 'firmware_install_session_serial_aliases',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN serial_aliases TEXT;
    `,
  },
  {
    // Validated RadioLink model (CrossFlight, CrossFlight-CE, CrossRace,
    // CrossRace-Pro) persisted independently of the generic firmware
    // description so an interrupted install still identifies the exact
    // hardware after a restart. NULL for non-RadioLink installs and for
    // sessions recorded before this migration (never invented).
    version: 12,
    name: 'firmware_install_session_radio_link_model',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN radio_link_model TEXT;
    `,
  },
  {
    // Validated PX4 board identity captured at backup time (the reviewed
    // USB-PID mapping result from live telemetry), alongside the existing
    // APJ board_id. NULL for ArduPilot backups, ambiguous/unreviewed PX4
    // boards, and backups recorded before this migration — never invented.
    version: 13,
    name: 'parameter_backup_px4_board_id',
    sql: `
      ALTER TABLE parameter_backups ADD COLUMN px4_board_id INTEGER;
    `,
  },
  {
    // Persisted bootloader reboot request/ACK evidence (Task 015):
    // allows interrupted/restarted sessions to report actual reboot outcome
    // rather than losing it on process restart.
    version: 14,
    name: 'firmware_install_session_reboot_outcome',
    sql: `
      ALTER TABLE firmware_install_sessions ADD COLUMN boot_requested INTEGER;
      ALTER TABLE firmware_install_sessions ADD COLUMN boot_acknowledged INTEGER;
      ALTER TABLE firmware_install_sessions ADD COLUMN reboot_outcome TEXT;
      ALTER TABLE firmware_install_sessions ADD COLUMN boot_error TEXT;
    `,
  },
  {
    // Hardware revision and board model captured at backup time (Task 016).
    // NULL for backups recorded before this migration or when live telemetry
    // did not report the value — never invented.
    version: 15,
    name: 'parameter_backup_hardware_revision_model',
    sql: `
      ALTER TABLE parameter_backups ADD COLUMN hardware_revision TEXT;
      ALTER TABLE parameter_backups ADD COLUMN board_model TEXT;
    `,
  },
];

export function runMigrations(db: DatabaseSync): number {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at_ms INTEGER NOT NULL
    );
  `);

  const applied = new Set<number>();
  const rows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
  for (const r of rows) applied.add(r.version);

  let count = 0;
  for (const mig of MIGRATIONS) {
    if (applied.has(mig.version)) continue;
    db.exec('BEGIN');
    try {
      db.exec(mig.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at_ms) VALUES (?, ?, ?)').run(
        mig.version,
        mig.name,
        Date.now(),
      );
      db.exec('COMMIT');
      count++;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return count;
}
