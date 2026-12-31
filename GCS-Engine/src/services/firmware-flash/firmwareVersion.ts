// Canonical firmware-version identity: the single authored implementation
// shared by the backend and (by verbatim generated copy) the frontend.
// DO NOT EDIT the marked block in frontend/src/planning/firmwareVersion.ts
// directly; edit this file, re-copy the block, and keep
// test/firmwareVersionSync.test.ts passing. Pure and environment-free:
// no imports, no host APIs.

// FIRMWARE_VERSION_SYNC_BEGIN
/**
 * The single firmware-version parser shared by package inspection, install
 * session creation and startup verification. Accepts a missing dash
 * ('4.7.3beta1'), a leading 'v', and any separator style ('beta.1',
 * 'beta-1'); '-official' collapses to the bare series. `exact` keeps the
 * full separator-normalized tag ('4.7.3-beta1'); `kind` is the tag letters
 * only ('beta'); `tagNumber` is the numbered prerelease when present.
 */
export interface FirmwareVersionIdentity {
  major: number;
  minor: number;
  patch: number;
  /** Fourth numeric component (RadioLink legacy builds: '4.3.7.6',
   *  '4.2.0.6-beta1'). Distinguishes packages within a series; telemetry
   *  (MAVLink flightVersion) cannot report it, so its absence in
   *  reported evidence limits verification to series level. */
  build?: number;
  series: string;
  kind: string;
  exact: string;
  tag?: string;
  tagNumber?: number;
  /** The source carried an explicit prerelease/official tag (vs bare series, e.g. MSP FC_VERSION). */
  explicitTag?: boolean;
}

export function parseFirmwareVersionIdentity(raw?: string | null): FirmwareVersionIdentity | undefined {
  const m = raw?.match(/(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-?([A-Za-z][0-9A-Za-z.-]*))?/);
  if (!m) return undefined;
  const major = Number(m[1]), minor = Number(m[2]), patch = Number(m[3]);
  const build = m[4] !== undefined ? Number(m[4]) : undefined;
  const series = `${major}.${minor}.${patch}`;
  const base = build !== undefined ? `${series}.${build}` : series;
  const explicitTag = m[5] !== undefined;
  const exactTag = (m[5] ?? '').toLowerCase().replace(/[.-]+/g, '');
  if (!exactTag || exactTag === 'official') {
    return { major, minor, patch, ...(build !== undefined ? { build } : {}), series, kind: 'official', exact: base, ...(explicitTag ? { explicitTag: true } : {}) };
  }
  const kind = exactTag.match(/^[a-z]+/)?.[0] ?? exactTag;
  const num = exactTag.slice(kind.length).match(/^\d+/)?.[0];
  return {
    major, minor, patch, ...(build !== undefined ? { build } : {}), series,
    kind,
    exact: `${base}-${exactTag}`,
    tag: exactTag,
    explicitTag: true,
    ...(num !== undefined ? { tagNumber: Number(num) } : {}),
  };
}

/** Series (+build when present) + prerelease KIND ('beta', 'rc', ...), e.g. '4.7.3-beta', '4.2.0.6-beta'. The fourth component is identity-distinguishing for RadioLink legacy builds and is never dropped. */
export function canonicalFirmwareVersion(raw?: string | null): string | undefined {
  const parsed = parseFirmwareVersionIdentity(raw);
  if (!parsed) return undefined;
  const base = parsed.build !== undefined ? `${parsed.series}.${parsed.build}` : parsed.series;
  return parsed.kind === 'official' ? base : `${base}-${parsed.kind}`;
}

/** Exact normalized version string ('4.7.3-beta1', '4.7.3' for official). */
export function exactFirmwareVersion(raw?: string | null): string | undefined {
  return parseFirmwareVersionIdentity(raw)?.exact;
}

/**
 * Limited-evidence version compatibility (Prompt 17): telemetry cannot
 * report a fourth component (RadioLink legacy '4.3.7.6' reports as
 * '4.3.7'), so a recorded build must not falsely mismatch build-less
 * live evidence. Compatible when series + release kind agree and the
 * builds do not positively differ (both present and unequal). Falls
 * back to canonical equality when either side is unparseable.
 */
export function firmwareVersionCompatibleWithLimitedEvidence(
  recordedRaw?: string | null,
  liveRaw?: string | null,
): boolean {
  const recorded = parseFirmwareVersionIdentity(recordedRaw);
  const live = parseFirmwareVersionIdentity(liveRaw);
  if (!recorded || !live) {
    return canonicalFirmwareVersion(recordedRaw) === canonicalFirmwareVersion(liveRaw);
  }
  if (recorded.series !== live.series || recorded.kind !== live.kind) return false;
  if (recorded.tagNumber !== undefined && live.tagNumber !== undefined && recorded.tagNumber !== live.tagNumber) return false;
  if (recorded.build !== undefined && live.build !== undefined && recorded.build !== live.build) return false;
  return true;
}

export type FirmwareVersionMatchLevel = 'exact' | 'series' | 'mismatch' | 'insufficient';

