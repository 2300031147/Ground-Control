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
