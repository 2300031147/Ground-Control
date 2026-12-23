# Aerovhyn GCS for Windows and Linux

Use Node.js 24 LTS with npm. Extract the project into a writable local folder. Internet access is needed on first launch to install dependencies. Do not copy node_modules from another machine.

- On Windows, double click **start-local.cmd**.
- On Linux, run **bash start-local.sh**.

The launcher builds the current frontend and backend and opens the same Electron application used in the EXE and AppImage. Leave the terminal open until you close the desktop window. Close any running copy before launching updated source. The local API uses a private loopback port and a fresh token.

For a hardware-free startup check, run `bash start-local.sh --smoke-test` or `.\start-local.cmd --smoke-test`. The check uses a temporary profile, disables USB discovery and driver setup, verifies that the UI connects and exits automatically.

## Auto-connect

1. Close other ground stations and serial monitors. Use a data-capable USB cable or a paired telemetry radio.
2. Look in Connections for the port and heartbeat status. Enable automatic USB and radio discovery if disabled. A radio without a powered paired controller cannot report a vehicle.
3. If no port appears on Windows, check Device Manager under Ports (COM & LPT). Check the board manufacturer's driver instructions. On Linux check the device permissions and serial group membership. Do not run the GCS as administrator or root to bypass permission errors.

## Firmware

Open Calibration & Setup → Firmware. The GCS uses the controller version message and hardware catalogue to recommend a board and vehicle. Confirm the model and build variant. When several models share an ID, choose the exact model from the list. A local package remains available for unlisted hardware.

The GCS never starts flashing automatically. Back up parameters and verify the expected package digest from a trusted source. Use direct USB bootloader mode with stable power, propellers removed and flight links disconnected. A telemetry radio can identify an aircraft but cannot install its firmware. USB recovery requires a functioning compatible serial bootloader.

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
