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
| POST parameters/catalog | Load a trusted matching ArduPilot or PX4 XML catalog using `xml` and `auth`. This route defaults to 12 MiB unless the server has an explicit body limit. Tagged Copter version mismatches are rejected. |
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

## Setup and bench controls

Authenticated routes under `/api/vehicles/{encodedVehicleKey}/` use the same vehicle key and authorization model described above.

- GET `setup` returns the vehicle, parameter dictionary, named groups, channel assignments, output functions, mode slots, recent warnings, diagnostics and calibration sessions. Some names belong to multiple groups. The dictionary contains each setting once. A missing compass priority means that the stored priority ID is absent from the downloaded device IDs. It cannot diagnose a broken sensor. A listed ID does not prove health.
- POST `parameters/reference` with a numeric `release` string such as `4.7.1` downloads a public [ArduPilot versioned catalog](https://autotest.ardupilot.org/Parameters/versioned/Copter/). Only the release appears in the network request. The server filters the XML locally against cached names. The returned entries are for display only. Do not use another release's ranges, defaults or bit meanings to approve edits.
- POST `calibration/start` accepts `fixed_yaw_compass` with `headingDeg` and optionally `compassMask` and a latitude/longitude pair. Omitting the pair requests vehicle location. An ACK does not independently verify sensor accuracy.
- POST `setup/motor-test` accepts one motor index, percent and durationMs, explicit auth and propellersRemoved confirmation. Both flight-control and bench-output policies must be enabled and the vehicle must be trusted, disarmed and recently seen. The backend caps a request at 10 percent and two seconds. The command response indicates acceptance only. These limits are engineering choices and do not establish physical safety.
- POST `setup/esc-next-boot` requires ArduPilot, a synced ESC_CALIBRATION parameter, auth, mode, propellersRemoved and confirmNextBoot. It schedules a startup mode without rebooting. The regular parameter editor and bulk import reject requests to activate these modes. PX4 uses `calibration/start` with type `esc`, auth, propellersRemoved and batteryDisconnected. Both require trust and the separate bench-output policy. Verify firmware and ESC compatibility independently.
- Bench outputs default to disabled. The server reads `GCS_ALLOW_BENCH_OUTPUTS` separately from flight control. No connections automatically run bench commands.
- The in-process firmware uploader now requires `expectedBoardId` and `confirmErase: true`. It rejects unsupported external-flash images. Image checksum verification is a transfer check and does not authenticate a firmware supplier.

See [configuration test results](CONFIGURATION_VERIFICATION.md) for coverage and limitations.

## Additional backend routes

All routes require the existing bearer token. The vehicle routes below are relative to `/api/vehicles/{encodedVehicleKey}/`. Flight and camera operations use the nested `auth` object. Flight commands still require the flight-control policy. Check `accepted` on command responses. A sent request does not imply hardware completion.

| Route | Inputs and behavior |
|---|---|
| POST setup/preview | Submit `kind` and the appropriate fields from [setup-preview.ts](../src/api/setup-preview.ts). Supported kinds are power, radio, modes, servo, compassOrder and bitmask. The result is an ordinary parameter preview. Review before using parameters/apply. |
| GET inspector, DELETE inspector | Read latest decoded fields, count, observation interval rate and age per message, or clear the selected session. Storage is bounded. File, signing and other sensitive transport messages are omitted. |
| GET analytics, GET traffic, GET remote-id, GET commands/history | Read normalized flight summary, observed traffic, component-specific Remote ID messages or command audit records. |
| POST version | Request the controller version. Inspect the next vehicle or telemetry update. |
| GET logs/download?id=N, logs/summary?id=N, logs/samples?id=N | Use the vehicle's reported log size, maximum 64 MiB. Download returns base64. Decoded sample limit defaults to 1,000 and caps at 10,000. ULog timestamps that require bigint are serialized as decimal strings. |
| GET files, files/download, files/crc | Pass an absolute vehicle path in the path query. Downloads are base64, capped at 32 MiB. |
| POST files/upload, files/mkdir, files/remove, files/rmdir | Supply path and auth. Upload also needs base64 and verifies by reading the remote file back. Requires a trusted, recently connected, disarmed vehicle. These operations affect remote storage. |
| POST camera/request | Select info from camera, gimbal, storage or video. Optional index and targetCompId. |
| POST camera/stop, camera/video/start, camera/video/stop | Onboard capture commands with auth and optional targetCompId and streamId. |
| POST flight/goto, flight/pause, flight/resume | Goto needs latDeg, lonDeg and altM. All require auth. |
| POST flight/mission/current, flight/mission/start | Supply seq to select an item, or optional first and last for mission start. Both require auth. |
| POST rtcm | Supply auth and base64 for one complete RTCM3 packet, up to 720 bytes. Requires a trusted link. MAVLink corrections are sent on the selected link and can reach other receivers on that link. |

### Station routes

- POST `/api/plans/import` takes format (plan, json or wpl), text and optional WPL type. POST `/api/plans/export` takes format and the imported data. Plan files use simple geographic mission items with polygon/circle fences and rally points. Unsupported complex items are rejected. Conversion never uploads.
- POST `/api/plans/pattern` accepts [survey, corridor, structure or landing inputs](../src/services/missions/patterns.ts). Returned legs contain latitude, longitude and relative height. Use convex perimeters, local coordinates within 10 km of the first point and a preselected flight perimeter for structures. Outputs are offline previews. Distance excludes transit and height changes.
- GET `/api/profiles` lists named profiles. POST `/api/profiles/{name}` saves kind and config. DELETE removes the saved profile. POST `/api/profiles/{name}/use` requires an explicit connect boolean for links, samples for joystick normalization, or an empty body for pattern previews. Saving alone opens no devices. See [profile schemas](../src/api/profiles.ts).
- POST `/api/gnss/parse` takes one checksummed GGA sentence in the sentence field. POST `/api/analysis/geotag` accepts photos with name and utcMs, fixes with utcMs, latitude, longitude and altitudeMslM, optional offsetMs and maxDeltaMs. The offset is added to the photo time. Results include XMP sidecar text for matches. No original files are modified.

See the [coverage review](QGC_BACKEND_COVERAGE.md) for validation and outstanding gaps.

## Hardware, corrections and local media

The following routes use the server's Bearer token. Vehicle paths start with `/api/vehicles/{encodedVehicleKey}/`. For actions accepting `auth`, include an object with `actor` and `authorized: true`. Live inputs require explicit vehicle trust and a recent heartbeat. Times ending in Ms are Unix milliseconds.

### Vehicle configuration

- POST `setup/preview` generates a parameter diff only. Use the existing review and `parameters/apply` workflow. The controller must expose every referenced parameter. Re-sync after restarting. Check motor assignments across the whole vehicle before applying a partial mapping.
- `kind=airframe` accepts a multicopter `preset` of quadX, quadPlus, hexaX, octaX or octaQuadX. `kind=px4Airframe` accepts an integer `autostart` from the installed PX4 build. This requests autoconfiguration and can reset defaults on restart. Preserve a backup.
- `kind=geometry` accepts PX4 `rotors` in motor order. Each has `position` in metres and a unit thrust `axis` in body forward, right, down coordinates, plus `km`, `ct` and `reversible`. This does not assess airworthiness or controllability.
- `kind=outputs` accepts `outputs` with bank, channel, functionId, min and max. ArduPilot SERVO requires trim and accepts reversed. PX4 MAIN and AUX accept disarmed and failsafe PWM values.
- POST `calibration/readback` with `group` of accelerometer, gyroscope, compass, level_horizon, radio, airspeed or barometer rereads matching stored parameters while disarmed. Optional sessionId checks a completed session and backupId requests a diff. Run after parameter sync. The response never asserts physical accuracy. Standard parameter writes require a matching echo and a separate read. A timeout after acknowledgement leaves the outcome uncertain. Refresh before retrying.

### Live inputs

- GET `joystick` lists Linux js devices and status. POST `joystick/start` takes auth, confirmLive true and config containing device, deadmanButton and pitch, roll, yaw and throttle mappings. Each mapping has axis (zero based), reverse and deadband (0 to 0.3). Throttle uses its entire range. The device loop polls at 20 Hz. Release then press the deadman with low throttle and centred sticks. POST `joystick/stop` closes it.
- POST `joystick` accepts auth, deadman true, sampleMs, pitch, roll and yaw in [-1,1] and throttle in [0,1]. One [MANUAL_CONTROL](https://mavlink.io/en/services/manual_control.html) packet per accepted sample, maximum 50 Hz, maximum age 200 ms. Both paths require the flight-control policy, disabled by default. Releasing the deadman stops transmission. No disarm or automatic flight-mode change is sent. Validate loss-of-input handling separately on the target firmware.
- POST `ntrip/start` with auth and config containing a mountpoint url, optional revision (1 or default 2), username/password pair over HTTPS only, and optional checksummed gga. Revision 1 expects ICY and revision 2 uses HTTP streaming. POST `ntrip/gga` with auth and gga for fresh rover updates. GET `ntrip` returns counters. POST `ntrip/stop` closes the session. A dedicated vehicle link is required because GPS_RTCM_DATA has no target fields. CRC-checked frames up to 720 bytes are forwarded. Retry delays increase from 1 to 32 seconds. See [NTRIP protocol formats](https://www.use-snip.com/kb/knowledge-base/ntrip-rev1-versus-rev2-formats/).
- POST `remote-id/send` accepts auth, confirmBroadcast true, targetComponent, latitude, longitude, altitudeGeoM (ellipsoid), fixMs, operatorId and locationType. Optional fields include description, categoryEu, classEu and basic with idType, uaType and uasId. POST `remote-id/update` takes the same first seven fields for each new operator fix. Fixes expire after two seconds. The caller supplies updates and full messages at the needed cadence. GET `remote-id` includes messages from other components on the same vehicle. Transport success cannot establish over-air reception, transmitter provisioning or compliance.

### Station routes under /api

- GET `recovery/devices` lists serial devices. POST `recovery/inspect` requires a directly connected USB bootloader, disconnected vehicle links and port, boardId, independently obtained sha256, base64 firmware container and confirmBench true. It checks identity and capacity without erasing. POST `recovery/execute` requires the single-use ticket within 60 seconds, auth, confirmBackup true and confirmErase true. It rechecks the device and board, erases, programs, verifies CRC and requests boot. GET `recovery/status` reports progress. POST `recovery/cancel` discards a pending review only. A failed upload needs a new inspection. No automatic erase retries, bootloader repair or vendor-signature verification.
- POST `maps/import` takes an array of up to 512 XYZ tiles with pack, z, x, y and base64 PNG, JPEG or WebP data. Use tiles licensed for offline use. GET `maps` lists local packs. POST `maps/read` takes pack, z, x, y. POST `maps/delete` requires pack and confirm true. SQLite persistence follows the configured database.
- POST `video/probe`, `video/snapshot` or `video/start` accepts uri for UDP on 127.0.0.1 or 0.0.0.0 with port, or RTSP with host and stream path. Start also requires format mp4, mov or mkv. GET `video` lists active sessions. POST `video/stop` takes id equal to streamSessionId. Files use unique names in the recordings directory. Requires system ffmpeg and ffprobe.
