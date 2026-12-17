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
- `radio`: RC min/max/trim capture & verification workflow (`RC_CHANNELS` capture + parameter write confirmation).
