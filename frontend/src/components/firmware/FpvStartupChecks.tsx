import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../api/gcsClient.ts';
import {
  FIRMWARE_VERIFICATION_LABELS,
  isConfirmingAssessment,
  isSeriesOnlyOutcome,
  parseFirmwareVerificationResponse,
  rebootStatus,
  restartNotice,
  type Device,
  type FirmwareVerificationResult,
  type Installed,
  type RebootOutcome,
} from '../../planning/firmwareUpdate.ts';
import {
  parseDiscoveryPorts,
  parseInavProbeResponse,
  parseMspStartupProbeResponse,
  parseRecoveryDevices,
} from '../../planning/firmwareContracts.ts';
import {
  evaluateMspStartupOutcome,
  expectedVariantForStack,
  locatePostDfuSerialCandidates,
  type EvaluatedMspStartup,
  type MspStartupProbeResponse,
  type PostDfuMspContext,
} from '../../planning/betaflightStartup.ts';
import {
  evaluateInavStartupOutcome,
  flattenInavProbeResponse,
  type EvaluatedInavSensorHealth,
  type InavOutcomeClassification,
} from '../../planning/inavStartup.ts';
import { Section, useRead, useTask } from '../Tools.tsx';

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

/**
 * Post-install startup verification presentation (Prompt 118): read-only MSP
 * probing and backend startup-verdict display for out-of-band (DFU) installs.
 * Device discovery, probe binding to (package, port, generation), and the
 * "backend verdict decides completion" rule live here; the FPV install
 * orchestrator in FpvFirmware.tsx only decides when to mount this check.
 */
export function CheckStartup({ installed }: { installed: Installed }) {
  const devices = useRead('recovery/devices', 1000);
  const discovery = useRead('usb', 1000);
  const vehicles = useRead('vehicles', 1000);
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOverdue(true), 90000);
    return () => clearTimeout(timer);
  }, []);
  const assessment = rebootStatus(
    installed,
    parseRecoveryDevices(devices.data),
    parseDiscoveryPorts(discovery.data),
    Array.isArray(vehicles.data?.vehicles) ? vehicles.data.vehicles : [],
  );
  // Complete the persistent install session only after telemetry confirms
  // the expected firmware running on this serial — never on readback alone.
  // Task 003: backend accepts both exact and series-only telemetry matches;
  // do not block series-only here, and clearly distinguish the two outcomes.
  const completedSession = useRef<string | undefined>(undefined);
  const verifyAbortRef = useRef<AbortController | undefined>(undefined);
  const verifyGenRef = useRef(0);
  const [backendResult, setBackendResult] = useState<FirmwareVerificationResult>();
  useEffect(() => {
    return () => {
      verifyGenRef.current += 1;
      verifyAbortRef.current?.abort();
    };
  }, []);
  useEffect(() => {
    const sessionId = installed.installSessionId;
    if (!sessionId || !isConfirmingAssessment(assessment) || completedSession.current === sessionId) return;
    completedSession.current = sessionId;
    const gen = ++verifyGenRef.current;
    verifyAbortRef.current?.abort();
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    void apiFetch<unknown>('/api/firmware/install-sessions/verify-complete', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
      signal: controller.signal,
    })
      .then((raw) => {
        if (controller.signal.aborted || verifyGenRef.current !== gen) return;
        const res = parseFirmwareVerificationResponse(raw);
        setBackendResult(res);
        if (!res.verified) completedSession.current = undefined;
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || verifyGenRef.current !== gen) return;
        completedSession.current = undefined;
        setBackendResult(parseFirmwareVerificationResponse({ verified: false, detail: err instanceof Error ? err.message : String(err) }));
      });
  }, [installed, assessment]);
  return (
    <Section title="ArduPilot startup check">
      <p>Bootloader and application readback verified. {restartNotice(installed.restart)}</p>
      <p>Expected Ardu{installed.image.family} {installed.image.version} · Board {installed.image.boardId} · USB {installed.serial}</p>
      <p role={!assessment && overdue ? 'alert' : 'status'}>{assessment?.message ?? (overdue
        ? 'Startup unconfirmed. The serial number can change after DFU. Check the controller and version manually before use.'
        : 'Waiting for fresh telemetry from the same USB serial number…')}</p>
      {!assessment && discovery.data?.enabled === false &&
        <p role="alert">Enable USB auto-detection in Connections to check startup.</p>}
      {backendResult?.verified && (
        <p role={isSeriesOnlyOutcome(backendResult.outcome) ? 'alert' : 'status'}>
          {isSeriesOnlyOutcome(backendResult.outcome)
            ? `Backend startup verification confirmed at release-series level only (${FIRMWARE_VERIFICATION_LABELS[backendResult.outcome]})${backendResult.detail ? ` — ${backendResult.detail}` : ''}. Exact build was not independently verified by telemetry. Installation record completed.`
            : `Backend startup verification confirmed (${FIRMWARE_VERIFICATION_LABELS[backendResult.outcome]})${backendResult.detail ? ` — ${backendResult.detail}` : ''}. Installation record completed.`}
        </p>
      )}
      {backendResult && !backendResult.verified &&
        <p role="alert">Backend startup verification did not confirm completion ({FIRMWARE_VERIFICATION_LABELS[backendResult.outcome]}): {backendResult.detail || 'unconfirmed'}. The installation record remains incomplete; do not fly until startup is confirmed.</p>}
      <p>Keep propulsion disconnected until you verify the board, settings and calibration.</p>
    </Section>
  );
}

