# Data Flow & Packet Processing Pipeline

## 1. Inbound Telemetry Pipeline

```mermaid
flowchart LR
    RAW["Transport Link Bytes (Serial/UDP/TCP)"] --> BUF["Bounded Ring/Chunk Buffer"]
    BUF --> PARSE["MAVLink 1/2 Incremental Parser (CRC-16, CRC_EXTRA, Signing)"]
    PARSE -->|Valid Frame| TAP["Raw Packet Tap (Recording / Diagnostics)"]
    PARSE -->|Malformed / Bad CRC| SEC["Security & Drop Metrics"]
    TAP --> ROUTE["Session Router (linkId + sysId + compId)"]
    ROUTE --> MICRO["Microservice Dispatch (ACK, PARAM_VALUE, MISSION_*, LOG_*)"]
    ROUTE --> NORM["Telemetry Normalizer (Units, Quality, Timestamp)"]
    NORM --> STATE["Isolated VehicleState Container"]
    STATE --> EV["Typed EventBus (TelemetryUpdated, VehicleStateUpdated)"]
    STATE --> DIAG["Diagnostics Evaluator"]
    TAP --> REC["Async Batched Flight Log Writer"]
```

## 2. Outbound Command & Transaction Pipeline

```mermaid
flowchart LR
    REQ["API / CLI Request"] --> VAL["Zod Schema & Authorization Check"]
    VAL --> CAP["Firmware Adapter & Capability Check"]
    CAP --> TX["Command / Parameter / Mission Transaction Manager"]
    TX --> ENC["MAVLink Encoder (+ Optional MAVLink 2 Signing)"]
    ENC --> SCHED["Link Scheduler & Sequence Counter"]
    SCHED --> TRANS["Target Link Transport"]
```
