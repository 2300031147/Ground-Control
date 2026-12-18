# Parameter Specification

## 1. Synchronization & Missing Recovery
1. Request all parameters via `PARAM_REQUEST_LIST`.
2. Track `param_count` and received indices `[0..param_count-1]`.
3. If completion stalls before all indices arrive, emit targeted `PARAM_REQUEST_READ` retries for missing indices (`param_index = i`, `param_id = ""`).
4. Report exact completeness (`receivedCount / totalCount`, `missingIndices[]`).

## 2. Type-Aware Encoding
- ArduPilot encodes numeric parameters in IEEE-754 float32 (`MAV_PARAM_TYPE_REAL32`) regardless of logical int/float metadata; PX4 uses exact `MAV_PARAM_TYPE` (including int32/float32 union/value representation). The active `FirmwareAdapter` governs encoding and decoding.

## 3. Metadata, Safety & Verified Writes
- Metadata model: `{ name, type, defaultValue, min, max, step, units, enumValues, bitmaskFlags, readOnly, rebootRequired, safetyCritical, description }`.
- Writes require explicit authorization (`authorized: true`), reject `readOnly` parameters, validate min/max/enum constraints, snapshot previous value into SQLite parameter history, send `PARAM_SET`, and confirm returned `PARAM_VALUE` matches the encoded target type and value before declaring success.
- Backups & Restore: Full parameter snapshots stored in SQLite; `compareParameters` diffs live vs backup or two backups; `restoreBackup` skips read-only params and verifies every restored parameter.
