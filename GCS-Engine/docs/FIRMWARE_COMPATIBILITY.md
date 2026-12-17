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
