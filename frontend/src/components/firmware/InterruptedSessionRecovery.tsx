import React, { useState } from 'react';
import { useRead, useTask } from '../Tools.tsx';
import { post } from '../ReleasePicker.tsx';
import {
  evaluateMspStartupOutcome,
  expectedVariantForStack,
} from '../../planning/betaflightStartup.ts';
import {
  evaluateInavStartupOutcome,
} from '../../planning/inavStartup.ts';
import {
  FIRMWARE_VERIFICATION_LABELS,
  isConfirmingAssessment,
  isSeriesOnlyOutcome,
  parseFirmwareVerificationResponse,
  rebootStatus,
  type Device,
  type Installed,
} from '../../planning/firmwareUpdate.ts';
import {
  parseDiscoveryPorts,
  parseInavProbeResponse,
  parseInstallSessionAssessment,
  parseMspStartupProbeResponse,
  parseRecoveryDevices,
  type InstallSessionAssessment,
  type InstallSessionSummary,
} from '../../planning/firmwareContracts.ts';
import type { Vehicle } from '../../contracts.ts';

/**
 * Interrupted-install session recovery (Prompt 118): identity confirmation,
 * backend assessment, read-only startup probing, and verdict-gated completion
 * or unverified dismissal for sessions persisted before erase. It never
 * resumes or replays a flash.
 */
