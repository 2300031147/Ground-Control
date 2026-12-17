# GCS-Engine Agent & Engineering Rules

1. **Backend-Only Scope**: Do NOT create, install, initialize, or configure Electron, React, HTML/CSS UI, GUI components, or Electron IPC. Frontend/Electron development requires explicit separate authorization (`"Start frontend development."` or `"Start Electron development."`).
2. **Clean-Room Intellectual Property Policy**:
   - Never read, copy, translate, port, or adapt Mission Planner or QGroundControl source code.
   - Reference repositories (`../MissionPlanner-master.zip`, `../qgroundcontrol-master.zip`, `../mavlink-master.zip`) are read-only and must never be modified or overwritten.
   - Only use official MAVLink XML message definitions (`third-party/mavlink/`) and public protocol documentation.
   - Only use permissive dependencies (MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0, ISC, Unlicense/public domain). Never introduce GPL/LGPL runtime dependencies without explicit authorization.
3. **Architecture & Safety**:
   - Follow the modular layered directory structure under `src/`.
   - Keep protocol structures separate from normalized domain models.
   - Each vehicle session is isolated by link + system/component identity.
   - Never fabricate telemetry, suppress critical warnings, or send unrequested flight-control/arming commands.
   - Run `npm run typecheck` and `npm test` after every phase.
