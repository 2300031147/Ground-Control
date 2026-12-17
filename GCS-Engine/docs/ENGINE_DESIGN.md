# Engine Design

## 1. Core Engine Composition (`src/core/`)
The central engine (`GcsEngine` in `src/core/lifecycle/`) is a thin composition root—not a monolithic god class—coordinating modular, replaceable services:
- `ServiceRegistry` (`src/core/registry/`): Dependency injection container and health status tracker for core and optional commercial extension services.
- `TypedEventBus` (`src/core/events/`): Bounded per-subscriber async/sync event dispatch with listener isolation (errors in one listener never crash the engine or other listeners), backpressure drop counters, and `AbortSignal` / unsubscribe cleanup.
- `TaskScheduler` (`src/core/scheduler/`): Bounded periodic tasks and cancellable timers with deterministic teardown on shutdown.
- `ConfigManager` (`src/core/configuration/`): Zod-validated engine, transport, security, rate-limiting, and storage configuration.

## 2. Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> Stopped
    Stopped --> Starting : start()
    Starting --> Running : storage + transports + services ready
    Starting --> Error : init failure
    Running --> Stopping : stop()
    Error --> Stopping : stop()
    Stopping --> Stopped : links closed, queues drained, DB closed
```

## 3. Error Propagation & Cancellation
- All public async API methods accept optional `AbortSignal` and enforce bounded timeouts.
- Errors use typed `GcsError` codes (`TRANSPORT_ERROR`, `PROTOCOL_ERROR`, `TIMEOUT`, `CANCELLED`, `UNAUTHORIZED`, `PRECONDITION_FAILED`, `UNSUPPORTED`, `VALIDATION_ERROR`, `VEHICLE_NOT_FOUND`, `COMMAND_REJECTED`, `STORAGE_ERROR`).
