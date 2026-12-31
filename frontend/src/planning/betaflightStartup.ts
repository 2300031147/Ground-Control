import { matchController } from './controllerIdentity.ts';
import type { Device, FirmwareVerificationOutcome } from './firmwareUpdate.ts';
import { firmwareVersionMatchLevel } from './firmwareVersion.ts';

// Pure, browser-safe post-DFU Betaflight/INAV serial discovery & MSP startup evaluation.
// Strictly isolated from MAVLink — never references MAVLink types, transports, or endpoints.

export interface PostDfuMspContext {
  stack: 'betaflight' | 'inav';
  version: string;
  target: string;
  manufacturer?: string;
  /** Expected 4-character MSP_BOARD_INFO board identifier, when the reviewed package records one. */
  boardId?: string;
  /** Expected MSP_BOARD_INFO hardware revision, when the reviewed package records one. */
  hardwareRevision?: number;
  /** INAV MSP_BOARD_INFO reports no manufacturer string; absence must not block confirmation. */
  manufacturerOptional?: boolean;
  dfuSerial: string;
  baselinePaths: string[];
  previousPort?: string;
  /** USB topology of the pre-DFU device (Linux locationId or Windows pnpId); disambiguates duplicate serials. */
  topologyKey?: string;
}

export interface MspStartupProbeResponse {
  port: string;
  responded: boolean;
  status?: 'confirmed' | 'mismatch' | 'unconfirmed';
  connectionReleased?: boolean;
  variant?: string;
  version?: string;
  apiVersion?: string;
  boardId?: string;
  hardwareRevision?: number;
  targetName?: string;
  boardName?: string;
  manufacturerId?: string;
  buildInfo?: string;
  matchesExpected?: boolean;
  mismatchReason?: string;
  autoReflashAllowed?: false;
}

export type SerialDeviceCandidate = Device & { radioAdapter?: boolean };

export type SerialCandidateResult =
  | { state: 'waiting'; message: string }
  | { state: 'found'; device: SerialDeviceCandidate; matchMethod: 'serial-match' | 'new-vcp-port'; portChanged: boolean }
  | { state: 'ambiguous'; message: string; devices: SerialDeviceCandidate[] };

function isDfuDevice(d: SerialDeviceCandidate): boolean {
  const vid = (d.vendorId ?? '').toLowerCase().replace(/^0x/, '');
  const pid = (d.productId ?? '').toLowerCase().replace(/^0x/, '');
  return vid === '0483' && pid === 'df11';
}

function isEligibleSerialDevice(d: SerialDeviceCandidate): boolean {
  if (!d.path || d.radioAdapter === true || isDfuDevice(d)) return false;
  return !!d.serialNumber || !!d.vendorId;
}

/**
 * Locates the USB serial interface of a controller returning from DFU mode.
 * Handles changed COM / /dev/ttyACM* port numbers cleanly while blocking ambiguous matches.
 */
export function locatePostDfuSerialCandidates(
  devices: SerialDeviceCandidate[],
  ctx: Pick<PostDfuMspContext, 'dfuSerial' | 'baselinePaths' | 'previousPort' | 'topologyKey'>,
): SerialCandidateResult {
  const eligible = devices.filter(isEligibleSerialDevice);
  const baseline = new Set(ctx.baselinePaths);
  // Serials of devices still sitting at baseline paths count as pre-existing boards;
  // anything else newly appeared after DFU exit is a re-enumeration candidate.
  const baselineSerials = new Set(
    eligible.filter((d) => baseline.has(d.path) && d.serialNumber).map((d) => d.serialNumber!.trim().toLowerCase()),
  );

  const match = matchController(
    eligible,
    { serialNumber: ctx.dfuSerial, locationId: ctx.topologyKey },
    { mode: 're-enumeration', allowNewDevice: true, baselineSerials },
  );

  if (match.state === 'matched') {
    return {
      state: 'found',
      device: match.device as SerialDeviceCandidate,
      matchMethod: match.method === 'new-device' ? 'new-vcp-port' : 'serial-match',
      portChanged: !!(ctx.previousPort && ctx.previousPort !== match.device.path),
    };
  }
  if (match.state === 'ambiguous') {
    return {
      state: 'ambiguous',
      message: `${match.reason} Disconnect other boards or pick the exact port below to verify.`,
      devices: match.candidates as SerialDeviceCandidate[],
    };
  }
  return {
    state: 'waiting',
    message: 'Waiting for controller to leave DFU mode and enumerate its USB serial port…',
  };
}

