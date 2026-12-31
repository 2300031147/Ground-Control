/**
 * Mission resume after landing/battery replacement (Tasks 054/055).
 *
 * Persists mission identity, last confirmed item and execution context
 * keyed by the complete vehicle-session identity, then reconciles the
 * snapshot against the reconnected aircraft and its current mission
 * before offering an operator-confirmed resume preview. Nothing here
 * resumes automatically, and camera state is reconstructed only from
 * preceding mission commands — a capture payload is never re-issued
 * blindly at the resume point.
 */
export interface ExecutedMissionCommand {
  command: number;
  param1?: number | null;
  param2?: number | null;
  param3?: number | null;
  param4?: number | null;
}

export interface MissionRecoverySnapshot {
  vehicleKey: string;
  /** Complete session identity (vehicleKey + firstSeenAtMs); never vehicleKey alone. */
  sessionKey: string;
  missionId: string;
  /** Hash/identity of the uploaded mission item list at snapshot time. */
  missionItemsHash: string;
  lastConfirmedSeq: number;
  savedAtMs: number;
  /** Command ids executed up to (and including) lastConfirmedSeq. */
  executedCommands: number[];
  /** Optional full command parameters up to lastConfirmedSeq for accurate camera reconstruction. */
  executedCommandDetails?: ExecutedMissionCommand[];
  cameraTriggering: 'unknown' | 'off' | 'interval' | 'distance';
  surveyActive: boolean;
  /** Verified unique physical hardware UID when reported by the controller. */
  hardwareUid?: string | null;
}

export interface ReconnectEvidence {
  sessionKey: string;
  /** Vehicle key of the currently connected aircraft when reconciling a prior session after battery swap. */
  vehicleKey?: string;
  /** Explicit opt-in for prior-session recovery on the same vehicle key (still requires mission hash + progress reconciliation). */
  allowPriorSessionForVehicle?: boolean;
  /** Verified unique physical hardware UID of the currently connected controller, when available. */
  hardwareUid?: string | null;
  missionItemsHash: string | null;
  currentSeq: number | null;
  landedOrDisarmed: boolean;
}

export type ResumeAssessment =
  | {
      outcome: 'offer-resume';
      resumeSeq: number;
      cameraState: MissionRecoverySnapshot['cameraTriggering'];
      surveyActive: boolean;
      warnings: string[];
    }
  | { outcome: 'blocked'; reason: string };

const STORAGE_PREFIX = 'aerovhyn.missionRecovery.';

export function recoveryStorageKey(sessionKey: string): string {
  return STORAGE_PREFIX + sessionKey;
}

export function saveMissionSnapshot(
  storage: Pick<Storage, 'setItem'>,
  snapshot: MissionRecoverySnapshot,
): void {
  storage.setItem(recoveryStorageKey(snapshot.sessionKey), JSON.stringify(snapshot));
}

