import {
  evaluateMspStartupOutcome,
  type EvaluatedMspStartup,
  type MspStartupProbeResponse,
  type PostDfuMspContext,
} from './betaflightStartup.ts';

// Pure, browser-safe INAV post-install startup evaluation. The reconnect-to-same-
// controller discovery is shared with the Betaflight flow (locatePostDfuSerialCandidates
// in betaflightStartup.ts); this module owns INAV-specific reporting: firmware
// verification and sensor health are evaluated and reported separately, and neither
// verdict overrides the other. No configuration-changing commands are involved — the
// backend INAV adapter only sends read-only MSP identity/status queries.

export { locatePostDfuSerialCandidates } from './betaflightStartup.ts';
export type { SerialCandidateResult, SerialDeviceCandidate } from './betaflightStartup.ts';

export interface InavReviewedPackage {
  version: string;
  target: string;
  boardId?: string;
  manufacturer?: string;
}

export interface InavFirmwareResult {
  status?: 'confirmed' | 'mismatch' | 'unconfirmed';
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

export type InavSensorHealthState = 'healthy' | 'degraded' | 'unconfirmed';

export interface InavSensorHealthResult {
  state?: InavSensorHealthState;
  available?: string[];
  faults?: string[];
  activeSensors?: string[];
  detail?: string;
}

export interface InavProbeResponse {
  port: string;
  responded: boolean;
  connectionReleased?: boolean;
  firmware: InavFirmwareResult;
  sensorHealth: InavSensorHealthResult;
  autoReflashAllowed?: false;
}

export interface EvaluatedInavSensorHealth {
  state: InavSensorHealthState;
  headline: string;
  detail: string;
  available: string[];
  faults: string[];
  autoReflashAllowed: false;
}

export interface EvaluatedInavStartup {
  /** Firmware verification verdict — independent of sensor health. */
  firmware: EvaluatedMspStartup;
  /** Sensor-health verdict — independent of firmware verification. */
  sensorHealth: EvaluatedInavSensorHealth;
  autoReflashAllowed: false;
}

function sensorHeadline(state: InavSensorHealthState): string {
  if (state === 'healthy') return 'Sensor health: healthy';
  if (state === 'degraded') return 'Sensor health: degraded';
  return 'Sensor health: unconfirmed';
}

/** Evaluates sensor health alone; never changes the firmware verdict. */
export function evaluateInavSensorHealthOutcome(res: Pick<InavProbeResponse, 'responded' | 'sensorHealth'>): EvaluatedInavSensorHealth {
  const available = res.sensorHealth?.available ?? [];
  const faults = res.sensorHealth?.faults ?? [];
  if (!res.responded || !res.sensorHealth?.state) {
    return {
      state: 'unconfirmed',
      headline: sensorHeadline('unconfirmed'),
      detail:
        res.sensorHealth?.detail ??
        'No sensor-status response received from the controller. Sensor health is unconfirmed and is reported separately from firmware verification.',
      available,
      faults,
      autoReflashAllowed: false,
    };
  }
  const state = res.sensorHealth.state;
  return {
    state,
    headline: sensorHeadline(state),
    detail:
      res.sensorHealth.detail ??
      (state === 'healthy'
        ? `All selected sensors healthy. Available sensors: ${available.join(', ') || 'none reported'}.`
        : state === 'degraded'
          ? `Sensor faults: ${faults.join('; ') || 'firmware reports unhealthy hardware'}.`
          : 'Sensor health could not be confirmed from the available responses.'),
    available,
    faults,
    autoReflashAllowed: false,
  };
}

/**
 * Evaluates an INAV probe response as two separate verdicts: firmware verification
 * (family INAV, version, board identifier, hardware target vs the reviewed package)
 * and sensor health. A degraded sensor never downgrades a confirmed firmware, and a
 * confirmed firmware never masks a sensor fault.
 */
export function evaluateInavStartupOutcome(
  res: InavProbeResponse,
  expected: InavReviewedPackage,
): EvaluatedInavStartup {
  const ctx: Pick<PostDfuMspContext, 'stack' | 'version' | 'target' | 'manufacturer'> = {
    stack: 'inav',
    version: expected.version,
    target: expected.target,
    manufacturer: expected.manufacturer,
  };
  const issues: string[] = [];
  if (expected.boardId && res.firmware.boardId && res.firmware.boardId.toUpperCase() !== expected.boardId.toUpperCase()) {
    issues.push(`board identifier ${res.firmware.boardId} != ${expected.boardId.toUpperCase()}`);
  }
  const flat: MspStartupProbeResponse = {
    port: res.port,
    responded: res.responded,
    status: res.firmware.status,
    connectionReleased: res.connectionReleased,
    variant: res.firmware.variant,
    version: res.firmware.version,
    apiVersion: res.firmware.apiVersion,
    boardId: res.firmware.boardId,
    hardwareRevision: res.firmware.hardwareRevision,
    targetName: res.firmware.targetName,
    boardName: res.firmware.boardName,
    manufacturerId: res.firmware.manufacturerId,
    buildInfo: res.firmware.buildInfo,
    matchesExpected: res.firmware.matchesExpected,
    mismatchReason: res.firmware.mismatchReason ?? (issues.length ? issues.join('; ') : undefined),
    autoReflashAllowed: false,
  };
  const firmware = evaluateMspStartupOutcome(flat, ctx);
  if (issues.length && firmware.state === 'confirmed') {
    return {
      firmware: {
        state: 'mismatch',
        headline: 'Version or target mismatch',
        detail:
          `Reported board identifier ${res.firmware.boardId} on ${res.port}, expected ${expected.boardId?.toUpperCase()}. ` +
          `Mismatch: ${issues.join('; ')}. Automatic reflashing is blocked — inspect the controller before flying.`,
        autoReflashAllowed: false,
      },
      sensorHealth: evaluateInavSensorHealthOutcome(res),
      autoReflashAllowed: false,
    };
  }
  return {
    firmware,
    sensorHealth: evaluateInavSensorHealthOutcome(res),
    autoReflashAllowed: false,
  };
}

/** Flattens an INAV probe response into the shared MSP identity shape for display. */
export function flattenInavProbeResponse(res: InavProbeResponse): MspStartupProbeResponse {
  return {
    port: res.port,
    responded: res.responded,
    status: res.firmware.status,
    connectionReleased: res.connectionReleased,
    variant: res.firmware.variant,
    version: res.firmware.version,
    apiVersion: res.firmware.apiVersion,
    boardId: res.firmware.boardId,
    hardwareRevision: res.firmware.hardwareRevision,
    targetName: res.firmware.targetName,
    boardName: res.firmware.boardName,
    manufacturerId: res.firmware.manufacturerId,
    buildInfo: res.firmware.buildInfo,
    matchesExpected: res.firmware.matchesExpected,
    mismatchReason: res.firmware.mismatchReason,
    autoReflashAllowed: false,
  };
}
