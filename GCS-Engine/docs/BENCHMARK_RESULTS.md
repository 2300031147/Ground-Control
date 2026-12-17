# Benchmark Results

Executed via `npm run benchmark` (`tsx benchmarks/run-benchmarks.ts`).

## Environment
- **Node.js**: `v24.22.3`
- **OS / Arch**: `linux` / `x64`
- **CPU**: `13th Gen Intel(R) Core(TM) i5-13450HX` (16 logical CPUs)
- **Timestamp**: `2026-12-17T09:20:14.226Z`

## Measured Results
| Benchmark | Metric | Measured Value |
|---|---|---|
| MAVLink 2 Parser Throughput (`ATTITUDE`, 100,000 frames) | Elapsed Time | `187.03 ms` |
| MAVLink 2 Parser Throughput | Parse Rate | `534,660 packets/sec` |
| Single Simulated Vehicle (TCP, 100 Hz tick, ~1s) | Discovered Vehicles | `1` |
| Single Simulated Vehicle (TCP, 100 Hz tick, ~1s) | Recorded `.tlog` Packets / Bytes | `469 packets` / `20,498 B` |
| Single Simulated Vehicle (TCP, 100 Hz tick, ~1s) | Telemetry Events / CPU (User/Sys) | `449 events` / `82.47 ms` user, `14.21 ms` sys |
| Single Simulated Vehicle (TCP, 100 Hz tick, ~1s) | Heap Delta / RSS | `-0.37 MB` / `125.14 MB` |
| 4 Concurrent Simulated Vehicles (TCP, 100 Hz tick each, ~1s) | Discovered Vehicles | `4` |
| 4 Concurrent Simulated Vehicles (TCP, 100 Hz tick each, ~1s) | Recorded `.tlog` Packets / Bytes | `1,886 packets` / `82,417 B` |
| 4 Concurrent Simulated Vehicles (TCP, 100 Hz tick each, ~1s) | Telemetry Events / CPU (User/Sys) | `1,806 events` / `128.79 ms` user, `23.82 ms` sys |
| 4 Concurrent Simulated Vehicles (TCP, 100 Hz tick each, ~1s) | Heap Delta / RSS | `+4.48 MB` / `128.72 MB` |
