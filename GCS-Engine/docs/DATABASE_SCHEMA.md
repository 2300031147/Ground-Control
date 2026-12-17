# SQLite Database Schema

Managed via `node:sqlite` (`DatabaseSync`) with versioned forward migrations in `src/storage/migrations/`.

## Tables
- `schema_migrations(version INTEGER PRIMARY KEY, name TEXT, applied_at_ms INTEGER)`
- `vehicles(vehicle_key TEXT PRIMARY KEY, link_id TEXT, system_id INTEGER, component_id INTEGER, autopilot TEXT, vehicle_type TEXT, firmware_version TEXT, trusted INTEGER, first_seen_ms INTEGER, last_seen_ms INTEGER)`
- `flight_sessions(session_id TEXT PRIMARY KEY, vehicle_key TEXT, started_at_ms INTEGER, ended_at_ms INTEGER, link_id TEXT, notes TEXT)`
- `parameter_backups(backup_id TEXT PRIMARY KEY, vehicle_key TEXT, label TEXT, created_at_ms INTEGER, param_count INTEGER, payload_json TEXT)`
- `parameter_history(id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_key TEXT, param_name TEXT, old_value REAL, new_value REAL, source TEXT, actor TEXT, changed_at_ms INTEGER)`
- `calibration_history(session_id TEXT PRIMARY KEY, vehicle_key TEXT, cal_type TEXT, state TEXT, started_at_ms INTEGER, ended_at_ms INTEGER, result_json TEXT)`
- `diagnostics_log(id INTEGER PRIMARY KEY AUTOINCREMENT, vehicle_key TEXT, severity TEXT, code TEXT, source TEXT, message TEXT, evidence_json TEXT, created_at_ms INTEGER)`
- `recordings(recording_id TEXT PRIMARY KEY, vehicle_key TEXT, file_path TEXT, format TEXT, started_at_ms INTEGER, ended_at_ms INTEGER, packet_count INTEGER, byte_count INTEGER, metadata_json TEXT)`
- `audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT, vehicle_key TEXT, actor TEXT, authorized INTEGER, outcome TEXT, details_json TEXT, created_at_ms INTEGER)`
- `app_settings(key TEXT PRIMARY KEY, value_json TEXT, updated_at_ms INTEGER)`