export interface EvaluatedMspStartup {
  state: 'confirmed' | 'mismatch' | 'unconfirmed';
  /** Canonical Prompt-3 contract outcome for this local probe classification.
   *  Advisory only: where an install session exists, the backend
   *  verify-complete outcome remains authoritative for completion. */
  verificationOutcome: FirmwareVerificationOutcome;
  headline: string;
  detail: string;
  /** Actionable recovery steps for mismatch/unconfirmed states; empty when confirmed. */
  recoveryGuidance: string[];
  autoReflashAllowed: false;
}

const GUIDANCE_NO_RESPONSE = [
  'Wait for the controller to leave DFU mode and finish booting, then unplug/replug USB without holding BOOT.',
  'Ensure only this controller is connected, then retry the read-only verification below.',
  'If the board never enumerates a serial port, open STM32 DFU recovery in the Firmware wizard and recheck the installed package against your saved backup.',
  'Do not fly and do not reflash automatically — automatic reflashing stays blocked.',
];
const GUIDANCE_MISMATCH = (target: string) => [
  'Do not fly with this firmware.',
  `Disconnect USB and confirm the board silkscreen matches the installed package target (${target}) before touching it again.`,
  'Re-enter DFU mode with the BOOT button and install only the package matching the reported board, or restore the saved backup readback.',
  'Automatic reflashing is blocked; reinstall manually only after review.',
];
const GUIDANCE_INCOMPLETE = [
  'Retry the read-only verification with only this controller connected.',
  'Compare family, version, target and manufacturer in Betaflight Configurator against the installed package.',
  'If identity stays incomplete, treat startup as unconfirmed: do not fly until the board is inspected.',
];

export function expectedVariantForStack(stack: 'betaflight' | 'inav'): 'BTFL' | 'INAV' {
  return stack === 'betaflight' ? 'BTFL' : 'INAV';
}

