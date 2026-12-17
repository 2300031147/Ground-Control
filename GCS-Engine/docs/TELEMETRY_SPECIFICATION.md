# Telemetry Specification

## 1. Normalized Measurement Contract
Every normalized measurement (`NormalizedMeasurement<T>`) carries:
- `vehicleKey`: `string` (`linkId:systemId:componentId`)
- `componentId`: `number`
- `instance`: `number` (e.g., IMU 0/1/2, GPS 0/1, Battery 0/1)
- `sourceMessage`: `string` (MAVLink message name)
- `sourceTimestampMs`: `number | null` (from `time_boot_ms` / `time_usec` when present)
- `receivedAtMs`: `number` (monotonic/epoch receipt time)
- `units`: `string` (SI / explicit aviation units: `rad`, `deg`, `rad/s`, `m/s`, `m`, `degE7`, `hPa`, `degC`, `m/s^2`, `V`, `A`, `mAh`, `%`)
- `quality`: `'raw' | 'filtered' | 'estimated'`
- `validity`: `'valid' | 'invalid' | 'missing'`
- `freshness`: `'current' | 'stale' | 'missing'`
- `value`: `T | null`

## 2. Explicit Missing vs. Zero vs. Stale Semantics
- **Missing**: Field was never received or firmware sent sentinel (e.g. `UINT16_MAX` / `INT16_MAX` / `NaN` for unavailable GPS accuracy or battery temperature) -> `validity: 'missing'`, `value: null`. Never coerced to `0`.
- **Stale**: `now - receivedAtMs > staleThresholdMs` (default 3000ms for flight telemetry, 5000ms for diagnostics) -> `freshness: 'stale'`, `TelemetryStale` event emitted.
- **Units Normalization**:
  - `ATTITUDE`: `rad` (`roll`, `pitch`, `yaw`), `rad/s` (`rollspeed`, etc.), also derived `deg` helpers.
  - `GLOBAL_POSITION_INT`: `lat/lon` converted to `deg` (`1e-7`), `alt/relative_alt` converted `mm -> m`, `vx/vy/vz` `cm/s -> m/s`, `hdg` `cdeg -> deg` (`UINT16_MAX` -> `null`).
  - `SCALED_IMU*`: `mG -> m/s^2` (`* 9.80665 / 1000`), `mrad/s -> rad/s`, `mgauss -> gauss`.
  - `HIGHRES_IMU`: native `m/s^2`, `rad/s`, `gauss`, `hPa`, `degC`.
  - `BATTERY_STATUS`: `mV -> V`, `cA -> A` (`-1` -> `null`), `cdegC -> degC` (`INT16_MAX` -> `null`).
