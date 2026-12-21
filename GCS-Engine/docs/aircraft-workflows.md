# Aircraft setup and verification

Vehicle routes below use the prefix `/api/vehicles/{encodedVehicleKey}/`. Keep the active vehicle and session unchanged throughout a review. The backend never schedules subsequent motor pulses or AutoTune commands.

## Motor identification

The ArduCopter layouts follow the published [motor test diagrams](https://ardupilot.org/copter/docs/connect-escs-and-motors.html). Supported frame class/type pairs are Quad Plus 1/0, X 1/1, H 1/3, Hexa Plus 2/0 and X 2/1. PX4 resolves non-reversible MAIN assignments and geometry from the controller. The disarmed output check measures one isolated pulse. RPM and shaft direction remain separate evidence.

On Linux with bubblewrap, build the engine and run the following against disposable executables. The runner uses private devices, network and temporary state. FRAME selects output mixing on the ArduCopter quad simulator, so this exercises firmware output order only. Select plus, quadx, h, hexa or hexax.

```sh
FRAME=hexax SWAP=1 bash simulations/motor-sitl.sh /path/to/arducopter /path/to/px4-install
```

For older SIH builds without ESC telemetry, REQUIRE_RPM=0 explicitly skips the PX4 RPM assertion. The pulse, idle and channel checks remain mandatory.

## Setup and approach

- GET `setup/aircraft` lists supported normalized fields, wire names, scale, session and firmware. POST `setup/aircraft/preview` with firstSeenAtMs and a values object keyed by those fields for an existing parameter-file review. The preview issues no writes.
- POST `landing/preview` accepts a mission plan. The optional landingEnvelope object has five required nonnegative numbers, tailwindMps, crosswindMps, maxTailwindMps, maxCrosswindMps and reserveM. Use adverse wind components along and across the final course, plus limits from the aircraft documentation. Include the same object in the plan on upload. The envelope is a local constraint and cannot travel over MAVLink. Set reserveM to zero for a direct rotorcraft landing. Wind limits, reduced final distance and applicable flare checks supplement terrain and site review.

## PX4 multicopter AutoTune

Use the [PX4 procedure](https://docs.px4.io/main/en/config/autotune_mc) with a qualified pilot. Sync gains first. All four POST requests require auth, pilotConfirmed true and firstSeenAtMs. Requests after start also need the returned runId. Do not start from a background task.

1. `tuning/start` captures 15 cached gain fields and the application policy. Immediate in-flight application is unsupported.
2. `tuning/poll` sends the PX4 AutoTune command again. Request approximately once per second only while the pilot confirms the run is active. Stop immediately on interruption or pilot override. The server rejects late calls, regressions, session changes and polling outside an active run. Ending polling does not cancel aircraft tuning.
3. After landing and disarming, `tuning/verify` reads gains from the controller. Policy 0 expects unchanged gains. Policy 1 requires terminal progress and a measured change. Compare the returned changes with the baseline.
4. `tuning/accept` requires the review UUID and confirmGains true within 60 seconds. A second matching readback records local acceptance in the audit log. PX4 controls actual gain application. An acceptance entry does not prove stability or persistence across reboot.

## Recovery

POST `/api/firmware/stable` also accepts Helicopter and AntennaTracker families. Use the base board name for Helicopter. POST `/api/firmware/px4` accepts an independent lowercase sha256 with a specific release, file and boardId for assets lacking a published digest. Never derive this pin from the unverified file. A conflicting published checksum blocks the download. Serial recovery rechecks board revision and flash capacity against the inspected device before erasing.

### Repeat the isolated PX4 test

Build with `npm run build` and run `bash simulations/px4-autotune-sitl.sh /path/to/px4-install` on Linux with bubblewrap. The runner starts PX4 SIH Quad X with a temporary filesystem, synthetic pilot inputs and isolated loopback. It checks takeoff, hover, command progress, landing, disarm, changes to gain values and the audit decision. It never communicates with a host serial port or external network.

For a landed PX4 quad the optional POST `flight/takeoff` field `reference` can be `above-launch`. This converts the requested climb in metres to an absolute altitude using the current global position. Omitting the field retains the firmware-specific command altitude. In the PX4 1.18 SIH test, the command acknowledged an absolute altitude below the launch point without taking off. Check flight state and measured altitude independently of command acknowledgement.

PX4 1.18 with application after disarm held progress at 95 percent. The backend returns `awaiting-disarm` at that point. It does not command a landing. After the pilot lands and disarms, the verify and accept requests still require fresh readings.
