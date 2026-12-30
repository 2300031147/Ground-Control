import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import type { FirmwareInstallSessionRecord } from '../../storage/repositories/index.js';
import { radioLinkModels } from './radiolink.js';
import { radioLinkModelConsistent } from './compatibility.js';

export type { FirmwareInstallSessionRecord };

export type FirmwareInstallPhase =
  | 'prepared'
  | 'erasing'
  | 'programming'
  | 'verifying'
  | 'restart-requested'
  | 'completed-verified'
  | 'failed-before-erase'
  | 'failed-after-erase'
  | 'interrupted'
  | 'cleared';

/** Phases that no longer count as an incomplete install (mirrors the repository filter). */
export const FIRMWARE_INSTALL_EXCLUDED_PHASES: readonly FirmwareInstallPhase[] = [
  'completed-verified',
  'failed-before-erase',
  'cleared',
];

export const firmwareInstallPhaseSchema = z.enum([
  'prepared',
  'erasing',
  'programming',
  'verifying',
  'restart-requested',
  'completed-verified',
  'failed-before-erase',
  'failed-after-erase',
  'interrupted',
  'cleared',
]);

/**
 * Completion statuses are reserved for evidence that the installed firmware
 * actually started on the intended controller (read-only MSP identity for
 * Betaflight/INAV, telemetry version confirmation for MAVLink stacks, or a
 * restored-serial-bootloader detection). Flash readback alone is recorded as
 * the phase verification status, never as completion.
 */
export const STARTUP_VERIFIED_STATUS_PREFIX = 'startup-verified';

/**
 * Canonical firmware version identity: release series plus prerelease kind
 * ('4.7.3-beta1' and telemetry's '4.7.3-beta' canonicalize alike;
 * '-official' collapses to the bare series). Sessions store the exact
 * reviewed string; comparisons canonicalize both sides.
 */
/**
 * A presented USB serial matches a session when it equals either recorded
 * identity: the bootloader/DFU-mode serial from begin() or the
 * application-mode serial observed after reboot.
 */
export function sessionSerialMatches(
  rec: Pick<FirmwareInstallSessionRecord, 'controllerSerial' | 'applicationSerial' | 'serialAliases'>,
  presented?: string | null,
): boolean {
  if (!presented) return false;
  const p = presented.trim().toLowerCase();
  return [rec.controllerSerial, rec.applicationSerial, ...(rec.serialAliases ?? [])].some(
    (s) => !!s && s.toLowerCase() === p,
  );
}

/**
 * The full session-bound USB identity set (Prompt 4): every verified serial
 * this installation session has ever bound — bootloader-mode serial,
 * pre-flash application serial, each post-reboot serial noted at startup
 * verification, and operator-confirmed replacements. Returned to the
 * frontend with verification results so it can recognize the same physical
 * controller after a serial change without ever treating an unrelated
 * controller's serial as an alias.
 */