export function loadMissionSnapshot(
  storage: Pick<Storage, 'getItem'>,
  sessionKey: string,
): MissionRecoverySnapshot | null {
  const raw = storage.getItem(recoveryStorageKey(sessionKey));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as MissionRecoverySnapshot;
    if (
      typeof parsed?.sessionKey !== 'string' ||
      parsed.sessionKey !== sessionKey ||
      typeof parsed.missionId !== 'string' ||
      !Number.isInteger(parsed.lastConfirmedSeq)
    )
      return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Reconstruct payload state from the commands executed before the
 * interruption. Handles:
 * - DO_DIGICAM_CONTROL (203): param3=0 stops interval, param3>0 starts interval
 *   (bare command id 203 assumes interval start for backward compatibility).
 * - DO_SET_CAM_TRIGG_DIST (206): param1=0 stops distance triggering,
 *   param1>0 starts distance triggering (bare 206 assumes distance start).
 * - IMAGE_START_CAPTURE (2000): starts interval triggering unless param3===1
 *   (single shot).
 * - IMAGE_STOP_CAPTURE (2001): stops capture triggering.
 * Unknown preceding commands leave the state 'unknown' so the operator must
 * confirm.
 */
export function reconstructCameraState(
  executedCommands: readonly (number | ExecutedMissionCommand)[],
): {
  cameraTriggering: MissionRecoverySnapshot['cameraTriggering'];
  surveyActive: boolean;
} {
  let cameraTriggering: MissionRecoverySnapshot['cameraTriggering'] = 'unknown';
  let surveyActive = false;
  for (const entry of executedCommands) {
    const isIdOnly = typeof entry === 'number';
    const cmd = isIdOnly ? entry : entry.command;
    if (cmd === 203) {
      if (isIdOnly) {
        cameraTriggering = 'interval';
        surveyActive = true;
      } else if (typeof entry.param3 === 'number' && Number.isFinite(entry.param3)) {
        if (entry.param3 === 0) {
          cameraTriggering = 'off';
          surveyActive = false;
        } else if (entry.param3 > 0) {
          cameraTriggering = 'interval';
          surveyActive = true;
        } else {
          cameraTriggering = 'unknown';
        }
      } else {
        cameraTriggering = 'unknown';
      }
    } else if (cmd === 206) {
      if (isIdOnly) {
        cameraTriggering = 'distance';
        surveyActive = true;
      } else if (typeof entry.param1 === 'number' && Number.isFinite(entry.param1)) {
        if (entry.param1 === 0) {
          cameraTriggering = 'off';
          surveyActive = false;
        } else if (entry.param1 > 0) {
          cameraTriggering = 'distance';
          surveyActive = true;
        } else {
          cameraTriggering = 'unknown';
        }
      } else {
        cameraTriggering = 'unknown';
      }
    } else if (cmd === 214) {
      // MAV_CMD_DO_SET_CAM_TRIGG_INTERVAL: param1 = camera trigger interval (s), 0 stops triggering.
      if (isIdOnly) {
        cameraTriggering = 'interval';
        surveyActive = true;
      } else if (typeof entry.param1 === 'number' && Number.isFinite(entry.param1)) {
        if (entry.param1 === 0) {
          cameraTriggering = 'off';
          surveyActive = false;
        } else if (entry.param1 > 0) {
          cameraTriggering = 'interval';
          surveyActive = true;
        } else {
          cameraTriggering = 'unknown';
        }
      } else {
        cameraTriggering = 'unknown';
      }
    } else if (cmd === 2000) {
      if (isIdOnly) {
        cameraTriggering = 'interval';
        surveyActive = true;
      } else {
        const totalImages = typeof entry.param3 === 'number' && Number.isFinite(entry.param3) ? entry.param3 : null;
        const intervalS = typeof entry.param2 === 'number' && Number.isFinite(entry.param2) ? entry.param2 : null;
        // param3 === 1 is a single shot, not continuous triggering.
        if (totalImages === 1) continue;
        if (intervalS !== null && intervalS < 0) {
          cameraTriggering = 'unknown';
        } else if (intervalS === 0 && totalImages !== null && totalImages > 1) {
          cameraTriggering = 'interval';
          surveyActive = true;
        } else if (intervalS === 0 && totalImages === null) {
          cameraTriggering = 'unknown';
        } else if (intervalS === null || intervalS > 0 || totalImages === 0 || totalImages === -1) {
          cameraTriggering = 'interval';
          surveyActive = true;
        }
      }
    } else if (cmd === 2001) {
      cameraTriggering = 'off';
      surveyActive = false;
    }
  }
  return { cameraTriggering, surveyActive };
}

export function assessResume(
  snapshot: MissionRecoverySnapshot | null,
  evidence: ReconnectEvidence,
): ResumeAssessment {
  if (!snapshot) return { outcome: 'blocked', reason: 'No saved mission progress for this controller session.' };
  const sameSession = snapshot.sessionKey === evidence.sessionKey;
  const sameVehiclePriorSession =
    !sameSession &&
    evidence.allowPriorSessionForVehicle === true &&
    typeof evidence.vehicleKey === 'string' &&
    evidence.vehicleKey.length > 0 &&
    snapshot.vehicleKey === evidence.vehicleKey;
  if (!sameSession && !sameVehiclePriorSession)
    return { outcome: 'blocked', reason: 'Saved progress belongs to a different controller session.' };
  if (sameVehiclePriorSession && snapshot.hardwareUid && evidence.hardwareUid && snapshot.hardwareUid !== evidence.hardwareUid)
    return { outcome: 'blocked', reason: 'Physical controller UID does not match the saved snapshot; resume blocked.' };
  if (sameVehiclePriorSession && snapshot.hardwareUid && !evidence.hardwareUid)
    return { outcome: 'blocked', reason: 'Physical controller UID unavailable; cannot verify identity against saved snapshot.' };
  if (!evidence.missionItemsHash)
    return { outcome: 'blocked', reason: 'Current onboard mission could not be read; resume is not offered without it.' };
  if (snapshot.missionItemsHash !== evidence.missionItemsHash)
    return { outcome: 'blocked', reason: 'Onboard mission differs from the saved mission; reconcile manually before resuming.' };
  if (evidence.currentSeq === null || !Number.isInteger(evidence.currentSeq) || evidence.currentSeq < 0)
    return { outcome: 'blocked', reason: 'Controller has not reported a valid current mission item.' };
  if (!evidence.landedOrDisarmed)
    return { outcome: 'blocked', reason: 'Aircraft is not landed/disarmed; battery-replacement resume is not applicable.' };
  if (evidence.currentSeq > snapshot.lastConfirmedSeq + 1)
    return {
      outcome: 'blocked',
      reason: `Controller current item (${evidence.currentSeq + 1}) is ahead of the saved snapshot (${snapshot.lastConfirmedSeq + 1}); reconcile manually before resuming.`,
    };

  // MISSION_CURRENT identifies the active target item and cannot prove that
  // the item completed. Never skip past lastConfirmedSeq when the controller
  // still targets it (or an earlier item); only offer the reconciled item.
  const resumeSeq = Math.min(snapshot.lastConfirmedSeq, evidence.currentSeq);
  const warnings: string[] = [
    `MISSION_CURRENT reports target item ${evidence.currentSeq + 1} and does not prove completion; verify item ${resumeSeq + 1} before resuming.`,
  ];
  if (sameVehiclePriorSession)
    warnings.push('Loaded from a prior controller session for the same vehicle key; confirm this is the same physical aircraft after battery replacement.');
  if (evidence.currentSeq === snapshot.lastConfirmedSeq + 1)
    warnings.push(`Saved snapshot stopped at item ${snapshot.lastConfirmedSeq + 1}, while controller reports target item ${evidence.currentSeq + 1}; re-checking item ${resumeSeq + 1} avoids skipping an unconfirmed item.`);
  if (evidence.currentSeq < snapshot.lastConfirmedSeq)
    warnings.push(`Controller target (${evidence.currentSeq + 1}) is earlier than saved snapshot (${snapshot.lastConfirmedSeq + 1}); proposing controller item ${resumeSeq + 1}.`);
  if (snapshot.cameraTriggering === 'unknown')
    warnings.push('Camera triggering state is unknown from preceding commands; confirm payload state manually before resuming.');
  if (snapshot.surveyActive)
    warnings.push('Survey was active at interruption; verify capture overlap/coverage before resuming to avoid duplicate or missed images.');
  warnings.push('Resume is offered only after explicit operator confirmation; it never starts automatically on reconnection.');
  return {
    outcome: 'offer-resume',
    resumeSeq,
    cameraState: snapshot.cameraTriggering,
    surveyActive: snapshot.surveyActive,
    warnings,
  };
}
