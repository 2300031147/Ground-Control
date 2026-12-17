# MAVLink Microservices Specification

## 1. Common Transaction Rules
- Every microservice transaction uses explicit `(linkId, targetSystem, targetComponent)`.
- All transactions hold bounded timeouts, `AbortSignal` cancellation, deterministic state transitions, and immediate failure on link disconnect or vehicle removal.
- State-changing commands NEVER auto-retry blindly if outcome is ambiguous; only read-only idempotent queries or explicit `MISSION_REQUEST_INT` retries occur up to bounded limits.

## 2. Microservices
1. **Heartbeat (`src/microservices/heartbeat/`)**: Emits GCS heartbeat (`MAV_TYPE_GCS = 6`, `MAV_AUTOPILOT_INVALID = 8`), tracks inbound heartbeats, detects stale thresholds (default 3.5s warning, 6s disconnected).
2. **Command (`src/microservices/commands/`)**:
   ```mermaid
   stateDiagram-v2
       [*] --> Pending
       Pending --> Sent : encode & write
       Sent --> InProgress : COMMAND_ACK(IN_PROGRESS)
       Sent --> Succeeded : COMMAND_ACK(ACCEPTED)
       InProgress --> Succeeded : COMMAND_ACK(ACCEPTED)
       Sent --> Failed : COMMAND_ACK(DENIED/FAILED/UNSUPPORTED/REJECTED)
       Sent --> TimedOut : timeout elapsed
       Sent --> Cancelled : AbortSignal / COMMAND_CANCEL
   ```
3. **Parameter (`src/microservices/parameters/`)**: Full sync via `PARAM_REQUEST_LIST`, per-index gap recovery via `PARAM_REQUEST_READ`, verified writes via `PARAM_SET` -> matching `PARAM_VALUE` confirmation, plus `PARAM_EXT_*` support.
4. **Mission (`src/microservices/missions/`)**: Upload (`MISSION_COUNT` -> `MISSION_REQUEST_INT` loop -> `MISSION_ACK`), Download (`MISSION_REQUEST_LIST` -> `MISSION_COUNT` -> `MISSION_REQUEST_INT` loop -> `MISSION_ACK`), Clear (`MISSION_CLEAR_ALL`), SetCurrent. Supports `mission_type` (Mission=0, Fence=1, Rally=2).
5. **Timesync (`src/microservices/timesync/`)**: `TIMESYNC` ping/pong offset & RTT estimation.
6. **Files (`src/microservices/files/`)**: MAVFTP session framing over `FILE_TRANSFER_PROTOCOL` (msg 110) supporting OpenFileRO, ReadFile, ListDirectory, TerminateSession, ResetSessions.
7. **Logs (`src/microservices/logs/`)**: `LOG_REQUEST_LIST` -> `LOG_ENTRY`, `LOG_REQUEST_DATA` chunked assembly with gap recovery -> `LOG_DATA`, `LOG_REQUEST_END`, `LOG_ERASE`.
