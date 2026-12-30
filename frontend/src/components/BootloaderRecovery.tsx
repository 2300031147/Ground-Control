import React, { useCallback, useEffect, useState } from 'react';
import { saveBytes } from '../api/browserFiles.ts';
import { installBootloaderDfu, readController, type Board } from '../planning/fpvDfu.ts';
import { restartNotice } from '../planning/firmwareUpdate.ts';
import { inspectAuthorizedDfuDevices, probeWebUsbDevice, type WebUsbProbeResult } from '../planning/dfuAccess.ts';
import { Section, base64, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';

interface BootloaderTarget {
  id: string;
  stack: 'px4' | 'radiolink';
  model: string;
  target: string;
  boardId: number;
  mcu: string;
  recoveryMethod: 'stm32-dfu' | 'vendor-utility';
  flashBytes: number;
  firstSector: number;
  bootloaderBytes: number;
  bootloaderAddress: number;
  dfuUsbId?: string;
  bootloaderUsbIds: string[];
  massEraseNote?: string;
  officialDocsUrl: string;
  officialDownloadUrl?: string;
  steps: string[];
  warnings: string[];
}

interface InspectedBootloader {
  targetId: string;
  stack: 'px4' | 'radiolink';
  model: string;
  target: string;
  boardId: number;
  mcu: string;
  mode: 'bootloader' | 'combined';
  format: 'bin' | 'hex';
  sha256: string;
  startAddress: number;
  endAddress: number;
  imageBytes: number;
  flashBytes: number;
  firstSector: number;
  sectorsCovered: number;
  stackPointer: string;
  entryPoint: string;
  bootloaderUsbIds: string[];
  massEraseNote?: string;
  base64Payload: string;
}

function driverStateLabel(d: DfuDeviceStatus, platform?: 'win32' | 'linux'): string {
  if (platform === 'linux') {
    if (d.permissionState === 'denied' || d.needsSetup) return 'Permission denied (read/write required)';
    return 'Ready (read/write permitted)';
  }
  switch (d.driverState) {
    case 'ready':
      return 'Ready (WebUSB compatible)';
    case 'missing':
      return 'Missing driver (Code 28)';
    case 'incompatible':
      return `Incompatible driver (${d.service || 'non-WinUSB'})`;
    case 'reboot-required':
      return 'Restart required (Code 14)';
    case 'problem':
      return `Device error (Code ${d.errorCode ?? '?'})`;
    default:
      return d.needsSetup ? 'Setup needed' : 'Ready';
  }
}

export function DfuDriverBar() {
  const [status, setStatus] = useState<DfuDriverStatus | null>(null);
  const [selectedKey, setSelectedKey] = useState('');
  const [statusText, setStatusText] = useState('');
  const [webUsbAvailable, setWebUsbAvailable] = useState<boolean>(
    typeof navigator !== 'undefined' && !!navigator.usb,
  );
  const [authorizedCount, setAuthorizedCount] = useState(0);
  const [probe, setProbe] = useState<WebUsbProbeResult | null>(null);
  const { run, busy, feedback } = useTask();
  const hasDesktopHelper = typeof window !== 'undefined' && !!window.requestDfuAccess;

  const refreshWebUsb = useCallback(async () => {
    const info = await inspectAuthorizedDfuDevices(
      typeof navigator !== 'undefined' ? (navigator.usb as never) : undefined,
    );
    setWebUsbAvailable(info.available);
    setAuthorizedCount(info.devices.length);
    return info;
  }, []);

  const applyStatus = useCallback((res: DfuDriverStatus) => {
    setStatus(res);
    setProbe(null);
    if (res.summary) setStatusText(res.summary);
    setSelectedKey((prev) => {
      const idOf = (d: DfuDeviceStatus) => d.instanceId || d.path || d.vidPid;
      if (prev && res.devices.some((d) => idOf(d) === prev)) return prev;
      const needing = res.devices.find((d) => d.needsSetup);
      return needing ? idOf(needing) : res.devices[0] ? idOf(res.devices[0]) : '';
    });
  }, []);

  const rescan = useCallback(async () => {
    await refreshWebUsb();
    const fn = window.rescanDfuDevices ?? window.dfuDriverStatus;
    if (!fn) return null;
    const res = await fn();
    applyStatus(res);
    return res;
  }, [applyStatus, refreshWebUsb]);

  useEffect(() => {
    let stale = false;
    void refreshWebUsb();
    if (window.dfuDriverStatus) {
      window.dfuDriverStatus()
        .then((res) => {
          if (!stale) applyStatus(res);
        })
        .catch((err) => {
          if (!stale) setStatusText(`Unable to check DFU driver status: ${err instanceof Error ? err.message : String(err)}`);
        });
    }
    const unsubscribe = window.onDfuStatusChange?.((next) => {
      if (!stale) {
        applyStatus(next);
        void refreshWebUsb();
      }
    });
    const usb = typeof navigator !== 'undefined' ? (navigator.usb as { addEventListener?: Function; removeEventListener?: Function } | undefined) : undefined;
    const onUsbChange = () => {
      if (!stale) void rescan().catch(() => {});
    };
    usb?.addEventListener?.('connect', onUsbChange);
    usb?.addEventListener?.('disconnect', onUsbChange);
    return () => {
      stale = true;
      unsubscribe?.();
      usb?.removeEventListener?.('connect', onUsbChange);
      usb?.removeEventListener?.('disconnect', onUsbChange);
    };
  }, [applyStatus, refreshWebUsb, rescan]);

  if (!hasDesktopHelper && webUsbAvailable) return null;

  const devices = status?.devices ?? [];
  const idOf = (d: DfuDeviceStatus) => d.instanceId || d.path || d.vidPid;
  const selected = devices.find((d) => idOf(d) === selectedKey) ?? (devices.length === 1 ? devices[0] : undefined);
  const canSetupLinuxRule = status?.platform === 'linux' && !status?.ruleInstalled;
  const needsSetup = !!(selected?.needsSetup || status?.needsSetup || canSetupLinuxRule);
  const hasError = !!status?.error;
  const setupButtonLabel =
    status?.platform === 'linux'
      ? status.ruleState === 'outdated' && !selected?.needsSetup
        ? 'Update DFU rules'
        : 'Set up DFU permissions'
      : 'Set up DFU driver';

  return (
    <div className="dfu-driver-panel" role="region" aria-label="DFU driver and WebUSB status">
      <div className="tool-row" role="status">
        <span>
          {statusText ||
            (webUsbAvailable
              ? 'Desktop DFU driver & permission helper ready.'
              : 'WebUSB is unavailable in this browser. Use the Aerovhyn desktop app, Chrome, or Edge.')}
        </span>
        <div className="tool-row">
          {hasDesktopHelper && (
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const res = await rescan();
                  return res?.summary || 'DFU scan complete.';
                })
              }
            >
              Rescan
            </button>
          )}
          {hasDesktopHelper && authorizedCount > 0 && (
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const info = await refreshWebUsb();
                  if (!info.devices.length) throw Error('No authorized STM32 DFU device found for WebUSB.');
                  const result = await probeWebUsbDevice(info.devices[0]!, status?.platform);
                  setProbe(result);
                  if (!result.accessible) throw Error(result.reason);
                  return result.reason;
                })
              }
            >
              Test WebUSB
            </button>
          )}
          {hasDesktopHelper && (
            <button
              disabled={busy || (!needsSetup && devices.length > 0 && selected?.driverState === 'ready')}
              className={needsSetup ? 'primary' : undefined}
              onClick={() =>
                run(async () => {
                  const target = selected
                    ? { vidPid: selected.vidPid, instanceId: selected.instanceId, path: selected.path }
                    : undefined;
                  const msg = await window.requestDfuAccess!(target);
                  setStatusText(msg);
                  await rescan();
                  return msg;
                })
              }
            >
              {setupButtonLabel}
            </button>
          )}
        </div>
      </div>

      {hasError && <p role="alert">{status?.error}</p>}

      {devices.length > 1 && (
        <label>
          Target DFU device
          <select value={selectedKey} disabled={busy} onChange={(e) => { setSelectedKey(e.target.value); setProbe(null); }}>
            {devices.map((d) => (
              <option key={idOf(d)} value={idOf(d)}>
                {(d.name || d.product || 'DFU Device')} · {d.vidPid.toUpperCase()} · {driverStateLabel(d, status?.platform)}
              </option>
            ))}
          </select>
        </label>
      )}

      {selected && (
        <div className="dfu-driver-meta">
          <strong>{selected.name || selected.product || 'STM32 DFU Bootloader'} ({selected.vidPid.toUpperCase()})</strong>
          <span>{status?.platform === 'linux' ? 'Permissions' : 'Driver'}: {driverStateLabel(selected, status?.platform)}</span>
          {selected.path && <span>Device node: <code>{selected.path}</code></span>}
          {selected.service && <span>Service: <code>{selected.service}</code></span>}
          {selected.driverProvider && (
            <span>Provider: {selected.driverProvider}{selected.driverVersion ? ` · v${selected.driverVersion}` : ''}</span>
          )}
          {selected.serialNumber && <span>Serial: <code>{selected.serialNumber}</code></span>}
          <span>
            WebUSB:{' '}
            {!webUsbAvailable
              ? 'Unavailable in this environment'
              : selected.webUsbAccessible === false
                ? `Blocked — ${selected.webUsbReason || (status?.platform === 'linux' ? 'USB permission setup required' : 'driver setup required')}`
                : authorizedCount > 0
                  ? (status?.platform === 'linux' ? 'Permissions ready & authorized' : 'Driver ready & authorized')
                  : (status?.platform === 'linux' ? 'Permissions ready (authorization prompt on Identify)' : 'Driver ready (authorization prompt on Identify)')}
          </span>
          {selected.needsSetup && selected.actionableHint && (
            <p role="alert">{selected.actionableHint}</p>
          )}
          {selected.driverState === 'problem' && !selected.needsSetup && selected.actionableHint && (
            <p role="alert">{selected.actionableHint}</p>
          )}
        </div>
      )}

      {probe && (
        <p role={probe.accessible ? 'status' : 'alert'}>{probe.reason}</p>
      )}
      {feedback}
    </div>
  );
}

