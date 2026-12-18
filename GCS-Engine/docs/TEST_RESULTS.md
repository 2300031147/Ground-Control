# Test Results

Executed via `npm test` (`vitest run`, Vitest `5.1.2` on Node.js `v24.22.3`, Linux `x64`):

- **Test Files**: `17 passed (17)`
- **Tests**: `59 passed (59)`
- **Duration**: `2.74s`

## Suite Breakdown
| Suite File | Tests | Outcome | Scope Verified |
|---|---|---|---|
| `tests/integration/live-inputs.test.ts` | 6 | Passed | Local NTRIP 1 and 2, Remote ID, joystick, calibration readback, actuator mappings and offline tiles |
| `tests/unit/core.test.ts` | 4 | Passed | BoundedRingBuffer, TypedEventBus isolation/AbortSignal, Lifecycle start/stop & Scheduler, Config schema |
| `tests/unit/protocol.test.ts` | 4 | Passed | MAVLink 1/2 framing, CRC-16/CRC_EXTRA, extensions, partial chunks, sequence gaps, unknown IDs, MAVLink 2 SHA-256 signing & replay rejection |
| `tests/unit/firmware-telemetry.test.ts` | 3 | Passed | ArduPilot/PX4/Generic mode decode/encode, missing vs zero vs stale telemetry, mount/camera normalization, DataFlash & ULog readers |
| `tests/integration/transport.test.ts` | 3 | Passed | UDP loopback, TCP loopback & disconnect cleanup, SerialPortMock with configurable baud rate |
| `tests/integration/services.test.ts` | 2 | Passed | Parameters (missing-index gap recovery, read-only rejection, backup/diff/restore, `PARAM_EXT_*`), commands, missions + WPL, timesync, MAVFTP, logs, `.tlog` recording, isolated offline playback + CSV/JSON export, ArduPilot 6-axis accel & compass calibration, PX4 calibration failure & cancel |
| `tests/integration/qgc-extended.test.ts` | 3 | Passed | Full MAVFTP (`ListDirectory`, `CreateFile`, `WriteFile`, `RemoveFile`, `CreateDirectory`, `RemoveDirectory`, `CalcFileCRC32`), gzipped `COMP_METADATA_TYPE_PARAMETER` with `{n}` templates, Camera/Gimbal commands & `VIDEO_STREAM_INFORMATION` telemetry, `ADSB_VEHICLE`, RTK `GPS_RTCM_DATA` fragmentation, `TERRAIN_REQUEST` -> `TERRAIN_DATA`, full DataFlash body record & ULog sample decoding |
| `tests/integration/local-server-full.test.ts` | 1 | Passed | Full `LocalApiServer` REST & CORS handoff verification (links, vehicles, telemetry, parameters, calibration, missions, recording/playback, gated flight control 403) |
| `tests/integration/additional-services.test.ts` | 5 | Passed | Serial bootloader flashing (`.apj`/`.px4` + mock bootloader CRC32 verify), ArduPilot `apm.pdef.xml` & PX4 `parameters.xml` catalog parsing, SRTM3 `.hgt` bilinear elevation provider, headless `ffprobe`/`ffmpeg` video stream probe & capture, and authenticated local HTTP + WebSocket server (`LocalApiServer`) |
| `tests/integration/flight-control.test.ts` | 2 | Passed | Safe default policy blocking (`allowFlightControlCommands: false`), plus opt-in isolated simulation verification of `armDisarm`, `setFlightMode`, `takeoff`, `land`, `returnToLaunch`, `gotoLocation`, `setCurrentMissionItem`, `startMission`, and `pauseOrContinue` for ArduPilot & PX4 |
| `tests/simulation/multi-vehicle.test.ts` | 1 | Passed | Simultaneous ArduPilot + PX4 vehicles sharing `systemId=1` on separate links, command isolation, telemetry rate subscription & observed vs requested rates |
| `tests/security/security.test.ts` | 1 | Passed | Unauthorized writes, untrusted vehicle blocking, arbitrary command rejection, flight control command blocking, Zod link config validation, signing key length check |
| `tests/regression/regression.test.ts` | 2 | Passed | Stale/disconnected heartbeat recovery, duplicate in-flight command prevention, AbortSignal command cancellation |
| `tests/performance/performance.test.ts` | 1 | Passed | High-rate parser stability and bounded event queue backpressure drop isolation |
| `tests/integration/configuration.test.ts` | 10 | Passed | Parameter safety, PX4 encoding, calibration, setup and bench interlocks |
| `tests/integration/backend-tools.test.ts` | 7 | Passed | File conversion, simulated transfer, authenticated tools, profile use, camera and diagnostic routes |
| `tests/unit/patterns.test.ts` | 4 | Passed | Offline geometry, photo sidecars and receiver checksums |
