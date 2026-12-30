import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';
import { DfuTransport, applicationPlan, digest } from '../planning/dfuse.ts';
import {
  buildMultiRegionPlan,
  detectDfuStorageLayout,
  executeMultiRegionDfu,
  parseMultiRegionDfuSe,
  parseMultiRegionHex,
  selectRecoveryMethod,
  STM32_INTERNAL_BASE,
  type DfuStorageDetection,
  type MultiRegionExecutionResult,
  type MultiRegionPayload,
  type PlannedRegion,
  type RecoveryMethodSelection,
  type ReservedRange,
} from '../planning/storageRecovery.ts';
import { station, useTask, base64 } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';
import { saveBytes } from '../api/browserFiles.ts';
import { restartNotice } from '../planning/firmwareUpdate.ts';

async function isolated() {
  const [usb, links, recovery] = await Promise.all([station('usb'), station('links'), station('recovery/status')]);
  if (
    usb.enabled ||
    links.links.some((l: any) => l.state !== 'disconnected') ||
    recovery.busy ||
    recovery.state === 'review'
  )
    throw Error('Disable USB discovery, disconnect all links and finish serial recovery first.');
}
async function connect(device: Fields, fn: any) {
  if (!device.serialNumber) throw Error('No stable USB serial number.');
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const candidates = device.configuration.interfaces.filter((i: Fields) =>
      i.alternates.some(
        (a: any) =>
          a.alternateSetting === 0 &&
          a.interfaceClass === 254 &&
          a.interfaceSubclass === 1 &&
          a.interfaceProtocol === 2,
      ),
    );
    if (candidates.length !== 1) throw Error('Expected one STM32 DFU interface.');
    const index = candidates[0].interfaceNumber;
    await device.claimInterface(index);
    await device.selectAlternateInterface(index, 0);
    const descriptor = device.configuration.interfaces.find((i: Fields) => i.interfaceNumber === index).alternate
      .interfaceName;
    return await fn(new DfuTransport(device, index), descriptor);
  } finally {
    await device.close().catch(() => {});
  }
}

async function connectMultiRegion(device: Fields, fn: (detection: DfuStorageDetection) => Promise<any>) {
  if (!device.serialNumber) throw Error('No stable USB serial number.');
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const detection = detectDfuStorageLayout(device.configuration.interfaces ?? []);
    const primary = detection.internal[0] ?? detection.external[0];
    if (!primary) throw Error('No readable, erasable, writable STM32 DFU storage region detected.');
    await device.claimInterface(primary.interfaceNumber);
    await device.selectAlternateInterface(primary.interfaceNumber, primary.alternate);
    return await fn(detection);
  } finally {
    await device.close().catch(() => {});
  }
}

const fmtHex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(8, '0');

