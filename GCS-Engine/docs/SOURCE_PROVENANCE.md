# Source Provenance

## 1. Independent development
`GCS-Engine` is developed from scratch as an original, proprietary TypeScript/Node.js backend engine.
No source code, expressive structures, comments, assets, or documentation passages from Mission Planner or QGroundControl are copied, translated, ported, or adapted.

## 2. Reference Artifacts in Parent Workspace (Read-Only, Unmodified)
| Artifact | Commit / Version | License | Usage in GCS-Engine |
|---|---|---|---|
| `../mavlink-master.zip` | `ef5e12c9bdff60818a8852897ec794ef698ea630` | Generator: LGPL-3.0 with MIT exception for generated output; XML definitions & schemas | Extracted `message_definitions/v1.0/*.xml`, `component_metadata/*.json`, and `COPYING`/`README.md` into `third-party/mavlink/` as protocol definition inputs to our original TypeScript generator (`scripts/generate-mavlink.ts`). |
| `../MissionPlanner-master.zip` | `2dfa90ebf8cc888e2d3c14bd77db6964436e7d9f` | GPL-3.0 | **Not read for implementation**. Inspected archive metadata/COPYING.txt only for Phase 0 workspace/license inventory. |
| `../qgroundcontrol-master.zip` | `22c37bac674744b6e855325b654d9ae87e285dd9` | Dual Apache-2.0 / GPL-3.0 | The archive is unchanged. On 2026-12-18 the owner requested read-only inspection of the extracted reference tree. Sensor workflows in the APM and PX4 controllers and file behavior in ParameterManager were reviewed. No linked module, copied code or assets. |

## 3. Original Components Authored in `GCS-Engine`
All modules under `src/`, `scripts/`, `simulations/`, `benchmarks/`, `tests/`, and `docs/` use independent implementations based on official MAVLink, ArduPilot, and PX4 public protocol specifications and XML definitions.
- `scripts/generate-mavlink.ts`: Original clean-room TypeScript code generator reading official MAVLink XML files in `third-party/mavlink/message_definitions/v1.0/` and emitting typed definitions, CRC_EXTRA constants, and field metadata into `src/protocol/generated/`.
- `src/protocol/mavlink/`, `src/protocol/parser/`, `src/protocol/encoder/`, `src/protocol/signing/`, `src/protocol/routing/`: Original clean-room MAVLink 1 and MAVLink 2 wire framing, X.25 CRC-16, CRC_EXTRA validation, extension field handling, and SHA-256 packet signing implementation per official MAVLink serialization specification.