export default function BootloaderRecovery({ back }: { back: () => void }) {
  const [stack, setStack] = useState<'px4' | 'radiolink'>('px4');
  const [targets, setTargets] = useState<BootloaderTarget[]>([]);
  const [targetId, setTargetId] = useState('');
  const [bench, setBench] = useState(false);
  const [board, setBoard] = useState<Board>();
  const [file, setFile] = useState<File>();
  const [sha, setSha] = useState('');
  const [mode, setMode] = useState<'bootloader' | 'combined'>('bootloader');
  const [inspected, setInspected] = useState<InspectedBootloader>();
  const [backupFile, setBackupFile] = useState<File>();
  const [typedSerial, setTypedSerial] = useState('');
  const [typedTarget, setTypedTarget] = useState('');
  const [confirmBl, setConfirmBl] = useState(false);
  const [progress, setProgress] = useState({ label: '', percent: 0 });
  const [outcome, setOutcome] = useState('');
  const { run, busy, feedback } = useTask();

  useEffect(() => {
    let stale = false;
    post<{ targets: BootloaderTarget[] }>('recovery/bootloaders', { stack })
      .then((res) => {
        if (stale) return;
        setTargets(res.targets);
        setTargetId(res.targets[0]?.id ?? '');
        setInspected(undefined);
        setOutcome('');
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [stack]);

  const selected = targets.find((t) => t.id === targetId);
  const isDfu = selected?.recoveryMethod === 'stm32-dfu';

  async function identifyBoard() {
    const result = await readController((label, percent) => setProgress({ label, percent }));
    saveBytes(`${selected?.target ?? 'bootloader'}-${result.serial}-flash.bin`, result.backup);
    setBoard(result);
    setInspected(undefined);
    setOutcome('');
  }

  async function verifyImage() {
    if (!selected || !file) throw Error('Select a target and image file.');
    const format: 'bin' | 'hex' = /\.hex$/i.test(file.name) ? 'hex' : 'bin';
    const b64 = await base64(file);
    const info = await post<InspectedBootloader>('recovery/bootloader-inspect', {
      targetId: selected.id,
      format,
      mode,
      sha256: sha.trim().toLowerCase(),
      base64: b64,
    });
    setInspected(info);
  }

  async function flash() {
    if (!board || !inspected || !backupFile) return;
    const payload = Uint8Array.from(atob(inspected.base64Payload), (c) => c.charCodeAt(0));
    const restart = await installBootloaderDfu(
      board,
      {
        targetId: inspected.targetId,
        stack: inspected.stack,
        target: inspected.target,
        mode: inspected.mode,
        sha256: inspected.sha256,
        payload,
        savedBackup: backupFile,
        serial: typedSerial.trim(),
        confirmBootloader: true,
        confirmModel: true,
      },
      (label, percent) => setProgress({ label, percent }),
    );
    setOutcome(
      `Bootloader readback verified at 0x08000000. ${restartNotice(restart)} Expected USB bootloader: ${inspected.bootloaderUsbIds.join(', ')}.`,
    );
    setInspected(undefined);
    setConfirmBl(false);
  }

  return (
    <div className="tools firmware-flow fw-wizard">
      <header className="firmware-heading">
        <h2>PX4 &amp; RadioLink Bootloader Recovery</h2>
        <button disabled={busy} onClick={back}>Back to firmware</button>
      </header>

      <DfuDriverBar />

      <Section title="1 · Select platform and controller">
        <div className="tool-row">
          <button disabled={busy} aria-pressed={stack === 'px4'} onClick={() => { setStack('px4'); setBoard(undefined); }}>
            PX4 Bootloader (STM32 DFU)
          </button>
          <button disabled={busy} aria-pressed={stack === 'radiolink'} onClick={() => { setStack('radiolink'); setBoard(undefined); }}>
            RadioLink Bootloader Recovery
          </button>
        </div>

        <label>
          Controller model
          <select
            disabled={busy}
            value={targetId}
            onChange={(e) => {
              setTargetId(e.target.value);
              setInspected(undefined);
              setConfirmBl(false);
              setOutcome('');
            }}
          >
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.model} · {t.mcu} · {t.recoveryMethod === 'stm32-dfu' ? 'STM32 DFU' : 'Vendor Utility'}
              </option>
            ))}
          </select>
        </label>

        {selected && (
          <>
            <p>
              Board ID <strong>{selected.boardId}</strong> · MCU <strong>{selected.mcu}</strong> ·
              Method: <strong>{isDfu ? 'STM32 DFU (0483:DF11 -> 0x08000000)' : 'Manufacturer Utility (HC32F4A0)'}</strong>
            </p>
            {selected.warnings.map((w) => (
              <p key={w} role="alert">{w}</p>
            ))}
            {selected.massEraseNote && <p><em>{selected.massEraseNote}</em></p>}
            <ol>
              {selected.steps.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
            <p>
              Official docs: <a href={selected.officialDocsUrl} target="_blank" rel="noreferrer">{selected.officialDocsUrl}</a>
            </p>
          </>
        )}
      </Section>

      {isDfu && selected && (
        <>
          <Section title="2 · Identify controller in STM32 DFU mode & back up flash">
            <label className="fw-check">
              <input type="checkbox" checked={bench} disabled={busy} onChange={(e) => setBench(e.target.checked)} />
              Propellers removed, battery disconnected, controller in DFU mode (0483:DF11)
            </label>
            <div>
              <button className="primary" disabled={busy || !bench} onClick={() => run(identifyBoard)}>
                Identify DFU device and save backup
              </button>
            </div>
            {busy && <><p role="status">{progress.label} · {progress.percent}%</p><progress value={progress.percent} max={100} /></>}
            {board && (
              <div className="fw-board">
                <strong>USB {board.serial} · {board.layout.size / 1024} KiB</strong>
                <span>
                  {board.diagnostic?.familyHint ?? 'STM32'}{board.diagnostic?.dualBank ? ' (dual-bank)' : ''} ·
                  first sector {(board.layout.sectors[0]?.bytes ?? 0) / 1024} KiB · backup SHA-256 {board.hash.slice(0, 12)}…
                </span>
              </div>
            )}
          </Section>

          {board && (
            <Section title="3 · Inspect verified bootloader image">
              <div className="fw-fields">
                <label>
                  Write mode
                  <select value={mode} disabled={busy} onChange={(e) => { setMode(e.target.value as 'bootloader' | 'combined'); setInspected(undefined); }}>
                    <option value="bootloader">Bootloader only (0x08000000, max {selected.bootloaderBytes / 1024} KiB)</option>
                    <option value="combined">Combined bootloader + app (0x08000000)</option>
                  </select>
                </label>
                <label>
                  Bootloader file (.bin or .hex)
                  <input type="file" accept=".bin,.hex" disabled={busy} onChange={(e) => { setFile(e.target.files?.[0]); setInspected(undefined); }} />
                </label>
                <label>
                  Trusted SHA-256 (64 hex characters)
                  <input value={sha} disabled={busy} onChange={(e) => { setSha(e.target.value); setInspected(undefined); }} placeholder="64 hexadecimal characters" />
                </label>
              </div>
              <button
                className="primary"
                disabled={busy || !file || !/^[a-f0-9]{64}$/i.test(sha.trim())}
                onClick={() => run(verifyImage)}
              >
                Verify image headers &amp; SHA-256
              </button>
            </Section>
          )}

          {board && inspected && (
            <Section title="4 · Confirm and flash bootloader at 0x08000000">
              <p>
                <strong>{inspected.target}</strong> · {inspected.imageBytes.toLocaleString()} bytes ·
                {inspected.sectorsCovered} sector(s) · SP {inspected.stackPointer} · Entry {inspected.entryPoint}
              </p>
              <label>
                Re-select saved flash backup (.bin)
                <input type="file" accept=".bin" disabled={busy} onChange={(e) => setBackupFile(e.target.files?.[0])} />
              </label>
              <label>
                Confirm USB serial ({board.serial})
                <input value={typedSerial} disabled={busy} onChange={(e) => setTypedSerial(e.target.value)} autoComplete="off" />
              </label>
              <label>
                Type exact target ({inspected.target})
                <input value={typedTarget} disabled={busy} onChange={(e) => setTypedTarget(e.target.value)} autoComplete="off" spellCheck={false} />
              </label>
              <label className="fw-check">
                <input type="checkbox" checked={confirmBl} disabled={busy} onChange={(e) => setConfirmBl(e.target.checked)} />
                I verified the PCB model, MCU ({inspected.mcu}), backup, and authorize overwriting flash starting at 0x08000000.
              </label>
              <button
                className="primary"
                disabled={
                  busy ||
                  !backupFile ||
                  !confirmBl ||
                  typedSerial.trim() !== board.serial ||
                  typedTarget.trim() !== inspected.target
                }
                onClick={() => run(flash)}
              >
                Erase and flash bootloader
              </button>
            </Section>
          )}
        </>
      )}

      {outcome && (
        <Section title="Bootloader recovery complete">
          <p role="status">{outcome}</p>
        </Section>
      )}
      {feedback}
    </div>
  );
}
