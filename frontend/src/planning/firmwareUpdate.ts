import { crossFlightUsb, vehicleFamily } from './firmwareTargets.ts';
import type { Vehicle } from '../contracts.ts';
import { isLive } from '../api/controllers.ts';
import type { Restart, RebootOutcome } from './dfuse.ts';
import {
  parseFirmwareVersionIdentity,
  type FirmwareVerificationOutcome,
  type FirmwareVersionIdentity,
} from './firmwareVersion.ts';

export { parseFirmwareVersionIdentity } from './firmwareVersion.ts';
export type { FirmwareVerificationOutcome, FirmwareVersionIdentity } from './firmwareVersion.ts';

export type { RebootOutcome } from './dfuse.ts';
export type Stack = 'ardupilot' | 'px4';
export type RadioLinkModel = 'CrossFlight' | 'CrossFlight-CE' | 'CrossRace' | 'CrossRace-Pro';
// 8836:1717 is a family hint. Only a more specific USB label distinguishes CE and Pro.
export function radioLinkMatches(hint: RadioLinkModel | null | undefined, model?: string) {
  if (!hint) return true;
  if (hint === 'CrossFlight') return model !== 'CrossRace';
  return hint === model;
}
export interface RadioLinkProbe {
  usbModel: RadioLinkModel;
  model?: RadioLinkModel;
  installed?: { family: string; version: string };
}
export interface Release {
  legacy?: boolean;
  id: string;
  model: string;
  family: string;
  version: string;
  channel: 'Stable' | 'Beta' | 'Previous' | 'Development' | 'RadioLink';
  size?: number;
  /** Publication timestamp when the upstream catalog provides one. */
  publishedAtMs?: number;
  /** Backend downgrade/channel risk warning for this release, when applicable. */
  downgradeWarning?: string | null;
}
export interface Device {
  path: string;
  firmwareModel?: RadioLinkModel | 'mini-pix' | 'conflict';
  serialNumber: string;
  vendorId: string;
  productId?: string;
  friendlyName?: string;
  manufacturer?: string;
  /** Windows PnP instance path (USB topology identity). */
  pnpId?: string;
  /** Linux USB hub/port topology (e.g. '1-1.2'); stable across mode changes on the same port. */
  locationId?: string;
  radioAdapter?: boolean;
  recoveryEligible?: boolean;
}
export interface AutoRebootInfo {
  supported: boolean;
  attempted: boolean;
  sent: boolean;
  acknowledged: boolean;
  fallbackRequired: boolean;
  firmwareFamily: 'ardupilot' | 'px4' | 'radiolink' | 'generic' | 'unknown';
  methodLabel?: string;
  reason?: string;
  expectedTimeoutMs: number;
  initialPort: string;
  initialVidPid: string;
  baselineSerials: string[];
}
export interface Probe {
  radioLink?: RadioLinkProbe;
  port: string;
  previousPort?: string;
  portChanged?: boolean;
  reidentifiedBy?: 'board-id-after-reboot';
  serial: string;
  boardId: number;
  blRev: number;
  flashSize: number;
  boardRev: number;
}
/** Structured DFU recovery kind (display channel strings stay human text). */
export type RecoveryKind = 'dfu-single-region' | 'dfu-multi-region';

export interface Package {
  legacy?: boolean;
  base64: string;
  sha256: string;
  integrity: string;
  imageSize: number;
  stack: Stack;
  version: string;
  family: string;
  channel: string;
  model: string;
  boardId: number;
  manufacturer?: string;
  hardwareRevision?: string;
  /** Structured recovery provenance for DFU installs; board-ID evidence is mandatory for these. */
  recoveryKind?: RecoveryKind;
  /** Explicit DFU installation marker (typed replacement for channel-prefix checks). */
  dfu?: boolean;
  /** Offline firmware-library package this image was staged from, when known. */
  libraryPackageId?: string;
}
export interface Review {
  externalSize?: number;
  crcVerified: boolean;
  ticket: string;
  expires: number;
  imageSize: number;
  sha256: string;
  alreadyInstalled?: boolean;
}
export interface Installed {
  serial: string;
  /** Additional recorded USB identities for the same physical controller
   *  (e.g. application-mode serial captured before bootloader entry). */
  serialAliases?: string[];
  started: number;
  image: Omit<Package, 'base64'>;
  restart?: Partial<Restart>;
  /** Persistent install session to complete only after confirmed startup. */
  installSessionId?: string;
}
/**
 * Firmware-version identity via the canonical shared parser
 * (./firmwareVersion.ts, generated from the backend source). Kept as the
 * frontend-facing name; returns the full shared identity.
 */
