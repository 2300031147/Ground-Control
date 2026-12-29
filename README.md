# Aerovhyn GCS 0.1.11

These x64 desktop builds use [source commit 594eb18](https://github.com/2300031147/Ground-Control/commit/594eb189b6d2ddab7d45c89da9cb1a806070d008). This update fixes 25 desktop build dependency advisories and improves PX4 waypoint selection immediately after mission upload.

- **Windows** — Download the portable EXE. The executable is unsigned.
- **Linux** — Download the AppImage and enable execution with `chmod +x Aerovhyn-GCS-0.1.11-linux-x64.AppImage`.
- **Verification** — Download both binaries and SHA256SUMS.txt into one folder and run `sha256sum -c SHA256SUMS.txt` on Linux. On Windows, compare the output of `Get-FileHash .\Aerovhyn-GCS-0.1.11-windows-x64.exe` with the Windows entry in SHA256SUMS.txt.

The Linux AppImage and Windows EXE under Wine passed startup checks. PX4 and ArduPilot simulator tests passed. Native Windows and physical flight-controller operation still need bench testing.
