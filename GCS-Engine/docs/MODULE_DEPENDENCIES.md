# Module Dependencies

```mermaid
flowchart TD
    models["src/models (domain types, errors, units)"]
    utilities["src/utilities (CRC, ring buffer, time, logger)"]
    security["src/security (validation, authz, trust, key store)"]
    core["src/core (lifecycle, registry, scheduler, events, config)"]
    transport["src/transport (serial, udp, tcp)"]
    protocol["src/protocol (generated, dialects, parser, encoder, signing, routing)"]
    microservices["src/microservices (heartbeat, commands, params, missions, timesync, files, logs)"]
    firmware["src/firmware (interfaces, ardupilot, px4, generic)"]
    vehicle["src/vehicle (registry, sessions, state, capabilities)"]
    storage["src/storage (database, migrations, repositories)"]
    services["src/services (telemetry, calibration, params, commands, diagnostics, missions, recording, playback, analytics)"]
    api["src/api (typed service facade)"]
    cli["src/cli (developer CLI)"]

    cli --> api
    api --> services
    api --> core
    api --> security
    services --> vehicle
    services --> firmware
    services --> microservices
    services --> storage
    services --> core
    vehicle --> firmware
    vehicle --> protocol
    microservices --> protocol
    microservices --> security
    protocol --> transport
    protocol --> utilities
    core --> utilities
    core --> security
    firmware --> models
    microservices --> models
    vehicle --> models
    services --> models
    storage --> models
    transport --> utilities
```

No circular imports exist across layers; enforced via TypeScript project structure and unit dependency checks.
