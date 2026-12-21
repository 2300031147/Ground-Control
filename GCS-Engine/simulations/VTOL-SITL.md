# VTOL integration checks

The integration runner expects one disposable firmware instance per port on loopback. It replaces the simulator mission and temporarily changes a roll gain. Never forward live telemetry to these ports. The runner does not arm the vehicle.

| Firmware tested | Simulator | Link |
| --- | --- | --- |
| PX4 v1.16.0 | px4_sitl_default, SIH standard VTOL, SYS_AUTOSTART 10043 | UDP 14540 |
| ArduPlane 4.7.3 | Plane SITL with quadplane model and quadplane.parm defaults, SIM_SPEEDUP 1 | UDP 14639 |

Example launch settings in separate disposable working directories with the firmware already built or installed

```sh
PX4_SYS_AUTOSTART=10043 PX4_SIM_MODEL=sihsim_standard_vtol ../bin/px4 -d ../etc
```

```sh
../arduplane --model quadplane --defaults ../quadplane.parm --serial0 udpclient:127.0.0.1:14639 --serial1 none --serial2 none --home=-35.363261,149.165230,584,353
```

Wait for home acquisition. From GCS-Engine run the matching command.

```sh
GCS_DISPOSABLE_SITL=yes node_modules/.bin/tsx simulations/vtol-sitl.ts px4
GCS_DISPOSABLE_SITL=yes node_modules/.bin/tsx simulations/vtol-sitl.ts ardupilot
```

The checks require a disarmed heartbeat, complete parameter sync, fresh telemetry and tuning samples. They verify gain change and restoration, reject a short final, and check mission command order, navigation coordinates and altitudes on readback. The ArduPlane case tests a conflicting LAND_START. The PX4 case also reads the firmware version over the interactive shell. The built-in sitl:verify script is a separate protocol test.

## Flight exercise

The 18 December 2026 run used a separate simulation-only MAVLink driver to execute the uploaded missions and observe flight through touchdown. Both missions used a 60 m relative takeoff, a waypoint 0.01° north of the pad, a final waypoint 0.006° north and a vertical landing at the simulated home. The firmware profiles used their default wind and vehicle models. GCS checks used loopback only. No physical controller or USB link participated.

The PX4 build omitted the Gazebo and XRCE-DDS modules. The simulator used PX4's internal SIH dynamics. There was no DDS or Gazebo interoperability test.

## Observed results on 18 December 2026

| Check | PX4 SIH | ArduPlane QuadPlane |
| --- | --- | --- |
| Parameter sync | Complete, 1,158 initially and 1,159 after flight | Complete, 1,546 |
| Gain changed by 1%, read back, restored and read back again | FW_RR_P passed | RLL_RATE_P passed |
| Short final rejected before upload | Passed | Passed |
| Final mission transfer and navigation readback | Passed | Passed |
| Terminal command | VTOL_LAND | VTOL_LAND |
| Firmware landing messages | Mission finished, landed / Disarmed by landing | Land complete / Throttle disarmed |
| Time from start of flight monitor to disarm | About 331 s | About 184 s |

ArduPlane initially refused arming with a landing marker and disabled RTL_AUTOLAND. The final mission omitted that optional marker. PX4 initially rejected the marker in a positional frame. The final transfer used MAV_FRAME_MISSION for the marker. Both flights used the corrected sequences. Precision checks were repeated after landing with integer coordinate transfer. Only the navigation items are compared as geographic positions. The PX4 landing marker uses a non-positional frame.

These results cover the two tested airframes and a direct approach. They do not establish flight safety, hardware behavior or all wind and failsafe cases.

Chrome verified the gain-review screen and downloaded mission validation on both simulators. On PX4 the browser also received a live shell response to `ver all`. The first PX4 browser check exposed a file-conversion error for the downloaded mission-frame landing marker. A regression test now permits this frame for the marker while rejecting it for geographic waypoints. The browser retest passed.