export default function DfuRecovery({ open = false }: { open?: boolean }) {
  const [file, pick] = useState<File | null>(null),
    [hash, setHash] = useState(''),
    [stage, setStage] = useState<Fields | null>(null),
    [backup, setBackup] = useState<Fields | null | undefined>(null);
  const [progress, update] = useState(''),
    [confirmed, confirmBench] = useState(false);
  const [multiFile, setMultiFile] = useState<File | null>(null);
  const [multiHash, setMultiHash] = useState('');
  const [multiState, setMultiState] = useState<{
    device: Fields;
    serial: string;
    detection: DfuStorageDetection;
    payloads: MultiRegionPayload[];
    plan: PlannedRegion[];
    errors: string[];
    selection: RecoveryMethodSelection;
  } | null>(null);
  const [multiConfirm, setMultiConfirm] = useState(false);
  const [multiResult, setMultiResult] = useState<MultiRegionExecutionResult | null>(null);
  const [reserveBootloaderKb, setReserveBootloaderKb] = useState(128);
  const { run, busy, feedback } = useTask();
  function clear() {
    setStage(null);
    setBackup(null);
    confirmBench(false);
    update('');
  }
  const inspect = () =>
    run(async () => {
      clear();
      const device = await navigator.usb.requestDevice({ filters: [{ vendorId: 0x0483, productId: 0xdf11 }] });
      await isolated();
      if (!file) throw Error('Select a firmware file.');
      const report = await station('firmware/inspect', { base64: await base64(file), sha256: hash.toLowerCase() });
      await connect(device, async (io: any, descriptor: string) => {
        // Automatic method selection: dual-bank/external layouts must use the
        // multi-region flow below — the single-region plan would mis-map banks.
        const layout = detectDfuStorageLayout(device.configuration?.interfaces ?? []);
        if (layout.hasExternalFlash || layout.hasDualBank) {
          throw Error(
            `Detected ${layout.summary}. Use the multi-region / dual-bank / external flash flow below — single-region recovery is blocked for this layout.`,
          );
        }
        const plan = applicationPlan(descriptor, report);
        update('Reading application backup…');
        const bytes = await io.backup(plan).finally(() => update(''));
        const savedHash = await digest(bytes);
        const name = 'application-' + device.serialNumber + '-' + plan.address.toString(16) + '.bin';
        saveBytes(name, bytes);
        setStage({
          device,
          serial: device.serialNumber,
          report,
          plan,
          descriptor,
          savedHash,
          expires: Date.now() + 300000,
        });
        update('Backup downloaded. Select the saved copy below for comparison.');
      });
    });
  const program = () =>
    run(async () => {
      // Persistent install session recorded before erase: an interrupted
      // WebUSB recovery is found again after an app restart. Session
      // completion still requires post-restart startup verification.
      let sessionId: string | undefined;
      let erased = false;
      try {
        const s = stage;
        setStage(null);
        setBackup(null);
        update('');
        if (!s || !confirmed || !file || !backup || backup.size !== s.plan.size) throw Error('Review required.');
        const saved = new Uint8Array(await backup.arrayBuffer());
        if ((await digest(saved)) !== s.savedHash) throw Error('Wrong backup file.');
        const bytes = new Uint8Array(await file.arrayBuffer());
        await isolated();
        const begun = await post<{ sessionId: string }>('firmware/install-sessions', {
          kind: 'dfu',
          stack: String(s.report?.format ?? 'dfu'),
          controllerSerial: s.serial,
          firmwareSha256: await digest(bytes),
        });
        sessionId = begun.sessionId;
        await post('firmware/install-sessions/phase', { sessionId, phase: 'programming' });
        const restart = await connect(s.device, async (io: DfuTransport, descriptor: string) => {
          if (s.serial !== s.device.serialNumber || descriptor !== s.descriptor)
            throw Error('USB identity changed.');
          return io.program(
            descriptor,
            s.report,
            bytes,
            saved,
            async () => {
              if (Date.now() > s.expires) throw Error('Review expired. Inspect again.');
              if (
                prompt(
                  'Erase and rewrite ' +
                    s.plan.sectors.length +
                    ' internal flash sectors? Enter the USB serial number ' +
                    s.serial +
                    ' to proceed.',
                ) !== s.serial
              )
                return false;
              await isolated();
              const allowed = Date.now() <= s.expires;
              if (allowed) erased = true;
              return allowed;
            },
            (pct: any) => update(pct === 100 ? 'Checking full readback…' : 'Programming ' + pct + '%'),
          );
        });
        if (sessionId) {
          await post('firmware/install-sessions/phase', {
            sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
          }).catch(() => undefined);
        }
        update('Application readback verified. ' + restartNotice(restart) + ' Check startup and calibration. Not marked complete until startup is confirmed.');
      } catch (e) {
        if (sessionId) {
          await post('firmware/install-sessions/fail', {
            sessionId, error: e instanceof Error ? e.message : String(e), beforeErase: !erased,
          }).catch(() => undefined);
        }
        update('Recovery stopped. Check the board before rebooting.');
        throw e;
      }
    });

  const inspectMulti = () =>
    run(async () => {
      setMultiState(null);
      setMultiResult(null);
      setMultiConfirm(false);
      if (!multiFile || !/^[0-9a-f]{64}$/i.test(multiHash)) {
        throw Error('Select a .dfu/.hex package and supply its 64-character SHA-256.');
      }
      const raw = new Uint8Array(await multiFile.arrayBuffer());
      const actualHash = await digest(raw);
      if (actualHash !== multiHash.toLowerCase()) throw Error('Package SHA-256 mismatch.');
      const isHex = /\.hex$/i.test(multiFile.name);
      const payloads = isHex ? await parseMultiRegionHex(raw) : await parseMultiRegionDfuSe(raw);
      const device = await navigator.usb.requestDevice({ filters: [{ vendorId: 0x0483, productId: 0xdf11 }] });
      await isolated();
      await connectMultiRegion(device, async (detection) => {
        const reserved: ReservedRange[] = reserveBootloaderKb > 0
          ? [{
              destination: 'internal',
              startAddress: STM32_INTERNAL_BASE,
              endAddress: STM32_INTERNAL_BASE + reserveBootloaderKb * 1024,
              label: `Reserved bootloader (${reserveBootloaderKb} KiB)`,
            }]
          : [];
        const { plan, errors } = buildMultiRegionPlan(detection, payloads, reserved);
        const selection = selectRecoveryMethod(detection, payloads);
        setMultiState({
          device,
          serial: device.serialNumber,
          detection,
          payloads,
          plan,
          errors,
          selection,
        });
        update(errors.length ? 'Validation blocked one or more regions.' : 'All storage regions validated independently.');
      });
    });

  const programMulti = () =>
    run(async () => {
      if (!multiState || multiState.selection.method === 'blocked' || multiState.errors.length || !multiConfirm || !multiState.plan.length) {
        throw Error('Resolve validation errors and confirm all regions before programming.');
      }
      await isolated();
      // Persistent session before any region erase; completion waits for
      // post-restart startup verification like every other install path.
      const begun = await post<{ sessionId: string }>('firmware/install-sessions', {
        kind: 'dfu-multi-region',
        stack: 'dfu',
        controllerSerial: multiState.serial,
        firmwareSha256: multiHash.toLowerCase(),
      });
      const sessionId = begun.sessionId;
      await post('firmware/install-sessions/phase', { sessionId, phase: 'programming' });
      try {
        const result = await connectMultiRegion(multiState.device, async (detection) => {
          if (multiState.device.serialNumber !== multiState.serial) {
            throw Error('USB serial changed before erase.');
          }
          if (detection.summary !== multiState.detection.summary) {
            throw Error('Storage layout changed before erase. Re-inspect device.');
          }
          return executeMultiRegionDfu(multiState.device, multiState.plan, (label, pct) => {
            update(`${label} · ${pct}%`);
          }, {
            // Persist every pre-erase backup to a local file before any
            // sector is erased; execution aborts if persisting fails.
            onBackup: (info, bytes) => {
              saveBytes(
                `multiregion-backup-${info.regionName.replace(/[^\w.-]+/g, '_')}-0x${info.address.toString(16)}-${info.sha256.slice(0, 12)}.bin`,
                bytes,
              );
              update(`Backup saved for ${info.regionName} @ 0x${info.address.toString(16)} (SHA-256 ${info.sha256.slice(0, 12)}…).`);
            },
          });
        });
        setMultiResult(result);
        setMultiConfirm(false);
        if (result.overallStatus === 'complete-verified') {
          await post('firmware/install-sessions/phase', {
            sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
          }).catch(() => undefined);
        } else {
          await post('firmware/install-sessions/fail', {
            sessionId, error: 'Multi-region programming did not verify every region.', beforeErase: false,
          }).catch(() => undefined);
        }
        update(
          result.overallStatus === 'complete-verified'
            ? `All ${result.regions.length} region(s) verified. ${result.restart ? restartNotice(result.restart) : 'Restart manually.'} Not marked complete until startup is confirmed.`
            : result.recoveryGuidance,
        );
      } catch (e) {
        await post('firmware/install-sessions/fail', {
          sessionId, error: e instanceof Error ? e.message : String(e), beforeErase: false,
        }).catch(() => undefined);
        throw e;
      }
    });

  return (
    <details open={open}>
      <summary>STM32 DfuSe application, dual-bank &amp; external flash recovery · WebUSB</summary>
      <p>
        Supports internal single-bank/dual-bank flash and external QSPI/OSPI/SPI DFU alternates with independent
        capacity checks, reserved bootloader preservation, ordered external-then-internal programming, and full
        readback verification across all regions before restart.
      </p>
      <p>
        Disconnect propulsion and flight links, disable USB discovery and use stable power. Keep this tab open.
        Option Bytes, OTP, and protected sectors remain blocked.
      </p>
      {!navigator.usb ? (
        <p>WebUSB unavailable. Use a supported secure browser on localhost.</p>
      ) : (
        <fieldset disabled={busy}>
          <legend>Single-region application (.dfu)</legend>
          <input
            type="file"
            aria-label="DfuSe application"
            accept=".dfu"
            onChange={(e) => {
              clear();
              pick(e.target.files?.[0] ?? null);
            }}
          />
          <label>
            Independently verified SHA-256
            <input
              value={hash}
              onChange={(e) => {
                clear();
                setHash(e.target.value.trim());
              }}
            />
          </label>
          <button
            disabled={!file || file.size > 3 * 1024 * 1024 || !/^[0-9a-f]{64}$/i.test(hash)}
            onClick={inspect}
          >
            Select device and back up
          </button>
          {stage && (
            <>
              <p>
                USB {stage.serial} · {stage.plan.sectors.length} sectors from 0x{stage.plan.address.toString(16)} ·{' '}
                {stage.plan.size} bytes
              </p>
              <p>Backup digest {stage.savedHash}</p>
              <label>
                Verify downloaded backup
                <input type="file" accept=".bin" onChange={(e) => setBackup(e.target.files?.[0])} />
              </label>
              <label>
                <input type="checkbox" checked={confirmed} onChange={(e) => confirmBench(e.target.checked)} /> I
                verified board, address range, image provenance, stable power and disconnected propulsion.
              </label>
              <button disabled={!confirmed || !backup} onClick={program}>
                Review erase and program
              </button>
              <button onClick={clear}>Cancel</button>
            </>
          )}

          <hr />
          <legend>Multi-region / dual-bank / external flash (.dfu or .hex)</legend>
          <div className="fw-fields">
            <label>
              Multi-region firmware package (.dfu or .hex)
              <input
                type="file"
                accept=".dfu,.hex"
                onChange={(e) => {
                  setMultiFile(e.target.files?.[0] ?? null);
                  setMultiState(null);
                  setMultiResult(null);
                }}
              />
            </label>
            <label>
              Trusted package SHA-256
              <input
                value={multiHash}
                onChange={(e) => {
                  setMultiHash(e.target.value.trim());
                  setMultiState(null);
                  setMultiResult(null);
                }}
                placeholder="64 hexadecimal characters"
              />
            </label>
            <label>
              Preserve internal bootloader region (KiB from 0x08000000)
              <input
                type="number"
                min={0}
                max={512}
                step={16}
                value={reserveBootloaderKb}
                onChange={(e) => {
                  setReserveBootloaderKb(Math.max(0, Number(e.target.value) || 0));
                  setMultiState(null);
                }}
              />
            </label>
          </div>
          <button
            disabled={!multiFile || !/^[0-9a-f]{64}$/i.test(multiHash)}
            onClick={inspectMulti}
          >
            Detect storage regions &amp; validate package
          </button>

          {multiState && (
            <div className="fw-board">
              <strong>{multiState.detection.summary}</strong>
              <p role={multiState.selection.method === 'blocked' ? 'alert' : 'status'}>
                Recovery method auto-selected: <strong>{multiState.selection.method}</strong> —{' '}
                {multiState.selection.reasons.join(' ')}
                {multiState.selection.method === 'single-region' &&
                  ' The multi-region executor runs the verified single internal adapter for this layout.'}
              </p>
              <ul>
                {multiState.detection.internal.map((r) => (
                  <li key={`int-${r.alternate}`}>
                    Alt {r.alternate}: <strong>{r.name}</strong> · {r.size / 1024} KiB · <code>{r.bankTopology}</code>{' '}
                    ({fmtHex(r.baseAddress)})
                    {r.bankSummary?.bankCount === 2 &&
                      ` · Bank 1: ${r.bankSummary.bank1Sectors} sectors, Bank 2: ${r.bankSummary.bank2Sectors} sectors`}
                  </li>
                ))}
                {multiState.detection.external.map((r) => (
                  <li key={`ext-${r.alternate}`}>
                    Alt {r.alternate}: <strong>{r.name}</strong> · {r.size / 1024} KiB · <code>{r.kind}</code>{' '}
                    ({fmtHex(r.baseAddress)})
                  </li>
                ))}
                {multiState.detection.blocked.map((r) => (
                  <li key={`blk-${r.alternate}`}>
                    Alt {r.alternate}: <strong>{r.name}</strong> — BLOCKED ({r.blockReason})
                  </li>
                ))}
              </ul>
              {multiState.errors.length > 0 ? (
                <div role="alert">
                  <strong>Validation failed — erase blocked</strong>
                  <ul>{multiState.errors.map((err) => <li key={err}>{err}</li>)}</ul>
                </div>
              ) : (
                <>
                  <p>
                    Validated execution order ({multiState.plan.length} region(s)):{' '}
                    {multiState.plan.map((p, i) => `${i + 1}. ${p.region.name} (${p.affectedSectors.length} sectors)`).join(' → ')}
                  </p>
                  <label className="fw-check">
                    <input type="checkbox" checked={multiConfirm} onChange={(e) => setMultiConfirm(e.target.checked)} />
                    I verified all storage regions, capacities, bank layout, bootloader preservation, and stable USB power.
                  </label>
                  <button className="primary" disabled={!multiConfirm} onClick={programMulti}>
                    Back up, program &amp; verify all regions
                  </button>
                </>
              )}
            </div>
          )}

          {multiResult && (
            <div role={multiResult.overallStatus === 'complete-verified' ? 'status' : 'alert'}>
              <strong>
                {multiResult.overallStatus === 'complete-verified'
                  ? 'All regions verified'
                  : multiResult.overallStatus === 'partial-interrupted'
                    ? 'Partial / interrupted installation — restart blocked'
                    : 'Failed before erase'}
              </strong>
              <p>{multiResult.recoveryGuidance}</p>
              <ul>
                {multiResult.regions.map((r) => (
                  <li key={r.regionId}>
                    <strong>{r.regionName}</strong> ({fmtHex(r.address)}, {r.size.toLocaleString()} B):{' '}
                    <code>{r.status}</code>
                    {r.error ? ` — ${r.error}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </fieldset>
      )}
      <p role="status">{progress}</p>
      {feedback}
    </details>
  );
}
