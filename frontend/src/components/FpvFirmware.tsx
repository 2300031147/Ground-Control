import React, { useEffect, useRef, useState } from 'react';
import { saveBytes } from '../api/browserFiles.ts';
import { readController, reviewFpv, installFpv, type Board, type InstallConsent, type Review } from '../planning/fpvDfu.ts';
import { maxHexBytes, type FpvIdentity, type FpvRelease } from '../planning/fpvImage.ts';
import { FpvRecoveryPicker } from './FpvRecoveryPicker.tsx';
import { DfuDriverBar } from './BootloaderRecovery.tsx';
import { rebootStatus, restartNotice, type Device, type Installed } from '../planning/firmwareUpdate.ts';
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
  return (
    <Section title="ArduPilot startup check">
      <p>Bootloader and application readback verified. {restartNotice(installed.restart)}</p>
      <p>Expected Ardu{installed.image.family} {installed.image.version} · Board {installed.image.boardId} · USB {installed.serial}</p>
      <p role={!message && overdue ? 'alert' : 'status'}>{message ?? (overdue
        ? 'Startup unconfirmed. The serial number can change after DFU. Check the controller and version manually before use.'
        : 'Waiting for fresh telemetry from the same USB serial number…')}</p>
      {!message && discovery.data?.enabled === false &&
        <p role="alert">Enable USB auto-detection in Connections to check startup.</p>}
      <p>Keep propulsion disconnected until you verify the board, settings and calibration.</p>
    </Section>
  );
}

