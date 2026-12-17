# GCS-Engine Architecture

## 1. Layered Architecture Overview

```mermaid
flowchart TB
    API["Public Backend API & CLI (src/api, src/cli)"]
    CORE["Core Engine: Lifecycle, Registry, Scheduler, Typed EventBus, Config (src/core)"]
    SERVICES["Domain Services: Telemetry, Calibration, Parameters, Commands, Diagnostics, Missions, Recording, Playback, Analytics (src/services)"]
    FIRMWARE["Firmware Adapters: ArduPilot | PX4 | Generic MAVLink (src/firmware)"]
    VEHICLE["Vehicle Sessions & State Containers (src/vehicle)"]
    MICRO["MAVLink Microservices: Heartbeat, Commands, Params, Missions, Timesync, Files, Logs (src/microservices)"]
    PROTO["MAVLink Protocol Engine: Framing, Parser, Encoder, Dialects, Signing, Routing (src/protocol)"]
    TRANS["Transport Engine: Serial/USB | UDP | TCP (src/transport)"]
    STORE["Storage & Security: SQLite Migrations, Repositories, Auth/Trust/Validation (src/storage, src/security)"]

    API --> CORE
    API --> SERVICES
    CORE --> SERVICES
    SERVICES --> VEHICLE
    SERVICES --> FIRMWARE
    SERVICES --> MICRO
    SERVICES --> STORE
    VEHICLE --> FIRMWARE
    MICRO --> PROTO
    PROTO --> TRANS
    CORE --> STORE
    API --> STORE
```

## 2. Architectural Invariants
1. **Strict Layering**: Higher-level domain services never touch sockets or serial handles directly. All I/O traverses `Transport -> Protocol -> Microservices/Vehicle -> Domain Services`.
2. **Session Isolation**: Every vehicle session is uniquely keyed by `VehicleKey = "${linkId}:${systemId}:${componentId}"`. No global mutable vehicle state exists.
3. **Protocol/Domain Separation**: Wire MAVLink packets live in `src/protocol/`; normalized domain measurements with timestamps, units, validity, freshness, and quality live in `src/models/` and `src/vehicle/state/`.
4. **No Circular Dependencies**: Dependency direction is strictly top-down with shared contracts in `src/models/` and `src/core/events/`.
5. **Commercial Extensibility**: `ServiceRegistry` supports registering optional extension/analytics modules without touching core flight/telemetry paths.
