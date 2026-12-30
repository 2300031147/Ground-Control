# Aerovhyn GCS desktop preview

Use the x64 portable EXE on Windows or the x64 AppImage on Linux. Both include Electron, the production UI, the local engine and serial bindings. No separate server or Node installation is required to launch. These are unsigned test builds. FFmpeg and FFprobe are external tools for media features.

On Linux use the following commands from the download directory.

```sh
chmod +x Aerovhyn-GCS-0.1.18-linux-x64.AppImage
./Aerovhyn-GCS-0.1.18-linux-x64.AppImage
```

If FUSE mounting is unavailable, launch with the built-in extraction flag.

```sh
./Aerovhyn-GCS-0.1.18-linux-x64.AppImage --appimage-extract-and-run
```

Desktop data is stored in Electron's per-user app directory. The bundled API listens on loopback with a fresh token and port per launch. The app restores the bundled API connection on every startup. Flight control commands and bench outputs default to disabled as in the standalone server.

## Windows Docker development

With both services in Docker, open [localhost:5173](http://localhost:5173) in Chrome or Edge. Choose **Scan for FC** and select the Windows COM port. Keep the tab open. The browser handles the selected port and the engine stays in Docker.

For automatic Windows discovery, run **start-docker-windows.cmd** from the repository root on Windows with Node.js 24 and Docker Desktop running. It opens [the Windows development UI](http://127.0.0.1:5174). The launcher uses a separate Compose project, a loopback-only UI, a fresh API token and a native host engine. Keep the terminal open.

**Scan for FC** appears above vehicle search and in Connections. USB discovery stays on Windows, including when the controller is disconnected and plugged in again. Unknown devices need confirmation before probing. Use **start-local.cmd** for the full Electron app and Windows driver prompts. [Setup and troubleshooting](../START-HERE.md#windows-development-with-docker-desktop)

The development database lives at `GCS-Engine/data/windows-dev.sqlite`. Flight commands and bench outputs are disabled in this mode. Do not expose the development server or its runtime environment to other machines. Stop it with Ctrl+C when finished.

## Build

On Linux x64 with Node 24.15 or later in the 24.x line, npm and Wine, run from the repository root.

```sh
npm --prefix frontend ci --include=dev --include=optional
npm --prefix GCS-Engine ci --include=dev --include=optional
cd desktop
npm ci --ignore-scripts
node --test ../scripts/packaging.test.mjs
npm run build
```

Outputs are in desktop/artifacts. The packaging hook copies production dependencies including the vendor's Windows and Linux native serial bindings outside the Electron archive.

Electron Builder 26.18 still requests older versions of tar, minimatch and semver. The desktop overrides keep the legacy minimatch API for consumers on v3 and v5. Keep node-gyp 13 with tar 8 because the streaming extraction API changed. When updating Electron Builder, review the overrides and run the packaging tests before building both targets.

## Smoke test

Pass `--smoke-test` to either executable. This starts a temporary profile with discovery disabled for the API, loads the serial binding and checks the UI connection to the bundled engine. It exits after the check. Review the latest lines in aerovhyn-test.log in the operating system's temporary directory for `PASS UI connected`. This does not verify physical serial I/O or flight functions.

## Linux USB access

Open the AppImage and plug in the controller. If automatic discovery reports permission denied, the focused app offers setup once per port per launch. To reopen the prompt, use Connections → Set up USB access.

- **Set up once** adds the current user to the detected serial group (dialout or uucp) with administrator approval. This gives all applications running under that account access to devices managed by the group. Sign out completely and sign back in for Linux to apply the membership.
- **Until unplugged** grants access to the selected device for the current user through setfacl.
- **Cancel** leaves permissions unchanged.

The permanent option requires Linux group read/write permissions, getent, id, pkexec, an authentication agent and usermod. It is unavailable on systems with other device groups. The app itself always runs as the desktop user. Automatic connection requires an accessible serial port and a valid autopilot heartbeat.

## Windows USB detection

The Windows desktop app checks for missing drivers at startup and after device changes. Keep the controller plugged in. Windows normally handles USB serial automatically. If Windows reports Code 28 for a known controller USB ID, choose **Find and install driver** and approve the Windows administrator prompt. The app checks Windows Update for an applicable exact hardware match with an accepted license and no interactive installer. It leaves unrelated drivers alone and does not reboot the PC.

The check needs Windows PowerShell, CIM, an accessible update service and permission to install drivers. Unknown devices, driver errors other than Code 28, and vendor-only packages may require Device Manager or the manufacturer's installer. An assigned COM port and a valid controller heartbeat are still required. For managed PCs, contact the administrator if policy blocks installation.

Run the desktop tests using Node and PowerShell. They substitute test devices and a mock update service, without installing a driver.

```powershell
node --test desktop/windows-driver.test.cjs
./desktop/windows-driver.test.ps1
```

## Release consistency

Use the same package version in the frontend, engine and desktop manifests and lockfiles. Run the desktop build from a stable workspace. It checks the packaged renderer and engine, creates a versioned source ZIP, updates the unversioned copies and generates both SHA-256 lists. To verify an existing release against the workspace, run `node scripts/release.mjs` from the repository root. Application Settings → General displays all three versions.

## RadioLink firmware

Open Calibration & Setup → Firmware with one controller directly connected by USB. Export a parameter backup, remove propellers and disconnect the flight battery. Confirm the model printed on the case. The guided update checks online and saved RadioLink APJs for CrossFlight, CrossFlight-CE, CrossRace and CrossRace Pro. Older releases for the original CrossFlight require an extra confirmation. Keep USB connected through the restart check.

Check the official [CrossFlight](https://www.radiolink.com/crossflight_firmware) or [CrossFlight-CE](https://www.radiolink.com/crossflightce_firmware) instructions first. Older CrossFlight bootloaders may require RadioLink’s own upgrade procedure. Aerovhyn does not replace bootloaders. Physical validation of the new packages is pending.

## USB DFU recovery and updates

Use **Firmware → USB recovery → Recover in USB DFU mode** with a supported blank or damaged board, **PX4 & RadioLink bootloader recovery** for missing bootloaders (STM32 DFU for PX4 and CrossRace-Pro H743; guided manufacturer recovery for HC32F4A0 CrossFlight/CrossRace), or **Betaflight & INAV · DFU** for same-target updates. The desktop app includes an automatic DFU driver/permission helper:
- **Linux** (`desktop/dfu-access.cjs`): detects permission failures on STM32 DFU (`0483:df11`) and supported flight controllers separately from missing hardware, monitors arrivals automatically, grants temporary `setfacl` access on `/dev/bus/usb/<bus>/<dev>`, or installs narrowly scoped `/etc/udev/rules.d/70-aerovhyn-dfu.rules` rules (loaded before `73-seat-late.rules` with exact VID:PID pairs and `TAG+="uaccess"`) via `pkexec` + `udevadm`, reloads rules, and rescans automatically. Serial (`/dev/ttyACM*`, `/dev/ttyUSB*`) permissions and telemetry radio detection are unchanged. Works identically in both the AppImage and local Electron launcher.
- **Windows** (`desktop/windows-driver.cjs` / `windows-driver.ps1`): monitors `WM_DEVICECHANGE` for `0483:df11` DFU arrivals, identifies missing (Code 28), incompatible (`STTub30`, `libusb0`, `libusbK`, etc.), reboot-required (Code 14), and hardware/signature errors, runs an un-elevated Windows Update pre-check before requesting administrator approval, restricts driver updates strictly to the selected compatible device instance, automatically rescans after installation, pushes live status updates to the renderer, and shows actionable guided WinUSB setup instructions when no unattended signed match is offered. Serial and telemetry drivers are never modified.

The desktop USB picker is restricted to the main app window and the selected DFU device. The app checks the board target, package and saved backup before writing. Release BOOT once DFU is active and keep USB connected for automatic restart after readback. See the [workflow and hardware restrictions](../START-HERE.md#usb-dfu-recovery). These builds have not been verified on physical DFU hardware.
