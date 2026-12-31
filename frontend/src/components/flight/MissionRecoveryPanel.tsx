import type { Fields, Snapshot, Vehicle } from '../../contracts.ts';
import { gcsApi } from '../../api/gcsClient.ts';
import React, { useState } from 'react';
import { auth, vehicle } from '../Tools.tsx';
import { vehicleSessionKey } from '../../planning/vehicleSession.ts';
import {
  saveMissionSnapshot,
  assessResume,
  reconstructCameraState,
  type MissionRecoverySnapshot,
} from '../../planning/missionRecovery.ts';

// FNV-1a fingerprint of a mission item list. This is an identity check
// ("same items as saved?"), not a cryptographic guarantee.
function missionFingerprint(items: Fields[]): string {
  const canonical = items.map((p) => [p.command, p.param1 ?? 0, p.param2 ?? 0, p.param3 ?? 0, p.param4 ?? 0, p.latDeg ?? 0, p.lonDeg ?? 0, p.altM ?? 0, p.frame ?? 0].join(','));
  let h = 0x811c9dc5;
  for (const ch of canonical.join(';')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return 'fnv1a-' + h.toString(16).padStart(8, '0') + '-' + items.length;
}

function priorSessionSnapshots(vehicleKey: string, currentSessionKey: string | null): MissionRecoverySnapshot[] {
  const out: MissionRecoverySnapshot[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('aerovhyn.missionRecovery.')) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(key) ?? '') as MissionRecoverySnapshot;
        if (parsed?.vehicleKey === vehicleKey && parsed.sessionKey && parsed.sessionKey !== currentSessionKey) out.push(parsed);
      } catch { /* ignore malformed entry */ }
    }
  } catch { /* storage unavailable */ }
  return out.sort((a, b) => b.savedAtMs - a.savedAtMs);
}

export interface MissionRecoveryPanelProps {
  id: string | undefined;
  controller: Vehicle | null | undefined;
  snap: Snapshot | null;
  mission: Fields[];
  selected: number;
  armed: boolean | undefined;
  ready: boolean;
  busy: boolean;
  flightCommands?: boolean;
  run: (fn: () => unknown) => Promise<void>;
}

export default function MissionRecoveryPanel({
  id,
  controller,
  snap,
  mission,
  selected,
  armed,
  ready,
  busy,
  flightCommands,
  run,
}: MissionRecoveryPanelProps) {
  const [recoveryTick, setRecoveryTick] = useState(0);
  const sessionKey = vehicleSessionKey(id, controller?.firstSeenAtMs);
  const liveHardwareUid =
    typeof controller?.hardwareUid === 'string' && controller.hardwareUid.trim()
      ? controller.hardwareUid.trim()
      : null;
  const fingerprint = missionFingerprint(mission);
  const prior = id ? priorSessionSnapshots(id, sessionKey) : [];
  const latest = prior[0] ?? null;
  // Controller-reported MISSION_CURRENT wire seq (backend
  // snapshot missionCurrentSeq), converted to the 0-based UI
  // index space (ArduPilot wire seqs are 1-based). Stale or
  // malformed evidence stays null and assessResume blocks.
  const wireSeq = Number(snap?.missionCurrentSeq);
  const wireAt = Number(snap?.missionCurrentReceivedAtMs);
  const captured = Number(snap?.capturedAtMs);
  const controllerSeqUi = Number.isInteger(wireSeq) && wireSeq >= 0 && Number.isFinite(wireAt) && (!Number.isFinite(captured) || captured - wireAt <= 60000)
    ? wireSeq - (controller?.identity.firmwareFamily === 'ardupilot' ? 1 : 0)
    : null;
  const assessment = latest ? assessResume(latest, {
    sessionKey: sessionKey ?? '',
    vehicleKey: id ?? undefined,
    hardwareUid: liveHardwareUid,
    allowPriorSessionForVehicle: true,
    missionItemsHash: fingerprint,
    currentSeq: controllerSeqUi !== null && controllerSeqUi >= 0 && controllerSeqUi < mission.length ? controllerSeqUi : null,
    landedOrDisarmed: armed === false,
  }) : null;
  return (
    <div key={recoveryTick}>
      <button disabled={!sessionKey || busy} onClick={() => {
        if (!sessionKey || !id) return;
        const confirmedSeq = controllerSeqUi !== null && controllerSeqUi >= 0 && controllerSeqUi < mission.length ? controllerSeqUi : selected;
        const executedDetails = mission.slice(0, confirmedSeq + 1).map((p) => ({
          command: Number(p.command),
          param1: typeof p.param1 === 'number' && Number.isFinite(p.param1) ? p.param1 : null,
          param2: typeof p.param2 === 'number' && Number.isFinite(p.param2) ? p.param2 : null,
          param3: typeof p.param3 === 'number' && Number.isFinite(p.param3) ? p.param3 : null,
          param4: typeof p.param4 === 'number' && Number.isFinite(p.param4) ? p.param4 : null,
        }));
        const executed = executedDetails.map((p) => p.command);
        const cam = reconstructCameraState(executedDetails);
        saveMissionSnapshot(localStorage, {
          vehicleKey: id, sessionKey, hardwareUid: liveHardwareUid, missionId: 'fingerprint-' + fingerprint,
          missionItemsHash: fingerprint, lastConfirmedSeq: confirmedSeq,
          savedAtMs: Date.now(), executedCommands: executed,
          executedCommandDetails: executedDetails,
          cameraTriggering: cam.cameraTriggering, surveyActive: cam.surveyActive,
        });
        setRecoveryTick((t) => t + 1);
      }}>Save recovery snapshot at selected action{controllerSeqUi !== null ? ' (controller-reported seq preferred when fresh)' : ''}</button>
      {latest && assessment && (
        assessment.outcome === 'blocked'
          ? <div>Prior-session recovery (saved {new Date(latest.savedAtMs).toLocaleTimeString()}): {assessment.reason}</div>
          : <div>
              <div>Resume preview: continue at item {assessment.resumeSeq + 1}; camera triggering {assessment.cameraState}; survey {assessment.surveyActive ? 'was active' : 'not active'}.</div>
              {assessment.warnings.map((w) => <div key={w}>{w}</div>)}
              <button disabled={!ready || busy || flightCommands !== true} onClick={() => run(async () => {
                const idx = assessment.resumeSeq;
                if (!confirm('Resume mission at item ' + (idx + 1) + ' · ' + id + '\n' + JSON.stringify(mission[idx]) + '\nSend this command to the vehicle?')) return;
                const latestVehicle = (await gcsApi.vehicles()).vehicles.find((v) => v.identity.vehicleKey === id);
                if (!controller || !latestVehicle?.identity.trusted || latestVehicle.connectionStatus !== 'connected' || !(latestVehicle.heartbeatAgeMs < 3000) || latestVehicle.firstSeenAtMs !== controller.firstSeenAtMs || latestVehicle.armed !== armed)
                  throw Error('Vehicle state changed. Review before sending.');
                return vehicle(id!, 'flight/mission/select', {
                  action: idx,
                  firstSeen: controller.firstSeenAtMs,
                  items: mission,
                  ...(latest.hardwareUid ? { hardwareUid: latest.hardwareUid } : {}),
                  auth,
                });
              })}>Resume at item {assessment.resumeSeq + 1} (explicit confirmation required)</button>
            </div>
      )}
    </div>
  );
}
