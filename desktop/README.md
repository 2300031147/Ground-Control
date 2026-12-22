# Aerovhyn GCS desktop preview

Use the x64 portable EXE on Windows or the x64 AppImage on Linux. Both include Electron, the production UI, the local engine and serial bindings. No separate server or Node installation is required to launch. These are unsigned test builds. FFmpeg and FFprobe are external tools for media features.

On Linux use the following commands from the download directory.

```sh
chmod +x Aerovhyn-GCS-0.1.3-linux-x64.AppImage
./Aerovhyn-GCS-0.1.3-linux-x64.AppImage
```

If FUSE mounting is unavailable, launch with the built-in extraction flag.

```sh
./Aerovhyn-GCS-0.1.3-linux-x64.AppImage --appimage-extract-and-run
```

Desktop data is stored in Electron's per-user app directory. The bundled API listens on loopback with a fresh token and port per launch. The app restores the bundled API connection on every startup. Flight control commands and bench outputs default to disabled as in the standalone server.

## Build

On Linux x64 with Node 24, npm and Wine, run from the repository root.

```sh
npm --prefix frontend ci --include=dev --include=optional
npm --prefix GCS-Engine ci --include=dev --include=optional
cd desktop
npm ci --ignore-scripts
npm run build
```

Outputs are in desktop/artifacts. The packaging hook copies production dependencies including the vendor's Windows and Linux native serial bindings outside the Electron archive.

## Smoke test

Pass `--smoke-test` to either executable. This starts a temporary profile with discovery disabled for the API, loads the serial binding and checks the UI connection to the bundled engine. It exits after the check. Review the latest lines in aerovhyn-test.log in the operating system's temporary directory for `PASS UI connected`. This does not verify physical serial I/O or flight functions.
