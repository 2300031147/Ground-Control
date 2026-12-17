# Automated Test Plan

## Test Categories (`tests/`)
1. **Unit (`tests/unit/`)**: Core lifecycle, scheduler, event bus backpressure/isolation, ring buffer, CRC-16/CRC_EXTRA, MAVLink 1/2 parser & encoder (extensions, unknown IDs, partial frames, sequence tracking, packet loss, signing), dialects, firmware adapters, telemetry normalization (missing vs zero vs stale), calibration state machine, parameter encoding/backups/diff, diagnostics, storage migrations, security policies.
2. **Integration (`tests/integration/`)**: UDP loopback, TCP loopback, SerialPortMock transport, reconnect recovery, full microservice roundtrips (heartbeat, commands, params, missions, timesync, MAVFTP, logs), recording & isolated playback, CLI commands.
3. **Simulation (`tests/simulation/`)**: Multi-vehicle ArduPilot + PX4 deterministic mock vehicles (including duplicate system IDs on distinct links), telemetry subscription scheduling, calibration workflows, SITL-compatible UDP/TCP harness tests.
4. **Regression (`tests/regression/`)**: Protocol edge cases, gap parameter recovery, negative command ACKs, stale heartbeat recovery, playback isolation (verifying zero bytes written to live links).
5. **Security (`tests/security/`)**: Fuzz/malformed MAVLink frames, oversized payloads, unauthorized state-changing commands/parameter writes, untrusted vehicle blocking, signing key tamper/rejection, queue flood protection.
6. **Performance (`tests/performance/`)**: Sustained multi-vehicle telemetry throughput, slow consumer isolation, recording write batching, memory stability.