/**
 * Canonical outcome of a backend startup verification (Prompt 3 contract).
 * Every install/recovery workflow that asks the backend to confirm startup
 * receives exactly one of these outcomes with a machine-readable reason:
 * - `exact`: fresh evidence proves the exact recorded build on the exact
 *   recorded hardware.
 * - `series-only`: fresh evidence proves hardware + release series, but the
 *   transport cannot distinguish the exact build (e.g. MAVLink reports no
 *   build number).
 * - `bootloader-verified` (Prompt 8): a restored serial bootloader answered
 *   a fresh identify probe and reported the recorded board — responsiveness,
 *   board identity and protocol revision are evidenced, while image
 *   contents and exact firmware version are NOT checked by that probe and
 *   must never be inferred from it.
 * - `mismatch`: fresh evidence contradicts the recorded identity.
 * - `unavailable`: required evidence could not be obtained (no identity
 *   recorded, no live device, incomplete expectation).
 * - `timeout`: the device/vehicle did not answer or report fresh state
 *   within the verification window.
 * Only `exact`, `series-only` and `bootloader-verified` accompany
 * `verified: true`.
 */
export type FirmwareVerificationOutcome =
  | 'exact'
  | 'series-only'
  | 'bootloader-verified'
  | 'mismatch'
  | 'unavailable'
  | 'timeout';

export type FirmwareVerificationReasonCode =
  | 'confirmed-exact'
  | 'confirmed-series-only'
  | 'bootloader-verified'
  | 'version-mismatch'
  | 'board-mismatch'
  | 'family-mismatch'
  | 'vehicle-type-mismatch'
  | 'model-mismatch'
  | 'target-mismatch'
  | 'serial-mismatch'
  | 'insufficient-evidence'
  | 'expectation-unknown'
  | 'identity-unavailable'
  | 'telemetry-unavailable'
  | 'telemetry-stale'
  | 'probe-timeout'
  | 'programming-incomplete';

/** Derive the canonical outcome from the verify result + version match level. */
export function firmwareVerificationOutcomeFor(
  verified: boolean,
  matchLevel: FirmwareVersionMatchLevel,
): FirmwareVerificationOutcome {
  if (verified) return matchLevel === 'exact' ? 'exact' : 'series-only';
  return matchLevel === 'mismatch' ? 'mismatch' : 'unavailable';
}

/**
 * Compare expected vs reported firmware versions at one consistent level.
 * Every evidence source is parsed with the shared parser and validated on
 * major, minor, patch, release kind and prerelease number before it can
 * count — build info is never substring-matched:
 * - 'exact': reported or build-info version is identical (validated
 *   series+kind+full tag) to the expected version;
 * - 'series': same series+kind, but only kind-level evidence (e.g.
 *   MAVLink telemetry '4.7.3-beta' carries no build number);
 * - 'mismatch': positively identified different firmware — different
 *   series, different explicit kind, a different NUMBERED prerelease
 *   (beta1 never matches beta10), or contradictory evidence sources;
 * - 'insufficient': no usable evidence either way (missing/unparseable
 *   expected or reported version, or bare-series evidence that cannot
 *   establish the expected kind/number).
 * Only 'exact' and 'series' may confirm an installation.
 */
export function firmwareVersionMatchLevel(
  expectedRaw?: string | null,
  reportedRaw?: string | null,
  buildInfo?: string | null,
): FirmwareVersionMatchLevel {
  const exp = parseFirmwareVersionIdentity(expectedRaw);
  if (!exp) return 'insufficient';
  const rep = parseFirmwareVersionIdentity(reportedRaw);
  const bi = parseFirmwareVersionIdentity(buildInfo);
  const sameSeries = (v: FirmwareVersionIdentity) =>
    v.major === exp.major && v.minor === exp.minor && v.patch === exp.patch;
  // Contradiction / positive-mismatch checks run before any agreement, so
  // one agreeing source can never override a disagreeing one.
  for (const evidence of [rep, bi]) {
    if (!evidence) continue;
    if (!sameSeries(evidence)) return 'mismatch';
    if (evidence.tagNumber !== undefined && exp.tagNumber !== undefined &&
        evidence.tagNumber !== exp.tagNumber) return 'mismatch';
    if (evidence.explicitTag && exp.explicitTag && evidence.kind !== exp.kind) return 'mismatch';
    // Numbered prerelease evidence against an official expectation (or an
    // explicit-official report against a prerelease expectation) positively
    // identifies a different build.
    if (evidence.tag !== undefined && exp.kind === 'official' && !exp.explicitTag) return 'mismatch';
    // Fourth-component (RadioLink legacy build) evidence: two present
    // builds that differ are different packages. Symmetrically, build
    // evidence against a build-less official expectation positively
    // identifies a different package ('4.3.7.6' ≠ '4.3.7'). A missing
    // build in evidence is NOT a contradiction (MAVLink telemetry
    // cannot report it) — it merely caps the outcome at series level
    // via the exact-string comparison below.
    if (evidence.build !== undefined && exp.build !== undefined && evidence.build !== exp.build) {
      return 'mismatch';
    }
    if (evidence.build !== undefined && exp.build === undefined && exp.kind === 'official' && !exp.explicitTag) {
      return 'mismatch';
    }
  }
  if (rep && bi && rep.tagNumber !== undefined && bi.tagNumber !== undefined &&
      rep.tagNumber !== bi.tagNumber) return 'mismatch';
  if (rep && bi && rep.build !== undefined && bi.build !== undefined &&
      rep.build !== bi.build) return 'mismatch';
  if ((rep && rep.exact === exp.exact) || (bi && bi.exact === exp.exact)) return 'exact';
  if (rep && sameSeries(rep) && rep.kind === exp.kind) return 'series';
  if (bi && sameSeries(bi) && bi.kind === exp.kind) return 'series';
  return 'insufficient';
}
// FIRMWARE_VERSION_SYNC_END