export function MspStartupCheck({ expected, restart, onOutcome }: {
  expected?: PostDfuMspContext;
  restart?: { bootRequested: boolean; bootAcknowledged: boolean; bootError?: string };
  onOutcome?: (outcome: EvaluatedMspStartup | undefined, classification?: InavOutcomeClassification) => void;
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
  const reportOutcome = (outcome: EvaluatedMspStartup, classification?: InavOutcomeClassification) => {
    setEvaluated(outcome);
    setInavClassification(classification);
    onOutcome?.(outcome, classification);
  };
  const { run, busy, feedback } = useTask();
  const ports: Device[] = devices.data?.devices ?? [];

  const runProbe = async (targetPort: string) => {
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
      setProbeData(flat);
      const outcome = evaluateInavStartupOutcome(res, expected);
      reportOutcome(outcome.firmware, outcome.classification);
      setInavSensorHealth(outcome.sensorHealth);
      return { res: flat, outcome: outcome.firmware };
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
    setProbeData(res);
    const outcome = expected
      ? evaluateMspStartupOutcome(res, expected)
      : res.responded
        ? {
            state: 'confirmed' as const,
            headline: 'Confirmed startup',
            detail: `Detected ${res.variant ?? '?'} ${res.version ?? '?'} · ${res.boardName || res.targetName || 'target unknown'} on ${res.port}. Serial connection released cleanly.`,
            recoveryGuidance: [] as string[],
            autoReflashAllowed: false as const,
          }
        : {
            state: 'unconfirmed' as const,
            headline: 'Startup unconfirmed',
            detail: `No MSP response yet on ${res.port}. Wait for boot to finish and retry read-only verification. Automatic reflashing is disabled.`,
            recoveryGuidance: [
              'Wait a few seconds for boot to finish, then retry the read-only verification.',
              'If no MSP response appears, unplug/replug USB without holding BOOT and ensure only this controller is connected.',
            ],
            autoReflashAllowed: false as const,
          };
    reportOutcome(outcome);
    return { res, outcome };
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
            headline: 'Startup unconfirmed',
            detail: `${match.message} Automatic reflashing is disabled.`,
            recoveryGuidance: [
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
            const { res, outcome } = await runProbe(match.device.path);
            if (cancelled) return;
            if (res.responded || Date.now() >= deadline) {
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
        <select value={port} disabled={busy || autoState === 'probing'} onChange={(e) => setPort(e.target.value)}>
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
  const [cloudRelease, setCloudRelease] = useState('4.5.2');
  const [cloudKey, setCloudKey] = useState('');
  const [cloudStatus, setCloudStatus] = useState('');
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
    station(`firmware/library/compatible?stack=${encodeURIComponent(stack)}&target=${encodeURIComponent(target)}`)
      .then((res: any) => { if (!stale) setLibraryPkgs(res?.packages ?? []); })
      .catch(() => { if (!stale) setLibraryPkgs([]); });
    return () => { stale = true; };
  }, [stack, target]);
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
  async function runCloudBuild() {
    if (!cloudKey) {
      const submitted = await post<{ buildKey: string; status: string }>('firmware/betaflight-cloud/submit', {
        release: cloudRelease.trim(),
        target,
      });
      setCloudKey(submitted.buildKey);
      setCloudStatus(`Build queued (${submitted.buildKey}). Click Check status / download.`);
      return;
    }
    const info = await post<{ status: Record<string, unknown> }>('firmware/betaflight-cloud/status', { buildKey: cloudKey });
    const state = String(info.status?.status ?? 'unknown');
    if (state !== 'success') {
      setCloudStatus(`Build status: ${state}. Wait a few seconds and check again.`);
      return;
    }
    const hex = await post<{ base64: string; sha256: string }>('firmware/betaflight-cloud/hex', { buildKey: cloudKey });
    setCloudStatus('Cloud Build HEX downloaded and SHA-256 computed locally.');
    next(await reviewFpv(board, Uint8Array.from(atob(hex.base64), c => c.charCodeAt(0)), hex.sha256));
  }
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
          <p>Submit a target build to <code>build.betaflight.com</code> for <strong>{target}</strong> and verify the resulting HEX locally.</p>
          <label>Betaflight release tag
            <input value={cloudRelease} disabled={busy || !!cloudKey} onChange={e => setCloudRelease(e.target.value)} placeholder="e.g. 4.5.2" />
          </label>
          {cloudStatus && <p role="status">{cloudStatus}</p>}
          <div className="tool-row">
            {cloudKey && <button disabled={busy} onClick={() => { setCloudKey(''); setCloudStatus(''); }}>New build</button>}
            <button className="primary" disabled={busy || !/^\d+\.\d+\.\d+(?:-RC\d+)?$/i.test(cloudRelease.trim())}
              onClick={() => run(runCloudBuild)}>
              {cloudKey ? 'Check status / download HEX' : 'Submit Cloud Build'}
            </button>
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
        <label>Offline library package
          <select value={libraryId} disabled={busy} onChange={e => setLibraryId(e.target.value)}>
            <option value="">Network release above</option>
            {libraryPkgs.map((p: any) => (
              <option key={p.packageId} value={p.packageId}>{p.version} · {p.target} · {p.fileName} (offline, SHA-256 verified)</option>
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
  const [mspCheck, setMspCheck] = useState<{ expected: PostDfuMspContext; restart: { bootRequested: boolean; bootAcknowledged: boolean; bootError?: string } }>();
  const [startupOutcome, setStartupOutcome] = useState<EvaluatedMspStartup>();
  const [inavClassification, setInavClassification] = useState<InavOutcomeClassification>();
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState({ label: '', percent: 0 });
  const { run, busy, feedback } = useTask();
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
        await post('firmware/install-sessions/complete', {
          sessionId: installSessionId, verificationStatus: 'dfu-readback-verified',
        }).catch(() => undefined);
        setReview(undefined);
        setBoard(undefined);
        if (review.recovery?.stack === 'ardupilot') {
          const p = review.recovery;
          setMspCheck(undefined);
          setInstalled({ serial: review.board.serial, started: restart.verifiedAt, restart,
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
          <Section title={startupOutcome?.state === 'confirmed' && inavClassification !== 'missing-sensors'
            ? 'Installation successful'
            : inavClassification === 'missing-sensors'
              ? 'Firmware running — sensor fault detected'
              : startupOutcome
                ? 'Startup verification failed'
                : 'Programming verified — confirming startup'}>
            {feedback}
            {startupOutcome?.state === 'confirmed' && inavClassification !== 'missing-sensors' && (
              <p role="status">Expected firmware confirmed running on the intended controller by read-only MSP identity verification.</p>
            )}
            {inavClassification === 'missing-sensors' && (
              <p role="alert">Firmware is verified on the intended controller, but sensor health is degraded. Review the sensor section below before flying.</p>
            )}
          </Section>
          <MspStartupCheck expected={mspCheck?.expected} restart={mspCheck?.restart} onOutcome={(outcome, classification) => {
            setStartupOutcome(outcome);
            setInavClassification(classification);
          }} />
        </>
      ))}
      {step !== 3 && feedback}
      <dialog className="fpv-progress" ref={lock} onCancel={e => e.preventDefault()}>
        <h3>Keep USB power connected</h3>{meter}
      </dialog>
    </div>
  );
}