export function firmwareVersionIdentity(
  raw?: string | null,
): FirmwareVersionIdentity | undefined {
  return parseFirmwareVersionIdentity(raw);
}

/**
 * Unified firmware startup-verification contract (Prompt 3), mirroring the
 * backend domain types in install-sessions.ts. The backend is authoritative
 * for installation completion: every verify-complete response carries one
 * canonical outcome + machine-readable reason code, and every frontend
 * workflow (guided, manual, DFU recovery, bootloader recovery, interrupted
 * session recovery) consumes the same parsed shape instead of ad-hoc
 * `{verified, detail}` literals.
 */

export interface FirmwareVerificationResult {
  verified: boolean;
  outcome: FirmwareVerificationOutcome;
  reasonCode: string;
  detail: string;
  matchLevel?: string;
  /** Session-bound verified USB identities from the backend (Prompt 4):
   *  every serial the install session has bound to this controller. */
  confirmedSerials?: string[];
}

/**
 * Verification-attempt identity (Prompt 5): a composite key over everything
 * a verification result belongs to — install session, controller serial,
 * firmware identity and recovery/verification method. Verification state
 * must reset whenever the key changes, and asynchronous responses must be
 * applied only while their captured key is still current, so a late
 * response from an earlier installation attempt can never overwrite the
 * current attempt's state.
 */
export interface VerificationAttemptIdentity {
  sessionId?: string | null;
  serial?: string | null;
  /** Firmware identity component, e.g. `${stack}@${version}#${boardId}` (+ start time for repeat attempts). */
  firmware?: string | null;
  /** Recovery/verification method, e.g. 'telemetry', 'msp:inav', 'dfu-multi-region'. */
  method?: string | null;
}

export function verificationAttemptKey(id: VerificationAttemptIdentity): string {
  return [id.sessionId ?? '', id.serial ?? '', id.firmware ?? '', id.method ?? ''].join('|');
}

export const FIRMWARE_VERIFICATION_LABELS: Record<FirmwareVerificationOutcome, string> = {
  exact: 'Exact version confirmed',
  'series-only': 'Series-only match confirmed (exact build not verified)',
  'bootloader-verified': 'Bootloader verified (version not checked)',
  mismatch: 'Version or identity mismatch',
  unavailable: 'Verification evidence unavailable',
  timeout: 'Verification timed out',
};

/** True when a startup assessment confirms running firmware (exact OR series-only). */
export function isConfirmingAssessment(
  assessment: StartupAssessment | null | undefined,
): boolean {
  return assessment?.kind === 'confirmed-exact' || assessment?.kind === 'series-only';
}

export function isSeriesOnlyOutcome(outcome: FirmwareVerificationOutcome | undefined): boolean {
  return outcome === 'series-only';
}

export function isExactOutcome(outcome: FirmwareVerificationOutcome | undefined): boolean {
  return outcome === 'exact';
}

export function isBootloaderOnlyOutcome(outcome: FirmwareVerificationOutcome | undefined): boolean {
  return outcome === 'bootloader-verified';
}

/**
 * Parse/validate a verify-complete response into the contract shape.
 * Legacy or malformed responses fall back to deriving the outcome from
 * `verified` + `matchLevel` exactly as the backend derives it; a response
 * claiming `verified: true` can never parse to a non-confirming outcome.
 */