export function evaluateMspStartupOutcome(
  res: MspStartupProbeResponse,
  expected: Pick<PostDfuMspContext, 'stack' | 'version' | 'target' | 'manufacturer' | 'boardId' | 'hardwareRevision' | 'manufacturerOptional'>,
): EvaluatedMspStartup {
  const wantVariant = expectedVariantForStack(expected.stack);
  if (!res.responded) {
    return {
      state: 'unconfirmed',
      verificationOutcome: 'timeout',
      headline: 'Startup unconfirmed',
      detail:
        `No read-only MSP response received on ${res.port}. Do not automatically reflash. ` +
        'Confirm the controller exited DFU mode, wait for it to finish booting, and retry read-only verification manually.',
      recoveryGuidance: GUIDANCE_NO_RESPONSE,
      autoReflashAllowed: false,
    };
  }

  const reportedLabel = `${res.variant ?? '?'} ${res.version ?? '?'} · ${res.boardName || res.targetName || 'target unknown'}`;
  const issues: string[] = [];
  if (res.variant && res.variant !== wantVariant) {
    issues.push(`variant ${res.variant} != ${wantVariant}`);
  }
  // Task 003: reconcile MSP version comparison with backend's shared policy.
  // Bare MSP FC_VERSION carries major.minor.patch without prerelease/build tags,
  // so matching series with missing build/tag evidence resolves to 'series-only'
  // rather than a false mismatch or a false exact-build confirmation.
  const versionLevel = res.version
    ? firmwareVersionMatchLevel(expected.version, res.version, res.buildInfo)
    : 'insufficient';
  if (res.version && versionLevel === 'mismatch') {
    issues.push(`version ${res.version} != ${expected.version}`);
  }
  const reportedTargets = [res.boardName, res.targetName].filter((v): v is string => !!v).map((v) => v.toUpperCase());
  if (reportedTargets.length && !reportedTargets.includes(expected.target.toUpperCase())) {
    issues.push(`target ${reportedTargets[0]} != ${expected.target.toUpperCase()}`);
  }
  if (expected.manufacturer && res.manufacturerId && res.manufacturerId.toUpperCase() !== expected.manufacturer.toUpperCase()) {
    issues.push(`manufacturer ${res.manufacturerId} != ${expected.manufacturer}`);
  }
  if (expected.boardId && res.boardId && res.boardId.toUpperCase() !== expected.boardId.toUpperCase()) {
    issues.push(`board identifier ${res.boardId} != ${expected.boardId.toUpperCase()}`);
  }
  if (expected.hardwareRevision !== undefined && res.hardwareRevision !== undefined &&
      res.hardwareRevision !== expected.hardwareRevision) {
    issues.push(`hardware revision ${res.hardwareRevision} != ${expected.hardwareRevision}`);
  }

  if (res.status === 'mismatch' || issues.length > 0 || res.matchesExpected === false) {
    return {
      state: 'mismatch',
      verificationOutcome: 'mismatch',
      headline: 'Version or target mismatch',
      detail:
        `Reported ${reportedLabel} on ${res.port}, expected ${wantVariant} ${expected.version} · ${expected.target}. ` +
        `Mismatch: ${res.mismatchReason || issues.join('; ')}. Automatic reflashing is blocked — inspect the controller before flying.`,
      recoveryGuidance: GUIDANCE_MISMATCH(expected.target),
      autoReflashAllowed: false,
    };
  }

  const missingIdentity = !res.variant || !res.version || !reportedTargets.length ||
    (expected.manufacturer !== undefined && expected.manufacturer !== '' && !res.manufacturerId && !expected.manufacturerOptional) ||
    (!!expected.boardId && !res.boardId) ||
    (expected.hardwareRevision !== undefined && res.hardwareRevision === undefined);
  if (res.status === 'unconfirmed' || missingIdentity || versionLevel === 'insufficient') {
    return {
      state: 'unconfirmed',
      verificationOutcome: 'unavailable',
      headline: 'Startup unconfirmed',
      detail:
        `Controller responded on ${res.port} (${reportedLabel}), but full identity confirmation was incomplete` +
        (res.mismatchReason ? ` (${res.mismatchReason})` : '') +
        '. Automatic reflashing is disabled; verify target and version manually.',
      recoveryGuidance: GUIDANCE_INCOMPLETE,
      autoReflashAllowed: false,
    };
  }

  if (versionLevel === 'series') {
    return {
      state: 'confirmed',
      verificationOutcome: 'series-only',
      headline: 'Series-only startup match',
      detail:
        `Matched release series ${reportedLabel} on ${res.port}` +
        ` (expected ${expected.version}; exact build/prerelease tag is not independently reported by MSP FC_VERSION)` +
        (res.apiVersion ? ` (MSP API ${res.apiVersion})` : '') +
        (res.manufacturerId ? ` · ${res.manufacturerId}` : '') +
        (res.boardId ? ` · Board ID ${res.boardId}` : '') +
        (res.hardwareRevision !== undefined ? ` · HW rev ${res.hardwareRevision}` : '') +
        '. Serial connection released cleanly.',
      recoveryGuidance: [],
      autoReflashAllowed: false,
    };
  }

  return {
    state: 'confirmed',
    verificationOutcome: 'exact',
    headline: 'Confirmed startup',
    detail:
      `Verified ${reportedLabel} on ${res.port}` +
      (res.apiVersion ? ` (MSP API ${res.apiVersion})` : '') +
      (res.manufacturerId ? ` · ${res.manufacturerId}` : '') +
      (res.boardId ? ` · Board ID ${res.boardId}` : '') +
      (res.hardwareRevision !== undefined ? ` · HW rev ${res.hardwareRevision}` : '') +
      '. Serial connection released cleanly.',
    recoveryGuidance: [],
    autoReflashAllowed: false,
  };
}
