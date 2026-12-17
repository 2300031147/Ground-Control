# Third-Party Licenses & Dependency Policy

## Policy
- **Permitted Runtime Licenses**: MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0, ISC, Unlicense / Public Domain.
- **Prohibited Without Explicit Legal Approval**: GPL, AGPL, LGPL (except explicitly excepted generated protocol outputs or isolated build-time generators).
- **Exact Pinning**: All direct dependencies in `package.json` use exact versions and are locked in `package-lock.json`.

## Direct Production Dependencies
| Package | Version | License | Purpose |
|---|---|---|---|
| `fast-xml-parser` | `5.12.1` | MIT | MAVLink XML definition parsing & mission/schema XML utilities |
| `pino` | `10.4.0` | MIT | Structured high-performance JSON logging |
| `serialport` | `13.0.0` | MIT | Cross-platform USB/UART serial port discovery & transport |
| `zod` | `4.6.7` | MIT | Runtime validation of untrusted API inputs & configuration |

## Direct Development Dependencies (Not Distributed in Production Runtime)
| Package | Version | License | Purpose |
|---|---|---|---|
| `@types/node` | `24.19.5` | MIT | Node.js LTS TypeScript declarations |
| `tsx` | `4.23.16` | MIT | TypeScript execution for scripts, CLI dev, benchmarks |
| `typescript` | `7.0.2` | Apache-2.0 | Strict TypeScript compiler |
| `vitest` | `5.1.2` | MIT | Automated test runner |

## Standard Library / Runtime Built-ins
- Node.js `v24.22.3` (`node:sqlite`, `node:dgram`, `node:net`, `node:crypto`, `node:events`, `node:fs`, `node:path`) — MIT License.

## Third-Party Protocol Definitions
- `third-party/mavlink/` (`mavlink/mavlink` commit `ef5e12c9bdff60818a8852897ec794ef698ea630`): See `third-party/mavlink/COPYING`. Official MAVLink XML message definitions and component metadata JSON schemas. Generated output is licensed under MIT per the generator exception; our generator script itself is original clean-room code.

## Automated License Audit
Run `npm run audit:licenses` to scan `node_modules` and verify no GPL/LGPL/AGPL packages are present in production dependencies and regenerate `sbom/sbom.cdx.json`.
