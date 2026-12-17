# Commercial Legal & Clean-Room Review Checklist

This checklist prepares the artifacts required for commercial legal sign-off (Section 4). **Note:** Human legal counsel sign-off is an organizational step and cannot be self-certified by software tooling.

| Check | Status | Artifact / Evidence |
|---|---|---|
| Clean-room separation from Mission Planner (GPL-3.0) | Verified (automated) | `MissionPlanner-master.zip` untouched; zero MP source/imports in `src/` |
| Clean-room separation from QGroundControl (Apache-2.0 / GPL-3.0) | Verified (automated) | `qgroundcontrol-master.zip` untouched; zero QGC/Qt source/imports in `src/` |
| Runtime dependency license audit (MIT/BSD/Apache-2.0/ISC only) | Verified (`npm run audit:licenses`) | `43` runtime packages audited, `0` GPL/LGPL/AGPL runtime dependencies |
| CycloneDX 1.5 SBOM generated | Generated | `sbom/sbom.cdx.json` |
| Third-party notices preserved | Generated | `licenses/NOTICE.txt`, `licenses/MAVLINK-COPYING.txt` |
| MAVLink XML & generated definitions provenance | Documented | `docs/SOURCE_PROVENANCE.md` (commit `ef5e12c9bdff60818a8852897ec794ef698ea630`) |
| Commercial legal counsel sign-off before release | **External / Pending** | Requires human attorney review prior to commercial distribution |