export function parseFirmwareVerificationResponse(res: unknown): FirmwareVerificationResult {
  const r = (res && typeof res === 'object' ? res : {}) as Record<string, unknown>;
  const verified = r.verified === true;
  const matchLevel = typeof r.matchLevel === 'string' ? r.matchLevel : undefined;
  const derived: FirmwareVerificationOutcome = verified
    ? matchLevel === 'exact' ? 'exact' : 'series-only'
    : matchLevel === 'mismatch' ? 'mismatch' : 'unavailable';
  const rawOutcome = r.outcome;
  const outcome: FirmwareVerificationOutcome =
    rawOutcome === 'exact' || rawOutcome === 'series-only' || rawOutcome === 'bootloader-verified' ||
    rawOutcome === 'mismatch' || rawOutcome === 'unavailable' || rawOutcome === 'timeout'
      ? rawOutcome
      : derived;
  // Contract invariant: only exact/series-only/bootloader-verified confirm
  // completion, and a confirming outcome only ever accompanies
  // verified=true. (Bootloader-verified confirms the restored-bootloader
  // session only — never an exact firmware version; see Prompt 8.)
  const confirms = outcome === 'exact' || outcome === 'series-only' || outcome === 'bootloader-verified';
  const finalOutcome = confirms !== verified ? derived : outcome;
  const reasonCode = typeof r.reasonCode === 'string' && r.reasonCode
    ? r.reasonCode
    : verified
      ? finalOutcome === 'exact' ? 'confirmed-exact'
        : finalOutcome === 'bootloader-verified' ? 'bootloader-verified'
        : 'confirmed-series-only'
      : finalOutcome === 'mismatch' ? 'version-mismatch'
      : finalOutcome === 'timeout' ? 'probe-timeout'
      : 'insufficient-evidence';
  const confirmedSerials = Array.isArray(r.confirmedSerials)
    ? [...new Map(
        r.confirmedSerials
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => [s.trim().toLowerCase(), s.trim()] as const)
          // Keep the first-seen casing (backend orders current identity first).
          .filter(([key], i, arr) => arr.findIndex(([k]) => k === key) === i),
      ).values()]
    : undefined;
  return {
    verified,
    outcome: finalOutcome,
    reasonCode,
    detail: typeof r.detail === 'string' ? r.detail : '',
    ...(matchLevel ? { matchLevel } : {}),
    ...(confirmedSerials?.length ? { confirmedSerials } : {}),
  };
}
export interface RebootEvidence {
  outcome: RebootOutcome;
  bootError?: string;
}

const REBOOT_OUTCOMES: readonly RebootOutcome[] = ['acknowledged', 'requested', 'failed', 'unsupported', 'unknown'];

/**
 * Normalize any restart evidence shape (typed frontend adapters, backend
 * JSON with legacy booleans, or nothing) into the typed outcome.
 * Evidence-free input is `unknown` — never an assumed success. The
 * legacy boolean pair maps unambiguously: acknowledged > requested >
 * explicitly-not-sent (`false`) > unknown (fields absent).
 */
export function rebootEvidenceOf(
  result?: Partial<Restart> | { bootRequested?: boolean; bootAcknowledged?: boolean; bootError?: string; outcome?: string } | null,
): RebootEvidence {
  const bootError = typeof result?.bootError === 'string' && result.bootError ? result.bootError : undefined;
  if (result?.outcome && (REBOOT_OUTCOMES as readonly string[]).includes(result.outcome)) {
    return { outcome: result.outcome as RebootOutcome, ...(bootError ? { bootError } : {}) };
  }
  if (result?.bootAcknowledged) return { outcome: 'acknowledged', ...(bootError ? { bootError } : {}) };
  if (result?.bootRequested) return { outcome: 'requested', ...(bootError ? { bootError } : {}) };
  if (result?.bootRequested === false) return { outcome: 'failed', ...(bootError ? { bootError } : {}) };
  return { outcome: 'unknown', ...(bootError ? { bootError } : {}) };
}

export function restartNotice(result?: Partial<Restart>) {
  const evidence = rebootEvidenceOf(result);
  switch (evidence.outcome) {
    case 'acknowledged':
      return 'Automatic restart accepted. Keep USB connected.';
    case 'requested':
      return 'Restart requested. The controller did not acknowledge before disconnect or timeout. Keep USB connected and check startup.';
    case 'failed':
      return 'Automatic restart could not be sent. Check the controller before retrying. Do not repeat the flash.' +
        (evidence.bootError ? ` (${evidence.bootError})` : '');
    case 'unsupported':
      return 'Automatic restart is not supported for this installation. Restart the controller manually and check startup.';
    default:
      return 'Keep USB connected and check startup.';
  }
}
export function optionsFor(releases: Release[], channel: string, family: string, model: string) {
  const track = releases.filter((r) => r.channel === channel);
  const families = [...new Set(track.map((r) => r.family))];
  const vehicle = families.includes(family) ? family : !family && families.length === 1 ? families[0] : '';
  const builds = track.filter((r) => r.family === vehicle);
  const models = [...new Set(builds.map((r) => r.model))].sort();
  const variant = models.includes(model) ? model : !model && models.length === 1 ? models[0] : '';
  const versions = builds
    .filter((r) => r.model === variant)
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
  return { families, vehicle, models, variant, versions };
}
/** Typed startup assessment: workflow decisions use `kind`, never the
 * human-readable `message` text. */
