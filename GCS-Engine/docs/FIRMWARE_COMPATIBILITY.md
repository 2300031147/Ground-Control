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

## RadioLink USB updates

The reviewed catalog includes the following official application packages. Hardware validation is pending. The updater neither installs a bootloader nor enables unsupported board IDs.

| Model | Current packages | Older versions | Application capacity |
|---|---|---|---|
| [CrossFlight](https://www.radiolink.com/crossflight_firmware) | 4.7.3 for six vehicle types | 4.3.7.6 Copter, Plane and Helicopter, 4.2.3.6 Rover, 4.2.0.6-beta1 AntennaTracker, 4.1.1.6 Sub | 1,908,736 bytes |
| [CrossFlight-CE](https://www.radiolink.com/crossflightce_firmware) | 4.7.3 for six vehicle types | None listed | 1,908,736 bytes |
| [CrossRace](https://www.radiolink.com/crossrace_firmware) | 4.7.3 Copter and Rover | None listed | 1,908,736 bytes |
| [CrossRace Pro](https://www.radiolink.com/crossracepro_firmware) | 4.7.3 Copter and Rover | None listed | 1,703,936 bytes |

1. Identify one direct USB controller and verify the printed model. All four products use board ID 3, also shared with Mini Pix. CrossRace reports USB ID 8836:1718. The other three share 8836:1717. Conflicting labels or a changed device block the operation.
2. Check revision 0, bootloader protocol 3–5 and the application capacity above. CrossRace Pro uses STM32H743 and needs an explicit product label or a known installed build with matching capacity. The others use HC32F4A0. Select the printed CrossFlight variant when ambiguous. Older CrossFlight bootloaders may require the manufacturer’s upgrade procedure. Older releases require an extra confirmation and are never selected automatically. The older tracker identifies itself as beta in the firmware, despite the shorter download label.
3. The firmware catalog and package endpoints accept stack `radiolink`, boardId `3` and model `CrossFlight`, `CrossFlight-CE`, `CrossRace` or `CrossRace-Pro`. The package request also requires the returned release id. Releases are pinned by Aerovhyn using SHA-256 of the complete APJ downloaded from RadioLink. These pins do not establish a manufacturer signature. The package response uses the ArduPilot telemetry stack and RadioLink channel.
4. The recovery inspection requires a probed session, skipMatching and a radioLink selection with model, releaseId and confirmModelAndBootloader. The ticket binds the exact bytes and device. The service checks the original digest, APJ summary, processor, layout and installed CRC before erase. Changing the vehicle type may reset parameters. Export a backup first.
5. A matching image skips erase by default. The guided wizard sends `offerReinstall` with `skipMatching` to keep the USB session open on a match. The one-use review expires after 60 seconds. Only a matching review accepts and requires `confirmReinstall` in addition to the backup, erase and operator confirmations. The service rechecks the controller and firmware comparison before erasing. A verification-only request cannot request reinstall.
6. After writing, the bootloader CRC must match before a boot request. Keep USB connected for the independent telemetry and version check. A successful CRC alone cannot establish a working controller. If startup is unconfirmed, stop and follow the manufacturer’s recovery instructions.

### Reproducing the software tests

Run `npm run build` in both the engine and frontend first. Set the environment variable `GCS_TEST_RADIOLINK_DOWNLOADS=1` for `npm test` in GCS-Engine and `npm run e2e` in frontend. These optional tests fetch official APJs and exercise the in-memory serial fixture, with no physical port access. The regular suites can run offline.

When adding a release, review each source page and APJ separately. Verify the printed variant, family and version against the listing, and verify the APJ processor, summary, USB ID and geometry. Record the HTTPS download key, byte count, SHA-256, decompressed size and bootloader CRC padded with 0xff to flash capacity in `src/services/firmware-flash/radiolink-releases.json`. Re-run the download and transfer tests. Do not silently accept changed upstream content.

## USB DFU recovery

This experimental workflow supports blank internal flash and specific cases of interrupted or unidentifiable firmware. USB identifies the STM32 DFU service. Only the operator can confirm the PCB model and revision from its marking. Use the [setup guide](../../START-HERE.md#usb-dfu-recovery) before connecting. Firmware and configuration backups stay on the local machine.

| Printed model | Chip and internal capacity | Betaflight 2026.12.2 | INAV 9.1.0 | ArduPilot 4.7.3 with bootloader |
|---|---|---|---|---|
| [iFlight BLITZ F7 V1.2](https://shop.iflight.com/index.php?product_id=2148&route=product/product) | F722, 512 KiB | IFLIGHT_BLITZ_F722 | — | — |
| [Matek F405-miniTE](https://www.mateksys.com/?portfolio=f405-minite) | F405, 1 MiB | MATEKF405TE | MATEKF405TE | MatekF405-TE |
| [Matek F405-HDTE](https://www.mateksys.com/?portfolio=f405-hdte), [F405-WMN](https://www.mateksys.com/?portfolio=f405-wmn) | F405, 1 MiB | — | MATEKF405TE | MatekF405-TE |
| [Matek F405-TE](https://www.mateksys.com/?portfolio=f405-te), [F405-WTE](https://www.mateksys.com/?portfolio=f405-wte), [F405-VTOL](https://www.mateksys.com/?portfolio=f405-vtol) | F405, 1 MiB | — | MATEKF405TE_SD | MatekF405-TE |
| [SpeedyBee F405 V3 30x30](https://www.speedybee.com/speedybee-f405-v3-30x30-flight-controller/) | F405, 1 MiB | — | — | speedybeef4v3 |
| [SpeedyBee F405 V4 30x30](https://www.speedybee.com/speedybee-f405-v4-bls-55a-30x30-fc-esc-stack/) | F405, 1 MiB | — | SPEEDYBEEF405V4 | speedybeef4v4 |

Each ArduPilot entry covers Copter, Plane and Rover. A dash means no reviewed recovery package in this release. The table applies to manual DFU recovery only. Recognizable Betaflight or INAV installations use the broader same-target update flow. RadioLink firmware uses the separate guided serial path.

### File and device checks

- Recovery accepts exact release files from [Betaflight](https://github.com/betaflight/betaflight/releases/tag/2026.12.2), [INAV](https://github.com/iNavFlight/inav/releases/tag/9.1.0) and [ArduPilot](https://firmware.ardupilot.org/). A saved HEX must match the same pinned size and SHA-256. These are application-maintained hashes. They do not establish a publisher signature.
- The approved ArduPilot images include the bootloader. See the [combined image format](https://ardupilot.org/copter/docs/common-loading-firmware-onto-chibios-only-boards.html), [Matek](https://ardupilot.org/copter/docs/common-matekf405-te.html) and [SpeedyBee](https://ardupilot.org/copter/docs/common-speedybeef4-v3.html) target guides. Each combined HEX was compared with the decompressed application in the corresponding stable APJ. The application starts at 64 KiB on board 1054 and 48 KiB on boards 1082 and 1136. Check the full HEX and application digests, both vectors, reserved bytes, model strings, vehicle type and release. Never install an APJ as a raw DFU image.
- Blank means every read byte is 0xff. An interrupted combined write must still have an erased first 1 KiB and all nonempty blocks must match the selected image. The workflow rejects an existing bootloader. Damaged Betaflight or INAV images need matching target evidence or matching interrupted blocks. Conflicting metadata and unrelated contents block the write. A completely unidentifiable PCB requires manufacturer support.
- The controller must expose readable internal flash on one supported interface, a stable serial and a supported sector layout. Check the saved backup, serial, approved target, layout, full current contents and package again before erase. Recovery clears the settings gap and only rewrites sectors through the application end. It does not unprotect memory, write option bytes or automatically retry. The first block is committed last, followed by full readback.

### Automatic restart

Serial bootloaders receive one BOOT request after verification. STM32 DFU follows [ST AN3156 §5.5](https://www.st.com/resource/en/application_note/an3156-usb-dfu-protocol-used-in-the-stm32-bootloader-stmicroelectronics.pdf#page=20). After readback the updater sets the startup vector base, issues a zero-length download and requests status to leave DFU. Release the BOOT button after entering DFU. Keep USB connected. The controller may disappear before acknowledgement. Verification, restart acceptance and running-version confirmation are separate outcomes. Inspection, a skipped install and a failed verification do not issue this request.

### Implemented firmware recovery & driver additions (awaiting physical validation)

1. **PX4 & RadioLink bootloader recovery.** `src/services/firmware-flash/bootloader-recovery.ts` composes pinned PX4 v1.18.0 STM32H7 targets alongside separated RadioLink STM32H743 (`radiolink-stm32-recovery.ts`) and HC32F4A0 (`radiolink-hc32-recovery.ts`) modules backed by `radiolink-bootloaders.json` (immutable commits in `radiolinkW/ArduPilot-RL`).
   - **CrossRace Pro (`STM32H743`, board ID 3):** In-app STM32 DFU (`0483:df11` -> `0x08000000` sector 0) with pinned official `Crossrace-Pro_bl.bin` (17,652 B, `appOffset=0x08060000` / 384 KiB, `appMaxBytes=1,703,936`, bootloader USB `1209:5741`, app USB `8836:1717`). Blocks HC32, PX4, Betaflight, INAV, `Crossrace-H`, plain `Crossrace` STM32H7, and `minipix-v2`/`mini-pix` images. After full 2 MiB readback verification and automatic restart, hands off strictly to RadioLink firmware installation (`radioLinkModelHint`).
   - **CrossFlight, CrossFlight-CE, CrossRace (`HC32F4A0`, board ID 3):** No STM32 DFU support; provides official QGroundControl custom APJ + RadioLink Mission Planner `Bootloader Update` (`d5a4c778` revision check) and SWD/ISP guidance (2 MiB from `0x00000000`, 8 KiB sectors × 256, 40 KiB max BL, `appOffset=0x0002E000` / 184 KiB, `appMaxBytes=1,908,736`), plus read-only local `.bin` verification (`POST /api/recovery/radiolink-hc32-verify`). CrossFlight/CrossFlight-CE bootloaders report USB string `minipix-v2-BL` on `1209:5741`, explicitly blocked from generic ArduPilot `mini-pix` matching. The unrelated STM32H7 `Crossrace-4.6/Tools/bootloaders/Crossrace_bl.bin` artifact is blocklisted.
2. **Automatic DFU driver & permission setup.** Desktop helpers expose `window.dfuDriverStatus` and `window.requestDfuAccess` on Linux (`desktop/dfu-access.cjs`: temporary `setfacl` or permanent `/etc/udev/rules.d/99-aerovhyn-dfu.rules` via `pkexec`) and Windows (`desktop/windows-driver.ps1` / `windows-driver.cjs`: `0483:df11` WinUSB check via Windows Update + `pnputil /scan-devices`, falling back to guided Zadig instructions when no unattended WinUSB package is offered).
3. **Extended STM32 DFU layouts & diagnostics.** `frontend/src/planning/fpvImage.ts` and `dfuse.ts` parse STM32F4/F7 single-bank and 2 MiB dual-bank layouts as well as STM32H7 128 KiB sector layouts, select alternate 0 (`@Internal Flash`) when extra alternates exist, and surface ST AN3156 Readout Protection (RDP) and status error diagnostics.
4. **Reboot-to-bootloader, MSP startup probe, Cloud Build, migration, legacy tags.**
   - `POST /api/recovery/reboot-bootloader` sends `MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN(p1=3)` on a connected, trusted, disarmed vehicle.
   - `POST /api/firmware/fpv/msp-probe` performs read-only MSP v1 identity verification (`MSP_API_VERSION`, `MSP_FC_VARIANT`, `MSP_FC_VERSION`, `MSP_BOARD_INFO`) after Betaflight/INAV DFU exit.
   - `POST /api/firmware/fpv/inav-probe` uses the separate INAV firmware adapter (`GCS-Engine/src/services/firmware-flash/inav-probe.ts`) on the shared MSP transport: after DFU exit it automatically reconnects to the same physical controller (USB serial match, falling back to a single newly enumerated VCP port) and compares the running firmware family (`INAV`), version, board identifier, and hardware target against the reviewed package, then reports sensor health separately from `MSP_SENSOR_STATUS` (151, per-sensor none/ok/unavailable/unhealthy) and the `MSP_STATUS` (101) active-sensor bitmask. Only read-only zero-payload queries are sent; automatic reflashing is never authorised.
   - **Guided parameter restoration (Prompt 11):** backups record firmware version/family; `POST parameters/restore-preview` classifies every parameter (identity/calibration/actuator/safety excluded by default, incompatible/missing reported, revision-bound) and `POST parameters/restore-apply` writes only operator-selected restorable values after confirmation, creating a safety backup first and read-back verifying each value into a restoration report. The legacy blind `parameters/restore` route remains for compatibility.
   - **Persistent install recovery sessions (Prompt 12):** `POST /api/firmware/install-sessions` records controller identity, firmware digest, target and phase before erase (serial path in `recovery.ts`, DFU path in the FpvFirmware wizard); `GET /api/firmware/install-sessions` surfaces incomplete installs after a restart with per-session guidance. Sessions are cleared only after verified completion or explicit operator review — an erase is never automatically resumed, and a session belonging to a different controller serial/board is rejected with `CONFLICT`.
   - **Controller identity across reboot/reconnect:** devices are tracked by USB serial number first, then USB topology (Linux `locationId` hub/port path from sysfs, Windows `pnpId` instance path — both now exposed by the engine device list), then VID/PID. The shared matcher (`frontend/src/planning/controllerIdentity.ts`) never auto-selects between identical controllers sharing a serial or several newly appeared boards after a reboot: polling stops and the operator must confirm the exact physical port (`confirmIdentity`), after which the engine session locks to that probed port/topology through erase. The same matcher backs the post-DFU MSP locator and the restart check.
   - **Offline firmware library (Prompt 14):** `POST /api/firmware/library/import` and `/download` (Betaflight/INAV/ArduPilot/PX4 via the existing verified fetchers) store packages under `<db dir>/firmware-library/<stack>/<target>/<version>/` (override `GCS_FIRMWARE_LIBRARY_DIR`) with SHA-256 metadata in SQLite. `GET /api/firmware/library|grouped|usage|compatible`, `POST .../verify|remove|package|scan` list/group by manufacturer/target/version, re-verify integrity (detecting missing/corrupt/truncated files), remove with storage accounting, and serve verified bytes for offline installation.
   - `POST /api/firmware/betaflight-cloud/{submit,status,log,hex}` integrates with `build.betaflight.com` with strict validation and local SHA-256 calculation.
   - `POST /api/vehicles/:key/parameters/migration` produces a read-only parameter diff and selective restore preview from a backup or `.param` file.
   - `GET /api/firmware/px4/legacy-tags` surfaces older stable PX4 releases lacking GitHub SHA-256 digests so operators can inspect them locally.

### Remaining physical validation

All DFU, bootloader flashing, WinUSB/udev setup, reboot-to-bootloader, MSP post-flash probing, and hardware startup checks still require testing on physical flight controllers. Unlisted board revisions, hardware-protected (RDP) chips, and HC32F4A0 low-level recovery still require manufacturer tools.

## Unified hardware compatibility database (blank & unidentified recovery)

`GCS-Engine/src/services/firmware-flash/hardware-compatibility-db.json` (validated on load by `hardware-db.ts` via strict Zod schemas) serves as the single source of truth for blank and unidentified STM32 DFU recovery coverage across 10 manufacturers:

- **CubePilot** (5 models: `CubeOrange`, `CubeOrangePlus`, `CubeYellow`, `CubeBlack`; `CubeRed` dual-MCU explicitly **blocked**)
- **Holybro** (15 models: `Pixhawk 6C/6X/5X/4`, `Durandal V1`, `Kakute H7/H7 v2/H7 Mini/H7 Wing`, `Kakute F7/HDV/Mini`, `Kakute F4/V2/Wing`)
- **CUAV** (5 models: `V6X`, `Nora`, `X7`, `7-Nano`, `V5+`; plus PX4 v1.18.0 bootloader assets for `7-Nano`, `X25-EVO`, `X25-SUPER`, `X25-MEGA`)
- **Matek** (15 models: `F405-miniTE/HDTE/WMN/TE/WTE/VTOL/STD/CAN/Wing`, `F722/SE/WPX`, `F765-Wing/SE`, `H743`; `H7A3/H7A3-Wing` explicitly **blocked** due to 8 KiB sector layout)
- **SpeedyBee** (11 models: `F405 V3/V4/V5/Mini/Wing/Wing V2/AIO`, `F7 V3/Mini/Mini V2`, `F745 AIO`)
- **iFlight** (9 models: `BLITZ F7 V1.2`, `BLITZ F7 Pro`, `BLITZ F745`, `BLITZ F745 AIO`, `BLITZ H7 Pro`, `BLITZ Wing H743`, `2RAW H743`, `SucceX-E F4`; `BLITZ ATF435` explicitly **blocked** as Artery AT32F435)
- **Foxeer** (7 models: `F405 V2`, `F722 V2/V4/Dual`, `Reaper F745 AIO/V3`, `H743 V1`)
- **HGLRC** (2 models: `Zeus / Specter F405 V2`, `Zeus / Specter F722`)
- **Flywoo** (7 models: `Goku F405 Pro/HD`, `F722 Pro`, `F7 Dual`, `F745/Nano`, `H743 Pro`)
- **Diatone** (10 models: `Mamba F405 Mk2/US-I2C/2022A/2022B`, `F722/2022A/2022B/Wing`, `H743 v4/2022B`)

### Key guarantees
1. **Verified upstream pins only:** Every Betaflight `2026.12.2`, INAV `9.1.0`, ArduPilot `4.7.3` (`with_bl.hex` matched byte-for-byte against its `stable-4.7.3` APJ), and PX4 `v1.18.0` bootloader asset records exact byte size, SHA-256, processor, flash layout, bootloader requirement, and official documentation URL.
2. **Automatic filtering without hardcoded UI logic:** `POST /api/firmware/fpv/catalog { recovery: true }` returns `{ profiles, blockedBoards, summary }`. `FpvRecoveryPicker.tsx` filters dynamically by detected flash size, first erase sector, sector/bank mode, firmware evidence, manufacturer, and stack.
3. **Generic F4/F7/H7 combined-image verification:** `fpvRecovery.ts` validates ArduPilot combined HEX layouts generically against each processor's SRAM bounds, sector alignment, reserved gap, vector tables, target marker, vehicle family, and release version.
4. **Mandatory printed model & revision verification:** When `requiresRevisionConfirm` is true (or multiple revisions exist), both the UI (`FpvRecoveryPicker.tsx`, `FpvFirmware.tsx`) and backend (`POST /api/recovery/fpv-begin` and `fpv-check`) require explicit `confirmRevision: true` confirmation.
5. **Blocked / conflicting hardware stays blocked:** Non-STM32 MCUs (`AT32F435`, `HC32F4A0`), unsupported sector layouts (`STM32H7A3` 8 KiB sectors), dual-MCU redundancy (`CubeRed`), protected flash (RDP), conflicting firmware metadata, and unverified upstream bootloader string quirks (`BlitzMiniF745`, ArduPilot `IFLIGHT_2RAW_H7`) remain excluded from automated recovery.