export function InterruptedSessionRecovery({ session: s }: { session: InstallSessionSummary }) {
  const devices = useRead('recovery/devices', 2000);
  const discovery = useRead('usb', 2000);
  const links = useRead('vehicles', 2000);
  const [presented, setPresented] = useState('');
  const [assessment, setAssessment] = useState<InstallSessionAssessment | undefined>(undefined);
  const [probePort, setProbePort] = useState('');
  const [probeNote, setProbeNote] = useState('');
  const [probeConfirmed, setProbeConfirmed] = useState(false);
  const [dismissChecked, setDismissChecked] = useState(false);
  const [serialConfirmed, setSerialConfirmed] = useState(false);
  const { run, busy, feedback } = useTask();

  const recordedSerials: string[] = [s.controllerSerial, s.applicationSerial, ...(s.serialAliases ?? [])]
    .filter((x): x is string => typeof x === 'string' && x.length > 0);
  const recordedSerial: string = recordedSerials.join(' / ');
  const deviceList: Device[] = parseRecoveryDevices(devices.data);
  const matchingDevices = recordedSerials.length
    ? deviceList.filter((d) => recordedSerials.includes(d.serialNumber))
    : [];
  const firstMatch = matchingDevices[0];
  const isMsp = s.stack === 'betaflight' || s.stack === 'inav';
  // Bootloader-recovery sessions verify by probing the restored serial
  // bootloader (backend), not by application telemetry/MSP startup.
  const isBootloaderRecovery = s.kind === 'dfu-bootloader';
  // RadioLink controllers report ArduPilot MAVLink telemetry; the frontend
  // reboot check must compare against the ArduPilot stack (the backend
  // applies the same radiolink→ardupilot family rule).
  const isRadioLink = s.stack === 'radiolink';
  const identityOk = assessment?.identityStatus === 'matched' || assessment?.identityStatus === 'not-recorded' ||
    assessment?.identityStatus === 'confirmed-changed';

  // MAVLink stacks: startup verification is fresh telemetry on the recorded
  // serial reporting the expected version/board (same check as the install flow).
  const boardNum = Number(s.boardId);
  const installedFromSession: Installed = {
    serial: recordedSerials[0] ?? '',
    // An operator-confirmed changed serial counts as a recorded alias so the
    // frontend telemetry check can confirm on the new identity (the backend
    // still requires its own fresh evidence before completing).
    serialAliases: [
      ...recordedSerials.slice(1),
      ...(presented.trim() && serialConfirmed &&
        !recordedSerials.some((r) => r.toLowerCase() === presented.trim().toLowerCase())
        ? [presented.trim()]
        : []),
    ],
    started: 0,
    image: {
      sha256: String(s.firmwareSha256 ?? ''),
      integrity: '',
      imageSize: 0,
      stack: isRadioLink ? 'ardupilot' : s.stack === 'px4' ? 'px4' : 'ardupilot',
      version: String(s.firmwareVersion ?? ''),
      family: '',
      channel: isRadioLink ? 'RadioLink' : '',
      // Validated RadioLink model when recorded (Prompt 12) — the generic
      // container description in `target` cannot distinguish the models.
      model: String(s.radioLinkModel ?? s.target ?? ''),
      boardId: Number.isFinite(boardNum) ? boardNum : 0,
    },
  };
  const discoveryPorts = parseDiscoveryPorts(discovery.data);
  const linkedVehicles: Vehicle[] = Array.isArray(links.data?.vehicles) ? links.data.vehicles : [];
  const telemetryMessage = !isMsp && assessment?.action === 'verify-startup' && recordedSerials.length
    ? rebootStatus(
        installedFromSession,
        deviceList,
        discoveryPorts,
        linkedVehicles,
      )
    : null;
  const telemetryConfirmed = isConfirmingAssessment(telemetryMessage);
  const needsSerialConfirm = !!presented.trim() && recordedSerials.length > 0 &&
    !recordedSerials.some((r) => r.toLowerCase() === presented.trim().toLowerCase());
  // RadioLink and bootloader-recovery verification are backend-probed
  // (telemetry family rule / serial-bootloader probe): the frontend check
  // is advisory there, so it does not gate the complete action — the
  // backend's verified=true remains the only completion evidence.
  const canComplete = !!assessment?.canCompleteOnStartupVerification &&
    (isBootloaderRecovery || isRadioLink ? true : isMsp ? probeConfirmed : telemetryConfirmed) &&
    (!needsSerialConfirm || serialConfirmed);

  const assess = () =>
    run(async () => {
      const parsed = parseInstallSessionAssessment(await post<unknown>('firmware/install-sessions/assess', {
        sessionId: s.sessionId,
        ...(presented.trim() ? { controllerSerial: presented.trim() } : {}),
        // Explicit operator confirmation that the presented (changed) serial
        // is the same physical controller — without it the backend blocks.
        ...(needsSerialConfirm && serialConfirmed ? { operatorConfirmedSerial: true } : {}),
        // USB-evidenced RadioLink model of the matched controller (Prompt 12):
        // a different model blocking here protects against board-ID-3 mix-ups.
        ...(firstMatch?.firmwareModel &&
        (['CrossFlight', 'CrossFlight-CE', 'CrossRace', 'CrossRace-Pro'] as readonly string[]).includes(
          firstMatch.firmwareModel)
          ? { radioLinkModel: firstMatch.firmwareModel }
          : {}),
      }));
      if (!parsed.ok) throw Error('Install-session assessment failed validation: ' + parsed.errors.join('; '));
      setAssessment(parsed.value);
      return `Identity: ${parsed.value.identityStatus}. Recommended: ${parsed.value.action}.`;
    });

  const probeGenRef = React.useRef(0);
  const probeAbortRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    probeGenRef.current += 1;
    probeAbortRef.current?.abort();
    probeAbortRef.current = null;
    setProbeConfirmed(false);
    setProbeNote('');
  }, [probePort, presented]);
  React.useEffect(() => () => {
    probeGenRef.current += 1;
    probeAbortRef.current?.abort();
  }, []);

  const probe = () =>
    run(async () => {
      setProbeConfirmed(false);
      setProbeNote('');
      if (!probePort) throw Error('Select the reconnected controller serial port first.');
      if (!s.firmwareVersion || !s.target) {
        setProbeNote('This session recorded no firmware version/target to compare against. Use telemetry verification or clear the record after inspection below.');
        return 'No expected version/target recorded in this session.';
      }
      probeAbortRef.current?.abort();
      const abort = new AbortController();
      probeAbortRef.current = abort;
      const gen = ++probeGenRef.current;
      const targetPort = probePort;
      const stale = () => gen !== probeGenRef.current || abort.signal.aborted;
      if (s.stack === 'inav') {
        const res = parseInavProbeResponse(await post<unknown>('firmware/fpv/inav-probe', {
          port: targetPort,
          expectedVersion: s.firmwareVersion,
          expectedTarget: s.target,
          ...(s.boardId ? { expectedBoardId: String(s.boardId) } : {}),
        }));
        if (stale()) return 'Discarded stale probe result after port or selection change.';
        const outcome = evaluateInavStartupOutcome(res, {
          version: s.firmwareVersion,
          target: s.target,
          boardId: s.boardId ? String(s.boardId) : undefined,
        });
        setProbeConfirmed(outcome.firmware.state === 'confirmed');
        setProbeNote(
          `${outcome.firmware.headline}: ${outcome.firmware.detail}` +
            (outcome.sensorHealth ? ` Sensor health: ${outcome.sensorHealth.headline}` : ''),
        );
        return outcome.firmware.headline;
      }
      const res = parseMspStartupProbeResponse(await post<unknown>('firmware/fpv/msp-probe', {
        port: targetPort,
        expectedVariant: expectedVariantForStack('betaflight'),
        expectedVersion: s.firmwareVersion,
        expectedTarget: s.target,
        ...(s.boardId ? { expectedBoardId: String(s.boardId) } : {}),
      }));
      if (stale()) return 'Discarded stale probe result after port or selection change.';
      const outcome = evaluateMspStartupOutcome(res, {
        stack: 'betaflight',
        version: s.firmwareVersion,
        target: s.target,
        boardId: s.boardId ? String(s.boardId) : undefined,
      });
      setProbeConfirmed(outcome.state === 'confirmed');
      setProbeNote(`${outcome.headline}: ${outcome.detail}`);
      return outcome.headline;
    });

  const complete = () =>
    run(async () => {
      // Backend verification gathers its own fresh evidence (telemetry or a
      // backend MSP probe on this port) — a frontend assertion alone never
      // completes the session.
      const confirmSerial = presented.trim() &&
        !recordedSerials.some((r) => r.toLowerCase() === presented.trim().toLowerCase())
        ? presented.trim() : undefined;
      const res = parseFirmwareVerificationResponse(await post<unknown>('firmware/install-sessions/verify-complete', {
        sessionId: s.sessionId,
        ...(isMsp && probePort ? { port: probePort } : {}),
        ...(confirmSerial ? { confirmApplicationSerial: confirmSerial, operatorConfirmedSerial: true } : {}),
      }));
      if (!res.verified) {
        throw Error(`Backend startup verification did not confirm completion (${FIRMWARE_VERIFICATION_LABELS[res.outcome]}): ${res.detail || 'unconfirmed'}`);
      }
      return isSeriesOnlyOutcome(res.outcome)
        ? 'Installation marked complete: backend matched the release series only (exact build not independently verified).'
        : 'Installation marked complete: backend-verified startup on the intended controller.';
    });

  const dismiss = () =>
    run(async () => {
      await post('firmware/install-sessions/dismiss', {
        sessionId: s.sessionId,
        ...(presented.trim() ? { controllerSerial: presented.trim() } : {}),
        note: 'Operator inspected the controller and cleared the interrupted-install record without startup verification.',
      });
      return 'Record cleared as unverified (not marked complete). Reinstall through the wizard with fresh confirmation if needed.';
    });

  return (
    <div key={s.sessionId}>
      <p role="alert">
        <strong>
          Step 1 · Review the interrupted install: {s.stack} {s.firmwareVersion ?? ''} · {s.radioLinkModel ?? s.target ?? 'target unknown'} ·
          phase {s.phase}
        </strong>{' '}
        · controller serial {recordedSerial || 'not recorded'} · firmware SHA-256{' '}
        <code>{String(s.firmwareSha256).slice(0, 12)}…</code>
        {s.verificationStatus ? ` · recorded verification: ${s.verificationStatus}` : ''}
        {s.rebootOutcome ? ` · reboot outcome: ${s.rebootOutcome}${s.bootError ? ` (${s.bootError})` : ''}` : s.bootAcknowledged ? ' · reboot acknowledged' : s.bootRequested ? ' · reboot requested (unacknowledged)' : s.bootRequested === false ? ` · reboot failed${s.bootError ? ` (${s.bootError})` : ''}` : ''}
        {s.lastError ? ` · last error: ${s.lastError}` : ''}
      </p>
      <p>{s.recoveryGuidance}</p>

      <p>
        <strong>Step 2 · Reconnect the intended controller and confirm its identity.</strong>{' '}
        {matchingDevices.length > 1
          ? 'Multiple connected controllers report the recorded serial — disconnect the extras; identity will not be guessed.'
          : matchingDevices.length === 1 && firstMatch
            ? `Detected on ${firstMatch.path}${firstMatch.locationId ? ` · USB topology ${firstMatch.locationId}` : ''}${firstMatch.pnpId ? ` · ${firstMatch.pnpId}` : ''}.`
            : recordedSerials.length
              ? 'The recorded controller is not currently detected.'
              : 'No serial was recorded for this session.'}
      </p>
      <div className="tool-row">
        <label>
          Presented controller serial{' '}
          <input
            aria-label="Presented controller serial"
            placeholder={recordedSerial || 'USB serial of the reconnected controller'}
            value={presented}
            onChange={(e) => {
              setPresented(e.target.value);
              // Identity changed: any confirmation, assessment or probe
              // result from the previous serial is stale and must reset.
              setSerialConfirmed(false);
              setAssessment(undefined);
              setProbeNote('');
              setProbeConfirmed(false);
            }}
          />
        </label>
        <button disabled={busy} onClick={assess}>Check identity &amp; assess recovery</button>
      </div>
      {needsSerialConfirm && (
        <label>
          <input type="checkbox" checked={serialConfirmed} onChange={(e) => setSerialConfirmed(e.target.checked)} />
          I confirm serial {presented.trim()} is the same physical controller (its USB serial changed across reboot)
        </label>
      )}

      {assessment && (
        <>
          <p role={assessment.action.startsWith('blocked') ? 'alert' : 'status'}>
            Identity: <strong>{assessment.identityStatus}</strong> · Safest supported operation:{' '}
            <strong>{assessment.action}</strong>
          </p>
          <ol>
            {assessment.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </>
      )}

      {assessment?.action === 'verify-startup' && isMsp && identityOk && (
        <div>
          <p>
            <strong>Step 3 · Verify startup (read-only MSP).</strong> Probe the reconnected controller; completion
            unlocks only if the expected {s.stack} firmware is confirmed running.
          </p>
          <div className="tool-row">
            <label>
              Serial port{' '}
              <select
                aria-label="MSP probe port"
                value={probePort}
                onChange={(e) => {
                  setProbePort(e.target.value);
                  // A probe result belongs to the port that produced it.
                  setProbeNote('');
                  setProbeConfirmed(false);
                }}
              >
                <option value="">Select a detected port</option>
                {deviceList.map((d) => (
                  <option key={d.path} value={d.path}>
                    {d.path} · USB {d.serialNumber}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy || !probePort} onClick={probe}>Probe startup (read-only)</button>
          </div>
          {probeNote && <p role={probeConfirmed ? 'status' : 'alert'}>{probeNote}</p>}
        </div>
      )}
      {assessment?.action === 'verify-startup' && isBootloaderRecovery && identityOk && (
        <div>
          <p>
            <strong>Step 3 · Verify the restored bootloader.</strong>{' '}
            Keep only the recovered controller connected in serial-bootloader mode. Marking complete below makes
            the backend probe the bootloader on the recorded serial and check its board ID — USB reappearance
            alone never completes this record.
          </p>
        </div>
      )}
      {assessment?.action === 'verify-startup' && !isMsp && !isBootloaderRecovery && identityOk && (
        <div>
          <p>
            <strong>Step 3 · Verify startup over telemetry.</strong>{' '}
            {telemetryMessage?.message ?? 'Waiting for fresh telemetry from the intended controller… enable USB auto-detection and keep only this controller connected.'}
          </p>
        </div>
      )}
      {(assessment?.action === 'controlled-reinstall' || assessment?.action === 'inspect-then-fresh-install') && (
        <p role="alert">
          Use the firmware installation wizard below for a controlled reinstall of the complete verified image
          with fresh operator confirmation. This record is cleared only after that install&apos;s own startup
          verification succeeds, or via the unverified-clear below.
        </p>
      )}

      {assessment?.canCompleteOnStartupVerification && (
        <p>
          <button className="primary" disabled={busy || !canComplete} onClick={complete}>
            Mark installation complete (startup verified)
          </button>{' '}
          {!canComplete && <span>Unlocks after confirmed startup on the intended controller.</span>}
        </p>
      )}

      {identityOk && (
        <div>
          <label className="fw-check">
            <input
              type="checkbox"
              checked={dismissChecked}
              onChange={(e) => setDismissChecked(e.target.checked)}
            />
            I inspected this controller and understand its recorded install did not complete. Clear this record
            WITHOUT marking the installation complete (startup not verified); automatic resume is never attempted.
          </label>{' '}
          <button disabled={busy || !dismissChecked} onClick={dismiss}>
            Clear record as unverified
          </button>
        </div>
      )}
      {feedback}
    </div>
  );
}
