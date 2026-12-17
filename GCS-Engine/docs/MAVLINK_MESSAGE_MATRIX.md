# MAVLink Message Matrix

Verified directly against `third-party/mavlink/message_definitions/v1.0/{minimal,standard,common,ardupilotmega}.xml` (commit `ef5e12c9bdff60818a8852897ec794ef698ea630`).

| Message | ID | Dialect | Key Fields & Wire Units | ArduPilot | PX4 | Category |
|---|---|---|---|---|---|---|
| `HEARTBEAT` | 0 | minimal | `type`, `autopilot`, `base_mode`, `custom_mode`, `system_status`, `mavlink_version` | Yes | Yes | Connection |
| `SYS_STATUS` | 1 | common | `onboard_control_sensors_*` (+ext), `load` (d%), `voltage_battery` (mV), `current_battery` (cA), `battery_remaining` (%) | Yes | Yes | Connection / Health |
| `SYSTEM_TIME` | 2 | common | `time_unix_usec` (us), `time_boot_ms` (ms) | Yes | Yes | Connection |
| `AUTOPILOT_VERSION` | 148 | standard | `capabilities` (bitmask), `flight_sw_version`, `uid`, `uid2` (ext) | Yes | Yes | Connection |
| `TIMESYNC` | 111 | common | `tc1` (ns), `ts1` (ns), `target_system` (ext), `target_component` (ext) | Yes | Yes | Connection |
| `ATTITUDE` | 30 | common | `roll`, `pitch`, `yaw` (rad), `rollspeed`, `pitchspeed`, `yawspeed` (rad/s) | Yes | Yes | Navigation |
| `ATTITUDE_QUATERNION` | 31 | standard | `q1..q4`, `rollspeed..yawspeed` (rad/s), `repr_offset_q` (ext) | Yes | Yes | Navigation |
| `LOCAL_POSITION_NED` | 32 | common | `x,y,z` (m), `vx,vy,vz` (m/s) | Yes | Yes | Navigation |
| `GLOBAL_POSITION_INT` | 33 | standard | `lat,lon` (degE7), `alt,relative_alt` (mm), `vx,vy,vz` (cm/s), `hdg` (cdeg) | Yes | Yes | Navigation |
| `VFR_HUD` | 74 | common | `airspeed,groundspeed` (m/s), `heading` (deg), `throttle` (%), `alt` (m), `climb` (m/s) | Yes | Yes | Navigation |
| `GPS_RAW_INT` | 24 | common | `fix_type`, `lat,lon` (degE7), `alt` (mm), `eph,epv`, `vel` (cm/s), `cog` (cdeg), `satellites_visible`, `h_acc,v_acc` (mm, ext) | Yes | Yes | GPS |
| `GPS2_RAW` | 124 | common | Secondary GPS `fix_type`, `lat,lon,alt`, `satellites_visible`, `dgps_*`, `h_acc,v_acc` (ext) | Yes | Optional | GPS |
| `RAW_IMU` | 27 | common | `xacc,yacc,zacc`, `xgyro,ygyro,zgyro`, `xmag,ymag,zmag`, `id` (ext), `temperature` (cdegC, ext) | Yes | Optional | Sensors |
| `SCALED_IMU` / `2` / `3` | 26/116/129 | common | `xacc..zacc` (mG), `xgyro..zgyro` (mrad/s), `xmag..zmag` (mgauss), `temperature` (cdegC, ext) | Yes | Optional | Sensors |
| `HIGHRES_IMU` | 105 | common | `xacc..zacc` (m/s^2), `xgyro..zgyro` (rad/s), `xmag..zmag` (gauss), `abs_pressure,diff_pressure` (hPa), `temperature` (degC), `id` (ext) | Optional | Yes | Sensors |
| `SCALED_PRESSURE` / `2` / `3` | 29/137/143 | common | `press_abs` (hPa), `press_diff` (hPa), `temperature` (cdegC), `temperature_press_diff` (ext) | Yes | Optional | Sensors |
| `VIBRATION` | 241 | common | `vibration_x,y,z`, `clipping_0,1,2` | Yes | Yes | Sensors |
| `BATTERY_STATUS` | 147 | common | `id`, `temperature` (cdegC), `voltages[10]` (mV), `current_battery` (cA), `current_consumed` (mAh), `battery_remaining` (%), `voltages_ext` (ext), `fault_bitmask` (ext) | Yes | Yes | Electrical |
| `POWER_STATUS` | 125 | common | `Vcc` (mV), `Vservo` (mV), `flags` (`MAV_POWER_STATUS`) | Yes | Optional | Electrical |
| `ESC_TELEMETRY_1_TO_4` / `5_TO_8` / `9_TO_12` | 11030-11032 | ardupilotmega | `temperature[4]` (degC), `voltage[4]` (cV), `current[4]` (cA), `rpm[4]` (rpm) | Yes | No | Electrical |
| `RPM` | 226 | ardupilotmega | `rpm1`, `rpm2` | Yes | No | Electrical |
| `STATUSTEXT` | 253 | common | `severity`, `text[50]`, `id` (ext), `chunk_seq` (ext) | Yes | Yes | Diagnostics |
| `ESTIMATOR_STATUS` | 230 | common | `flags`, `vel_ratio`, `pos_horiz_ratio`, `pos_vert_ratio`, `mag_ratio`, `hagl_ratio`, `tas_ratio`, `pos_horiz_accuracy`, `pos_vert_accuracy` | Optional | Yes | Estimator |
| `EKF_STATUS_REPORT` | 193 | ardupilotmega | `flags`, `velocity_variance`, `pos_horiz_variance`, `pos_vert_variance`, `compass_variance`, `terrain_alt_variance`, `airspeed_variance` (ext) | Yes | No | Estimator |
| `EXTENDED_SYS_STATE` | 245 | common | `vtol_state`, `landed_state` | Optional | Yes | Diagnostics |
| `RADIO_STATUS` | 109 | common | `rssi`, `remrssi`, `txbuf`, `noise`, `remnoise`, `rxerrors`, `fixed` | Yes | Yes | Link |
| `RC_CHANNELS` | 65 | common | `chancount`, `chan1_raw..chan18_raw` (us), `rssi` | Yes | Yes | RC |
| `COMMAND_LONG` / `INT` / `ACK` / `CANCEL` | 76/75/77/80 | common | Command transactions and cancellation | Yes | Yes | Transactions |
| `PARAM_REQUEST_LIST` / `READ` / `VALUE` / `SET` | 21/20/22/23 | common | Standard parameter protocol (float32 / union encoding) | Yes | Yes | Parameters |
| `PARAM_EXT_*` | 320-324 | common | Extended parameter protocol | Optional | Optional | Parameters |
| `MISSION_*` | 39-47, 51, 73 | common | Mission upload, download, clear, ack, current | Yes | Yes | Missions |
| `MAG_CAL_PROGRESS` / `MAG_CAL_REPORT` | 191/192 | ardupilotmega / common | Compass calibration progress & final report | Yes | No | Calibration |
| `LOG_*` | 117-122 | common | Log list, data download, erase, end | Yes | Optional | Logs |
| `FILE_TRANSFER_PROTOCOL` | 110 | common | MAVFTP file transfer payload | Yes | Yes | Files |
