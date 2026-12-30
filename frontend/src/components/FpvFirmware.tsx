import React, { useEffect, useRef, useState } from 'react';
import { saveBytes } from '../api/browserFiles.ts';
import { readController, reviewFpv, installFpv, type Board, type InstallConsent, type Review } from '../planning/fpvDfu.ts';
import { maxHexBytes, type FpvIdentity, type FpvRelease } from '../planning/fpvImage.ts';
import { FpvRecoveryPicker } from './FpvRecoveryPicker.tsx';
import { DfuDriverBar } from './BootloaderRecovery.tsx';
import { rebootStatus, restartNotice, type Installed } from '../planning/firmwareUpdate.ts';
import { Section, useRead, useTask } from './Tools.tsx';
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

function MspStartupCheck({ expected }: { expected?: { stack: 'betaflight' | 'inav'; version: string; target: string } }) {
  const devices = useRead('recovery/devices', 2000);
  const [port, setPort] = useState('');
  const [result, setResult] = useState<string>('');
  const { run, busy, feedback } = useTask();
  const ports: Array<{ path: string; friendlyName?: string }> = devices.data?.devices ?? [];
  return (
    <Section title="Betaflight / INAV startup verification (MSP read-only)">
      <p>After DFU exit, probe the re-enumerated serial port with read-only MSP v1 queries to confirm firmware variant, version, and target.</p>
      <div className="tool-row">
        <select value={port} disabled={busy} onChange={(e) => setPort(e.target.value)}>
          <option value="">Select serial port</option>
          {ports.map((p) => (
            <option key={p.path} value={p.path}>{p.path}{p.friendlyName ? ` · ${p.friendlyName}` : ''}</option>
          ))}
        </select>
        <button
          disabled={busy || !port}
          onClick={() =>
            run(async () => {
              const res = await post<{
                responded: boolean;
                variant?: string;
                version?: string;
                targetName?: string;
                matchesExpected?: boolean;
                mismatchReason?: string;
              }>('firmware/fpv/msp-probe', {
                port,
                ...(expected && {
                  expectedVariant: expected.stack === 'betaflight' ? 'BTFL' : 'INAV',
                  expectedVersion: expected.version,
                  expectedTarget: expected.target,
                }),
              });
              if (!res.responded) {
                setResult('No MSP response yet. Wait for the board to finish booting and retry.');
                return;
              }
              const summary = `Detected ${res.variant ?? '?'} ${res.version ?? '?'} · ${res.targetName ?? 'target unknown'}`;
              setResult(res.matchesExpected === false ? `${summary} — MISMATCH: ${res.mismatchReason}` : `${summary} — OK`);
            })
          }
        >
          Probe startup via MSP
        </button>
      </div>
      {result && <p role="status">{result}</p>}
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
  const release = list?.find(r => r.sha256 === selected);
  async function prepare() {
    if (local) {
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
          <select value={selected} disabled={busy} onChange={e => choose(e.target.value)}>
            {list.map(r => <option key={r.sha256} value={r.sha256}>{r.version} · {r.target}</option>)}
          </select>
        </label>
      ) : <p role="status">Reading releases…</p>}
      {!cloud && (
        <div className="tool-row">
          <button disabled={busy} onClick={back}>Start over</button>
          <button className="primary" disabled={busy || (local ? !file || !/^[a-f0-9]{64}$/i.test(hash.trim()) : !release)}
            onClick={() => run(prepare)}>{local ? 'Check file' : 'Download and review'}</button>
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
  const { board, plan, expires, sha256, recovery } = review;
  const combined = recovery?.stack === 'ardupilot';
  const offer = plan.matching && !rewrite;
  return (
    <Section title={offer ? 'Stored image matches' : recovery ? 'Review recovery' : 'Review firmware'}>
      <strong>{plan.image.stack === 'ardupilot' ? 'Ardu' + plan.image.family : stacks[plan.image.stack]} {plan.image.version} · {plan.image.target}</strong>
      {expires <= now ? <p role="alert">Review expired. Choose the image again.</p> : offer ? (
        <p>Nothing was erased. Reinstalling rewrites the matching firmware.</p>
      ) : (
        <>
          {recovery && <p role="alert">Manually selected {recovery.model} · {recovery.cpu}. Check the printed model and chip again.</p>}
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
            (!!recovery && typedTarget !== recovery.target.toUpperCase()) || (combined && !bootloader)}
            onClick={() => saved && install({ saved, serial, confirmed, typedTarget, confirmBootloader: bootloader || undefined,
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
      progress('Checking saved backup', 0);
      try {
        const restart = await installFpv(review, consent, progress);
        setReview(undefined);
        setBoard(undefined);
        if (review.recovery?.stack === 'ardupilot') {
          const p = review.recovery;
          setInstalled({ serial: review.board.serial, started: restart.verifiedAt, restart,
            image: { boardId: p.boardId, model: p.target, family: p.family, version: p.version,
              stack: p.stack, channel: 'DFU', sha256: p.sha256, imageSize: p.end - p.offset,
              integrity: 'Combined HEX and APJ application digests verified' } });
          return;
        }
        return 'Full flash readback verified. ' + restartNotice(restart) +
          ' Verify startup, firmware and settings in the flight controller’s configurator.';
      } catch (err) {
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
        <p>Update Betaflight or INAV on supported F4, F7 and H7 boards. Recovery also offers ArduPilot with a bootloader for selected blank F405 boards.</p>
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
          <Section title="Readback complete">{feedback}</Section>
          <MspStartupCheck />
        </>
      ))}
      {step !== 3 && feedback}
      <dialog className="fpv-progress" ref={lock} onCancel={e => e.preventDefault()}>
        <h3>Keep USB power connected</h3>{meter}
      </dialog>
    </div>
  );
}
