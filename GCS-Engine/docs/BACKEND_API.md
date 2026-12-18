# Public Backend API Specification

All services are exposed as asynchronous, framework-independent TypeScript interfaces via `createGcsEngine(config)` (`src/api/`). No Electron IPC or HTTP/UI server is exposed by default.

## Services
1. `EngineService`: `start()`, `stop()`, `getStatus()`, `getHealth()`, `subscribe(filter, handler)`, `registerExtension(ext)`.
2. `ConnectionService`: `listSerialDevices()`, `addLink(config)`, `connect(linkId)`, `disconnect(linkId)`, `removeLink(linkId)`, `listLinks()`, `getLinkStats(linkId)`.
3. `VehicleService`: `listVehicles()`, `getVehicle(vehicleKey)`, `getActiveVehicle()`, `setActiveVehicle(vehicleKey)`, `trustVehicle(vehicleKey, trusted)`.
4. `TelemetryService`: `getSnapshot(vehicleKey)`, `subscribeTelemetry(vehicleKey, options, handler)`, `requestRate(vehicleKey, msgId, hz)`, `getRateStatus(vehicleKey)`.
5. `ParameterService`: `syncParameters(vehicleKey)`, `listParameters(vehicleKey)`, `getParameter(vehicleKey, name)`, `setParameter(vehicleKey, name, value, auth)`, `createBackup(vehicleKey, label)`, `compareParameters(a, b)`, `restoreBackup(vehicleKey, backupId, auth)`, `getHistory(vehicleKey, name?)`.
6. `CalibrationService`: `getSupportedCalibrations(vehicleKey)`, `startCalibration(vehicleKey, type, auth)`, `confirmOperatorAction(sessionId, action)`, `cancelCalibration(sessionId)`, `getCalibrationSession(sessionId)`.
7. `CommandService`: `sendCommand(vehicleKey, req, auth)`, `cancelCommand(txId)`, `getCommandAuditLog(vehicleKey?)`.
8. `DiagnosticsService`: `getDiagnostics(vehicleKey)`, `evaluateNow(vehicleKey)`.
9. `RecordingService`: `startRecording(options)`, `stopRecording(recordingId)`, `listRecordings()`.
10. `PlaybackService`: `openRecording(recordingId)`, `play()`, `pause()`, `seek(offsetMs)`, `setSpeed(rate)`, `close()`, `exportCsv(recordingId, outPath)`, `exportJson(recordingId, outPath)`.
11. `MissionDataService`: `getMission(vehicleKey, type)`, `uploadMission(vehicleKey, plan, auth)`, `downloadMission(vehicleKey, type)`, `clearMission(vehicleKey, type, auth)`, `importJson(json)`, `exportJson(plan)`, `importWpl(text)`, `exportWpl(plan)`.

## Settings

All HTTP requests require the local API bearer token. UI categories were informed by the public [QGC settings guide](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/settings_view/settings_view.html). No reference application is required.

- GET `/api/settings` returns saved station preferences, their JSON Schema, and `appliedToRuntime: false`. Unsaved sections are absent.
- POST `/api/settings` replaces each supplied section in SQLite and preserves omitted sections. For example, send `{"view3d":{"buildings":true,"terrain":false}}`. Use a file-backed database for persistence. These values are preferences only. They do not start connections, change runtime policies, configure hardware or control a UI. Do not store credentials here.
- POST `/api/vehicles/{encodedVehicleKey}/parameters/sync` requests the parameter list with a 120-second timeout. Check complete and missingIndices before relying on the cache.
- GET `/api/vehicles/{encodedVehicleKey}/settings?q=batt` provides a case-insensitive name filter, full and filtered counts, grouped cached parameters and calibration capabilities. Omit q to see every cached parameter. Prefix groups are a browsing aid. Unknown names remain in other. Metadata is optional. Grouping does not determine whether a write is safe or supported. Use the existing separately authorized vehicle APIs for changes.

Hardware check on 2026-12-18 with ArduCopter 4.7.3 over 57600 baud returned 1085 unique indexed entries. Unindexed broadcasts are excluded from list completion. This check did not exercise writes or calibration.

## Vehicle configuration API

Use bearer authentication. The following routes are relative to `/api/vehicles/{encodedVehicleKey}/`. State changes require an explicit `auth` object containing `authorized: true` and a nonempty `actor`. The existing single-parameter endpoint uses these two fields at the top level.

| Method and route | Purpose |
|---|---|
| GET settings?q= | Search names and descriptions. Includes metadata coverage, index completeness, known deviations from defaults, connection and calibration information. |
| POST parameters/sync | Download the list before editing. Check the response for missing indices. |
| GET parameters/{name} | Inspect a cached parameter and any available metadata. |
| POST parameters/refresh | Read one parameter from the controller by `name`. |
| POST parameters/catalog | Load a trusted matching ArduPilot or PX4 XML catalog using `xml` and `auth`. The default server body limit is 512 KiB. Larger catalogs can use the in-process loader. |
| GET parameters/export | Get a text file containing system ID, component ID, name, value and MAVLink type per row. Uses cached values. |
| POST parameters/preview | Pass file contents as `text` for a dry run against one component. Review all errors and changes. |
| POST settings/preview | Pass a `values` object mapping parameter names to numbers or the string `default`. Only known defaults are available. |
| POST parameters/apply | Submit the same `text`, preview `revision` and explicit `auth`. Saves a backup, reads each target again and verifies each write. |
| GET parameters/compare?backupId= | Compare a saved backup with the current cache for that vehicle. |
| POST parameters/extended/sync | Read supported extended parameters. |
| POST parameters/extended/set | Send a custom string parameter with `name`, `value` and `auth`. |
| GET calibration/supported | Discover adapter strategies. An advertised strategy does not establish sensor presence. |
| POST calibration/start | Supply `type`, `auth` and optionally `timeoutMs`. ArduPilot compass sessions accept `compassMask` and `reviewCompass`. |
| GET calibration/sessions | Inspect sessions for this vehicle in the current engine process. |
| POST calibration/radio/preview | Supply a completed capture's `sessionId` and `channels` array of objects with `channel` and optional `trim`. Review returned text and changes before applying. |

Use the absolute route `GET /api/calibration/{sessionId}` to track prompts. Send the pending action to `POST /api/calibration/{sessionId}/confirm` in the `action` field. Compass review specifically requires `accept_compass`. Use `POST /api/calibration/{sessionId}/cancel` to stop the local workflow. Confirm firmware cancellation independently.

Imports are sequential. A failed write can leave earlier changes applied. Inspect the response for applied names, failure and backup ID. Resync before deciding whether to restore. Firmware can expose additional parameters after changes or reboot. Never infer readiness to fly from a successful import or calibration session.
