# Known Limitations & External Validation Boundaries

This file records the exact boundaries that cannot be executed solely inside an isolated software container:

1. **External SITL Binaries / Docker**: Neither `arducopter`/`sim_vehicle.py` nor `px4` is installed on the host, and the Docker daemon is unavailable (`DOCKER_UNAVAILABLE`), so live external SITL binaries could not be launched locally. All protocol/integration/flight-control tests ran against our deterministic ArduPilot and PX4 simulators (`simulations/`), while `npm run sitl:verify -- --external` is ready for external SITL instances.
2. **Physical Flight Controller Hardware**: No physical USB flight controller (`/dev/ttyUSB*`, `/dev/ttyACM*`), radio modem (SiK/RFD900), RTK base station, or RTSP camera/gimbal hardware is attached here. Physical bench verification (via `npm run bench:check -- --confirm-bench --link ...`) remains to be executed on real hardware.
3. **Human Legal Sign-Off**: Automated license auditing (`npm run audit:licenses`), `sbom/sbom.cdx.json`, `licenses/NOTICE.txt`, and `docs/LEGAL_REVIEW_CHECKLIST.md` are generated; formal commercial attorney review prior to release remains an external organizational step (Section 4).
4. **Deferred Scope (Section 5)**: Frontend (React JSX in plain `.jsx`/`.js`) and Electron desktop shell remain omitted until explicitly authorized.
