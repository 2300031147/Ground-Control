# Calibration Specification

## 1. Orchestration Principle
The GCS does **not** re-implement flight-controller calibration math; it orchestrates firmware calibration state machines safely.

## 2. Explicit State Machine
```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> PreconditionChecking : startCalibration()
    PreconditionChecking --> Unsupported : adapter reports unsupported
    PreconditionChecking --> Failed : armed / disconnected / safety fail
    PreconditionChecking --> Starting : preconditions pass
    Starting --> WaitingForFirmwareResponse : command sent
    WaitingForFirmwareResponse --> WaitingForOperatorConfirmation : firmware requests orientation/step
    WaitingForFirmwareResponse --> InProgress : progress report received
    WaitingForOperatorConfirmation --> WaitingForFirmwareResponse : operatorConfirm()
    InProgress --> AwaitingVerification : firmware reports success
    AwaitingVerification --> Completed : verification / accept passes
    WaitingForFirmwareResponse --> Failed : timeout / negative ACK / firmware failure
    InProgress --> Failed : timeout / interruption / failure
    Starting --> Cancelled : cancel()
    WaitingForFirmwareResponse --> Cancelled : cancel()
    WaitingForOperatorConfirmation --> Cancelled : cancel()
    InProgress --> Cancelled : cancel()
```

## 3. Supported Calibration Types & Hardware Validation Notes
- `accelerometer`: 6-position ArduPilot (`MAV_CMD_PREFLIGHT_CALIBRATION(p5=1)` + `MAV_CMD_ACCELCAL_VEHICLE_POS`) & PX4 (`p5=1` + `STATUSTEXT`). **Requires controlled hardware/SITL validation for physical 6-axis orientation transitions.**
- `gyroscope`: Stationary `MAV_CMD_PREFLIGHT_CALIBRATION(p1=1)`.
- `compass`: ArduPilot `MAV_CMD_DO_START_MAG_CAL` -> `MAG_CAL_PROGRESS` -> `MAG_CAL_REPORT` -> `ACCEPT`/`CANCEL`; PX4 `MAV_CMD_PREFLIGHT_CALIBRATION(p2=1)`. **Full rotation requires physical hardware or SITL mag model.**
- `level_horizon`: `MAV_CMD_PREFLIGHT_CALIBRATION(p5=2)`.
- `barometer`: `MAV_CMD_PREFLIGHT_CALIBRATION(p3=1)`.
- `airspeed`: `MAV_CMD_PREFLIGHT_CALIBRATION(p6=2)`.
- `simple_accelerometer` requests the ArduPilot single-position routine. PX4 advertises this as unsupported.
- `radio` records per-channel extrema, last samples and counts. Confirming finishes capture only. Explicit selection and a separate parameter preview and apply are required to persist endpoints and optional trim. The operator must check the physical range, assigned channels and direction. The engine cannot infer these from movement alone.

An active session requires a connected, disarmed vehicle. Session timeouts default to 120 seconds. For ArduPilot compasses use `reviewCompass: true` to require review before acceptance. Without this flag the original autosave behavior remains enabled. The bit mask selects sensors. Zero delegates selection to firmware. All selected reports must arrive. PX4 sessions wait for matching terminal calibration text. A session marked cancelled describes the local workflow. Inspect acknowledgements and verify the vehicle state before starting again. Hardware behavior has not been verified on a physical FC.