export function sessionSerialIdentities(
  rec: Pick<FirmwareInstallSessionRecord, 'controllerSerial' | 'applicationSerial' | 'serialAliases'>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of [rec.controllerSerial, rec.applicationSerial, ...(rec.serialAliases ?? [])]) {
    if (!candidate) continue;
    const key = candidate.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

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

/** MAV_TYPE → recorded vehicle-type name (mirrors the frontend mapping). */
export function vehicleTypeFromMavType(mavType: number): string | undefined {
  if (mavType === 4) return 'Helicopter';
  if (mavType === 7) return 'Blimp';
  if ([2, 3, 13, 14, 15, 29, 35].includes(mavType)) return 'Copter';
  if ([1, 19, 20, 21, 22, 23, 24, 25].includes(mavType)) return 'Plane';
  if (mavType === 10 || mavType === 11) return 'Rover';
  if (mavType === 5) return 'AntennaTracker';
  if (mavType === 12) return 'Sub';
  return undefined;
}

const KNOWN_VEHICLE_TYPES = new Set([
  'copter', 'plane', 'rover', 'sub', 'helicopter', 'blimp', 'antennatracker',
]);

/** True when the value names a vehicle type a live MAV_TYPE can confirm. */
export function isKnownVehicleType(value?: string | null): boolean {
  return !!value && KNOWN_VEHICLE_TYPES.has(value.trim().toLowerCase().replace(/[\s_-]+/g, ''));
}

const optionalTrimmed = z
  .string()
  .trim()
  .max(256)
  .optional()
  .transform((v) => (v ? v : undefined));

export const beginFirmwareInstallSessionSchema = z.strictObject({
  kind: z.string().trim().min(1).max(64),
  stack: z.string().trim().min(1).max(64),
  target: optionalTrimmed,
  boardId: z.union([z.string().trim().min(1).max(64), z.number().int().positive()]).optional().transform(
    (v) => (v === undefined ? undefined : String(v)),
  ),
  controllerSerial: optionalTrimmed,
  applicationSerial: optionalTrimmed,
  /** Offline library package the firmware was staged from, when known. */
  libraryPackageId: optionalTrimmed,
  firmwareSha256: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{64}$/i, 'firmwareSha256 must be 64 hex characters'),
  // Normalized through the shared version parser at session creation so
  // startup verification compares the exact reviewed string (unparseable
  // values such as 'main' are kept verbatim and simply never verify).
  firmwareVersion: optionalTrimmed.transform((v) => (v ? exactFirmwareVersion(v) ?? v : v)),
  vehicleType: optionalTrimmed,
  manufacturer: optionalTrimmed,
  hardwareRevision: optionalTrimmed,
  // Validated RadioLink model, persisted independently of the generic
  // container description (Prompt 12). Required for radiolink-stack
  // sessions so interruption/recovery/startup verification always know
  // the exact hardware; the enum rejects invented model names.
  radioLinkModel: z.enum(radioLinkModels).optional(),
}).refine(
  (v) => v.stack !== 'radiolink' || v.radioLinkModel !== undefined,
  { message: 'radioLinkModel is required for radiolink-stack install sessions', path: ['radioLinkModel'] },
);

export const updateFirmwareInstallSessionSchema = z.strictObject({
  phase: firmwareInstallPhaseSchema.optional(),
  verificationStatus: z.string().trim().min(1).max(256).optional(),
  lastError: z.string().max(2048).optional(),
});

export const completeFirmwareInstallSessionSchema = z.strictObject({
  verificationStatus: z.string().trim().min(1).max(256),
});

export type BeginFirmwareInstallSessionInput = z.infer<typeof beginFirmwareInstallSessionSchema>;
export type UpdateFirmwareInstallSessionInput = z.infer<typeof updateFirmwareInstallSessionSchema>;
export type CompleteFirmwareInstallSessionInput = z.infer<typeof completeFirmwareInstallSessionSchema>;

/** Narrow repository surface this service needs; `StorageRepositories` satisfies it structurally. */
export interface FirmwareInstallSessionRepository {
  saveFirmwareInstallSession(rec: FirmwareInstallSessionRecord): void;
  updateFirmwareInstallSession(
    sessionId: string,
    patch: {
      phase?: string;
      verificationStatus?: string | null;
      lastError?: string | null;
      interruptedFromPhase?: string | null;
      applicationSerial?: string | null;
      serialAliases?: string[] | null;
      flashVerifiedAtMs?: number | null;
      updatedAtMs?: number;
    },
  ): void;
  getFirmwareInstallSession(sessionId: string): FirmwareInstallSessionRecord | null;
  listFirmwareInstallSessions(opts?: { incompleteOnly?: boolean }): FirmwareInstallSessionRecord[];
  deleteFirmwareInstallSession(sessionId: string): void;
}

export interface FirmwareInstallSessionServiceOptions {
  now?: () => number;
  newSessionId?: () => string;
}

export interface PresentedControllerIdentity {
  controllerSerial?: string | null;
  boardId?: string | number | null;
  /**
   * The operator explicitly confirmed the presented (changed) USB serial
   * belongs to the same physical controller recorded on the session.
   * Only assessRecovery honours it (identity classification); startup
   * verification still requires fresh telemetry/MSP evidence.
   */
  operatorConfirmedSerial?: boolean;
  /** USB-evidenced RadioLink model of the presented controller (Prompt 12).
   *  When both sides carry a model, a contradicting model blocks recovery
   *  exactly like a board mismatch — board ID 3 is shared by all models. */
  radioLinkModel?: string | null;
}