export type StartupAssessmentKind = 'confirmed-exact' | 'series-only' | 'unconfirmed';
export interface StartupAssessment {
  kind: StartupAssessmentKind;
  message: string;
}
const unconfirmed = (message: string): StartupAssessment => ({ kind: 'unconfirmed', message });

export function rebootStatus(
  installed: Installed,
  devices: Device[],
  ports: { radio?: boolean; path: string; linkId?: string }[],
  vehicles: Vehicle[],
): StartupAssessment | null {
  const recordedSerials = [installed.serial, ...(installed.serialAliases ?? [])].filter(Boolean);
  const matches = (devices ?? []).filter((d) => recordedSerials.includes(d.serialNumber));
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    // Identical controllers sharing a serial: never silently pick one after restart.
    return unconfirmed('Multiple controllers report a recorded USB serial number (' + matches.map((m) => m.serialNumber).join(', ') + '). Disconnect the extra controllers and confirm this controller by its exact USB port.');
  }
  const link = (ports ?? []).find((p) => !p.radio && p.path === matches[0]?.path);
  if (!link) return null;
  const candidates = (vehicles ?? []).filter(
    (v) =>
      v.identity.componentId === 1 &&
      isLive(v) &&
      v.identity.linkId === link.linkId &&
      v.firstSeenAtMs >= installed.started,
  );
  if (candidates.length > 1) return unconfirmed('More than one controller responded. Check the USB connection.');
  const vehicle = candidates[0];
  if (!vehicle) return null;
  const { firmwareFamily, firmwareVersion: version, hardware } = vehicle.identity;
  const image = installed.image;
  if (image.channel === 'RadioLink' && (matches[0]?.firmwareModel === 'mini-pix' ||
      matches[0]?.firmwareModel === 'conflict' ||
      !radioLinkMatches(crossFlightUsb(matches[0]), image.model)))
    return unconfirmed('RadioLink model differs after restart. Check the USB device.');
  // Board evidence by stack: ArduPilot reports apjBoardId, PX4 reports
  // px4BoardId (same high-word board type in AUTOPILOT_VERSION).
  const reportedBoardId = hardware?.apjBoardId ?? hardware?.px4BoardId;
  // Unspecified expectations (boardId 0 / family '') skip that comparison
  // instead of mismatching every controller; they simply cannot confirm.
  if (firmwareFamily !== image.stack ||
      (image.boardId && reportedBoardId && reportedBoardId !== image.boardId))
    return unconfirmed('Controller identity differs after restart. Check the USB device.');
  // DFU recoveries (structured recoveryKind, or the explicit dfu marker)
  // require board-ID evidence: without a reported board ID the recovery
  // stays unconfirmed even if the version matches. This mirrors the
  // backend, which requires the recorded board ID.
  if ((image.recoveryKind !== undefined || image.dfu === true) && !reportedBoardId)
    return unconfirmed('Telemetry received. Board ID unavailable, so recovery remains unconfirmed.');
  if (image.stack === 'ardupilot' && image.family && image.family !== 'Custom') {
    const reported = vehicleFamily(vehicle.identity.mavType);
    if (!reported) return unconfirmed('Reconnected. Vehicle type unavailable. Check the installed firmware.');
    if (reported !== image.family)
      return unconfirmed('Vehicle mismatch. Expected ' + image.family + ', but the controller reports ' + reported + '.');
  }
  if (!version) return null;
  const expected = firmwareVersionIdentity(image.version);
  if (!expected) return unconfirmed('Reconnected · ' + version.formatted + '. This package has no release number to compare.');
  const semver = [version.major, version.minor, version.patch].join('.');
  const reported = firmwareVersionIdentity(version.formatted);
  if (
    semver !== expected.series ||
    version.releaseType !== expected.kind ||
    (reported?.tagNumber !== undefined && expected.tagNumber !== undefined && reported.tagNumber !== expected.tagNumber) ||
    (reported?.build !== undefined && expected.build !== undefined && reported.build !== expected.build)
  )
    return unconfirmed('Version mismatch. Controller reports ' + version.formatted + ' instead of ' + image.version + '.');
  if (reported?.exact !== expected.exact || image.legacy)
    return { kind: 'series-only', message: 'Release series matches · ' + version.formatted + '. Exact build unconfirmed.' };
  return {
    kind: 'confirmed-exact',
    message:
      'Running version confirmed · ' + version.formatted +
      (reportedBoardId ? '' : '. Board ID unavailable after restart.'),
  };
}