export function MspStartupCheck({ expected, restart, onOutcome }: {
  expected?: PostDfuMspContext;
  restart?: { bootRequested?: boolean; bootAcknowledged?: boolean; bootError?: string; outcome?: RebootOutcome };
  onOutcome?: (outcome: EvaluatedMspStartup | undefined, classification?: InavOutcomeClassification, port?: string) => void;
}) {
  const devices = useRead('recovery/devices', 1500);
  const [port, setPort] = useState('');
  const [autoState, setAutoState] = useState<'idle' | 'waiting' | 'probing' | 'done'>(expected ? 'waiting' : 'idle');
  const [detectedPort, setDetectedPort] = useState<{ path: string; portChanged: boolean; matchMethod: string }>();
  const [probeData, setProbeData] = useState<MspStartupProbeResponse>();
  const [evaluated, setEvaluated] = useState<EvaluatedMspStartup>();
  // INAV sensor health is evaluated and reported separately from firmware verification.
  const [inavSensorHealth, setInavSensorHealth] = useState<EvaluatedInavSensorHealth>();
  const [attempt, setAttempt] = useState(0);
  const [statusNote, setStatusNote] = useState('');
  const [inavClassification, setInavClassification] = useState<InavOutcomeClassification>();
  const reportOutcome = (outcome: EvaluatedMspStartup, classification?: InavOutcomeClassification, portUsed?: string) => {
    setEvaluated(outcome);
    setInavClassification(classification);
    onOutcome?.(outcome, classification, portUsed);
  };
  const { run, busy, feedback } = useTask();
  const ports: Device[] = parseRecoveryDevices(devices.data);

  // Task 009 binding: probe results belong to (expected package, port,
  // probe generation). Changing the port, the expected package, losing
  // the device, retrying, or unmounting aborts in-flight requests, discards
  // prior results, and ignores late stale responses.
  const generationRef = useRef(0);
  const probeAbortRef = useRef<AbortController | undefined>(undefined);
  const mountedRef = useRef(true);
  const portRef = useRef(port);
  portRef.current = port;
  const onOutcomeRef = useRef(onOutcome);
  onOutcomeRef.current = onOutcome;
  const discardProbeResults = useCallback((notify = true) => {
    generationRef.current += 1;
    probeAbortRef.current?.abort();
    probeAbortRef.current = undefined;
    if (!mountedRef.current) return;
    setProbeData(undefined);
    setEvaluated(undefined);
    setInavClassification(undefined);
    setInavSensorHealth(undefined);
    if (notify) onOutcomeRef.current?.(undefined, undefined);
  }, []);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      probeAbortRef.current?.abort();
      probeAbortRef.current = undefined;
    };
  }, []);
  const changePort = (next: string) => {
    setPort(next);
    setDetectedPort(undefined);
    discardProbeResults();
  };
  const prevExpectedRef = useRef(expected);
  useEffect(() => {
    if (prevExpectedRef.current === expected) return;
    prevExpectedRef.current = expected;
    setDetectedPort(undefined);
    discardProbeResults();
  }, [expected, discardProbeResults]);
  useEffect(() => {
    if (!port || devices.data === undefined) return;
    if (parseRecoveryDevices(devices.data).some((d: Device) => d.path === port)) return;
    setDetectedPort((cur) => (cur?.path === port ? undefined : cur));
    discardProbeResults();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices.data, port]);

  const runProbe = async (targetPort: string) => {
    const generation = ++generationRef.current;
    probeAbortRef.current?.abort();
    const controller = new AbortController();
    probeAbortRef.current = controller;
    const stale = () =>
      !mountedRef.current || controller.signal.aborted || generationRef.current !== generation || portRef.current !== targetPort;
    const staleResult = (res: MspStartupProbeResponse) => ({
      applied: false as const,
      res: { ...res, responded: false },
      outcome: evaluated,
    });
    // INAV uses its separate firmware adapter (firmware identity + sensor health,
    // reported separately); Betaflight keeps the shared identity-only probe.
    if (expected?.stack === 'inav') {
      const raw = await apiFetch<unknown>('/api/firmware/fpv/inav-probe', {
        method: 'POST',
        body: JSON.stringify({
          port: targetPort,
          expectedVersion: expected.version,
          expectedTarget: expected.target,
          ...(expected.manufacturer ? { expectedManufacturer: expected.manufacturer } : {}),
          ...(expected.boardId ? { expectedBoardId: expected.boardId } : {}),
        }),
        signal: controller.signal,
      });
      const res = parseInavProbeResponse(raw);
      const flat = flattenInavProbeResponse(res);
      if (stale()) return staleResult(flat);
      setProbeData(flat);
      const outcome = evaluateInavStartupOutcome(res, expected);
      reportOutcome(outcome.firmware, outcome.classification, targetPort);
      setInavSensorHealth(outcome.sensorHealth);
      return { applied: true as const, res: flat, outcome: outcome.firmware };
    }
    const raw = await apiFetch<unknown>('/api/firmware/fpv/msp-probe', {
      method: 'POST',
      body: JSON.stringify({
        port: targetPort,
        ...(expected && {
          expectedVariant: expectedVariantForStack(expected.stack),
          expectedVersion: expected.version,
          expectedTarget: expected.target,
          ...(expected.manufacturer ? { expectedManufacturer: expected.manufacturer } : {}),
          ...(expected.boardId ? { expectedBoardId: expected.boardId } : {}),
        }),
      }),
      signal: controller.signal,
    });
    const res = parseMspStartupProbeResponse(raw);
    if (stale()) return staleResult(res);
    setProbeData(res);
    const outcome = expected
      ? evaluateMspStartupOutcome(res, expected)
      : res.responded
        ? {
            state: 'confirmed' as const,
            // Identity reported but no expectation to compare against: the
            // local probe alone cannot confirm; backend outcome decides.
            verificationOutcome: 'unavailable' as const,
            headline: 'Confirmed startup',
            detail: `Detected ${res.variant ?? '?'} ${res.version ?? '?'} · ${res.boardName || res.targetName || 'target unknown'} on ${res.port}. Serial connection released cleanly.`,
            recoveryGuidance: [] as string[],
            autoReflashAllowed: false as const,
          }
        : {
            state: 'unconfirmed' as const,
            verificationOutcome: 'timeout' as const,
            headline: 'Startup unconfirmed',
            detail: `No MSP response yet on ${res.port}. Wait for boot to finish and retry read-only verification. Automatic reflashing is disabled.`,
            recoveryGuidance: [
              'Wait a few seconds for boot to finish, then retry the read-only verification.',
              'If no MSP response appears, unplug/replug USB without holding BOOT and ensure only this controller is connected.',
            ],
            autoReflashAllowed: false as const,
          };
    reportOutcome(outcome, undefined, targetPort);
    return { applied: true as const, res, outcome };
  };

  // Automatically detect the controller returning from DFU mode (including changed COM/tty port numbers)
  // and run strictly read-only MSP identity verification. Never triggers automatic reflashing.
  useEffect(() => {
    if (!expected) return;
    let cancelled = false;
    const pollAbort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 45000;
    setAutoState('waiting');
    setStatusNote('Waiting for controller to leave DFU mode and enumerate its USB serial port…');

    async function poll() {
      if (cancelled || !expected) return;
      try {
        const list = parseRecoveryDevices(await apiFetch<unknown>('/api/recovery/devices', { signal: pollAbort.signal }));
        if (cancelled) return;
        const match = locatePostDfuSerialCandidates(list, expected);
        if (match.state === 'ambiguous') {
          reportOutcome({
            state: 'unconfirmed',
            verificationOutcome: 'unavailable',
            headline: 'Startup unconfirmed',
            detail: `${match.message} Automatic reflashing is disabled.`,
            recoveryGuidance: match.devices.length === 1
              ? [
                  'Exactly one new serial device appeared, but its serial number differs and no same-port evidence verifies it. Select that exact port below and probe it manually to confirm this is the intended controller.',
                ]
              : [
                  'Disconnect every other controller so exactly one candidate remains connected.',
                  'Then retry verification — the intended controller is confirmed by USB serial/topology, never guessed.',
                ],
            autoReflashAllowed: false,
          });
          setAutoState('done');
          setStatusNote('');
          return;
        }
        if (match.state === 'found') {
          setDetectedPort({
            path: match.device.path,
            portChanged: match.portChanged,
            matchMethod: match.matchMethod,
          });
          setPort(match.device.path);
          portRef.current = match.device.path;
          setAutoState('probing');
          setStatusNote(
            `Detected ${match.device.path}${match.portChanged ? ' (port number changed after DFU)' : ''}. Reading MSP identity…`,
          );
          try {
            const { res, outcome, applied } = await runProbe(match.device.path);
            if (cancelled) return;
            // Discarded stale probe (port/attempt changed mid-flight): keep
            // polling for fresh evidence instead of finishing on it.
            if (applied && (res.responded || Date.now() >= deadline)) {
              setAutoState('done');
              setStatusNote('');
              void outcome;
              return;
            }
          } catch {
            // Port may still be settling immediately after USB CDC enumeration; retry read-only until deadline.
          }
        }
      } catch {
        // Transient listing error; keep polling until deadline.
      }
      if (Date.now() < deadline && !cancelled) {
        timer = setTimeout(() => void poll(), 1100);
      } else if (!cancelled) {
        setAutoState('done');
        setStatusNote('');
        reportOutcome({
          state: 'unconfirmed',
          verificationOutcome: 'timeout',
          headline: 'Startup unconfirmed',
          detail:
            'Timed out waiting for a valid read-only MSP response after DFU exit. ' +
            'Automatic reflashing is disabled to protect the controller. Verify USB cable, boot mode, and retry manually.',
          recoveryGuidance: [
            'Unplug/replug USB without holding BOOT and wait for the serial port to enumerate, then retry verification.',
            'Ensure only this controller is connected and the USB cable carries data (charge-only cables hide the port).',
            'If the board never enumerates, open STM32 DFU recovery in the Firmware wizard and recheck the installed package against your saved backup.',
            'Do not fly until startup is confirmed.',
          ],
          autoReflashAllowed: false,
        });
      }
    }

    void poll();
    return () => {
      cancelled = true;
      pollAbort.abort();
      clearTimeout(timer);
    };
  }, [expected, attempt]);

  return (
    <Section title={`${expected?.stack === 'inav' ? 'INAV' : 'Betaflight'} startup verification (read-only MSP)`}>
      {restart && <p>{restartNotice(restart)}</p>}
      {expected && (
        <p>
          Expected package: <strong>{expectedVariantForStack(expected.stack)} {expected.version} · {expected.target}</strong>
          {expected.manufacturer ? ` (${expected.manufacturer})` : ''}
          {expected.boardId ? ` · Board ID ${expected.boardId}` : ''}
        </p>
      )}
      {expected?.stack === 'inav' && (
        <p>
          Firmware verification and sensor health are reported separately below. No configuration-changing
          commands are sent during verification.
        </p>
      )}
      {statusNote && (
        <p role="status">{statusNote}</p>
      )}
      {detectedPort && (
        <p>
          Serial port: <code>{detectedPort.path}</code>
          {detectedPort.portChanged ? ' (COM/tty port number changed from pre-DFU)' : ''}
          {detectedPort.matchMethod === 'serial-match' ? ' · matched by USB serial number' : ' · newly enumerated USB serial device'}
        </p>
      )}
      {inavSensorHealth && (
        <div role={inavSensorHealth.state === 'healthy' ? 'status' : 'alert'}>
          <strong>{inavSensorHealth.headline}</strong>
          <p>{inavSensorHealth.detail}</p>
          <ul>
            <li>Available sensors: <code>{inavSensorHealth.available.join(', ') || 'none reported'}</code></li>
            {inavSensorHealth.faults.length > 0 && (
              <li>Sensor faults: <code>{inavSensorHealth.faults.join('; ')}</code></li>
            )}
          </ul>
          <p><em>Sensor health is reported separately from firmware verification and does not change it.</em></p>
        </div>
      )}
      {evaluated && (
        <div role={evaluated.state === 'confirmed' && !isSeriesOnlyOutcome(evaluated.verificationOutcome) ? 'status' : 'alert'}>
          <strong>{evaluated.headline}</strong>
          {evaluated.state === 'confirmed' && isSeriesOnlyOutcome(evaluated.verificationOutcome) && (
            <p><em>Series-only match: exact build/prerelease tag could not be confirmed by read-only MSP FC_VERSION.</em></p>
          )}
          <p>{evaluated.detail}</p>
          {evaluated.state !== 'confirmed' && evaluated.recoveryGuidance.length > 0 && (
            <>
              <p><strong>Recovery guidance:</strong></p>
              <ul>
                {evaluated.recoveryGuidance.map((step) => <li key={step}>{step}</li>)}
              </ul>
            </>
          )}
          {inavClassification && inavClassification !== 'verified' && (
            <p role="alert">
              <strong>Outcome: {
                inavClassification === 'incorrect-firmware' ? 'Incorrect firmware — running firmware does not match the reviewed package. Do not fly.'
                : inavClassification === 'communication-failure' ? 'Communication failure — no MSP response from the restarted controller.'
                : inavClassification === 'missing-sensors' ? 'Missing sensors — firmware is verified, but sensor health is degraded (see sensor health below).'
                : 'Startup unconfirmed — MSP responded but identity confirmation was incomplete.'
              }</strong>
            </p>
          )}
          {probeData?.responded && (
            <ul>
              <li>Variant / Version: <code>{probeData.variant ?? '?'} {probeData.version ?? '?'}</code></li>
              {probeData.apiVersion && <li>MSP API: <code>{probeData.apiVersion}</code></li>}
              {(probeData.boardName || probeData.targetName) && (
                <li>Target / Board: <code>{probeData.boardName || probeData.targetName}</code></li>
              )}
              {probeData.boardId && (
                <li>Board ID: <code>{probeData.boardId}</code>{probeData.hardwareRevision !== undefined ? ` (rev ${probeData.hardwareRevision})` : ''}</li>
              )}
              {probeData.manufacturerId && <li>Manufacturer: <code>{probeData.manufacturerId}</code></li>}
              {probeData.buildInfo && <li>Build info: <code>{probeData.buildInfo}</code></li>}
              <li>Connection released: <strong>{probeData.connectionReleased ? 'Yes' : 'Pending'}</strong></li>
            </ul>
          )}
          {evaluated.state !== 'confirmed' && (
            <p><em>Automatic reflashing is disabled after startup timeout or mismatch. Do not reflash blindly.</em></p>
          )}
        </div>
      )}
      <div className="tool-row">
        <select value={port} disabled={busy || autoState === 'probing'} onChange={(e) => changePort(e.target.value)}>
          <option value="">Select serial port</option>
          {ports.map((p) => (
            <option key={p.path} value={p.path}>{p.path}{p.friendlyName ? ` · ${p.friendlyName}` : ''}</option>
          ))}
        </select>
        <button
          disabled={busy || autoState === 'probing' || !port}
          onClick={() => run(async () => { await runProbe(port); })}
        >
          Probe startup via MSP
        </button>
        {expected && (
          <button
            disabled={busy || autoState === 'probing' || autoState === 'waiting'}
            onClick={() => {
              discardProbeResults();
              setAttempt((n) => n + 1);
            }}
          >
            Retry automatic verification
          </button>
        )}
      </div>
      {feedback}
    </Section>
  );
}