export interface FirmwareInstallSessionWithGuidance extends FirmwareInstallSessionRecord {
  recoveryGuidance: string;
}

export interface FirmwareInstallResumeGuidance {
  action: 'reinstall-required' | 'inspect-first';
  guidance: string;
}

export type FirmwareInstallIdentityStatus = 'matched' | 'mismatch' | 'unconfirmed' | 'not-recorded' | 'confirmed-changed';

export type FirmwareInstallRecoveryAction =
  | 'blocked-different-controller'
  | 'identity-confirmation-required'
  | 'verify-startup'
  | 'controlled-reinstall'
  | 'inspect-then-fresh-install'
  | 'already-cleared';

export interface FirmwareInstallRecoveryAssessment {
  sessionId: string;
  phase: string;
  identityStatus: FirmwareInstallIdentityStatus;
  action: FirmwareInstallRecoveryAction;
  guidance: string;
  steps: string[];
  /** True only when a successful startup verification may mark the install complete. */
  canCompleteOnStartupVerification: boolean;
  /** Recovery never continues an erase or programming run automatically. */
  neverResumeErase: true;
}

const ACTIVE_PHASES: readonly FirmwareInstallPhase[] = [
  'prepared',
  'erasing',
  'programming',
  'verifying',
  'restart-requested',
];

export const DEFAULT_INTERRUPTED_STALE_MS = 30 * 60 * 1000;

function parseOrValidationError<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new GcsError('VALIDATION_ERROR', `${label}: ${result.error.issues.map((i) => i.message).join('; ')}`);
  }
  return result.data;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Recovery guidance for a persisted install session.
 *
 * NEVER auto-resume an erase: nothing in this module continues a flash.
 * Resume always requires fresh operator confirmation through the install
 * wizard; this guidance only tells the operator what to inspect or redo.
 */
/** Phase to reason about: for restart-interrupted records, the phase the
 * install had actually reached before the application died. */
export function effectiveInstallPhase(rec: FirmwareInstallSessionRecord): string {
  return rec.phase === 'interrupted' && rec.interruptedFromPhase ? rec.interruptedFromPhase : rec.phase;
}

export function firmwareInstallRecoveryGuidance(rec: FirmwareInstallSessionRecord): string {
  // The validated RadioLink model (Prompt 12) names the exact hardware;
  // the generic container description in `target` must never stand in
  // for it in operator guidance.
  const modelLabel = rec.radioLinkModel ? `RadioLink ${rec.radioLinkModel}` : rec.target;
  const target = [rec.kind, rec.stack, modelLabel].filter(Boolean).join(' ');
  const fw = rec.firmwareVersion ? ` (firmware ${rec.firmwareVersion}, sha256 ${rec.firmwareSha256.slice(0, 12)}…)` : '';
  const phase = effectiveInstallPhase(rec);
  switch (phase as FirmwareInstallPhase) {
    case 'prepared':
    case 'failed-before-erase':
      return `Install of ${target}${fw} stopped before erase in phase "${phase}". No flash was erased for this session. Inspect the controller connection and retry from the firmware install wizard; operator confirmation is required before any erase.`;
    case 'restart-requested':
      return `Install of ${target}${fw} was written and verified and a restart was requested, but completion was never confirmed. Do not reflash blindly: reconnect, inspect the running firmware/version via telemetry, and only reinstall from the wizard if it does not match.`;
    case 'completed-verified':
      return `Install of ${target}${fw} completed and verified, but the session record was not cleared. Confirm the running version via telemetry; no reinstall is required if it matches.`;
    case 'cleared':
      return `Interrupted install of ${target}${fw} was reviewed by the operator and the record was cleared without marking the installation complete (startup was not verified).`;
    case 'erasing':
    case 'programming':
    case 'verifying':
    case 'failed-after-erase':
    case 'interrupted':
      return `PARTIAL / INTERRUPTED INSTALLATION of ${target}${fw} in phase "${phase}" — DO NOT fly on this controller. Keep it in bootloader/DFU mode, read back / compare flash against sha256 ${rec.firmwareSha256} where the transport allows, then reinstall the complete verified image from the firmware install wizard with fresh operator confirmation. Never auto-resume an erase.${rec.lastError ? ` Last error: ${rec.lastError}` : ''}`;
    default:
      return `Install of ${target}${fw} is incomplete in phase "${phase}". Inspect the controller and reinstall from the firmware install wizard with fresh operator confirmation; never auto-resume an erase.`;
  }
}

