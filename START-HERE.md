# Aerovhyn GCS for Windows and Linux

> Feature-status truth table (implemented / partial / unsupported / physically unverified, per task): [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md). If this guide and that document disagree, the source code wins.

Use Node.js 24 LTS with npm. Extract the project into a writable local folder. Internet access is needed on first launch to install dependencies. Do not copy node_modules from another machine.

- On Windows, double click **start-local.cmd**.
- On Linux, run **bash start-local.sh**.

The launcher builds the current frontend and backend and opens the same Electron application used in the EXE and AppImage. Leave the terminal open until you close the desktop window. Close any running copy before launching updated source. The local API uses a private loopback port and a fresh token.

For a hardware-free startup check, run `bash start-local.sh --smoke-test` or `.\start-local.cmd --smoke-test`. The check uses a temporary profile, disables USB discovery and driver setup, verifies that the UI connects and exits automatically.

## Windows development with Docker Desktop

Use the **main** branch with the full repository. The `desktop` folder uses the sibling frontend and GCS-Engine sources. Each computer installs its own dependencies.

### Both services in Docker on port 5173

1. From the repository root, run `git pull --ff-only` and `docker compose up -d --build`. Rebuild both services together.
2. Open [localhost:5173](http://localhost:5173) in Chrome or Edge on the Windows PC. Close other ground stations. Connect the controller by a USB data cable.
3. Click **Scan for FC**, select the controller's COM port in the browser prompt and choose **Connect**. The same chooser is available under **Manage connections → Connect via browser USB**. If the chooser is empty, check Windows Device Manager under Ports. The browser can only offer serial ports recognized by Windows.
4. Keep this tab open. The browser forwards serial traffic to the local Docker engine at 115200 baud. The app waits for a MAVLink controller heartbeat. Disconnect using **Disconnect browser USB**. Select the port again after unplugging or reloading. Only one browser USB session is allowed per engine.

The browser needs permission to open a port. Automatic scanning inside the container still only sees devices mapped into Docker. For automatic Windows discovery, radio baud-rate scanning or a browser without Web Serial, use the launcher below. Use the native Electron application for firmware.

Compose publishes the web UI and HTTP API on loopback by default. `GCS_WEB_BIND` controls that bind address. Keep this development setup local. Browser USB accepts local origins only.

### Native Windows engine and Docker UI on port 5174

1. Start Docker Desktop with Linux containers. Install Node.js 24 LTS with npm on Windows.
2. Double-click **start-docker-windows.cmd** in the repository root in Windows Explorer. Keep its terminal open. This mode serves the live frontend from Docker and runs GCS-Engine on Windows, where the COM ports are visible.
3. Open [the development UI](http://127.0.0.1:5174) on the same Windows machine. Connect the FC by USB. Look for **Scan for FC** above the vehicle search or in **Connections** via the Wi-Fi icon. The engine listens for a MAVLink heartbeat. It asks before scanning unfamiliar serial ports.
4. Edit files in `frontend/src` for live reload. Restart the launcher after editing the backend, Dockerfile, dependencies or Vite configuration. End the session with Ctrl+C after firmware operations finish.

Run the launcher in Windows, outside WSL. If the controller has no COM port in Device Manager, close the launcher and use **start-local.cmd** for the desktop driver check. Avoid running two ground stations against one device.

## Auto-connect

1. Close other ground stations and serial monitors. Use a data-capable USB cable or a paired telemetry radio.
2. Select **Scan for FC** to refresh the port list immediately. Look in Connections for port and heartbeat status. Enable automatic USB and radio discovery if disabled. A radio without a powered paired controller cannot report a vehicle.
3. If no port appears on Windows, check Device Manager under Ports (COM & LPT). Check the board manufacturer's driver instructions. On Linux check the device permissions and serial group membership. Do not run the GCS as administrator or root to bypass permission errors.

## Firmware

Open **Calibration & Setup → Firmware**. The guided workflow uses a direct USB connection. It supports internal flash on ArduPilot and PX4 serial bootloaders that report a board ID, revision and flash capacity and support CRC verification (protocol revision 3 or later). The USB device must expose a stable serial number. Selected ArduPilot APJ packages can include a second, word-aligned external image. Both capacities must be reported and checked before installing, and both CRCs must match. For selected blank F405 boards, see [USB DFU recovery](#usb-dfu-recovery). Other missing serial bootloaders require manufacturer recovery. Physical validation is pending.

1. Back up the settings while the controller is disarmed and connected. Remove propellers and battery power. Use stable direct USB power. Select the intended port and click **Identify controller**. If prompted, unplug and reconnect it. The app suspends automatic link discovery while the firmware session owns the device. A different serial number requires a fresh selection.
2. Choose ArduPilot or PX4. Start with Stable and confirm the exact hardware variant and vehicle type. The ArduPilot list comes from its live manifest. PX4 releases use a board map derived from verified default packages. Run `node scripts/refresh-px4-targets.mjs` during development to refresh that map when a new release adds boards. Catalogs are cached in memory for 15 minutes. Available previous versions depend on the publisher.
3. Continue to download the image and compare installed flash. The backend checks publisher SHA-256 digests where available. For ArduPilot it checks the manifest build revision where published. Development builds can lack publisher digests. A locally computed file hash binds the review to the downloaded bytes and does not authenticate the publisher. For a local .apj or .px4 file, supply a trusted SHA-256 digest.
4. If the checksum matches, choose **Done without changes** to leave the firmware alone. To rewrite it, select **Reinstall same firmware**, verify the target and backup, then select **Erase and reinstall**. For a different image, review the target and backup and select **Erase and install**. Review expires in 60 seconds. **Refresh review** compares the image again and clears previous confirmations.
5. The GCS requests a restart automatically after a verified write. Keep USB power connected throughout installation and restart. Flash verification and confirmation of the running firmware after restart are separate results. Enable USB auto-detection to reconnect. A controller that reports only the release type cannot confirm the exact prerelease build number.
6. If an update is interrupted, check the controller status first. Use **USB recovery** with a functioning serial bootloader to identify the device and review the package again. If the bootloader is missing, check the supported DFU models below. The app does not retry an erase automatically.

### RadioLink

The guided update recognizes compatible CrossFlight, CrossFlight-CE, CrossRace and CrossRace Pro serial bootloaders. Verify the printed model. Choose the vehicle and version. The app checks the downloaded APJ or a saved copy against a model-specific list. Only standard CrossFlight has older versions in this catalog. Changing versions may change settings or feature availability. Older bootloaders may need the manufacturer's upgrade process first. See the [compatibility notes](GCS-Engine/docs/FIRMWARE_COMPATIBILITY.md).

### Betaflight and INAV

**Calibration & Setup → Firmware → Betaflight & INAV** is an experimental USB DFU workflow for updates and reinstalls on supported STM32 F4/F7 boards. It requires recognizable installed firmware, a readable single-bank internal flash layout, a stable USB serial and a matching board-specific image. Blank or damaged boards enter the separate recovery flow below. External or protected flash, family conversions and unknown hardware are unsupported. This workflow does not add flight telemetry or tuning over MSP.

1. Save settings in the original configurator. Close that configurator, disconnect all vehicle links, remove propellers and disconnect the flight battery. Use the board maker's procedure to enter USB DFU mode. Connect just one controller by direct USB. A serial driver alone may not provide DFU access.
2. Choose **Identify and save backup**. The app reads flash and saves a private BIN file locally. Keep it secure. The version and target come from the installed firmware. Confirm both against the physical board.
3. Choose an exact target from recent stable [Betaflight](https://github.com/betaflight/betaflight/releases) or [INAV](https://github.com/iNavFlight/inav/releases) assets with published SHA-256 digests. For Betaflight, the **Betaflight Cloud Build** tab builds the selected target/release/options on the official build service, validates and caches the HEX in the offline library, then continues through the same review. For a saved image, select **Local HEX** and supply its independently trusted SHA-256. Generic processor builds are excluded.
4. The five-minute review requires the saved BIN, USB serial and explicit erase confirmation. A match also requires **Reinstall same firmware**. The app checks the full backup again and writes only sectors covered by the image. Keep USB power connected until readback finishes.
5. Release BOOT once DFU is active. The app requests an automatic restart after readback. Keep USB connected and confirm startup, firmware, calibration, outputs and failsafes in the original configurator. If writing or verification fails, keep the controller in DFU mode and use the manufacturer's recovery procedure. Physical validation of this workflow is pending.

### USB DFU recovery

**Experimental.** Open **Calibration & Setup → Firmware → USB recovery → Recover in USB DFU mode** with no live controller. The **Betaflight & INAV · DFU** button opens the same tool. See the [model and firmware table](GCS-Engine/docs/FIRMWARE_COMPATIBILITY.md#usb-dfu-recovery) before connecting. A shared STM32 USB ID does not identify a board. If you cannot verify the printed model, revision and processor, stop.

1. Remove propellers, disconnect the flight battery, close other configurators and disconnect all vehicle links. Follow the board maker's DFU boot procedure. Use direct USB power and connect only one controller. Windows DFU drivers and Linux USB permissions are separate from serial port access.
2. Select **Identify and save backup**. Keep the private BIN. An empty or damaged backup cannot restore missing settings. A recognized Betaflight or INAV installation stays on the standard update path. Keep existing ArduPilot, PX4 and RadioLink bootloaders on the guided serial path.
3. For a supported blank or damaged board choose the exact printed model and recovery firmware. Download the reviewed image or select an identical saved HEX. Firmware remnants must agree with the selection. Unsupported or conflicting evidence blocks writing.
4. Check the vehicle type, board, chip and target. Select the saved backup, type the USB serial and firmware target and confirm the erase. ArduPilot combined images require additional approval to install the bootloader on blank flash or to repeat an exact interrupted write. A normal APJ cannot be used here.
5. Release BOOT once DFU is active. Keep USB connected through readback and the automatic restart request. The ArduPilot startup check requires fresh telemetry on the same USB serial with the expected board, firmware and vehicle type. A changed serial can leave startup unconfirmed. Check Betaflight and INAV in their configurators. Verify setup, calibration, outputs and failsafes before restoring propulsion. If the write fails, leave the board in DFU and follow the manufacturer's recovery instructions.

### Peripheral firmware

Peripheral firmware has its own identification and review process. It supports the HM-TRP, RF50 and HB1060 SiK radio bootloaders and selected AP_Periph nodes on an isolated 1 Mbit/s SLCAN bus. It requires a unique adapter serial number. Do not use a telemetry link carrying vehicle traffic for maintenance. A firmware catalog entry alone cannot establish compatibility.

Local and packaged launches use Electron's per-user application data directory. The previous browser launcher stored data under %LOCALAPPDATA%\aerovhyn-gcs on Windows or the XDG data directory on Linux. Those files are left untouched. Browser preferences and saved trust are not automatically migrated. See [desktop setup](desktop/README.md) for Linux permissions and Windows driver installation.

## Automated verification

Use Node 24 with FFmpeg and FFprobe on PATH. Run these commands from the extracted project root in PowerShell or Bash. The integration and browser tests use a temporary database with USB discovery disabled. They require the backend and frontend builds from the preceding steps.

```sh
cd GCS-Engine
npm ci --include=dev --include=optional
npm run typecheck
npm test
npm run build
cd ../frontend
npm ci --include=dev --include=optional
npm run check
node --test ../scripts/client-integration.test.mjs
npx playwright install chromium --only-shell
npm run e2e
```

Frontend type checks cover the application, Vite configuration, unit tests and Chromium navigation test. Native USB, radio, calibration and firmware operations require separate hardware verification.

### Mission and bench checks

The planner separates planned home from the executable actions. When a WPL file begins with an ambiguous global waypoint, check its coordinates and choose home or first action. The home choice preserves its location in the draft and adjusts jump targets. Check existing missions from older releases before use. A clear requires a connected, trusted and disarmed controller with a fresh heartbeat. The engine checks the empty result by downloading it again.

The motor test banner stays available across tabs during the ArduPilot test window. A command acknowledgement alone cannot establish physical stop. Keep clear until the motor has stopped. The station displays flight command permissions separately from individual bench approvals.

To repeat the mission regression after building the engine, pass locally installed official Linux SITL binaries to the following command from GCS-Engine. It starts temporary simulator instances and does not arm or open serial links.

```sh
node simulations/mission-readback.mjs /path/to/arducopter /path/to/arduplane /path/to/ardurover
```

## Simulator checks

On Linux the following scripts require bubblewrap, a built engine, the PX4 SIH installation and official ArduPilot SITL binaries. Run from GCS-Engine. Each simulated flight runs in a separate network and device namespace. The link-loss script uses the matching Copter SITL default parameter file.

```sh
bash simulations/px4-mission.sh /path/to/px4 /path/to/arducopter
bash simulations/motor-sitl.sh /path/to/arducopter /path/to/px4
bash simulations/px4-autotune-sitl.sh /path/to/px4
bash simulations/link-loss-sitl.sh /path/to/px4 /path/to/arducopter /path/to/copter.parm
```

Closing a UI connection leaves the running engine sending heartbeats. The link-loss script tests that case separately from cutting the simulated link and stopping the engine. Its Land actions are applied only inside disposable simulator instances. Always review the actual vehicle’s configured failsafe actions independently.
