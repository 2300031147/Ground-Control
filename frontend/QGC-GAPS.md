# Ground station feature review

Compared against the public QGroundControl master guide on 18 December 2026. This is a workflow comparison. Page availability varies by vehicle, firmware and hardware. A visible button does not establish hardware compatibility.

| Area | Available in this frontend | Remaining work |
| --- | --- | --- |
| [Planning](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/plan_view/plan_view.html) | Map editing, mission, fence and rally layers, file exchange, estimates, profile CSV | Online elevation retrieval and cache, interactive home placement, split and merge complex items, mixed reference frames, terrain analysis of launch and return |
| [Survey](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/plan_view/pattern_survey.html) | Convex survey and corridor geometry, local presets, footprint and overlap estimates, conversion to simple waypoints | Concave polygons, automatic camera sequences, turnarounds, terrain tolerance simplification, wind and aircraft performance modeling |
| Structure and landing | Geometry preview only | Validated approach, loiter and landing commands, structure offset and camera orientation, vehicle-specific transit and turn checks |
| [Vehicle setup](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/setup_view/setup_view.html) | Firmware-specific groups, calibration sessions and parameter review, output bounds, Copter XML reference, local firmware recovery | PX4 graphical actuator geometry and motor assignment, live tuning plots, complete Plane, VTOL, Rover and Sub wizards, guided transmitter binding, firmware download and board matching, guided reset and reboot |
| Flight and analysis | Flight instruments, mode and mission controls, logs, MAVLink inspector, file browser, recording and replay | 3D flight view, synchronized log, map and video playback, PX4 MAVLink console, complete camera capability menus and configurable actions |
| Station | Local tile library, NTRIP, Remote ID, joystick mapping, video capture, logging preferences | Area-based map downloads, full joystick calibration wizard, continuous Remote ID lifecycle, PX4 automatic log transfer, remote support, browser playback of native UDP and RTSP |

## Terrain procedure

1. Place at least two waypoints with relative-home altitude. For survey or corridor planning, convert the preview to draft points first. Inspect the straight connectors.
2. Open Elevation & terrain following. Import uncompressed SRTM tiles named like N21E072.hgt. Each tile must be 1201 or 3601 samples square. Up to eight tiles are held in browser memory until reload or clearing.
3. Enter the planned home elevation in metres AMSL or explicitly sample it. Check the location and vertical datum. The site or vehicle position used for initial map centering can differ from launch home.
4. Set required clearance, sample spacing, maximum climb and descent rates, and assumed speed. Review the draft and proposed profiles. Applying the proposal can raise or lower heights and inserts waypoints. The planner does not command the assumed speed.
5. Check the generated draft again. Terrain checks apply only while enabled. Uploaded simple waypoints and exported files do not carry terrain data or this check. Recheck after import, a home change or a speed change.

The calculation uses straight segments, local horizontal distance, bilinear interpolation and a constant-speed vertical-rate envelope. Unknown or void terrain blocks checked uploads. It cannot establish obstacle clearance, legal airspace, launch or recovery clearance, turn feasibility, navigation accuracy or aircraft performance. Terrain samples do not resolve all terrain between grid cells.

## Repeatable checks

From the frontend folder run `node --test test/planner.test.js` and `npm run build`. Tests use synthetic elevation data and parameter maps. Hardware verification of flight, calibration, flashing, writes and transfer is separate.
