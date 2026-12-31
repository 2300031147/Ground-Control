import { radioLinkMatches, type AutoRebootInfo, type Device, type Installed, type Package, type Probe, type Review } from '../../planning/firmwareUpdate.ts';
import { firmwareRestriction } from '../../planning/firmwareTargets.ts';

/**
 * Guided-wizard pure logic (Prompt 118): session/stage types and the
 * side-effect-free device-identity, blocking, family-change and
 * verification-candidate decisions that Firmware.tsx previously computed
 * inline. Install orchestration (begin/probe/prepare/install) and rendering
 * stay in Firmware.tsx; everything here is deterministic and unit-tested
 * without a device.
 */
export interface Session {
  id: string;
  device: Device;
  reported?: number;
  stack: 'px4' | 'ardupilot';
  family: string;
  currentVersion?: string;
  radioLink: boolean;
  autoReboot?: AutoRebootInfo;
  startedAt: number;
  /** Engine backup captured automatically before bootloader entry, when a running vehicle was connected. */
  preUpdateBackupId?: string;
  /** Vehicle key the pre-update backup was captured under (for session binding after execute). */
  backupVehicleKey?: string;
}

export type Stage = { image: Package; review: Review; action: 'offer' | 'reinstall' | 'update' };

export const FIRMWARE_STEPS = ['Connect', 'Choose', 'Review', 'Install'] as const;

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : 'Operation failed');

/** Stable identity key for a directly-connected USB device. */
export function deviceKey(d: Device): string {
  return JSON.stringify([d.path, d.vendorId, d.productId, d.serialNumber]);
}

/** Serial numbers shared by more than one visible controller (never auto-select among them). */
export function duplicatedSerialNumbers(ports: Device[]): Set<string> {
  return new Set(
    ports.filter((d) => ports.some((o) => o !== d && o.serialNumber === d.serialNumber)).map((d) => d.serialNumber),
  );
}

/**
 * Whether installing `stage` changes the ArduPilot vehicle family and the
 * operator must explicitly confirm the change. Non-ArduPilot stages and
 * Custom images never require this confirmation.
 */
export function needsFamilyChangeConfirm(stage: Stage | undefined, currentFamily: string | undefined): boolean {
  return Boolean(
    stage && currentFamily && stage.image.stack === 'ardupilot' &&
    stage.image.family !== 'Custom' && currentFamily !== stage.image.family,
  );
}

/**
 * Installation block reason for the probed controller, or null when the
 * reviewed package may be installed. Preserves the exact RadioLink identity
 * re-check and the generic firmware restriction, in the original order.
 */
export function blockedReason(args: {
  probe: Probe | undefined;
  current: Device | undefined;
  sessionRadioLink: boolean | undefined;
}): string | null {
  const { probe, current, sessionRadioLink } = args;
  if (probe?.radioLink) {
    return probe.boardId !== 3 || current?.firmwareModel === 'mini-pix' || current?.firmwareModel === 'conflict' ||
      !radioLinkMatches(current?.firmwareModel, probe.radioLink.model)
      ? 'RadioLink identity changed. Identify the controller again.'
      : null;
  }
  if (sessionRadioLink) return 'RadioLink verification unavailable. Update the GCS or use RadioLink recovery.';
  return firmwareRestriction(probe?.boardId, current);
}

/** Detected serials (other than the recorded ones) the operator may confirm as the restarted controller. */
export function serialConfirmCandidates(ports: Device[], installed: Installed): Device[] {
  const recorded = [installed.serial, ...(installed.serialAliases ?? [])].map((s) => s.toLowerCase());
  return ports.filter((d) => d.serialNumber && !recorded.includes(d.serialNumber.toLowerCase()));
}

/**
 * All identities a pre-update backup may be recorded under, de-duplicated:
 * application serial captured while live, bootloader serial, and the
 * serial/aliases confirmed at startup verification.
 */
export function restoreAliasSerials(args: {
  appSerial: string | undefined;
  sessionSerial: string;
  installed: Installed;
}): string[] {
  return [...new Set([
    args.appSerial,
    args.sessionSerial,
    args.installed.serial,
    ...(args.installed.serialAliases ?? []),
  ].filter((x): x is string => typeof x === 'string' && x.length > 0))];
}

/**
 * Validate an execute result before the wizard may report flash success:
 * internal CRC and board must match the reviewed probe, and external flash
 * must be verified whenever the review declared an external image.
 */
export function assertInstallResult(
  result: { crcVerified: boolean; externalVerified?: boolean; boardId: number },
  stage: Stage,
  probeBoardId: number,
): void {
  if (
    !result.crcVerified ||
    result.boardId !== probeBoardId ||
    (!!stage.review.externalSize && result.externalVerified !== true)
  ) {
    throw Error('Complete internal and external flash verification was not confirmed.');
  }
}
