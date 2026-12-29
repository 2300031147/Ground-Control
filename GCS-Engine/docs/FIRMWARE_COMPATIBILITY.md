# Firmware Compatibility Matrix

## Adapter Architecture
Shared services interact exclusively through `FirmwareAdapter` (`src/firmware/interfaces/`):
- `ArduPilotAdapter` (`MAV_AUTOPILOT_ARDUPILOTMEGA = 3`)
- `PX4Adapter` (`MAV_AUTOPILOT_PX4 = 12`)
- `GenericMavlinkAdapter` (fallback for `MAV_AUTOPILOT_GENERIC` and other autopilots)

## Feature Comparison

| Capability | ArduPilot (`ardupilotmega`) | PX4 (`common`) | Generic MAVLink |
|---|---|---|---|
| Mode Decoding | `custom_mode` mapped via `COPTER_MODE` / `PLANE_MODE` / `ROVER_MODE` / `SUB_MODE` / `TRACKER_MODE` | `custom_mode` packed `[main_mode (byte 2), sub_mode (byte 3)]` | `base_mode` flags + raw `custom_mode` |
| Mode Setting | `MAV_CMD_DO_SET_MODE` (`base_mode=CUSTOM`, `custom_mode=id`) | `MAV_CMD_DO_SET_MODE` (`base_mode=CUSTOM`, `param2=main_mode`, `param3=sub_mode`) | Best-effort `MAV_CMD_DO_SET_MODE` |
| Parameter Wire Encoding | `MAV_PARAM_TYPE_REAL32` float value with integer cast for enum/int params | `PARAM_VALUE` union/IEEE-754 byte-preserving float32 (`MAV_PARAM_TYPE` int32/uint32/real32) | Type-preserving `MAV_PARAM_TYPE` |
| Telemetry Rate Control | `MAV_CMD_SET_MESSAGE_INTERVAL` (modern) + `REQUEST_DATA_STREAM` fallback | `MAV_CMD_SET_MESSAGE_INTERVAL` | `MAV_CMD_SET_MESSAGE_INTERVAL` |
| Estimator Health | `EKF_STATUS_REPORT` (msg 193) + `STATUSTEXT` PreArm | `ESTIMATOR_STATUS` (msg 230) + `EXTENDED_SYS_STATE` | `SYS_STATUS` + `STATUSTEXT` |
| Accelerometer Calibration | 6-axis `MAV_CMD_PREFLIGHT_CALIBRATION(p5=1)` + `MAV_CMD_ACCELCAL_VEHICLE_POS` prompts | 6-axis `MAV_CMD_PREFLIGHT_CALIBRATION(p5=1)` + `STATUSTEXT` side prompts | Unsupported / Manual |
| Compass Calibration | `MAV_CMD_DO_START_MAG_CAL` / `ACCEPT` / `CANCEL` + `MAG_CAL_PROGRESS`/`REPORT` | `MAV_CMD_PREFLIGHT_CALIBRATION(p2=1)` + `STATUSTEXT` | Unsupported |
| Level Horizon | `MAV_CMD_PREFLIGHT_CALIBRATION(p5=2)` | `MAV_CMD_PREFLIGHT_CALIBRATION(p5=2)` | Unsupported |
| Gyro / Baro / Airspeed | `MAV_CMD_PREFLIGHT_CALIBRATION` (`p1=1` gyro, `p3=1` baro, `p6=2` airspeed) | `MAV_CMD_PREFLIGHT_CALIBRATION` (`p1=1` gyro, `p3=1` baro, `p6=2` airspeed) | Unsupported |
| Log Download | `LOG_REQUEST_LIST/DATA` + DataFlash `.bin` metadata reader | `LOG_REQUEST_LIST/DATA` / MAVFTP + ULog `.ulg` header/metadata reader | `LOG_*` if capability set |
| Simulation vs Hardware | All protocol workflows validated in mock & SITL; physical sensor motion requires hardware | All protocol workflows validated in mock & SITL; physical sensor motion requires hardware | Mock validated |

## RadioLink CrossFlight USB updates

Aerovhyn 0.1.13 supports a guided application update for compatible serial bootloaders. The reviewed [CrossFlight](https://www.radiolink.com/crossflight_firmware) and [CrossFlight-CE](https://www.radiolink.com/crossflightce_firmware) catalogs contain the six 4.7.3 APJs per variant. Downloading requires internet access. The app ships metadata only. The manufacturer’s CrossFlight instructions describe a separate upgrade for older bootloaders. Check these before using the guided update. Firmware installation has been exercised with a serial test double. Hardware validation remains outstanding.

1. Identify a single direct USB device. Live USB identity and the product label are retained for the same serial number across a port change. Both product variants publish USB ID 8836:1717 and share board ID 3 with Mini Pix. The latter is a different processor.
2. The bootloader must report board ID 3, board revision 0, protocol revision 3–5 and 1,908,736 bytes. A specific CE label or the padded CRC of a reviewed installed build helps select the variant. An unknown checksum with only the common USB ID leaves the model blank. Verify the printed model and bootloader compatibility. Stop if the label disagrees.
3. The firmware catalog and package endpoints accept stack `radiolink`, boardId `3` and model `CrossFlight` or `CrossFlight-CE`. The package request also requires the returned release id. Releases are pinned by Aerovhyn using SHA-256 of the complete APJ downloaded from RadioLink. These pins do not establish a manufacturer signature. The package response uses the ArduPilot telemetry stack and RadioLink channel.
4. The recovery inspection requires a probed session, skipMatching and a radioLink selection with model, releaseId and confirmModelAndBootloader. The ticket binds the exact bytes and device. The service checks the original digest, APJ summary, HC32 processor, layout and installed CRC before erase. Changing the vehicle type may reset parameters. Export a backup first.
5. A matching image skips erase by default. The guided wizard sends `offerReinstall` with `skipMatching` to keep the USB session open on a match. The one-use review expires after 60 seconds. Only a matching review accepts and requires `confirmReinstall` in addition to the backup, erase and operator confirmations. The service rechecks the controller and firmware comparison before erasing. A verification-only request cannot request reinstall.
6. After writing, the bootloader CRC must match before a boot request. Keep USB connected for the independent telemetry and version check. A successful CRC alone cannot establish a working controller. If startup is unconfirmed, stop and follow the manufacturer’s recovery instructions.

### Reproducing the software tests

Run `npm run build` in both the engine and frontend first. Set the environment variable `GCS_TEST_RADIOLINK_DOWNLOADS=1` for `npm test` in GCS-Engine and `npm run e2e` in frontend. These optional tests fetch official APJs and exercise the in-memory serial fixture, with no physical port access. The regular suites can run offline.

When adding a release, review each source page and APJ separately. Verify the printed variant, family and version against the listing, and verify the APJ processor, summary, USB ID and geometry. Record the HTTPS download key, byte count, SHA-256, decompressed size and bootloader CRC padded with 0xff to flash capacity in `src/services/firmware-flash/radiolink-releases.json`. Re-run the download and transfer tests. Do not silently accept changed upstream content.
