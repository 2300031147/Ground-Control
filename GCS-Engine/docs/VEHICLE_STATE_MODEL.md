# Vehicle State Model

## 1. Vehicle Identity & Session Isolation
```
VehicleKey = "${linkId}:${systemId}:${componentId}"
```
- Two vehicles both using `systemId = 1` on `udp-1` and `serial-1` have distinct keys (`udp-1:1:1` vs `serial-1:1:1`), separate `VehicleSession` instances, separate telemetry caches, separate parameter stores, and separate command queues.

## 2. Vehicle Lifecycle State Machine
```mermaid
stateDiagram-v2
    [*] --> Discovered : first HEARTBEAT
    Discovered --> Connecting : version/params probe
    Connecting --> Connected : active heartbeats
    Connected --> Stale : heartbeat age > staleMs
    Stale --> Connected : HEARTBEAT received
    Stale --> Disconnected : heartbeat age > disconnectMs
    Connected --> Disconnected : link closed
    Disconnected --> Connected : HEARTBEAT on reconnect
```

## 3. State Domains
- `identity`: `vehicleKey`, `linkId`, `systemId`, `componentId`, `autopilot`, `vehicleType`, `firmwareVersion`, `capabilities`, `trusted`.
- `connection`: `status`, `firstSeenAtMs`, `lastHeartbeatAtMs`, `heartbeatAgeMs`, `mavlinkVersion`, `packetLossPct`, `rxPackets`, `txPackets`.
- `flight`: `armed`, `modeCode`, `modeName`, `systemStatus`, `landedState`, `attitude`, `quaternion`, `positionGlobal`, `positionLocal`, `vfrHud`, `homePosition`, `distanceFromHomeM`, `flightDurationMs`.
- `gps`: map of GPS instances (`0`, `1`) with `fixType`, `satellites`, `hdop`, `vdop`, `hAccM`, `vAccM`, `rtkStatus`, `freshness`.
- `sensors`: maps of IMU instances, barometer instances, vibration, clipping counters, sensor present/enabled/healthy bitmasks.
- `estimator`: `ekfFlags`, `velRatio`, `posHorizRatio`, `posVertRatio`, `magRatio`, `haglRatio`, `tasRatio`, `posHorizAccuracyM`, `posVertAccuracyM`, `source` (`ardupilot_ekf` | `px4_estimator`).
- `electrical`: battery instances (`voltages`, `currentA`, `consumedMah`, `remainingPct`, `temperatureC`), `powerStatus`, `escTelemetry`, `rpm`.
- `rcAndRadio`: `rcChannels`, `radioStatus`.
