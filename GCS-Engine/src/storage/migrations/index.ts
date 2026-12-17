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
