# Security Specification

## Threat Model & Controls
1. **Untrusted Wire Data**: All incoming transport bytes are parsed through bounded buffers (max frame 280 bytes, max parser buffer 64 KiB) with strict length, magic byte, X.25 CRC-16, and `CRC_EXTRA` checks. Malformed packets are dropped, counted, and logged without throwing uncaught exceptions.
2. **Untrusted Vehicle Discovery**: Discovered vehicles start with `trusted = false` unless explicitly configured in allowlist or marked trusted via `VehicleService.trustVehicle()`. State-changing operations require both explicit `AuthorizationContext` (`authorized: true`, `actor`) and trusted vehicle policy (when strict trust is enabled).
3. **Command Authorization & Safety**:
   - Arbitrary raw command passthrough is blocked; `CommandService` validates against an explicit command policy (`readOnly` vs `stateChanging` vs `safetyCritical`).
   - Physical flight control / arming commands (`MAV_CMD_COMPONENT_ARM_DISARM`, `MAV_CMD_NAV_TAKEOFF`, etc.) are blocked when `safetyPolicy.allowFlightControlCommands === false` (default in dev/test).
4. **MAVLink 2 Packet Signing**: Supports SHA-256 48-bit signatures (`incompat_flags & 0x01`), link-scoped key storage (keys never logged or serialized to plaintext backups/events), timestamp monotonicity checks, and optional unsigned-frame rejection for signed links.
5. **Resource Exhaustion Protection**: Bounded event queues, bounded recording write batches, rate-limited MAVLink stream requests, and strict Zod validation on all public API inputs.
6. **Note**: MAVLink 2 signing provides authentication/integrity, **not** payload encryption.
