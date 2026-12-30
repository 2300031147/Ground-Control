import React, { useCallback, useEffect, useRef, useState } from 'react';
import { saveBytes } from '../api/browserFiles.ts';
import {
  cloudBuildOptions,
  defaultCloudSelection,
  isCloudBuildDone,
  isCloudBuildFailed,
  preferredCloudRelease,
  type CloudBuildOptionsCatalog,
  type CloudBuildSelection,
} from '../planning/betaflightCloud.ts';
import { readController, reviewFpv, installFpv, type Board, type InstallConsent, type Review } from '../planning/fpvDfu.ts';
import { maxHexBytes, type FpvIdentity, type FpvRelease } from '../planning/fpvImage.ts';
import { FpvRecoveryPicker } from './FpvRecoveryPicker.tsx';
import { DfuDriverBar } from './BootloaderRecovery.tsx';
import {
  FIRMWARE_VERIFICATION_LABELS,
  isStartupConfirmedStatus,
  parseFirmwareVerificationResponse,
  rebootStatus,
  restartNotice,
  type Device,
  type FirmwareVerificationResult,
  type Installed,
  type RebootOutcome,
} from '../planning/firmwareUpdate.ts';
import type { Restart } from '../planning/dfuse.ts';
import { compatibleLibraryQuery, libraryPackageMetaLabel } from '../planning/firmwareLibrary.ts';
import {
  evaluateMspStartupOutcome,
  expectedVariantForStack,
  locatePostDfuSerialCandidates,
  type EvaluatedMspStartup,
  type MspStartupProbeResponse,
  type PostDfuMspContext,
} from '../planning/betaflightStartup.ts';
import {
  evaluateInavStartupOutcome,
  flattenInavProbeResponse,
  type EvaluatedInavSensorHealth,
  type InavOutcomeClassification,
  type InavProbeResponse,
} from '../planning/inavStartup.ts';
import { Section, station, useRead, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';

const stacks = { betaflight: 'Betaflight', inav: 'INAV' };
const steps = ['Identify', 'Choose', 'Review', 'Install'];
const backupName = ({ inspection, serial }: Board) =>
  (inspection.state === 'identified' ? inspection.identity.target : inspection.state) + '-' + serial + '-flash.bin';

function CheckStartup({ installed }: { installed: Installed }) {
  const devices = useRead('recovery/devices', 1000);
  const discovery = useRead('usb', 1000);
  const vehicles = useRead('vehicles', 1000);
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOverdue(true), 90000);
    return () => clearTimeout(timer);
  }, []);
  const message = rebootStatus(installed, devices.data?.devices ?? [], discovery.data?.ports ?? [],
    vehicles.data?.vehicles ?? []);
  // Complete the persistent install session only after telemetry confirms
  // the expected firmware running on this serial — never on readback alone.
  // The backend verdict decides: an unverified response keeps the session
  // incomplete and is shown to the operator instead of assumed success.
  const completedSession = useRef<string | undefined>(undefined);
  const [backendResult, setBackendResult] = useState<FirmwareVerificationResult>();
  useEffect(() => {
    const sessionId = installed.installSessionId;
    if (!sessionId || !isStartupConfirmedStatus(message) || completedSession.current === sessionId) return;
    completedSession.current = sessionId;
    void post<unknown>('firmware/install-sessions/verify-complete', { sessionId })
      .then((raw) => {
        const res = parseFirmwareVerificationResponse(raw);
        setBackendResult(res);
        if (!res.verified) completedSession.current = undefined;
      })
      .catch((err) => {
        completedSession.current = undefined;
        setBackendResult(parseFirmwareVerificationResponse({ verified: false, detail: err instanceof Error ? err.message : String(err) }));
      });
  }, [installed, message]);
  return (
    <Section title="ArduPilot startup check">
      <p>Bootloader and application readback verified. {restartNotice(installed.restart)}</p>
      <p>Expected Ardu{installed.image.family} {installed.image.version} · Board {installed.image.boardId} · USB {installed.serial}</p>
      <p role={!message && overdue ? 'alert' : 'status'}>{message ?? (overdue
        ? 'Startup unconfirmed. The serial number can change after DFU. Check the controller and version manually before use.'
        : 'Waiting for fresh telemetry from the same USB serial number…')}</p>
      {!message && discovery.data?.enabled === false &&
        <p role="alert">Enable USB auto-detection in Connections to check startup.</p>}
      {backendResult?.verified &&
        <p role="status">Backend startup verification confirmed ({FIRMWARE_VERIFICATION_LABELS[backendResult.outcome]}){backendResult.detail ? ` — ${backendResult.detail}` : ''}. Installation record completed.</p>}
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
  const ports: Device[] = devices.data?.devices ?? [];

  // Prompt 9 binding: probe results belong to (expected package, port,
  // probe generation). Changing the port, the expected package, or losing
  // the device discards prior results and notifies the parent; in-flight
  // probe responses from a superseded generation are never applied.
  const generationRef = useRef(0);
  const portRef = useRef(port);
  portRef.current = port;
  const onOutcomeRef = useRef(onOutcome);
  onOutcomeRef.current = onOutcome;
  const discardProbeResults = useCallback(() => {
    generationRef.current += 1;
    setProbeData(undefined);
    setEvaluated(undefined);
    setInavClassification(undefined);
    setInavSensorHealth(undefined);
    onOutcomeRef.current?.(undefined, undefined);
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
    if ((devices.data.devices ?? []).some((d: Device) => d.path === port)) return;
    setDetectedPort((cur) => (cur?.path === port ? undefined : cur));
    discardProbeResults();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices.data, port]);

  const runProbe = async (targetPort: string) => {
    const generation = ++generationRef.current;
    const stale = () => generationRef.current !== generation || portRef.current !== targetPort;
    const staleResult = (res: MspStartupProbeResponse) => ({
      applied: false as const,
      res: { ...res, responded: false },
      outcome: evaluated,
    });
    // INAV uses its separate firmware adapter (firmware identity + sensor health,
    // reported separately); Betaflight keeps the shared identity-only probe.
    if (expected?.stack === 'inav') {
      const res = await post<InavProbeResponse>('firmware/fpv/inav-probe', {
        port: targetPort,
        expectedVersion: expected.version,
        expectedTarget: expected.target,
        ...(expected.manufacturer ? { expectedManufacturer: expected.manufacturer } : {}),
        ...(expected.boardId ? { expectedBoardId: expected.boardId } : {}),
      });
      const flat = flattenInavProbeResponse(res);
      if (stale()) return staleResult(flat);
      setProbeData(flat);
      const outcome = evaluateInavStartupOutcome(res, expected);
      reportOutcome(outcome.firmware, outcome.classification, targetPort);
      setInavSensorHealth(outcome.sensorHealth);
      return { applied: true as const, res: flat, outcome: outcome.firmware };
    }
    const res = await post<MspStartupProbeResponse>('firmware/fpv/msp-probe', {
      port: targetPort,
      ...(expected && {
        expectedVariant: expectedVariantForStack(expected.stack),
        expectedVersion: expected.version,
        expectedTarget: expected.target,
        ...(expected.manufacturer ? { expectedManufacturer: expected.manufacturer } : {}),
        ...(expected.boardId ? { expectedBoardId: expected.boardId } : {}),
      }),
    });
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
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 45000;
    setAutoState('waiting');
    setStatusNote('Waiting for controller to leave DFU mode and enumerate its USB serial port…');

    async function poll() {
      if (cancelled || !expected) return;
      try {
        const list = (await station('recovery/devices')) as { devices?: Device[] };
        if (cancelled) return;
        const match = locatePostDfuSerialCandidates(list.devices ?? [], expected);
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
        <div role={evaluated.state === 'confirmed' ? 'status' : 'alert'}>
          <strong>{evaluated.headline}</strong>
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
              setEvaluated(undefined);
              setInavClassification(undefined);
              onOutcome?.(undefined, undefined);
              setInavSensorHealth(undefined);
              setProbeData(undefined);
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

function SelectImage({ board, identity, next, back }: {
  board: Board; identity: FpvIdentity; next: (review: Review) => void; back: () => void;
}) {
  const { stack, target, mcu } = identity;
  const [list, setList] = useState<FpvRelease[]>();
  const [error, setError] = useState('');
  const [selected, choose] = useState('');
  const [local, useLocalFile] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [cloudReleases, setCloudReleases] = useState<{ release: string; type?: string; date?: string }[]>([]);
  const [cloudRelease, setCloudRelease] = useState('');
  const [cloudCatalog, setCloudCatalog] = useState<CloudBuildOptionsCatalog>();
  const [cloudCatalogError, setCloudCatalogError] = useState('');
  const [cloudSelection, setCloudSelection] = useState<CloudBuildSelection>({ radio: [], telemetry: '', motor: [], general: [] });
  const [cloudKey, setCloudKey] = useState('');
  const [cloudPhase, setCloudPhase] = useState<'idle' | 'waiting' | 'downloading' | 'downloaded' | 'failed'>('idle');
  const [cloudStatus, setCloudStatus] = useState('');
  const [cloudLog, setCloudLog] = useState('');
  const [cloudHex, setCloudHex] = useState<{ base64: string; sha256: string; bytes: number; libraryPackage?: unknown }>();
  const cloudStartedAt = useRef(0);
  const cloudDownloadedFor = useRef('');
  const cloudDownloadingFor = useRef('');
  const cloudDownloadToken = useRef(0);
  const cloudReadyFor = useRef('');
  const cloudDownloadFailedFor = useRef('');
  const cloudContextRef = useRef({ target, release: cloudRelease, manufacturer: identity.manufacturer, mcu: identity.mcu });
  cloudContextRef.current = { target, release: cloudRelease, manufacturer: identity.manufacturer, mcu: identity.mcu };
  const [file, pick] = useState<File>();
  const [hash, setHash] = useState('');
  const [libraryPkgs, setLibraryPkgs] = useState<any[]>([]);
  const [libraryId, setLibraryId] = useState('');
  const { run, busy, feedback } = useTask();
  useEffect(() => {
    let stale = false;
    post<{ releases: FpvRelease[] }>('firmware/fpv/catalog', { stack, target })
      .then(({ releases }) => {
        if (stale) return;
        const options = releases.filter(r => r.target === target && r.mcu === mcu);
        setList(options);
        choose(options[0]?.sha256 ?? '');
        if (!options.length) useLocalFile(true);
      })
      .catch(e => {
        if (stale) return;
        setError(e.message);
        useLocalFile(true);
      });
    return () => { stale = true; };
  }, [stack, target, mcu]);
  useEffect(() => {
    let stale = false;
    // Automatic suggestion for the identified controller in DFU mode:
    // locally cached packages for this stack/target, filtered and ranked by
    // recorded manufacturer/MCU hardware metadata.
    const query = compatibleLibraryQuery({
      stack, target,
      ...(identity.manufacturer ? { manufacturer: identity.manufacturer } : {}),
      ...(identity.mcu ? { mcu: identity.mcu } : {}),
    });
    station(`firmware/library/compatible?${query}`)
      .then((res: any) => { if (!stale) setLibraryPkgs(res?.packages ?? []); })
      .catch(() => { if (!stale) setLibraryPkgs([]); });
    return () => { stale = true; };
  }, [stack, target, identity.manufacturer, identity.mcu]);
  // Cloud Build: releases supported for this exact board target.
  useEffect(() => {
    if (!cloud || stack !== 'betaflight') return;
    let stale = false;
    post<{ releases: { release: string; type?: string; date?: string }[] }>('firmware/betaflight-cloud/target-releases', { target })
      .then(({ releases }) => {
        if (stale) return;
        setCloudReleases(releases);
        setCloudRelease((current) =>
          current && releases.some((r) => r.release === current) ? current : preferredCloudRelease(releases));
      })
      .catch((e) => { if (!stale) setCloudCatalogError(`Release list unavailable: ${e instanceof Error ? e.message : String(e)}`); });
    return () => { stale = true; };
  }, [cloud, stack, target]);
  // Cloud Build: selectable options (receiver/telemetry/motor/general) for the chosen release.
  useEffect(() => {
    if (!cloud || stack !== 'betaflight' || !cloudRelease) return;
    let stale = false;
    setCloudCatalog(undefined);
    post<CloudBuildOptionsCatalog>('firmware/betaflight-cloud/options', { release: cloudRelease })
      .then((catalog) => {
        if (stale) return;
        setCloudCatalog(catalog);
        setCloudSelection(defaultCloudSelection(catalog));
        setCloudCatalogError('');
      })
      .catch((e) => { if (!stale) setCloudCatalogError(`Build options unavailable for ${cloudRelease}: ${e instanceof Error ? e.message : String(e)}`); });
    return () => { stale = true; };
  }, [cloud, stack, cloudRelease]);
  // Cloud Build: automatic status polling until success/failure/timeout.
  useEffect(() => {
    if (!cloudKey || cloudPhase !== 'waiting') return;
    let stale = false;
    const poll = async () => {
      try {
        const info = await post<{ state?: string; target?: string; release?: string }>('firmware/betaflight-cloud/status', { buildKey: cloudKey });
        if (stale) return;
        const state = info.state ?? 'unknown';
        if (info.target && info.target.toUpperCase() !== target.toUpperCase()) {
          setCloudPhase('failed');
          setCloudStatus(`Build ${cloudKey} finished for a different target (${info.target}). Refusing to download it for ${target}.`);
          return;
        }
        if (isCloudBuildFailed(state)) {
          setCloudPhase('failed');
          setCloudStatus(`Cloud Build failed (state: ${state}). The build log tail is shown below.`);
          post<{ log: string }>('firmware/betaflight-cloud/log', { buildKey: cloudKey })
            .then(({ log }) => { if (!stale) setCloudLog(log.slice(-3000)); })
            .catch(() => undefined);
          return;
        }
        if (isCloudBuildDone(state)) {
          // Hand off to the separate download effect: polling cleanup must
          // never discard an in-flight download response.
          if (cloudDownloadedFor.current === cloudKey) { setCloudPhase('downloaded'); return; }
          if (cloudDownloadFailedFor.current === cloudKey) {
            setCloudStatus('Build succeeded; HEX download is pending — use “Retry HEX download”.');
            return;
          }
          cloudReadyFor.current = cloudKey;
          setCloudPhase('downloading');
          setCloudStatus(`Build succeeded. Downloading HEX for ${target} ${cloudRelease}…`);
          return;
        }
        const elapsed = Math.round((Date.now() - cloudStartedAt.current) / 1000);
        if (elapsed > 480) {
          setCloudPhase('idle');
          setCloudStatus(`Still ${state} after ${elapsed}s. Automatic polling stopped; use “Check build status now” to resume checking.`);
          return;
        }
        setCloudStatus(`Build ${state} (key ${cloudKey}, ${elapsed}s)… checking again automatically.`);
      } catch (e) {
        if (!stale) setCloudStatus(`Status check failed: ${e instanceof Error ? e.message : String(e)}. Will retry automatically.`);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 4000);
    return () => { stale = true; clearInterval(timer); };
  }, [cloudKey, cloudPhase, target, cloudRelease, identity.manufacturer]);
  // Cloud Build HEX download: separate lifecycle from polling (effect cleanup
  // of the poller cannot cancel it), bounded retries, duplicate prevention.
  async function downloadCloudHex(buildKey: string) {
    if (cloudDownloadingFor.current === buildKey || cloudDownloadedFor.current === buildKey) return;
    cloudDownloadingFor.current = buildKey;
    cloudDownloadFailedFor.current = '';
    const token = ++cloudDownloadToken.current;
    const { target: dlTarget, release: dlRelease, manufacturer, mcu } = cloudContextRef.current;
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (cloudDownloadToken.current !== token) return;
      try {
        const hex = await post<{ base64: string; sha256: string; bytes: number; libraryPackage?: unknown }>(
          'firmware/betaflight-cloud/hex',
          { buildKey, target: dlTarget, release: dlRelease, ...(manufacturer ? { manufacturer } : {}), ...(mcu ? { mcu } : {}) },
        );
        if (cloudDownloadToken.current !== token) return;
        cloudDownloadedFor.current = buildKey;
        cloudDownloadFailedFor.current = '';
        setCloudHex(hex);
        setCloudPhase('downloaded');
        setCloudStatus(
          `HEX downloaded and validated (${hex.bytes} bytes, SHA-256 ${hex.sha256.slice(0, 12)}…)` +
          (hex.libraryPackage ? '. Saved to the offline firmware library.' : '.') +
          ' Continue to review to verify it against this board before installing.',
        );
        return;
      } catch (e) {
        lastError = e;
        if (attempt < 3) {
          setCloudStatus(`HEX download attempt ${attempt} failed (${e instanceof Error ? e.message : String(e)}). Retrying…`);
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
        }
      } finally {
        if (attempt === 3 || cloudDownloadToken.current !== token) cloudDownloadingFor.current = '';
      }
    }
    if (cloudDownloadToken.current !== token) return;
    cloudDownloadFailedFor.current = buildKey;
    setCloudPhase('waiting');
    setCloudStatus(
      `Build succeeded but HEX download failed after 3 attempts: ${lastError instanceof Error ? lastError.message : String(lastError)}. Use “Retry HEX download”.`,
    );
  }
  useEffect(() => {
    if (cloudPhase === 'downloading' && cloudKey) void downloadCloudHex(cloudKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudPhase, cloudKey]);
  const release = list?.find(r => r.sha256 === selected);
  async function prepare() {
    if (libraryId) {
      // Offline path: engine verifies SHA-256 before returning the cached bytes.
      const data = await post<{ base64: string; package: { sha256: string } }>('firmware/library/package', { packageId: libraryId });
      next(await reviewFpv(board, Uint8Array.from(atob(data.base64), c => c.charCodeAt(0)), data.package.sha256));
    } else if (local) {
      if (!file || !/\.hex$/i.test(file.name) || file.size > maxHexBytes) throw Error('Choose an Intel HEX file up to 6 MB.');
      next(await reviewFpv(board, new Uint8Array(await file.arrayBuffer()), hash.trim().toLowerCase()));
    } else if (release) {
      const data = await post<{ base64: string }>('firmware/fpv/package', { stack, target, sha256: release.sha256 });
      next(await reviewFpv(board, Uint8Array.from(atob(data.base64), c => c.charCodeAt(0)), release.sha256, release));
    }
  }
  async function submitCloudBuild() {
    const options = cloudBuildOptions(cloudSelection);
    if (!window.confirm(
      `Submit Betaflight Cloud Build for ${target} ${cloudRelease} with ${options.length} option(s) to build.betaflight.com?`,
    )) return;
    setCloudLog('');
    setCloudHex(undefined);
    const submitted = await post<{ buildKey: string; status: string }>('firmware/betaflight-cloud/submit', {
      release: cloudRelease.trim(),
      target,
      options,
    });
    cloudStartedAt.current = Date.now();
    cloudDownloadedFor.current = '';
    cloudDownloadingFor.current = '';
    cloudReadyFor.current = '';
    cloudDownloadFailedFor.current = '';
    cloudDownloadToken.current++;
    setCloudKey(submitted.buildKey);
    setCloudPhase('waiting');
    setCloudStatus(`Build queued (${submitted.buildKey}). Checking status automatically…`);
  }
  function resetCloudBuild() {
    cloudDownloadToken.current++;
    cloudDownloadingFor.current = '';
    cloudDownloadedFor.current = '';
    cloudReadyFor.current = '';
    cloudDownloadFailedFor.current = '';
    setCloudKey('');
    setCloudPhase('idle');
    setCloudStatus('');
    setCloudLog('');
    setCloudHex(undefined);
  }
  const toggleCloudOption = (group: 'radio' | 'motor' | 'general', value: string) =>
    setCloudSelection((s) => ({
      ...s,
      [group]: s[group].includes(value) ? s[group].filter((v) => v !== value) : [...s[group], value],
    }));
  return (
    <Section title="Choose firmware">
      <div className="tool-row">
        <button disabled={busy || !list?.length} aria-pressed={!local && !cloud} onClick={() => { useLocalFile(false); setCloud(false); }}>Official releases</button>
        <button disabled={busy} aria-pressed={local && !cloud} onClick={() => { useLocalFile(true); setCloud(false); }}>Local HEX</button>
        {stack === 'betaflight' && (
          <button disabled={busy} aria-pressed={cloud} onClick={() => { setCloud(true); useLocalFile(false); }}>Betaflight Cloud Build</button>
        )}
      </div>
      {error && <p role="alert">Online catalog unavailable. {error}</p>}
      {list?.length === 0 && !cloud && <p>No recent prebuilt release for {target}. Select Local HEX or Betaflight Cloud Build.</p>}
      {cloud ? (
        <>
          <p>Build firmware for <strong>{target}</strong> on the official Betaflight Cloud Build service
            (<code>build.betaflight.com</code>). The downloaded HEX is validated and cached in the offline
            library before it enters the normal review/install/verification wizard.</p>
          <label>Betaflight release
            {cloudReleases.length ? (
              <select value={cloudRelease} disabled={busy || !!cloudKey} onChange={e => setCloudRelease(e.target.value)}>
                {cloudReleases.map(r => (
                  <option key={r.release} value={r.release}>
                    {r.release}{r.type ? ` · ${r.type}` : ''}{r.date ? ` · ${r.date}` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input value={cloudRelease} disabled={busy || !!cloudKey} onChange={e => setCloudRelease(e.target.value)} placeholder="Loading releases for this target…" />
            )}
          </label>
          {cloudCatalogError && <p role="alert">{cloudCatalogError}</p>}
          {!cloudCatalog && !cloudCatalogError && <p role="status">Loading build options for {cloudRelease || 'the selected release'}…</p>}
          {cloudCatalog && (
            <>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Receiver protocols (radio)</legend>
                {cloudCatalog.radioProtocols.map(o => (
                  <label key={o.value} className="fw-check">
                    <input type="checkbox" checked={cloudSelection.radio.includes(o.value)}
                      onChange={() => toggleCloudOption('radio', o.value)} />
                    {o.name}{o.includesTelemetry ? ' (with telemetry)' : ''}
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Telemetry protocol</legend>
                {cloudCatalog.telemetryProtocols.map(o => (
                  <label key={o.name} className="fw-check">
                    <input type="radio" name="cloud-telemetry" checked={cloudSelection.telemetry === o.value}
                      onChange={() => setCloudSelection(s => ({ ...s, telemetry: o.value }))} />
                    {o.name}
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Motor protocols</legend>
                {cloudCatalog.motorProtocols.map(o => (
                  <label key={o.value} className="fw-check">
                    <input type="checkbox" checked={cloudSelection.motor.includes(o.value)}
                      onChange={() => toggleCloudOption('motor', o.value)} />
                    {o.name}
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Features (GPS, OSD, LED, VTX, …)</legend>
                {cloudCatalog.generalOptions.map(o => (
                  <label key={o.value} className="fw-check">
                    <input type="checkbox" checked={cloudSelection.general.includes(o.value)}
                      onChange={() => toggleCloudOption('general', o.value)} />
                    {o.name}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          {cloudStatus && <p role={cloudPhase === 'failed' ? 'alert' : 'status'}>{cloudStatus}</p>}
          {cloudLog && <pre className="cloud-build-log">{cloudLog}</pre>}
          <div className="tool-row">
            {cloudKey && <button disabled={busy} onClick={resetCloudBuild}>New build</button>}
            {!cloudKey && (
              <button className="primary" disabled={busy || !cloudCatalog || !cloudRelease}
                onClick={() => run(submitCloudBuild)}>
                Submit Cloud Build ({cloudBuildOptions(cloudSelection).length} options)
              </button>
            )}
            {cloudKey && cloudPhase === 'idle' && (
              <button disabled={busy} onClick={() => { cloudStartedAt.current = Date.now(); setCloudPhase('waiting'); }}>
                Check build status now
              </button>
            )}
            {cloudKey && cloudPhase === 'waiting' && cloudReadyFor.current === cloudKey && (
              <button disabled={busy} onClick={() => setCloudPhase('downloading')}>
                Retry HEX download
              </button>
            )}
            {cloudPhase === 'downloaded' && cloudHex && (
              <button className="primary" disabled={busy}
                onClick={() => run(async () => {
                  next(await reviewFpv(board, Uint8Array.from(atob(cloudHex.base64), c => c.charCodeAt(0)), cloudHex.sha256));
                })}>
                Review downloaded firmware
              </button>
            )}
          </div>
        </>
      ) : local ? (
        <>
          <p>{stack === 'betaflight' ? 'Use the HEX exported from Betaflight Cloud Build' : 'Use the INAV release HEX'} for {target}.</p>
          <input type="file" aria-label="Firmware HEX file" accept=".hex" disabled={busy}
            onChange={e => { pick(e.target.files?.[0]); setHash(''); }} />
          <label>Expected SHA-256 from a trusted source
            <input value={hash} disabled={busy} onChange={e => setHash(e.target.value)} placeholder="64 hexadecimal characters" />
          </label>
        </>
      ) : list ? (
        <label>Stable release
          <select value={selected} disabled={busy || !!libraryId} onChange={e => choose(e.target.value)}>
            {list.map(r => <option key={r.sha256} value={r.sha256}>{r.version} · {r.target}</option>)}
          </select>
        </label>
      ) : <p role="status">Reading releases…</p>}
      {libraryPkgs.length > 0 && (
        <label>Compatible locally available firmware (offline library)
          <select value={libraryId} disabled={busy} onChange={e => setLibraryId(e.target.value)}>
            <option value="">Network release above</option>
            {libraryPkgs.map((p: any) => (
              <option key={p.packageId} value={p.packageId}>
                {p.version} · {p.target} · {p.fileName}
                {libraryPackageMetaLabel(p) ? ` · ${libraryPackageMetaLabel(p)}` : ''} (offline, SHA-256 verified)
              </option>
            ))}
          </select>
        </label>
      )}
      {!cloud && (
        <div className="tool-row">
          <button disabled={busy} onClick={back}>Start over</button>
          <button className="primary" disabled={busy || (libraryId ? false : local ? !file || !/^[a-f0-9]{64}$/i.test(hash.trim()) : !release)}
            onClick={() => run(prepare)}>{libraryId ? 'Review offline package' : local ? 'Check file' : 'Download and review'}</button>
        </div>
      )}
      {feedback}
    </Section>
  );
}

function ConfirmImage({ review, back, install }: {
  review: Review; back: () => void;
  install: (consent: InstallConsent) => void;
}) {
  const [saved, select] = useState<File>();
  const [serial, enter] = useState('');
  const [confirmed, confirm] = useState(false);
  const [rewrite, request] = useState(false);
  const [typedTarget, typeTarget] = useState('');
  const [bootloader, allowBootloader] = useState(false);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { board, plan, expires, sha256, recovery, verifiedRevision } = review;
  const combined = recovery?.stack === 'ardupilot';
  const needsRevConfirm = !!recovery?.requiresRevisionConfirm;
  const [revChecked, setRevChecked] = useState(false);
  const offer = plan.matching && !rewrite;
  return (
    <Section title={offer ? 'Stored image matches' : recovery ? 'Review recovery' : 'Review firmware'}>
      <strong>{plan.image.stack === 'ardupilot' ? 'Ardu' + plan.image.family : stacks[plan.image.stack]} {plan.image.version} · {plan.image.target}</strong>
      {expires <= now ? <p role="alert">Review expired. Choose the image again.</p> : offer ? (
        <p>Nothing was erased. Reinstalling rewrites the matching firmware.</p>
      ) : (
        <>
          {recovery && (
            <p role="alert">
              Manually selected {recovery.brand ? `${recovery.brand} ` : ''}{recovery.model}
              {verifiedRevision ? ` (${verifiedRevision})` : ''} · {recovery.cpu}. Check the printed model, revision, and chip again.
            </p>
          )}
          <p>{plan.sectors.length} flash sectors will be erased and rewritten.
            {recovery ? ' This includes the settings area. A blank backup cannot restore earlier settings.' : ' This may reset your settings.'}</p>
          <details><summary>Firmware SHA-256</summary><code>{sha256}</code></details>
          <label>Choose the saved backup to verify it
            <input type="file" accept=".bin" onChange={e => { select(e.target.files?.[0]); confirm(false); }} />
          </label>
          <label>Enter the USB serial number shown above
            <input autoComplete="off" value={serial} onChange={e => enter(e.target.value.trim())} />
          </label>
          {recovery && <label>Enter the exact firmware target ({recovery.target})
            <input autoComplete="off" spellCheck={false} value={typedTarget}
              onChange={e => { typeTarget(e.target.value.trim().toUpperCase()); confirm(false); }} />
          </label>}
          {needsRevConfirm && <label className="fw-check">
            <input type="checkbox" checked={revChecked} onChange={e => setRevChecked(e.target.checked)} />
            I re-verified the printed PCB model and revision{verifiedRevision ? `: ${verifiedRevision}` : ''}.
          </label>}
          {combined && <label className="fw-check">
            <input type="checkbox" checked={bootloader} onChange={e => allowBootloader(e.target.checked)} />
            Install the ArduPilot bootloader and Ardu{recovery.family} on board ID {recovery.boardId}.
          </label>}
          <label className="fw-check">
            <input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />
            {recovery ? 'I verified the model, processor and target, have stable USB power, and accept losing settings.'
              : 'I checked the board label, saved settings and confirmed stable USB power for this erase.'}
          </label>
        </>
      )}
      <div className="tool-row">
        <button onClick={back}>Back</button>
        <button onClick={() => saveBytes(backupName(board), board.backup)}>Save backup again</button>
        {expires > now && (offer ? (
          <button onClick={() => request(true)}>Reinstall same firmware</button>
        ) : (
          <button className="primary" disabled={!confirmed || !saved || serial !== board.serial ||
            (!!recovery && typedTarget !== recovery.target.toUpperCase()) || (needsRevConfirm && !revChecked) || (combined && !bootloader)}
            onClick={() => saved && install({ saved, serial, confirmed, typedTarget,
              confirmBootloader: bootloader || undefined,
              ...(needsRevConfirm ? { confirmRevision: true as const, revision: verifiedRevision } : {}),
              action: recovery ? 'recover' : plan.matching ? 'reinstall' : 'update' })}>
            {recovery ? 'Erase and recover' : plan.matching ? 'Erase and reinstall' : 'Erase and install'}
          </button>
        ))}
      </div>
    </Section>
  );
}

export default function FpvFirmware({ back }: { back: () => void }) {
  const [bench, confirm] = useState(false);
  const [board, setBoard] = useState<Board>();
  const [review, setReview] = useState<Review>();
  const [installed, setInstalled] = useState<Installed>();
  const [mspCheck, setMspCheck] = useState<{ expected: PostDfuMspContext; installSessionId?: string; restart: Restart }>();
  const completedMspSession = useRef<string | undefined>(undefined);
  const [backendMsp, setBackendMsp] = useState<FirmwareVerificationResult>();
  const [mspVerifyTarget, setMspVerifyTarget] = useState<{ sessionId: string; port: string }>();
  const [startupOutcome, setStartupOutcome] = useState<EvaluatedMspStartup>();
  const [inavClassification, setInavClassification] = useState<InavOutcomeClassification>();
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState({ label: '', percent: 0 });
  const { run, busy, feedback } = useTask();
  const devices = useRead('recovery/devices', 1500);
  const lock = useRef<HTMLDialogElement>(null);
  const writing = busy && step === 3;
  function progress(label: string, percent: number) {
    setStatus(old => old.percent === percent && old.label === label ? old : { label, percent });
  }
  useEffect(() => {
    if (!writing) return;
    const dialog = lock.current;
    dialog?.showModal();
    const preventClose = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', preventClose);
    return () => { dialog?.close(); window.removeEventListener('beforeunload', preventClose); };
  }, [writing]);
  async function identify() {
    if (!bench) return;
    progress('Waiting for USB access', 0);
    const result = await readController(progress);
    saveBytes(backupName(result), result.backup);
    setBoard(result);
    setStep(1);
  }
  function write(consent: InstallConsent) {
    if (!review || !bench || busy) return;
    void run(async () => {
      setStep(3);
      setStartupOutcome(undefined);
      setInavClassification(undefined);
      progress('Checking saved backup', 0);
      // Persistent install session recorded before erase: if the app dies mid-write,
      // the next launch surfaces this exact controller + firmware digest for recovery.
      let installSessionId: string | undefined;
      try {
        const begun = await post<{ sessionId: string }>('firmware/install-sessions', {
          kind: 'dfu',
          stack: review.recovery?.stack ?? review.plan.image.stack,
          target: review.recovery?.target ?? review.plan.image.target,
          controllerSerial: review.board.serial,
          firmwareSha256: review.sha256,
          firmwareVersion: review.plan.image.version,
          ...('boardIdentifier' in review.plan.image && review.plan.image.boardIdentifier
            ? { boardId: String(review.plan.image.boardIdentifier) }
            : review.recovery?.stack === 'ardupilot'
              ? { boardId: review.recovery.boardId }
              : {}),
        });
        installSessionId = begun.sessionId;
        await post('firmware/install-sessions/phase', { sessionId: installSessionId, phase: 'programming' });
        const baselineDevices = await station('recovery/devices')
          .then((res) => (res as { devices?: Device[] }).devices ?? [])
          .catch(() => [] as Device[]);
        const baselinePaths = baselineDevices.map((d) => d.path);
        // USB topology of the DFU device (same physical port after reboot): lets the
        // post-DFU locator disambiguate identical controllers sharing a serial.
        const dfuDevice = baselineDevices.find((d) => d.serialNumber === review.board.serial);
        const topologyKey = dfuDevice?.locationId ?? dfuDevice?.pnpId;
        const restart = await installFpv(review, consent, progress);
        // Readback verified: record it, but do NOT complete the session.
        // Completion happens only after MSP/telemetry startup verification
        // confirms the expected firmware running on this controller.
        await post('firmware/install-sessions/phase', {
          sessionId: installSessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
        }).catch(() => undefined);
        setReview(undefined);
        setBoard(undefined);
        if (review.recovery?.stack === 'ardupilot') {
          const p = review.recovery;
          setMspCheck(undefined);
          setInstalled({ serial: review.board.serial, started: restart.verifiedAt, restart, installSessionId,
            image: { boardId: p.boardId, model: p.target, family: p.family, version: p.version,
              stack: p.stack, channel: 'DFU', sha256: p.sha256, imageSize: p.end - p.offset,
              integrity: 'Combined HEX and APJ application digests verified' } });
          return;
        }
        const img = review.plan.image;
        if (img.stack === 'betaflight' || img.stack === 'inav') {
          setMspCheck({
            expected: {
              stack: img.stack,
              version: img.version,
              target: img.target,
              manufacturer: 'manufacturer' in img ? img.manufacturer : undefined,
              boardId: 'boardIdentifier' in img ? img.boardIdentifier : undefined,
              ...(img.stack === 'inav' ? { manufacturerOptional: true } : {}),
              dfuSerial: review.board.serial,
              baselinePaths,
              topologyKey,
            },
            installSessionId,
            restart,
          });
        }
        return 'Full flash readback verified. ' + restartNotice(restart) +
          ' Running automatic read-only MSP startup verification…';
      } catch (err) {
        if (installSessionId) {
          await post('firmware/install-sessions/fail', {
            sessionId: installSessionId,
            error: err instanceof Error ? err.message : String(err),
            beforeErase: false,
          }).catch(() => undefined);
        }
        setReview(undefined);
        setBoard(undefined);
        confirm(false);
        setStep(0);
        throw err;
      }
    });
  }
  const next = (value: Review) => { setReview(value); setStep(2); };
  const restart = () => { setBoard(undefined); setReview(undefined); confirm(false); setStep(0); };
  const identity = board?.inspection.state === 'identified' ? board.inspection.identity : undefined;
  const meter = <><p role="status">{status.label} · {status.percent}%</p><progress value={status.percent} max={100} /></>;
  return (
    <div className="tools firmware-flow fw-wizard">
      <header className="firmware-heading">
        <h2>USB DFU</h2>
        <button disabled={busy} onClick={back}>{review?.plan.matching ? 'Done without changes' : 'Back to firmware'}</button>
      </header>
      <ol>{steps.map((name, i) => <li key={name} aria-current={step === i ? 'step' : undefined}>{i + 1} · {name}</li>)}</ol>
      {step === 0 && <Section title="Identify controller in USB DFU mode">
        <DfuDriverBar />
        <p>Update Betaflight or INAV on supported F4, F7 and H7 boards. Blank or unidentified recovery automatically filters compatible ArduPilot (+ bootloader), INAV and Betaflight packages by flash layout across verified F4, F7 and H7 controllers.</p>
        <p>Disconnect other links. Connect one controller in DFU mode following the board maker’s instructions. Release BOOT after entering DFU. The app saves a private backup and requests a restart after a verified install.</p>
        <label className="fw-check"><input type="checkbox" checked={bench} disabled={busy} onChange={e => confirm(e.target.checked)} />
          Propellers removed, battery disconnected and available settings backed up
        </label>
        <div><button className="primary" disabled={busy || !bench} onClick={() => run(identify)}>Identify and save backup</button></div>
        {busy && meter}
      </Section>}
      {board && step !== 3 && <div className="fw-board">
        <strong>{identity ? stacks[identity.stack] + ' ' + identity.version + ' · ' + identity.target :
          board.inspection.state === 'blank' ? 'Blank internal flash' : 'Firmware unidentified'}</strong>
        <span>USB {board.serial} · {board.layout.size / 1024} KiB{board.diagnostic ? ' · ' + board.diagnostic.familyHint + (board.diagnostic.dualBank ? ' dual-bank' : '') : ''}</span>
      </div>}
      {step === 1 && board && (identity
        ? <SelectImage board={board} identity={identity} next={next} back={restart} />
        : <FpvRecoveryPicker board={board} next={next} back={restart} />)}
      {step === 1 && board && !identity && <div>
        <button onClick={() => saveBytes(backupName(board), board.backup)}>Save backup again</button>
      </div>}
      {step === 2 && review && <ConfirmImage review={review} install={write} back={() => { setReview(undefined); setStep(1); }} />}
      {step === 3 && !busy && (installed ? <CheckStartup installed={installed} /> : (
        <>
          <Section title={backendMsp?.verified && startupOutcome?.state === 'confirmed' && inavClassification !== 'missing-sensors'
            ? 'Installation successful'
            : backendMsp?.verified && inavClassification === 'missing-sensors'
              ? 'Firmware running — sensor fault detected'
              : startupOutcome && backendMsp && !backendMsp.verified
                ? 'Startup verification failed'
                : startupOutcome && startupOutcome.state !== 'confirmed'
                  ? 'Startup verification failed'
                  : 'Programming verified — confirming startup'}>
            {feedback}
            {backendMsp?.verified && startupOutcome?.state === 'confirmed' && inavClassification !== 'missing-sensors' && (
              <p role="status">Expected firmware confirmed running on the intended controller by read-only MSP identity verification and backend startup verification.</p>
            )}
            {startupOutcome?.state === 'confirmed' && !backendMsp?.verified && (
              <p role="status">Read-only MSP identity matches the expected firmware. Waiting for backend startup confirmation before this installation can be reported successful.</p>
            )}
            {backendMsp?.verified && inavClassification === 'missing-sensors' && (
              <p role="alert">Firmware is verified on the intended controller, but sensor health is degraded. Review the sensor section below before flying.</p>
            )}
          </Section>
          <MspStartupCheck expected={mspCheck?.expected} restart={mspCheck?.restart} onOutcome={(outcome, classification, portUsed) => {
            setStartupOutcome(outcome);
            setInavClassification(classification);
            // Prompt 9: a cleared outcome (port/expected changed or device
            // disconnected) drops any unverified backend result so fresh
            // verification is required on the new port. A backend-verified
            // completion is durable server-side and stays displayed.
            if (!outcome && !backendMsp?.verified) {
              setBackendMsp(undefined);
              setMspVerifyTarget(undefined);
              completedMspSession.current = undefined;
            }
            // Backend verification re-probes MSP itself and completes the
            // session only on its own confirmed evidence (INAV sensor
            // health stays reported separately in the outcome above).
            const sessionId = mspCheck?.installSessionId;
            if (sessionId && outcome?.state === 'confirmed' && portUsed && completedMspSession.current !== sessionId) {
              completedMspSession.current = sessionId;
              setMspVerifyTarget({ sessionId, port: portUsed });
              void post<unknown>('firmware/install-sessions/verify-complete', {
                sessionId, port: portUsed,
              }).then((raw) => {
                const res = parseFirmwareVerificationResponse(raw);
                setBackendMsp(res);
                if (!res.verified) completedMspSession.current = undefined;
              }).catch((err) => {
                completedMspSession.current = undefined;
                setBackendMsp(parseFirmwareVerificationResponse({ verified: false, detail: err instanceof Error ? err.message : String(err) }));
              });
            }
          }} />
          {backendMsp?.verified &&
            <p role="status">Backend startup verification confirmed ({FIRMWARE_VERIFICATION_LABELS[backendMsp.outcome]}){backendMsp.detail ? ` — ${backendMsp.detail}` : ''}. Installation record completed.</p>}
          {backendMsp && !backendMsp.verified &&
            <p role="alert">Backend startup verification did not confirm completion ({FIRMWARE_VERIFICATION_LABELS[backendMsp.outcome]}): {backendMsp.detail || 'unconfirmed'}. The installation record remains incomplete; do not fly until startup is confirmed.</p>}
          {backendMsp && !backendMsp.verified && mspVerifyTarget && (() => {
            const portSerial = (devices.data?.devices ?? []).find((d: any) => d.path === mspVerifyTarget.port)?.serialNumber;
            return portSerial ? (
              <button
                disabled={busy}
                onClick={() => run(async () => {
                  completedMspSession.current = mspVerifyTarget.sessionId;
                  const res = parseFirmwareVerificationResponse(await post<unknown>('firmware/install-sessions/verify-complete', {
                    sessionId: mspVerifyTarget.sessionId, port: mspVerifyTarget.port,
                    confirmApplicationSerial: portSerial, operatorConfirmedSerial: true,
                  }));
                  setBackendMsp(res);
                  if (!res.verified) completedMspSession.current = undefined;
                  return res.verified
                    ? 'Backend confirmed startup on the operator-confirmed controller identity.'
                    : `Backend still did not confirm completion (${FIRMWARE_VERIFICATION_LABELS[res.outcome]}): ${res.detail || 'unconfirmed'}`;
                })}
              >
                Confirm serial {portSerial} on {mspVerifyTarget.port} is this controller
              </button>
            ) : null;
          })()}
        </>
      ))}
      {step !== 3 && feedback}
      <dialog className="fpv-progress" ref={lock} onCancel={e => e.preventDefault()}>
        <h3>Keep USB power connected</h3>{meter}
      </dialog>
    </div>
  );
}
