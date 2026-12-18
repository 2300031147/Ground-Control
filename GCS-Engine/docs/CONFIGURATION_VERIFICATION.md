# Configuration verification — 18 December 2026

## Physical Cube Orange+ over a 57,600 baud telemetry radio

The engine identified ArduCopter 4.7.3 official at system 1, component 1, disarmed. The checks requested messages and read parameters. No calibration, parameter writes, arming, motor activity, reboot or firmware upload was requested on hardware.

- Two downloads returned 1,085 of 1,085 indexed values. The authenticated local setup endpoint reported 16 output functions. All 45 selected individual reads agreed with the full download. File export and re-preview returned zero errors and zero changes.
- Received attitude, three IMU messages, two pressure messages, estimator status and vibration. Message receipt alone does not establish sensor accuracy.
- Firmware reported “PreArm: Compass 2 not found” and “PreArm: Battery 1 low voltage failsafe”. The second priority ID was absent from the device ID list. Both warnings were retained. This is not flight clearance.
- The [Copter 4.7.1 reference](https://autotest.ardupilot.org/Parameters/versioned/Copter/stable-4.7.1/apm.pdef.xml) matched all 1,085 names and supplied 85 bitmask descriptions. The exact 4.7.3 catalog was unavailable at the versioned URL. The reference was kept separate from live validation.

## Software verification

Type checking, build, 42 tests across 14 files, and both built-in ArduPilot and PX4 simulators passed. Replaying the captured parameters on an isolated TCP mock gave 1,085 matching individual reads. One synthetic change per setup group was applied and all 14 were restored with zero differences. The mock does not reproduce every firmware restriction.

Tests cover bench authorization, concurrent requests, ESC scheduling without automatic reboot, fixed-yaw command fields, PX4 completion messages, missing compass IDs, backup and restore. Firmware CRC checks use an independent zlib calculation and fixed vectors based on the [ArduPilot uploader protocol](https://github.com/ArduPilot/ardupilot/blob/master/Tools/scripts/uploader.py).

## Remaining verification

Physical writes, orientation and radio calibration, powered peripherals, motor response, ESC behavior and firmware recovery remain untested. Windows and external firmware SITL were not tested in this run. The setup inventory is parameter-driven. Dedicated setup wizards, all firmware variants and complete QGroundControl parity are not certified. Frontend integration is deferred.
