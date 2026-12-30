import type { Device } from './firmwareUpdate.ts';

// Pure, browser-safe post-DFU Betaflight/INAV serial discovery & MSP startup evaluation.
// Strictly isolated from MAVLink — never references MAVLink types, transports, or endpoints.

export interface PostDfuMspContext {
  stack: 'betaflight' | 'inav';
  version: string;
  target: string;
  manufacturer?: string;
  dfuSerial: string;
  baselinePaths: string[];
  previousPort?: string;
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
  ctx: Pick<PostDfuMspContext, 'dfuSerial' | 'baselinePaths' | 'previousPort'>,
): SerialCandidateResult {
  const eligible = devices.filter(isEligibleSerialDevice);
  const dfuSerialLower = ctx.dfuSerial.toLowerCase();
  const baseline = new Set(ctx.baselinePaths);

  // Priority 1: exact USB serial match (works even when COM/tty port number changed!)
  const serialMatches = eligible.filter(
    (d) => d.serialNumber && d.serialNumber.toLowerCase() === dfuSerialLower,
  );
  if (serialMatches.length > 1) {
    return {
      state: 'ambiguous',
      message: 'Multiple serial interfaces match this controller’s USB serial number. Disconnect extra devices and retry verification.',
      devices: serialMatches,
    };
  }
  if (serialMatches.length === 1) {
    const device = serialMatches[0]!;
    return {
      state: 'found',
      device,
      matchMethod: 'serial-match',
      portChanged: !!(ctx.previousPort && ctx.previousPort !== device.path),
    };
  }

  // Priority 2: single newly appeared USB serial device (handles controllers whose DFU and VCP serials differ)
  const newlyAppeared = eligible.filter((d) => !baseline.has(d.path));
  if (newlyAppeared.length > 1) {
    return {
      state: 'ambiguous',
      message: 'Multiple new USB serial ports appeared after DFU exit. Disconnect other boards or pick the exact port below to verify.',
      devices: newlyAppeared,
    };
  }
  if (newlyAppeared.length === 1) {
    const device = newlyAppeared[0]!;
    return {
      state: 'found',
      device,
      matchMethod: 'new-vcp-port',
      portChanged: !!(ctx.previousPort && ctx.previousPort !== device.path),
    };
  }

  return {
    state: 'waiting',
    message: 'Waiting for controller to leave DFU mode and enumerate its USB serial port…',
  };
}

export interface EvaluatedMspStartup {
  state: 'confirmed' | 'mismatch' | 'unconfirmed';
  headline: string;
  detail: string;
  autoReflashAllowed: false;
}

export function expectedVariantForStack(stack: 'betaflight' | 'inav'): 'BTFL' | 'INAV' {
  return stack === 'betaflight' ? 'BTFL' : 'INAV';
}

export function evaluateMspStartupOutcome(
  res: MspStartupProbeResponse,
  expected: Pick<PostDfuMspContext, 'stack' | 'version' | 'target' | 'manufacturer'>,
): EvaluatedMspStartup {
  const wantVariant = expectedVariantForStack(expected.stack);
  if (!res.responded) {
    return {
      state: 'unconfirmed',
      headline: 'Startup unconfirmed',
      detail:
        `No read-only MSP response received on ${res.port}. Do not automatically reflash. ` +
        'Confirm the controller exited DFU mode, wait for it to finish booting, and retry read-only verification manually.',
      autoReflashAllowed: false,
    };
  }

  const reportedLabel = `${res.variant ?? '?'} ${res.version ?? '?'} · ${res.boardName || res.targetName || 'target unknown'}`;
  const issues: string[] = [];
  if (res.variant && res.variant !== wantVariant) {
    issues.push(`variant ${res.variant} != ${wantVariant}`);
  }
  if (res.version && res.version !== expected.version) {
    issues.push(`version ${res.version} != ${expected.version}`);
  }
  const reportedTargets = [res.boardName, res.targetName].filter((v): v is string => !!v).map((v) => v.toUpperCase());
  if (reportedTargets.length && !reportedTargets.includes(expected.target.toUpperCase())) {
    issues.push(`target ${reportedTargets[0]} != ${expected.target.toUpperCase()}`);
  }
  if (expected.manufacturer && res.manufacturerId && res.manufacturerId.toUpperCase() !== expected.manufacturer.toUpperCase()) {
    issues.push(`manufacturer ${res.manufacturerId} != ${expected.manufacturer}`);
  }

  if (res.status === 'mismatch' || issues.length > 0 || res.matchesExpected === false) {
    return {
      state: 'mismatch',
      headline: 'Version or target mismatch',
      detail:
        `Reported ${reportedLabel} on ${res.port}, expected ${wantVariant} ${expected.version} · ${expected.target}. ` +
        `Mismatch: ${res.mismatchReason || issues.join('; ')}. Automatic reflashing is blocked — inspect the controller before flying.`,
      autoReflashAllowed: false,
    };
  }

  const missingIdentity = !res.variant || !res.version || !reportedTargets.length;
  if (res.status === 'unconfirmed' || missingIdentity) {
    return {
      state: 'unconfirmed',
      headline: 'Startup unconfirmed',
      detail:
        `Controller responded on ${res.port} (${reportedLabel}), but full identity confirmation was incomplete` +
        (res.mismatchReason ? ` (${res.mismatchReason})` : '') +
        '. Automatic reflashing is disabled; verify target and version manually.',
      autoReflashAllowed: false,
    };
  }

  return {
    state: 'confirmed',
    headline: 'Confirmed startup',
    detail:
      `Verified ${reportedLabel} on ${res.port}` +
      (res.apiVersion ? ` (MSP API ${res.apiVersion})` : '') +
      (res.manufacturerId ? ` · ${res.manufacturerId}` : '') +
      '. Serial connection released cleanly.',
    autoReflashAllowed: false,
  };
}