/**
 * Persistent firmware-installation recovery sessions.
 *
 * `begin()` MUST be called before any erase so an interrupted install is
 * discoverable after an app restart. This service never continues, resumes,
 * or replays a flash: {@link resumeGuidance} only classifies what a human
 * operator must do next, and any reinstall needs fresh confirmation.
 */
export class FirmwareInstallSessionService {
  private readonly repo: FirmwareInstallSessionRepository;
  private readonly now: () => number;
  private readonly newSessionId: () => string;
  private startupScanDone = false;
  /** Sessions begun by THIS process: a first-scan interrupted sweep must
   *  never classify a just-started live installation as interrupted. */
  private readonly ownedSessionIds = new Set<string>();

  constructor(
    repo: FirmwareInstallSessionRepository,
    nowOrOptions?: (() => number) | FirmwareInstallSessionServiceOptions,
  ) {
    this.repo = repo;
    if (typeof nowOrOptions === 'function') {
      this.now = nowOrOptions;
      this.newSessionId = () => randomUUID();
    } else {
      this.now = nowOrOptions?.now ?? (() => Date.now());
      this.newSessionId = nowOrOptions?.newSessionId ?? (() => randomUUID());
    }
  }

  /** Persist a new session in phase `prepared`. MUST be called before erase. */
  begin(input: BeginFirmwareInstallSessionInput): FirmwareInstallSessionRecord {
    const data = parseOrValidationError(beginFirmwareInstallSessionSchema, input, 'Invalid firmware install session');
    const nowMs = this.now();
    const rec: FirmwareInstallSessionRecord = {
      sessionId: this.newSessionId(),
      kind: data.kind,
      stack: data.stack,
      target: data.target ?? null,
      boardId: data.boardId ?? null,
      controllerSerial: data.controllerSerial ?? null,
      applicationSerial: data.applicationSerial ?? null,
      serialAliases: null,
      libraryPackageId: data.libraryPackageId ?? null,
      flashVerifiedAtMs: null,
      firmwareSha256: data.firmwareSha256.toLowerCase(),
      firmwareVersion: data.firmwareVersion ?? null,
      vehicleType: data.vehicleType ?? null,
      manufacturer: data.manufacturer ?? null,
      radioLinkModel: data.radioLinkModel ?? null,
      hardwareRevision: data.hardwareRevision ?? null,
      interruptedFromPhase: null,
      phase: 'prepared',
      verificationStatus: null,
      lastError: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    this.repo.saveFirmwareInstallSession(rec);
    this.ownedSessionIds.add(rec.sessionId);
    return rec;
  }

  setPhase(
    sessionId: string,
    phase: FirmwareInstallPhase,
    details?: { verificationStatus?: string; lastError?: string | Error },
  ): FirmwareInstallSessionRecord {
    const parsedPhase = parseOrValidationError(firmwareInstallPhaseSchema, phase, 'Invalid firmware install phase');
    // Completion is reserved for complete(): a generic phase update must
    // never forge a verified install, and the startup-verified evidence
    // prefix is only accepted through complete() after backend checks.
    if (parsedPhase === 'completed-verified') {
      throw new GcsError(
        'VALIDATION_ERROR',
        'Phase "completed-verified" cannot be set directly; completion requires backend startup verification (install-sessions/verify-complete).',
      );
    }
    if (details?.verificationStatus?.startsWith(STARTUP_VERIFIED_STATUS_PREFIX)) {
      throw new GcsError(
        'VALIDATION_ERROR',
        `Verification status "${STARTUP_VERIFIED_STATUS_PREFIX}..." is reserved for backend-confirmed completion; record progress via phase only.`,
      );
    }
    const before = this.requireSession(sessionId);
    const nowMs = this.now();
    this.repo.updateFirmwareInstallSession(sessionId, {
      phase: parsedPhase,
      ...(details?.verificationStatus !== undefined ? { verificationStatus: details.verificationStatus } : {}),
      ...(details?.lastError !== undefined ? { lastError: errorMessage(details.lastError) } : {}),
      // Entering restart-requested means flash readback just finished:
      // stamp the programming-completion time startup verification uses
      // to require genuinely post-reboot telemetry. Preserve the FIRST
      // such timestamp: a later restart acknowledgement re-posting this
      // phase must not overwrite the original readback completion time
      // (which would wrongly reject the already-running controller).
      ...(parsedPhase === 'restart-requested' && before.flashVerifiedAtMs === null
        ? { flashVerifiedAtMs: nowMs }
        : {}),
      updatedAtMs: nowMs,
    });
    return this.requireSession(sessionId);
  }

  /** Record a failure, distinguishing failures before erase from partial installs after erase. */
  fail(sessionId: string, error: unknown, beforeErase: boolean): FirmwareInstallSessionRecord {
    this.requireSession(sessionId);
    this.repo.updateFirmwareInstallSession(sessionId, {
      phase: beforeErase ? 'failed-before-erase' : 'failed-after-erase',
      lastError: errorMessage(error),
      updatedAtMs: this.now(),
    });
    return this.requireSession(sessionId);
  }

  /**
   * Mark the session `completed-verified`. The record is RETAINED (phase
   * `completed-verified` is excluded from incomplete-session listings) so
   * post-firmware configuration restoration can bind itself to this exact
   * backend-verified installation and physical controller afterwards.
   *
   * Only startup-verification evidence may complete an install: the status
   * must start with `startup-verified` (e.g. `startup-verified:msp`,
   * `startup-verified:telemetry`). Flash readback statuses such as
   * `crc32-verified` are recorded via {@link setPhase} instead and leave the
   * session in `restart-requested` until startup is confirmed.
   */
  complete(sessionId: string, verificationStatus: string): { cleared: true; sessionId: string } {
    const parsed = parseOrValidationError(
      completeFirmwareInstallSessionSchema,
      { verificationStatus },
      'Invalid firmware install completion',
    );
    if (!parsed.verificationStatus.startsWith(STARTUP_VERIFIED_STATUS_PREFIX)) {
      throw new GcsError(
        'VALIDATION_ERROR',
        `Firmware install completion requires startup verification evidence (status starting with "${STARTUP_VERIFIED_STATUS_PREFIX}"); got "${parsed.verificationStatus}". Record flash readback via setPhase instead.`,
      );
    }
    this.requireSession(sessionId);
    this.repo.updateFirmwareInstallSession(sessionId, {
      phase: 'completed-verified',
      verificationStatus: parsed.verificationStatus,
      updatedAtMs: this.now(),
    });
    return { cleared: true, sessionId };
  }

  /**
   * Complete an install after startup verification on the intended
   * controller: identity is checked first (a different controller is a
   * CONFLICT), then {@link complete} enforces the startup-evidence status.
   */
  completeWithStartupVerification(
    sessionId: string,
    presented: PresentedControllerIdentity,
    verificationStatus: string,
  ): { cleared: true; sessionId: string } {
    this.assertResumable(sessionId, presented);
    return this.complete(sessionId, verificationStatus);
  }

  /**
   * Clear an interrupted-install record WITHOUT marking the installation
   * complete: the operator inspected the controller and accepts that startup
   * was not verified. Phase `cleared` carries verification status
   * `operator-cleared-unverified` so a cleared record can never be mistaken
   * for a verified install. Identity must match when presented.
   */
  dismiss(
    sessionId: string,
    presented: PresentedControllerIdentity = {},
    note?: string,
  ): FirmwareInstallSessionRecord {
    this.assertResumable(sessionId, presented);
    this.repo.updateFirmwareInstallSession(sessionId, {
      phase: 'cleared',
      verificationStatus: 'operator-cleared-unverified',
      ...(note ? { lastError: note.slice(0, 2048) } : {}),
      updatedAtMs: this.now(),
    });
    return this.requireSession(sessionId);
  }

  /**
   * Determine the safest supported recovery operation for an interrupted
   * session given the controller the operator has reconnected. This never
   * resumes programming and never erases: every write path goes back through
   * the install wizard with fresh operator confirmation. A controller whose
   * serial/board does not match the record is blocked outright, and when the
   * record carries a serial the operator must present it before any action
   * beyond reporting is offered.
   */
  assessRecovery(
    sessionId: string,
    presented: PresentedControllerIdentity = {},
  ): FirmwareInstallRecoveryAssessment {
    const rec = this.requireSession(sessionId);
    const guidance = firmwareInstallRecoveryGuidance(rec);
    const serialMismatch = !!(
      (rec.controllerSerial || rec.applicationSerial) &&
      presented.controllerSerial &&
      !sessionSerialMatches(rec, presented.controllerSerial)
    );
    const boardMismatch = !!(
      rec.boardId &&
      presented.boardId !== undefined &&
      presented.boardId !== null &&
      String(presented.boardId) !== rec.boardId
    );
    // A changed USB serial across reboot is resolvable ONLY by explicit
    // operator confirmation naming the presented serial; a board mismatch
    // always blocks. Without confirmation a serial mismatch stays blocked.
    const modelMismatch = !!(
      rec.radioLinkModel &&
      presented.radioLinkModel &&
      radioLinkModelConsistent(rec.radioLinkModel, presented.radioLinkModel) === 'mismatch'
    );
    const operatorConfirmedChange = serialMismatch && !boardMismatch && !modelMismatch &&
      presented.operatorConfirmedSerial === true && !!presented.controllerSerial;
    const identityStatus: FirmwareInstallIdentityStatus = boardMismatch || modelMismatch || (serialMismatch && !operatorConfirmedChange)
      ? 'mismatch'
      : operatorConfirmedChange
        ? 'confirmed-changed'
        : rec.controllerSerial || rec.applicationSerial
          ? presented.controllerSerial
            ? 'matched'
            : 'unconfirmed'
          : 'not-recorded';
    const base = { sessionId, phase: rec.phase, identityStatus, guidance, neverResumeErase: true as const };
    if (identityStatus === 'mismatch') {
      return {
        ...base,
        action: 'blocked-different-controller',
        canCompleteOnStartupVerification: false,
        steps: [
          'Disconnect this controller: it is not the controller recorded for this interrupted install.',
          'Reconnect the intended controller (recorded serial ' + (rec.controllerSerial ?? 'unknown') + ') on a single USB connection.',
          'Never restore firmware to a different controller.',
        ],
      };
    }
    if (identityStatus === 'unconfirmed') {
      return {
        ...base,
        action: 'identity-confirmation-required',
        canCompleteOnStartupVerification: false,
        steps: [
          'Present the reconnected controller identity (USB serial ' + (rec.controllerSerial ?? '') + ') to confirm it is the same physical controller.',
          'With several identical controllers connected, disconnect the extras first; identity is never guessed.',
        ],
      };
    }
    switch (effectiveInstallPhase(rec) as FirmwareInstallPhase) {
      case 'cleared':
        return { ...base, action: 'already-cleared', canCompleteOnStartupVerification: false, steps: ['This record was already cleared by the operator without startup verification. No recovery action remains.'] };
      case 'restart-requested':
      case 'completed-verified':
        return {
          ...base,
          action: 'verify-startup',
          canCompleteOnStartupVerification: true,
          steps: [
            'Reconnect the intended controller over USB with USB auto-detection enabled and keep other controllers disconnected.',
            'Run the stack startup verification: read-only MSP identity for Betaflight/INAV, or fresh telemetry reporting the expected firmware version/board for MAVLink stacks.',
            'Only after the expected firmware is confirmed running may the installation be marked complete.',
            'If a different firmware/version is reported, do not fly: reinstall the complete verified image from the install wizard with fresh confirmation.',
          ],
        };
      case 'erasing':
      case 'programming':
      case 'verifying':
      case 'failed-after-erase':
      case 'interrupted':
        return {
          ...base,
          action: 'controlled-reinstall',
          canCompleteOnStartupVerification: false,
          steps: [
            'Keep the controller in its bootloader/DFU mode and do not fly on a partially programmed install.',
            'Where the transport allows, read back / compare flash against the recorded sha256 ' + rec.firmwareSha256.slice(0, 12) + '… to learn the memory state.',
            'Reinstall the complete verified image from the firmware install wizard with fresh operator confirmation; programming is never resumed or continued automatically.',
            'Mark complete only after readback verification plus a successful startup verification.',
          ],
        };
      case 'prepared':
      case 'failed-before-erase':
      default:
        return {
          ...base,
          action: 'inspect-then-fresh-install',
          canCompleteOnStartupVerification: false,
          steps: [
            'Inspect the controller connection; this session recorded no erase.',
            'Start a fresh installation from the firmware install wizard (with automatic configuration backup) and confirm erase explicitly there.',
            'No programming is resumed from this record.',
          ],
        };
    }
  }

  listIncomplete(): FirmwareInstallSessionWithGuidance[] {
    return this.repo
      .listFirmwareInstallSessions({ incompleteOnly: true })
      .map((rec) => ({ ...rec, recoveryGuidance: firmwareInstallRecoveryGuidance(rec) }));
  }

  /**
   * Sessions that are genuinely interrupted (for the recovery list):
   * incomplete sessions EXCLUDING ones still in an active phase and
   * touched within the stale threshold — those belong to a running
   * installation (possibly in another flow/tab), not to recovery. The
   * startup scan converts previous-process leftovers to phase
   * 'interrupted', which always qualifies.
   */
  listInterrupted(nowMs: number = this.now(), staleMs: number = DEFAULT_INTERRUPTED_STALE_MS): FirmwareInstallSessionWithGuidance[] {
    return this.listIncomplete().filter((rec) => {
      if (!(ACTIVE_PHASES as readonly string[]).includes(rec.phase)) return true;
      return nowMs - rec.updatedAtMs >= staleMs;
    });
  }

  /**
   * Record the application-mode USB serial observed after reboot (it often
   * differs from the DFU/bootloader serial recorded at begin). Both
   * identities are preserved on the record for recovery matching.
   */
  /** Session-bound verified USB identities (Prompt 4 sync surface). */
  serialIdentitiesFor(sessionId: string): string[] {
    return sessionSerialIdentities(this.requireSession(sessionId));
  }

  noteApplicationSerial(sessionId: string, serial?: string | null): void {
    if (!serial) return;
    const rec = this.requireSession(sessionId);
    if (rec.applicationSerial === serial) return;
    // Preserve every previously verified identity: the superseded
    // application serial (e.g. the one parameter backups were taken under)
    // moves into serialAliases instead of being overwritten when the USB
    // serial changed across reboot.
    const seen = new Set<string>();
    const aliases: string[] = [];
    for (const candidate of [serial, ...(rec.serialAliases ?? []), rec.applicationSerial]) {
      if (!candidate) continue;
      const key = candidate.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (key !== serial.toLowerCase()) aliases.push(candidate);
    }
    this.repo.updateFirmwareInstallSession(sessionId, {
      applicationSerial: serial,
      serialAliases: aliases,
      updatedAtMs: this.now(),
    });
  }

  /**
   * Guard against restoring/installing onto a different controller: when the
   * record carries a controller serial / board id and the presented identity
   * carries the same field with a different value, throw CONFLICT. Identity
   * fields absent from `presented` are not compared (the caller cannot
   * attest to them), but a present-and-different value always blocks.
   * A presented serial matches when it equals EITHER recorded identity
   * (bootloader-mode or application-mode USB serial).
   */
  assertResumable(sessionId: string, presented: PresentedControllerIdentity = {}): FirmwareInstallSessionRecord {
    const rec = this.requireSession(sessionId);
    if (
      (rec.controllerSerial || rec.applicationSerial) &&
      presented.controllerSerial &&
      !sessionSerialMatches(rec, presented.controllerSerial)
    ) {
      throw new GcsError(
        'CONFLICT',
        `Firmware install session ${sessionId} belongs to controller ${rec.controllerSerial ?? rec.applicationSerial}, not presented controller ${presented.controllerSerial}. Refusing to restore to a different controller.`,
      );
    }
    if (
      rec.boardId &&
      presented.boardId !== undefined &&
      presented.boardId !== null &&
      String(presented.boardId) !== rec.boardId
    ) {
      throw new GcsError(
        'CONFLICT',
        `Firmware install session ${sessionId} belongs to board ${rec.boardId}, not presented board ${String(presented.boardId)}. Refusing to restore to a different controller.`,
      );
    }
    if (
      rec.radioLinkModel &&
      presented.radioLinkModel &&
      radioLinkModelConsistent(rec.radioLinkModel, presented.radioLinkModel) === 'mismatch'
    ) {
      throw new GcsError(
        'CONFLICT',
        `Firmware install session ${sessionId} belongs to a RadioLink ${rec.radioLinkModel}, not presented RadioLink model ${presented.radioLinkModel}. Refusing to restore to a different controller.`,
      );
    }
    return rec;
  }

  /**
   * Classify the next human step for an incomplete session. Never resumes a
   * flash automatically: `reinstall-required` still needs fresh operator
   * confirmation in the install wizard, and `inspect-first` needs a
   * read-only inspection (telemetry / read-back compare) first.
   */
  resumeGuidance(sessionId: string, presented: PresentedControllerIdentity = {}): FirmwareInstallResumeGuidance {
    const rec = this.assertResumable(sessionId, presented);
    switch (effectiveInstallPhase(rec) as FirmwareInstallPhase) {
      case 'prepared':
      case 'failed-before-erase':
        return { action: 'inspect-first', guidance: firmwareInstallRecoveryGuidance(rec) };
      case 'restart-requested':
      case 'completed-verified':
        return { action: 'inspect-first', guidance: firmwareInstallRecoveryGuidance(rec) };
      case 'erasing':
      case 'programming':
      case 'verifying':
      case 'failed-after-erase':
      case 'interrupted':
        return { action: 'reinstall-required', guidance: firmwareInstallRecoveryGuidance(rec) };
      default:
        return { action: 'inspect-first', guidance: firmwareInstallRecoveryGuidance(rec) };
    }
  }

  /**
   * On (re)launch, mark still-active sessions untouched for longer than
   * `staleMs` as `interrupted` (persisted) so the UI can surface them.
   * Terminal-ish phases (`failed-after-erase`, `failed-before-erase`) are
   * left untouched. Returns the sessions marked, with recovery guidance.
   */
  detectInterrupted(
    nowMs: number = this.now(),
    staleMs: number = DEFAULT_INTERRUPTED_STALE_MS,
    opts?: { excludeSessionIds?: ReadonlySet<string> },
  ): FirmwareInstallSessionWithGuidance[] {
    const marked: FirmwareInstallSessionWithGuidance[] = [];
    for (const rec of this.repo.listFirmwareInstallSessions({ incompleteOnly: true })) {
      if (opts?.excludeSessionIds?.has(rec.sessionId)) continue;
      if (!(ACTIVE_PHASES as readonly string[]).includes(rec.phase)) continue;
      if (nowMs - rec.updatedAtMs < staleMs) continue;
      // Preserve the phase the session was actually in: recovery guidance
      // distinguishes interrupted programming from firmware that finished
      // programming and only awaits startup verification.
      this.repo.updateFirmwareInstallSession(rec.sessionId, {
        phase: 'interrupted', interruptedFromPhase: rec.phase, updatedAtMs: nowMs,
      });
      const updated = this.repo.getFirmwareInstallSession(rec.sessionId) ??
        { ...rec, phase: 'interrupted', interruptedFromPhase: rec.phase, updatedAtMs: nowMs };
      marked.push({ ...updated, recoveryGuidance: firmwareInstallRecoveryGuidance(updated) });
    }
    return marked;
  }

  /**
   * One-time scan for the first list after an application restart: any
   * session left in an active phase by the previous process is interrupted,
   * regardless of age. Later scans use the stale threshold only, so a live
   * install being polled by the UI is never marked interrupted mid-write.
   * No-op (but not consumed) when storage is not readable yet.
   */
  detectInterruptedOnFirstScan(nowMs: number = this.now()): FirmwareInstallSessionWithGuidance[] {
    if (this.startupScanDone) return [];
    let marked: FirmwareInstallSessionWithGuidance[];
    try {
      // Previous-process leftovers only: sessions begun by this process
      // (tracked at begin()) are live installations, however fresh, and
      // must never be swept up by the zero-age first scan.
      marked = this.detectInterrupted(nowMs, 0, { excludeSessionIds: this.ownedSessionIds });
    } catch {
      return [];
    }
    this.startupScanDone = true;
    return marked;
  }

  private requireSession(sessionId: string): FirmwareInstallSessionRecord {
    const rec = this.repo.getFirmwareInstallSession(sessionId);
    if (!rec) {
      throw new GcsError('VALIDATION_ERROR', `Firmware install session not found: ${sessionId}`);
    }
    return rec;
  }
}
