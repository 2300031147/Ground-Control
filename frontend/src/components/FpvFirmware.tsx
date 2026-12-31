import React, { useEffect, useRef, useState } from 'react';
import { saveBytes } from '../api/browserFiles.ts';
import { apiFetch } from '../api/gcsClient.ts';
import { readController, installFpv, type Board, type InstallConsent, type Review } from '../planning/fpvDfu.ts';
import { FpvRecoveryPicker } from './FpvRecoveryPicker.tsx';
import { DfuDriverBar } from './BootloaderRecovery.tsx';
import {
  FIRMWARE_VERIFICATION_LABELS,
  isSeriesOnlyOutcome,
  parseFirmwareVerificationResponse,
  restartNotice,
  type Device,
  type FirmwareVerificationResult,
  type Installed,
} from '../planning/firmwareUpdate.ts';
import {
  parseInstallSessionCreatedResponse,
  parseRecoveryDevices,
} from '../planning/firmwareContracts.ts';
import type { Restart } from '../planning/dfuse.ts';
import type { EvaluatedMspStartup, PostDfuMspContext } from '../planning/betaflightStartup.ts';
import type { InavOutcomeClassification } from '../planning/inavStartup.ts';
import { Section, station, useRead, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';
import { postMandatory } from '../planning/installSessionPersistence.ts';
import { CheckStartup, MspStartupCheck } from './firmware/FpvStartupChecks.tsx';
import { SelectImage, ConfirmImage } from './firmware/FpvImageSelection.tsx';

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export { MspStartupCheck } from './firmware/FpvStartupChecks.tsx';

/**
 * FPV (Betaflight/INAV) firmware orchestrator (Prompt 118): owns the wizard
 * step/session state and sequences identify -> select -> review -> install.
 * Presentation/selection lives in firmware/FpvImageSelection.tsx and
 * post-install verification in firmware/FpvStartupChecks.tsx.
 */
const stacks = { betaflight: 'Betaflight', inav: 'INAV' } as const;
const steps = ['Identify', 'Choose', 'Review', 'Install'];
const backupName = ({ inspection, serial }: Board) =>
  (inspection.state === 'identified' ? inspection.identity.target : inspection.state) + '-' + serial + '-flash.bin';

export default function FpvFirmware({ back }: { back: () => void }) {
  const [bench, confirm] = useState(false);
  const [board, setBoard] = useState<Board>();
  const [review, setReview] = useState<Review>();
  const [installed, setInstalled] = useState<Installed>();
  const [mspCheck, setMspCheck] = useState<{ expected: PostDfuMspContext; installSessionId?: string; restart: Restart }>();
  const completedMspSession = useRef<string | undefined>(undefined);
  const verifyGenerationRef = useRef(0);
  const verifyAbortRef = useRef<AbortController | undefined>(undefined);
  const mountedRef = useRef(true);
  const [backendMsp, setBackendMsp] = useState<FirmwareVerificationResult>();
  const [mspVerifyTarget, setMspVerifyTarget] = useState<{ sessionId: string; port: string }>();
  const [startupOutcome, setStartupOutcome] = useState<EvaluatedMspStartup>();
  const [inavClassification, setInavClassification] = useState<InavOutcomeClassification>();
  const [sessionPersistenceWarning, setSessionPersistenceWarning] = useState<string>();
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState({ label: '', percent: 0 });
  const { run, busy, feedback } = useTask();
  const devices = useRead('recovery/devices', 1500);
  const lock = useRef<HTMLDialogElement>(null);
  const writing = busy && step === 3;
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      verifyGenerationRef.current += 1;
      verifyAbortRef.current?.abort();
      verifyAbortRef.current = undefined;
    };
  }, []);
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
      setSessionPersistenceWarning(undefined);
      progress('Checking saved backup', 0);
      // Persistent install session recorded before erase: if the app dies mid-write,
      // the next launch surfaces this exact controller + firmware digest for recovery.
      let installSessionId: string | undefined;
      try {
        const begunParsed = parseInstallSessionCreatedResponse(await post<unknown>('firmware/install-sessions', {
          kind: 'dfu',
          stack: review.recovery?.stack ?? review.plan.image.stack,
          target: review.recovery?.target ?? review.plan.image.target,
          controllerSerial: review.board.serial,
          firmwareSha256: review.sha256,
          firmwareVersion: review.plan.image.version,
          ...(review.recovery?.stack === 'ardupilot'
            ? { vehicleType: review.recovery.family }
            : {}),
          ...('boardIdentifier' in review.plan.image && review.plan.image.boardIdentifier
            ? { boardId: String(review.plan.image.boardIdentifier) }
            : review.recovery?.stack === 'ardupilot'
              ? { boardId: review.recovery.boardId }
              : {}),
        }));
        if (!begunParsed.ok) {
          throw Error('Install session creation returned an invalid response: ' + begunParsed.errors.join('; '));
        }
        installSessionId = begunParsed.value.sessionId;
        await postMandatory(() => post('firmware/install-sessions/phase', {
          sessionId: installSessionId, phase: 'programming',
        }), { label: 'FPV programming phase' });
        const baselineDevices = await station('recovery/devices')
          .then((res) => parseRecoveryDevices(res))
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
        let persistenceError: string | undefined;
        try {
          await postMandatory(() => post('firmware/install-sessions/phase', {
            sessionId: installSessionId,
            phase: 'restart-requested',
            verificationStatus: 'flash-readback-verified',
            bootRequested: restart.bootRequested,
            bootAcknowledged: restart.bootAcknowledged,
            rebootOutcome: restart.outcome,
            ...(restart.bootError ? { bootError: restart.bootError } : {}),
          }), { label: 'FPV readback verification' });
        } catch (persistErr) {
          persistenceError = persistErr instanceof Error ? persistErr.message : String(persistErr);
          setSessionPersistenceWarning(
            `Flash readback succeeded, but updating recovery session ${installSessionId} failed (${persistenceError}). Do not assume the recovery record is current; verify running firmware before flying or restoring parameters.`,
          );
        }
        setReview(undefined);
        setBoard(undefined);
        if (review.recovery?.stack === 'ardupilot') {
          const p = review.recovery;
          setMspCheck(undefined);
          setInstalled({ serial: review.board.serial, started: restart.verifiedAt, restart, installSessionId,
            image: { boardId: p.boardId, model: p.target, family: p.family, version: p.version,
              stack: p.stack, channel: 'DFU', dfu: true, sha256: p.sha256, imageSize: p.end - p.offset,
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
        return (persistenceError
          ? `Full flash readback verified, WARNING: recovery session update failed (${persistenceError}). `
          : 'Full flash readback verified. ') + restartNotice(restart) +
          ' Running automatic read-only MSP startup verification…';
      } catch (err) {
        let persistNote = '';
        if (installSessionId) {
          try {
            await postMandatory(() => post('firmware/install-sessions/fail', {
              sessionId: installSessionId,
              error: err instanceof Error ? err.message : String(err),
              beforeErase: false,
            }), { label: 'FPV failure state', attempts: 2 });
          } catch (persistErr) {
            const pMsg = persistErr instanceof Error ? persistErr.message : String(persistErr);
            persistNote = ` (additionally failed to persist failure state on session ${installSessionId}: ${pMsg})`;
          }
        }
        setReview(undefined);
        setBoard(undefined);
        confirm(false);
        setStep(0);
        if (persistNote) {
          const origMsg = err instanceof Error ? err.message : String(err);
          throw Error(origMsg + persistNote);
        }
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
      {step === 3 && !busy && (
        <>
          {sessionPersistenceWarning && <p role="alert">{sessionPersistenceWarning}</p>}
          {installed ? <CheckStartup installed={installed} /> : (
        <>
          <Section title={backendMsp?.verified && startupOutcome?.state === 'confirmed' && inavClassification !== 'missing-sensors'
            ? isSeriesOnlyOutcome(backendMsp.outcome)
              ? 'Installation completed (series-only match)'
              : 'Installation successful'
            : backendMsp?.verified && inavClassification === 'missing-sensors'
              ? 'Firmware running — sensor fault detected'
              : startupOutcome && backendMsp && !backendMsp.verified
                ? 'Startup verification failed'
                : startupOutcome && startupOutcome.state !== 'confirmed'
                  ? 'Startup verification failed'
                  : 'Programming verified — confirming startup'}>
            {feedback}
            {backendMsp?.verified && startupOutcome?.state === 'confirmed' && inavClassification !== 'missing-sensors' && (
              <p role={isSeriesOnlyOutcome(backendMsp.outcome) ? 'alert' : 'status'}>
                {isSeriesOnlyOutcome(backendMsp.outcome)
                  ? 'Release series matched on the intended controller by read-only MSP identity verification and backend startup verification. Exact build/prerelease tag could not be independently confirmed from bare MSP version reporting.'
                  : 'Exact firmware confirmed running on the intended controller by read-only MSP identity verification and backend startup verification.'}
              </p>
            )}
            {startupOutcome?.state === 'confirmed' && !backendMsp?.verified && (
              <p role="status">
                {isSeriesOnlyOutcome(startupOutcome.verificationOutcome)
                  ? 'Read-only MSP identity matches the expected release series (exact build not confirmed by MSP). Waiting for backend startup confirmation before this installation can be reported complete.'
                  : 'Read-only MSP identity matches the expected firmware. Waiting for backend startup confirmation before this installation can be reported successful.'}
              </p>
            )}
            {backendMsp?.verified && inavClassification === 'missing-sensors' && (
              <p role="alert">Firmware is verified on the intended controller, but sensor health is degraded. Review the sensor section below before flying.</p>
            )}
          </Section>
          <MspStartupCheck expected={mspCheck?.expected} restart={mspCheck?.restart} onOutcome={(outcome, classification, portUsed) => {
            if (!mountedRef.current) return;
            setStartupOutcome(outcome);
            setInavClassification(classification);
            // Task 009: a cleared outcome (port/expected changed, retry, or device
            // disconnected) aborts any in-flight verify-complete request and drops
            // unverified backend results so late stale responses are ignored.
            if (!outcome && !backendMsp?.verified) {
              verifyGenerationRef.current += 1;
              verifyAbortRef.current?.abort();
              verifyAbortRef.current = undefined;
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
              const gen = ++verifyGenerationRef.current;
              verifyAbortRef.current?.abort();
              const controller = new AbortController();
              verifyAbortRef.current = controller;
              setMspVerifyTarget({ sessionId, port: portUsed });
              void apiFetch<unknown>('/api/firmware/install-sessions/verify-complete', {
                method: 'POST',
                body: JSON.stringify({ sessionId, port: portUsed }),
                signal: controller.signal,
              }).then((raw) => {
                if (!mountedRef.current || controller.signal.aborted || verifyGenerationRef.current !== gen) return;
                const res = parseFirmwareVerificationResponse(raw);
                setBackendMsp(res);
                if (!res.verified) completedMspSession.current = undefined;
              }).catch((err) => {
                if (isAbortError(err) || !mountedRef.current || controller.signal.aborted || verifyGenerationRef.current !== gen) return;
                completedMspSession.current = undefined;
                setBackendMsp(parseFirmwareVerificationResponse({ verified: false, detail: err instanceof Error ? err.message : String(err) }));
              });
            }
          }} />
          {backendMsp?.verified && (
            <p role={isSeriesOnlyOutcome(backendMsp.outcome) ? 'alert' : 'status'}>
              {isSeriesOnlyOutcome(backendMsp.outcome)
                ? `Backend startup verification confirmed release series only (${FIRMWARE_VERIFICATION_LABELS[backendMsp.outcome]})${backendMsp.detail ? ` — ${backendMsp.detail}` : ''}. Installation record completed; exact build was not independently verified.`
                : `Backend startup verification confirmed (${FIRMWARE_VERIFICATION_LABELS[backendMsp.outcome]})${backendMsp.detail ? ` — ${backendMsp.detail}` : ''}. Installation record completed.`}
            </p>
          )}
          {backendMsp && !backendMsp.verified &&
            <p role="alert">Backend startup verification did not confirm completion ({FIRMWARE_VERIFICATION_LABELS[backendMsp.outcome]}): {backendMsp.detail || 'unconfirmed'}. The installation record remains incomplete; do not fly until startup is confirmed.</p>}
          {backendMsp && !backendMsp.verified && mspVerifyTarget && (() => {
            const deviceList: Device[] = parseRecoveryDevices(devices.data);
            const portSerial = deviceList.find((d) => d.path === mspVerifyTarget.port)?.serialNumber;
            return portSerial ? (
              <button
                disabled={busy}
                onClick={() => run(async () => {
                  completedMspSession.current = mspVerifyTarget.sessionId;
                  const gen = ++verifyGenerationRef.current;
                  verifyAbortRef.current?.abort();
                  const controller = new AbortController();
                  verifyAbortRef.current = controller;
                  const res = parseFirmwareVerificationResponse(await apiFetch<unknown>('/api/firmware/install-sessions/verify-complete', {
                    method: 'POST',
                    body: JSON.stringify({
                      sessionId: mspVerifyTarget.sessionId, port: mspVerifyTarget.port,
                      confirmApplicationSerial: portSerial, operatorConfirmedSerial: true,
                    }),
                    signal: controller.signal,
                  }));
                  if (!mountedRef.current || controller.signal.aborted || verifyGenerationRef.current !== gen) {
                    return 'Verification superseded by a newer request.';
                  }
                  setBackendMsp(res);
                  if (!res.verified) completedMspSession.current = undefined;
                  return res.verified
                    ? isSeriesOnlyOutcome(res.outcome)
                      ? 'Backend confirmed release series only on the operator-confirmed controller identity (exact build not independently verified).'
                      : 'Backend confirmed startup on the operator-confirmed controller identity.'
                    : `Backend still did not confirm completion (${FIRMWARE_VERIFICATION_LABELS[res.outcome]}): ${res.detail || 'unconfirmed'}`;
                })}
              >
                Confirm serial {portSerial} on {mspVerifyTarget.port} is this controller
              </button>
            ) : null;
          })()}
        </>
        )}
        </>
      )}
      {step !== 3 && feedback}
      <dialog className="fpv-progress" ref={lock} onCancel={e => e.preventDefault()}>
        <h3>Keep USB power connected</h3>{meter}
      </dialog>
    </div>
  );
}
