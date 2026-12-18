# Backend coverage review — 18 December 2026

The comparison uses the public QGroundControl guides for [vehicle setup](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/setup_view/setup_view.html), [planning](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/plan_view/plan_view.html), [settings](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/settings_view/settings_view.html), [analysis](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/analyze_view/analyze_view.html) and [plan files](https://docs.qgroundcontrol.com/master/en/qgc-dev-guide/file_formats/plan.html). It covers backend behavior for ArduPilot and PX4. Menu names and stored preferences alone do not establish operational support. No reference application is needed at runtime.

## Verified here

- The Cube Orange+ over the 57,600 baud telemetry radio returned 1,085 indexed parameters with zero gaps. The inspector saw 1,086 PARAM_VALUE packets including extra traffic, 30 heartbeats on the latest run and firmware, time, acknowledgement and status messages. The RC mapping, six mode slots, first servo output and arming bitmask previews reproduced current values without changes. No physical writes, arming, motor tests or calibration commands were issued.
- The controller reported **PreArm: Compass 2 not found** and **PreArm: Battery 1 low voltage failsafe**. The tests do not establish flight readiness. See [configuration verification](CONFIGURATION_VERIFICATION.md).
- Type checking, production compilation and 59 tests in 17 suites passed on Linux. Built-in ArduPilot and PX4 TCP simulations returned fresh telemetry. The 100,000-frame parser run measured 513,624 packets/s. Both benchmark scenarios discovered all simulated vehicles (1/1 and 4/4). This is a local benchmark, not sustained radio throughput.
- Reproduce with `npm run typecheck`, `npm run build`, `npm test`, `npm run sitl:verify` and `npm run benchmark`. The simulations are deterministic models, separate from actual firmware SITL.

The latest read-only hardware check also retrieved 18 accelerometer, 9 gyroscope and 27 compass parameters. The new recovery workflow ran against a mock bootloader. A Linux joystick event fixture, simulated vehicle, local revision 1 and 2 casters and synthetic video exercised the other paths. No physical joystick, production caster, USB bootloader, external Remote ID transmitter or camera was validated.

## Functional comparison

| Area | Backend coverage | Remaining work or evidence |
|---|---|---|
| Parameters and setup | Indexed sync, individual reads, authorized writes, file preview and apply, history, restore, RC/mode/servo/power/compass/bitmask editors | Exact 4.7.3 catalog unavailable. 4.7.1 matched names only. Firmware-specific dependencies, factory resets and all board combinations remain unverified. |
| Sensors and outputs | Guided calibrations, compass review, radio extrema, ESC controls, bounded motor tests, airframe and output previews, PX4 rotor geometry, calibration readback, independent parameter readback and ticketed USB bootloader recovery | Physical calibration, reversal detection, hardware recovery and preset validation remain unverified. |
| Planning | Mission, fence and rally transfers, simple geographic Plan imports/exports, JSON and WPL, offline pattern geometry | No lossless complex-item, jump or terrain-relative conversion across all variants. No automatic camera-trigger generation, safe transit, terrain clearance or flyable landing validation. |
| Flight and payloads | Existing safety-gated flight service plus HTTP mission selection, pause/resume and repositioning. Camera information, still and onboard video commands, gimbal controls, local recording, stream probe and JPEG capture | Firmware-specific guided actions, advanced camera definitions and synchronization across multiple cameras are incomplete. |
| Links and inputs | Serial, UDP, TCP, saved profiles, Linux joystick and live manual input, NTRIP reconnect and GGA updates, trusted RTCM frame injection, NMEA GGA parsing, SRTM terrain tiles | Automatic GNSS base configuration, non-Linux joystick drivers and remote-support relay remain incomplete. |
| Traffic and identification | MAVLink ADS-B contacts and Open Drone ID monitoring, basic, operator, self, system and position update messages | No independent ADS-B network client, Remote ID transmitter provisioning or compliance certification. |
| Analyze and maintain | Live message inspection, rates, command history, onboard log retrieval and parsing, tlog recording/playback, camera-time matching to XMP sidecars, MAVFTP with readback | No interactive PX4 shell, automatic ULog-to-photo workflow, in-place photo rewriting or full log-format coverage. |
| Settings | Offline XYZ tile packs, SQLite station preferences and usable link, pattern and joystick profiles | Many preferences remain storage-only. No automatic online tile retrieval or map rendering. |
| Platforms | Node.js backend on Linux, simulated ArduPilot and PX4 | Windows, external firmware SITL, additional flight stacks and physical peripherals have not been validated here. Frontend and Electron were excluded. |

See [backend API](BACKEND_API.md) for request conventions. Parameter and flight commands must be tested in a controlled environment for each target firmware. Do not rely on preview geometry or a successful acknowledgement as physical verification.
