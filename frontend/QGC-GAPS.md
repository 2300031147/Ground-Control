# Aerovhyn ground station verification

Reviewed 18 December 2026 against the public [QGC planning guide](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/plan_view/plan_view.html), [survey guide](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/plan_view/pattern_survey.html) and [vehicle configuration guide](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/setup_view/setup_view.html). Workflow coverage depends on firmware, hardware and backend policy.

## Direct USB

On this Linux workstation run `./start-local.sh` from the repository root with the installed frontend and engine dependencies. This starts the engine and Vite locally with a shared session token, persistent settings and recordings under the user's data directory. Open [Aerovhyn](http://127.0.0.1:5173/). The generic Docker configuration does not expose host serial devices.

Connect the controller with a USB data cable. In the connection drawer the USB switch is enabled by default. The engine checks for devices every 1.2 seconds. Recognized devices include Cube Orange Plus (2DAE / 1058 from the [ArduPilot manifest](https://firmware.ardupilot.org/manifest.json.gz)), Cube Orange, Crossflight (8836 / 1717) and OEM devices with Pixhawk, PX4 or ArduPilot identifiers. It opens a matching flight port at 115200 and waits for an autopilot heartbeat before transmitting. It retries missing heartbeats during initial connection. After 4.5 seconds without a heartbeat, automatic serial discovery starts a fresh session.

Manual disconnect pauses that device until unplug or retry. Turning off discovery preserves active links. A new USB session receives a fresh link ID and requires explicit trust before writes. A valid selected vehicle remains selected when another controller appears. Select the intended vehicle if multiple vehicles are present. The separate radio switch scans named telemetry radios and common FTDI, CP210x, CH34x and PL2303 adapters. Turn it off before plugging unrelated serial equipment into this station. Manually registered ports are skipped. Automatic detection tries 57600, 115200, 38400, 19200, 9600 and 230400 baud. An open port alone indicates no aircraft connection.

Two controllers with matching MAVLink IDs can use separate links. The sidebar labels the transport and firmware. On an automatic link, a different reported UID, changed autopilot or aircraft type, a backwards jump in attitude boot time of over three seconds, or heartbeat expiry retires the session. Hardware IDs are polled periodically and may be missing. Repeated contradictory identities on an automatic radio link within one minute pause that link. Isolate the conflicting aircraft before retrying. Never operate two same-ID transmitters on one radio network. For a fast swap, disconnect the old disarmed aircraft, choose **Start new controller session** in the connection drawer, then power the replacement. Check identity before trusting. Manual links require separate link IDs for each aircraft.

If the board is absent from the drawer, check the cable, Linux serial access, competing applications and the USB switch. For USB bootloader recovery, turn off discovery and disconnect the active link first. Discovery pauses during inspection and flashing. Never assume a downloaded image is safe solely because the board ID matches. Verify its source and digest.

## Bench setup and validation

- In Calibration & Setup, disconnect propulsion and remove propellers. Confirm identity, firmware and disarmed status before trusting the controller. Sync settings and save a backup.
- Guided RC mapping captures nine poses. Hold each until capture completes. Check channel numbers, directions and endpoints in the preview before applying. Throttle trim stays unchanged. Verify all four stick directions and failsafe behavior independently after readback.
- For motor mapping, trace the physical wiring to each rotor and select the observed rotor number for each assigned function. Review the entire permutation before applying. Manual mapping does not spin motors. The separate automatic test requires a secured vehicle, all propellers removed, explicit bench and flight permissions and confirmation for each pulse.
- Keep the controller stationary for sensor screening. Five distinct samples within eight seconds are required for the IMU check. Review firmware health separately. A stationary reading cannot confirm sensor alignment or flight readiness.
- Recovery can inspect local APJ and PX4 packages offline. Inspection does not authorize erasure. Parameter metadata can come from versioned ArduPilot catalogs or an imported PX4 component JSON file.

### Bench Setup

Under **Calibration & Setup → Bench Setup**, choose an analog monitor scale and compare the selected battery with an external meter. The preview requires three recent readings with less than 3% spread and limits one correction to ±25%. Calibrate current under a steady non-propulsion load. Readback confirms the setting. Repeat measurements independently to assess accuracy.

Start auxiliary capture with the sticks still, move exactly one switch through both endpoints and wait for stable samples. Review the inferred channel and select a reported function. The receiver history records changes in the firmware health flag. A healthy → fault → healthy sequence shows signal recovery only. Export the report to review timestamps, failsafe configuration and status text.

Request additional IMU or ESC streams only when the link has bandwidth. Compare redundant sensors while stationary. The report requires five pairs within 250 ms each. Invalid, missing or all-zero acceleration cannot establish consistency. ESC_STATUS provides signed RPM. Firmware output numbering and direction signs do not prove how a physical rotor is installed.

Under **Parameters**, use **Read onboard metadata** for PX4 controllers with MAVFTP and an accessible compressed parameter catalog. Local JSON and JSON.XZ import are also available. **Load matching metadata** fetches tagged ArduPilot release XML for a trusted, disarmed controller. If the exact tag is unavailable, the separate reference lookup stays display-only. In **Airframe**, the PX4 picker uses onboard hardware profile names and excludes helper scripts. Resetting defaults requires review. The hardware picker deliberately excludes the POSIX simulator catalog.

## Workflow coverage

| Area | Implemented | Limits and remaining work |
| --- | --- | --- |
| Planning | Editable mission, fence and rally layers, file exchange, planned home placement, simple route split and append, terrain profile CSV, online elevation and browser cache, 3D wireframe | Complex mission items do not round-trip as editable QGC patterns. Fetch mapped buildings or import GeoJSON to enable centerline roof clearance screening. No complete obstacle database. |
| Survey | Concave survey passes, corridor geometry, turn extensions, camera overlap, trigger commands, speed, bank and wind estimates | With zero extension, survey connectors use the shorter perimeter arc. Turn extensions and aircraft turn paths can leave the polygon. Wind and turn estimates do not enforce aircraft limits. Trigger commands require separate review. |
| Structure and landing | Convex structure offsets, inward yaw, layered waypoints and landing sequence generation with radius and glide checks | PX4 and ArduPlane fixed-wing uploads check the final sequence against synced aircraft parameters. Optional terrain checks sample the orbit and final approach. Direct VTOL landings check transition distance, aircraft configuration and vertical descent at home elevation. QuadPlane also supports early transition or a fixed-wing orbit separately. Elevated pads require terrain and a surveyed height relative to home. The planner screens user-entered wind and estimated flare height on fixed-wing finals. Actual entry turns, wind variation and flare trajectories remain unmodeled. |
| Setup | Firmware-driven parameter groups, PX4 rotor diagram, mode and output assignment, attitude plots, receiver pairing, calibration choices, backup/reset and reboot requests | Vehicle-specific groups are based on reported fields. PID Tuning groups reported gains and compares attitude and body rate targets with measurements. Manual changes use revision checks and backups. AutoTune start requires pilot confirmation and flight-command permission. Motor identification supports manual wiring review and measured pulse checks. Maintenance supports interactive PX4 NSH over SERIAL_CONTROL on a dedicated trusted disarmed link. Shell commands bypass gain review. |
| Firmware | ArduPilot stable image download, board ID check, USB bootloader inspection, local APJ/PX4 recovery | Select an official PX4 stable tag or ArduPilot stable version. Compare installed CRC with a selected image without erasing. DFU and DfuSe offline inspection checks the suffix and CRC. DfuSe inspection also checks target ranges. Experimental STM32 DfuSe programming over WebUSB supports single-element applications on complete internal flash sectors. It requires an independent digest, USB serial confirmation, backup comparison and full readback. Tested with a USB test double only. USB IDs cannot verify board compatibility. |
| Flight and analysis | Configurable action shortcuts, camera and gimbal information, capture sequences, onboard logs, file browser, position and local video replay, PX4 log transfer | Replay requires matching video start offset. Auto transfer needs a selected folder and stops scheduling on disarm-state loss. No arbitrary action scripts or remote control by support staff. |
| Station | Licensed XYZ area downloads, joystick calibration, repeated Remote ID updates, NTRIP, FFmpeg UDP/RTSP preview, support summary and direct WebRTC status sharing | Browser and device permissions apply. Repeated Remote ID stops when leaving its page, editing fields or losing a fix. Broadcast timing, regulatory compliance, and automatic receiver configuration remain unverified or incomplete. Support is read-only and requires direct peer connectivity. No relay server is used. |

## Terrain procedure

1. Place waypoints or convert a preview to draft points. Inspect the straight connectors and all turns. Choose the planned home in the home panel.
2. Open Elevation & terrain following. Load the route from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) or import uncompressed SRTM files such as N21E072.hgt. Supported tiles are 1201 or 3601 samples square. Up to eight tiles fit in the active set. Online requests reveal the approximate area.
3. Enter home elevation in metres AMSL or explicitly sample it. Verify the location and vertical datum. Set clearance, sample spacing, approximation tolerance, assumed speed and vertical rates.
4. Inspect the draft and proposed profiles. Applying can lower or raise heights and inserts relative-home waypoints. The planner does not command the assumed speed. Terrain resampling supports waypoint routes with attached camera distance triggers. Trigger order is preserved. Landing profiles are checked separately and cannot be resampled. It evaluates straight segments between endpoint elevations. A terrain-relative endpoint is converted using the local tile.
5. Review the updated profile and run the separate outbound and return estimate at the selected transit height. This does not model vertical takeoff or landing. Check the actual home, altitude limits and waypoint capacity before transfer. Checked uploads reject missing coverage and failed sampled profiles. The tile set and checks do not accompany an exported file.

## Verification

Run `npm run typecheck`, `npm test`, `npm run sitl:verify` and `npm run build` in GCS-Engine. In frontend run `node --test test/*.test.js` and `npm run build`. The USB integration tests use SerialPortMock and encoded MAVLink frames. Browser checks exercised the simulated plug and replug flow, planner, terrain and navigation. UDP preview was checked with synthetic video. Two local Chrome pages exchanged a simulated status summary over a direct WebRTC data channel. This pass used no physical devices. Physical RC binding, configured failsafe behavior, motor outputs, joystick hardware, firmware recovery, Remote ID reception, paired radio switching, NTRIP corrections and actual flight remain unverified.

### Isolated regression on 20 December 2026

Both production builds, TypeScript checks, 95 backend tests and 35 frontend tests passed. The built-in protocol fixture run is separate from the external firmware tests below. To repeat the external handshake check, start both simulators in an isolated environment and run `npm run sitl:verify -- --external` from GCS-Engine. It expects ArduPilot TCP on localhost port 5760 and PX4 UDP on localhost port 14540. The runner requests attitude, checks parameter completeness and requires fresh attitude or global position. Missing targets fail the run. It does not perform the additional write and calibration checks.

| External firmware | Full sync and fresh telemetry | Additional isolated checks |
|---|---|---|
| ArduCopter 4.7.3 | 1,350 parameters | NTF_LED_BRIGHT 3 → 2 → 3 with explicit reads. Gyroscope calibration returned MAV_RESULT_ACCEPTED. |
| PX4 1.18.0 SIH | 970 parameters | SDLOG_UTC_OFFSET 0 → 1 → 0 with explicit reads. Gyroscope calibration reported completion. Onboard MAVFTP metadata matched 970 of 970 parameters from 1,880 definitions. |
| ArduPlane QuadPlane 4.7.3 | 1,546 parameters | Rejected short final and conflicting marker. Uploaded and read back a direct VTOL mission. Verified RLL_RATE_P change and restoration. |
| PX4 Standard VTOL 1.18.0 | 1,212 parameters | Rejected short final. Uploaded and read back a direct VTOL mission. Verified FW_RR_P change and restoration and read firmware details over the PX4 shell. |

The [VTOL runner](../GCS-Engine/simulations/VTOL-SITL.md) changes only disposable simulator state in these tests. The standard validation runner remains disarmed. Separate isolated flight results follow below.

Chrome rendered the bench and sensor components against both sets of captured telemetry. ArduCopter's third scaled stream reported zero acceleration, which the screen flagged as unusable. PX4 supplied one high-resolution IMU. Neither result establishes physical sensor agreement. The public ArduPilot versioned XML endpoint returned the 4.6.3 Copter catalog. The 4.7.3 versioned endpoint was unavailable during testing. Bundled 4.7.3 labels remain available.

The test environment used the [ArduPilot SITL binary](https://firmware.ardupilot.org/Copter/stable/SITL_x86_64_linux_gnu/) and [PX4's SIH distribution](https://hub.docker.com/r/px4io/px4-sitl). No simulator executable is shipped with the app.


## VTOL landing and remaining QGC differences

Choose **Mission planner → Geometry preview → landing**. Select the pad as the last point. Width sets the horizontal approach distance. Height is relative to home. The planner retains earlier waypoints. Choose **VTOL landing** for a vertical descent and check the suggested firmware and marker settings after parameter sync. Run **Validate** before upload. The engine repeats aircraft checks on upload.

- PX4 uses a landing marker, approach waypoint and VTOL landing. The distance check estimates still-air braking from trim speed and expected deceleration, with space for the acceptance radius. A second check compares the predicted time to multicopter cruise speed against the [PX4 back-transition timeout](https://docs.px4.io/main/en/config_vtol/vtol_back_transition_tuning).
- QuadPlane requires Q_ENABLE and checks [approach options](https://ardupilot.org/plane/docs/quadplane-auto-mode.html) against synced limits. The planner omits the landing marker when RTL_AUTOLAND is disabled. The engine rejects conflicting markers and unsupported approach options. No aircraft parameter changes are made by validation.
- The optional staging waypoint extends the centerline before final. The planner also checks the final leg against user-entered wind and synced braking limits. Terrain checks are mandatory while a building layer is loaded. The vertical profile checks a level final approach and the terrain at the pad. Wind, obstacles, transient altitude loss, approach turns and vertical clearance during descent require independent review. The approach calculation cannot predict a safe flight.

### Reference comparison

| Public QGC workflow | Remaining difference in this GCS |
| --- | --- |
| [Pattern planning](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/plan_view/pattern.html) | Save the latest pattern as an editable .aero project. Standard .plan exports contain commands. Native QGC complex geometry and multiple independently editable patterns remain unsupported. |
| [3D view](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/viewer_3d/viewer_3d.html) | Local GeoJSON supports point and line obstacles with height and clearance buffers. Building footprints without holes use metre heights or an estimated 3 m per level. Fetch route buildings sends a padded bounding box to [Overpass](https://overpass-api.de/) for OpenStreetMap building ways. Each axis is limited to 0.04 degrees. Upload checks modeled route segments against supported footprints. Unknown heights block crossings. The check excludes unmapped objects, sideways deviations and actual turns. |
| [Firmware installation](https://docs.qgroundcontrol.com/Stable_V5.0/en/qgc-user-guide/setup_view/firmware.html) | The latest PX4 default builds support selection, checksum validation and board ID checks. Older stable tags require published digests. Custom images require local inspection. |
| [Tuning](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/setup_view/tuning_arducopter.html) | AutoTune compares disarmed gain snapshots in the same browser tab. The pilot controls the run. The optional start command requires an in-air report, current RC data and a supported multicopter mode. Flight commands default to disabled. The guide shows live mode and recent AutoTune messages. Local acceptance exports a record after fresh readback. Baseline restoration requires separate review. Firmware controls in-flight identification and gain persistence. |

This comparison covers the listed workflows, not every QGC screen or firmware variant.


### Motor identification and flight checks

Run `npm run build` in GCS-Engine, then `bash simulations/motor-sitl.sh /path/to/arducopter /path/to/px4-install`. The PX4 directory must contain bin/px4 and the SIH installation. The Linux runner requires bubblewrap, Node under /usr and enabled user namespaces. It starts both firmware processes with private devices, network and temporary state. Set `SWAP=1` to exchange ArduCopter output functions 1 and 2.

- ArduCopter 4.7.3 Quad X responded on all four assigned channels, including the swapped configuration. Each measured 1000 → 1050 → 1000 µs. There was no reliable ESC RPM.
- PX4 1.18.0 SIH Quad X responded on all four channels at 900 → 1050 → 900 µs with approximately 2236 RPM. All reported positive RPM despite opposite designed rotation directions. The automatic workflow supports non-reversible MAIN motors with contiguous logical numbering. Other layouts require manual review.
- For independent rotation measurements, align sensor N with physical rotor N. Use synchronized Unix milliseconds and signed RPM sampled at least 10 times per second. Positive means clockwise viewed from above. The four-channel header is `unix_ms,rpm1,rpm2,rpm3,rpm4`. Include at least 400 ms of idle before each pulse and 900 ms after. Check sensor polarity first. A mapping proposal needs review before any write. Browser checks used recorded SITL responses and generated tachometer samples.
- The disarmed PX4 simulator rejected the AutoTune request at the GCS precondition check. A virtual joystick roll input of 0.125 was confirmed through the PX4 shell using manual_control_setpoint.
- In separate disposable flights, PX4 VTOL and ArduPlane QuadPlane both completed AUTO landings and disarmed. ArduCopter reported success for roll-only AutoTune from a 12 m hover. The test exited tuning without committing gains. These results do not validate a physical installation.
