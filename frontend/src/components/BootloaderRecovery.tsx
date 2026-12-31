import React, { useCallback, useEffect, useRef, useState } from 'react';
import { saveBytes } from '../api/browserFiles.ts';
import { installBootloaderDfu, readController, type Board } from '../planning/fpvDfu.ts';
import { parseFirmwareVerificationResponse, restartNotice, type Device, type RebootOutcome } from '../planning/firmwareUpdate.ts';
import { inspectAuthorizedDfuDevices, probeWebUsbDevice, type WebUsbProbeResult } from '../planning/dfuAccess.ts';
import {
  inspectPx4BootloaderFlash,
  matchRestoredPx4Bootloader,
  validateBoardGeometryForTarget,
  type BootloaderTargetSpec,
  type Px4FlashDetection,
  type RestoredBootloaderResult,
} from '../planning/px4Bootloader.ts';
import {
  inspectRadioLinkStm32Flash,
  matchRestoredRadioLinkBootloader,
} from '../planning/radiolinkBootloader.ts';
import { Section, base64, station, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';
import { postMandatory } from '../planning/installSessionPersistence.ts';

export interface RestoredBootloaderHandoff {
  device: Device;
  stack: 'px4' | 'radiolink';
  target: string;
  model: string;
  expectedBoardId: number;
  firmwareTarget?: string;
}

interface RecoveryInterfaceDoc {
  method: 'stm32-dfu' | 'swd' | 'serial-mavlink' | 'vendor-utility';
  supportedInApp: boolean;
  label: string;
  entryProcedure: string;
  tools?: string;
}

interface OfficialBootloaderSource {
  type: 'px4-autopilot-release' | 'px4-bootloader-repo' | 'manufacturer';
  repoUrl: string;
  docsUrl: string;
  releaseTag?: string;
  assetName?: string;
  assetSize?: number;
  sha256?: string;
  bootloaderVersion?: string;
  embeddedMarker?: string;
  mcuSignature?: string;
  verifiedAt?: string;
  downloadAvailable: boolean;
}

interface BootloaderTarget extends BootloaderTargetSpec {
  firmwareTarget?: string;
  hardwareRevision: string;
  requiresRevisionConfirm: boolean;
  ambiguityGroup?: string;
  mcuDefconfig?: string;
  reviewStatus: 'reviewed' | 'manual-only';
  appMaxBytes: number;
  reservedTailBytes?: number;
  dfuUsbId?: string;
  massEraseNote?: string;
  officialDocsUrl: string;
  officialDownloadUrl?: string;
  officialSource: OfficialBootloaderSource;
  recoveryInterfaces: RecoveryInterfaceDoc[];
  steps: string[];
  warnings: string[];
}

interface InspectedBootloader {
  targetId: string;
  stack: 'px4' | 'radiolink';
  model: string;
  target: string;
  firmwareTarget?: string;
  boardId: number;
  hardwareRevision: string;
  requiresRevisionConfirm: boolean;
  mcu: string;
  mcuFamily: 'STM32F4' | 'STM32F7' | 'STM32H7' | 'HC32F4A0';
  mcuDefconfig?: string;
  sramRanges: Array<{ start: number; end: number; label: string }>;
  mode: 'bootloader' | 'combined';
  format: 'bin' | 'hex';
  sha256: string;
  officialPinned?: boolean;
  officialReleaseTag?: string;
  embeddedMarker?: string;
  bootloaderVersion?: string;
  mcuSignature?: string;
  sourceUrl?: string;
  startAddress: number;
  endAddress: number;
  eraseEndAddress: number;
  appOffset: number;
  reservedTailBytes?: number;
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

const fmtHex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(8, '0');

export default function BootloaderRecovery({
  back,
  onContinueToFirmware,
}: {
  back: () => void;
  onContinueToFirmware?: (handoff: RestoredBootloaderHandoff) => void;
}) {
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
  const [confirmRevision, setConfirmRevision] = useState(false);
  // Readback-verified bootloader whose session recording failed
  // (Prompt 14): re-flashing is blocked until the same idempotent
  // transition is recorded — retry recording only.
  const [unrecordedReadback, setUnrecordedReadback] = useState<{
    sessionId: string; retry: () => Promise<void>;
  } | undefined>();
  const [confirmBl, setConfirmBl] = useState(false);
  const [progress, setProgress] = useState({ label: '', percent: 0 });
  const [outcome, setOutcome] = useState('');
  const [verifiedInfo, setVerifiedInfo] = useState<{
    serial: string;
    target: string;
    model: string;
    boardId: number;
    firmwareTarget?: string;
    stack: 'px4' | 'radiolink';
    expectedUsbIds: string[];
    baselinePaths: string[];
    // Typed restart outcome (Prompt 15); HC32 external recovery is
    // 'unknown' (no restart attempted by this flow), never a false claim.
    rebootOutcome: RebootOutcome;
    installSessionId?: string;
  }>();
  const [serialMatch, setSerialMatch] = useState<RestoredBootloaderResult>();
  // Serial number of a changed-serial bootloader the operator explicitly confirmed.
  const [confirmedNewSerial, setConfirmedNewSerial] = useState('');
  const [pollAttempt, setPollAttempt] = useState(0);
  const [hc32File, setHc32File] = useState<File>();
  const [hc32Result, setHc32Result] = useState<{
    verified: boolean;
    officialPinned: boolean;
    model: string;
    imageBytes: number;
    sha256: string;
    stackPointer: string;
    entryPoint: string;
    usbBoardString: string;
    note: string;
  }>();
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
        setVerifiedInfo(undefined);
        setSerialMatch(undefined);
        setConfirmedNewSerial('');
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [stack]);

  const selected = targets.find((t) => t.id === targetId);
  const isDfu = selected?.recoveryMethod === 'stm32-dfu';
  const isHc32 = selected?.mcuFamily === 'HC32F4A0';
  const geometryCheck = board?.diagnostic && selected
    ? validateBoardGeometryForTarget(board.diagnostic, selected)
    : undefined;
  const detection: Px4FlashDetection | undefined = board && selected && isDfu
    ? stack === 'radiolink'
      ? inspectRadioLinkStm32Flash(board.backup, selected)
      : inspectPx4BootloaderFlash(board.backup, selected)
    : undefined;
  const canProceedToImage = !!(
    board &&
    selected &&
    isDfu &&
    geometryCheck?.ok &&
    detection?.canRecover
  );

  // Poll recovery/devices automatically after verified DFU exit to detect the restored serial bootloader.
  useEffect(() => {
    if (!verifiedInfo) return;
    let done = false;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + 45000;

    async function poll() {
      if (!verifiedInfo || done) return;
      try {
        const res = (await station('recovery/devices')) as { devices: Device[] };
        if (done) return;
        const match = verifiedInfo.stack === 'radiolink'
          ? matchRestoredRadioLinkBootloader(
              res.devices ?? [],
              verifiedInfo.expectedUsbIds,
              verifiedInfo.serial,
              verifiedInfo.baselinePaths,
              verifiedInfo.target,
            )
          : matchRestoredPx4Bootloader(
              res.devices ?? [],
              verifiedInfo.expectedUsbIds,
              verifiedInfo.serial,
              verifiedInfo.baselinePaths,
            );
        setSerialMatch(match);
        if (match.status === 'detected') {
          // Startup verification for a bootloader install: the restored
          // serial bootloader answered on the intended controller. Only a
          // serial-verified detection may complete the session — a new
          // device under expected USB IDs but a different serial is never
          // accepted automatically; the operator must confirm it below.
          if (verifiedInfo.installSessionId && match.matchMethod === 'usb-id-and-serial') {
            const sessionId = verifiedInfo.installSessionId;
            setVerifiedInfo({ ...verifiedInfo, installSessionId: undefined });
            // Only a backend-verified response completes the session. On
            // any other outcome restore the session id so completion can
            // be retried (e.g. via Rescan) instead of silently dropped.
            void post<unknown>('firmware/install-sessions/verify-complete', { sessionId })
              .then((raw) => parseFirmwareVerificationResponse(raw))
              .then((res) => {
                if (!res.verified) {
                  setVerifiedInfo((v) => (v ? { ...v, installSessionId: sessionId } : v));
                }
              })
              .catch(() => {
                setVerifiedInfo((v) => (v ? { ...v, installSessionId: sessionId } : v));
              });
          }
          return;
        }
        if (match.status === 'ambiguous' || match.status === 'mismatch') {
          return;
        }
      } catch {
        // Transient polling errors are retried until deadline.
      }
      if (Date.now() < deadline && !done) {
        timer = setTimeout(() => void poll(), 900);
      } else if (!done) {
        setSerialMatch({
          status: 'waiting',
          message:
            `Timed out waiting for serial bootloader (${verifiedInfo.expectedUsbIds.join(', ').toUpperCase()}). ` +
            'Unplug and reconnect USB without holding BOOT, then click Rescan.',
        });
      }
    }
    void poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [verifiedInfo, pollAttempt]);

  // Prompt 7: an operator-confirmed replacement serial is verified by the
  // backend (unique device + fresh bootloader identify + recorded board)
  // and persisted against the original install session on success — the
  // checkbox alone never completes the record.
  const replacementVerifyStarted = useRef('');
  const confirmReplacementSerial = (serial: string) => {
    setConfirmedNewSerial(serial);
    const sessionId = verifiedInfo?.installSessionId;
    if (!sessionId) return;
    const key = `${sessionId}|${serial.toLowerCase()}`;
    if (replacementVerifyStarted.current === key) return;
    replacementVerifyStarted.current = key;
    void post<unknown>('firmware/install-sessions/verify-complete', {
      sessionId,
      confirmApplicationSerial: serial,
      operatorConfirmedSerial: true,
    })
      .then((raw) => parseFirmwareVerificationResponse(raw))
      .then((res) => {
        if (res.verified) {
          setVerifiedInfo((v) => (v && v.installSessionId === sessionId ? { ...v, installSessionId: undefined } : v));
          setOutcome((o) => `${o} Backend verified the restored bootloader on the operator-confirmed replacement serial and bound it to the install record.`);
        } else {
          replacementVerifyStarted.current = '';
          setOutcome((o) => `${o} Backend did not confirm the replacement serial (${res.outcome}: ${res.detail}). The install record remains unconfirmed; you may retry after reconnecting.`);
        }
      })
      .catch((err) => {
        replacementVerifyStarted.current = '';
        setOutcome((o) => `${o} Backend replacement-serial verification failed: ${err instanceof Error ? err.message : String(err)}`);
      });
  };

  async function identifyBoard() {
    const result = await readController((label, percent) => setProgress({ label, percent }));
    saveBytes(`${selected?.target ?? 'bootloader'}-${result.serial}-flash.bin`, result.backup);
    setBoard(result);
    setInspected(undefined);
    setConfirmBl(false);
    setConfirmRevision(false);
    setOutcome('');
    setVerifiedInfo(undefined);
    setSerialMatch(undefined);
  }

  async function fetchOfficial() {
    if (!selected || !board?.diagnostic) throw Error('Select a target and identify the DFU device first.');
    const info = await post<InspectedBootloader>('recovery/bootloader-fetch', {
      targetId: selected.id,
      flashBytes: board.layout.size,
      firstSector: board.layout.sectors[0]!.bytes,
      sectorCount: board.layout.sectors.length,
      familyHint: board.diagnostic.familyHint,
      dualBank: board.diagnostic.dualBank,
    });
    setInspected(info);
    setSha(info.sha256);
    setConfirmBl(false);
  }

  async function verifyImage() {
    if (!selected || !file || !board?.diagnostic) throw Error('Identify the DFU device and select an image file.');
    const format: 'bin' | 'hex' = /\.hex$/i.test(file.name) ? 'hex' : 'bin';
    const b64 = await base64(file);
    const info = await post<InspectedBootloader>('recovery/bootloader-inspect', {
      targetId: selected.id,
      format,
      mode,
      sha256: sha.trim().toLowerCase(),
      base64: b64,
      flashBytes: board.layout.size,
      firstSector: board.layout.sectors[0]!.bytes,
      sectorCount: board.layout.sectors.length,
      familyHint: board.diagnostic.familyHint,
      dualBank: board.diagnostic.dualBank,
    });
    setInspected(info);
    setConfirmBl(false);
  }

  function checkHc32Restored() {
    if (!selected) return;
    // Guided HC32 recovery finished externally (QGC/MP Bootloader Update or SWD/ISP):
    // reuse the restored-bootloader poll + handoff below to detect the serial
    // bootloader and continue into the RadioLink firmware wizard with the model hint.
    setVerifiedInfo({
      serial: '',
      target: selected.target,
      model: selected.model,
      boardId: selected.boardId,
      stack: 'radiolink',
      expectedUsbIds: selected.bootloaderUsbIds,
      baselinePaths: [],
      rebootOutcome: 'unknown',
    });
    setOutcome(
      `Waiting for restored ${selected.model} serial bootloader (${selected.bootloaderUsbIds.join(', ').toUpperCase()}) after manufacturer recovery…`,
    );
    setSerialMatch(undefined);
  }

  async function verifyHc32Local() {
    if (!selected || !isHc32 || !hc32File) throw Error('Select an HC32F4A0 RadioLink target and local .bin file.');
    const b64 = await base64(hc32File);
    const res = await post<NonNullable<typeof hc32Result>>('recovery/radiolink-hc32-verify', {
      targetId: selected.id,
      base64: b64,
    });
    setHc32Result(res);
  }

  async function flash() {
    if (unrecordedReadback) {
      throw Error('A verified bootloader readback is not yet recorded on its install session. Retry recording below — do not reflash (that would re-erase a verified bootloader).');
    }
    if (!board || !inspected || !backupFile || !selected) return;
    if (!detection?.canRecover) {
      throw Error('Recovery blocked for the detected flash state.');
    }
    const baseline = await station('recovery/devices')
      .then((res) => ((res as { devices?: Device[] }).devices ?? []).map((d) => d.path))
      .catch(() => [] as string[]);
    const payload = Uint8Array.from(atob(inspected.base64Payload), (c) => c.charCodeAt(0));
    const state = detection.state as 'missing' | 'damaged';

    // Persistent install session recorded before erase, so an interrupted
    // bootloader recovery is detected after an app restart (never resumed).
    const begun = await post<{ sessionId: string }>('firmware/install-sessions', {
      kind: 'dfu-bootloader',
      stack: inspected.stack,
      target: inspected.target,
      // Validated RadioLink model persisted independently of generic
      // descriptions (Prompt 12) when this is a RadioLink DFU target.
      ...(inspected.stack === 'radiolink' &&
      (['CrossFlight', 'CrossFlight-CE', 'CrossRace', 'CrossRace-Pro'] as const).includes(inspected.target as never)
        ? { radioLinkModel: inspected.target }
        : {}),
      boardId: String(inspected.boardId),
      controllerSerial: board.serial,
      firmwareSha256: inspected.sha256,
    });
    const installSessionId = begun.sessionId;
    await post('firmware/install-sessions/phase', { sessionId: installSessionId, phase: 'programming' });
    let restart;
    try {
      restart = await installBootloaderDfu(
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
          state,
          sramRanges: inspected.sramRanges,
          confirmBootloader: true,
          confirmModel: true,
          ...(inspected.requiresRevisionConfirm ? { confirmRevision: true as const } : {}),
        },
        (label, percent) => setProgress({ label, percent }),
      );
    } catch (e) {
      try {
        await postMandatory(() => post('firmware/install-sessions/fail', {
          sessionId: installSessionId, error: e instanceof Error ? e.message : String(e), beforeErase: false,
        }), { label: 'Bootloader DFU failure state', attempts: 2 });
      } catch (recordError) {
        throw new Error(
          (e instanceof Error ? e.message : String(e)) +
          ' Also, the failure state could not be recorded on the install session: ' +
          (recordError instanceof Error ? recordError.message : String(recordError)),
        );
      }
      throw e;
    }
    const finishRecorded = () => {
      setOutcome(
        `Complete flash readback verified (${board.layout.size.toLocaleString()} bytes) after writing at 0x08000000. ${restartNotice(restart)}`,
      );
      setVerifiedInfo({
        serial: board.serial,
        target: inspected.target,
        model: inspected.model,
        boardId: inspected.boardId,
        firmwareTarget: inspected.firmwareTarget,
        stack: inspected.stack,
        expectedUsbIds: inspected.bootloaderUsbIds,
        baselinePaths: baseline,
        rebootOutcome: restart.outcome,
        installSessionId,
      });
      setSerialMatch({
        status: 'waiting',
        message: `Waiting for restored serial bootloader (${inspected.bootloaderUsbIds.join(', ').toUpperCase()})…`,
      });
      setInspected(undefined);
      setConfirmBl(false);
      setConfirmRevision(false);
    };
    // Mandatory idempotent recording of the readback evidence
    // (Prompt 14): on failure the verified bootloader stays on the
    // controller, the continuation does not run, and only recording
    // may be retried — never a reflash.
    try {
      await postMandatory(() => post('firmware/install-sessions/phase', {
        sessionId: installSessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
        bootRequested: restart.bootRequested,
        bootAcknowledged: restart.bootAcknowledged,
        rebootOutcome: restart.outcome,
        ...(restart.bootError ? { bootError: restart.bootError } : {}),
      }), { label: 'Bootloader DFU readback verification' });
    } catch (recordError) {
      setUnrecordedReadback({
        sessionId: installSessionId,
        retry: async () => {
          await postMandatory(() => post('firmware/install-sessions/phase', {
            sessionId: installSessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
            bootRequested: restart.bootRequested,
            bootAcknowledged: restart.bootAcknowledged,
            rebootOutcome: restart.outcome,
            ...(restart.bootError ? { bootError: restart.bootError } : {}),
          }), { label: 'Bootloader DFU readback verification retry' });
          setUnrecordedReadback(undefined);
          finishRecorded();
        },
      });
      setOutcome(
        `Complete flash readback verified (${board.layout.size.toLocaleString()} bytes) on the controller, but recording it on the install session failed: ` +
        `${recordError instanceof Error ? recordError.message : String(recordError)} ` +
        'The verified bootloader stays on the controller — do not reflash. Retry recording below.',
      );
      return;
    }
    finishRecorded();
  }

  return (
    <div className="tools firmware-flow fw-wizard">
      <header className="firmware-heading">
        <h2>PX4 &amp; RadioLink Bootloader Recovery</h2>
        <button disabled={busy} onClick={back}>Back to firmware</button>
      </header>

      <DfuDriverBar />

      <Section title="1 · Reviewed hardware compatibility catalog">
        <div className="tool-row">
          <button disabled={busy} aria-pressed={stack === 'px4'} onClick={() => { setStack('px4'); setBoard(undefined); setVerifiedInfo(undefined); setSerialMatch(undefined); }}>
            PX4 Bootloader (STM32 DFU)
          </button>
          <button disabled={busy} aria-pressed={stack === 'radiolink'} onClick={() => { setStack('radiolink'); setBoard(undefined); setVerifiedInfo(undefined); setSerialMatch(undefined); }}>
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
              setConfirmRevision(false);
              setOutcome('');
              setVerifiedInfo(undefined);
              setSerialMatch(undefined);
              setHc32File(undefined);
              setHc32Result(undefined);
            }}
          >
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.model} · {t.mcu} · {t.officialSource?.downloadAvailable ? `Official ${t.officialSource.releaseTag}` : t.recoveryMethod === 'stm32-dfu' ? 'Local verified' : 'Vendor Utility'}
              </option>
            ))}
          </select>
        </label>

        {selected && (
          <>
            <p>
              Board ID <strong>{selected.boardId}</strong> · Revision: <strong>{selected.hardwareRevision}</strong> ·
              MCU <strong>{selected.mcu}</strong>{selected.mcuDefconfig ? ` (PX4 ${selected.mcuDefconfig})` : ''} ·
              Review: <strong>{selected.reviewStatus === 'reviewed' ? 'Reviewed & pinned' : 'Manual / verified local image'}</strong>
            </p>
            <p>
              Memory layout: Flash <strong>{selected.flashBytes / 1024} KiB</strong> ·
              First sector <strong>{selected.firstSector / 1024} KiB</strong> ·
              Bootloader <code>{fmtHex(selected.bootloaderAddress)}</code> ({selected.bootloaderBytes / 1024} KiB) ·
              App offset <code>{fmtHex(selected.bootloaderAddress + selected.appOffset)}</code> (max {Math.round(selected.appMaxBytes / 1024)} KiB)
              {selected.reservedTailBytes ? ` · Reserved tail ${selected.reservedTailBytes / 1024} KiB` : ''}
            </p>
            {selected.officialSource?.downloadAvailable && (
              <p>
                Official {selected.stack === 'radiolink' ? 'RadioLink' : 'PX4'} source:{' '}
                <code>{selected.officialSource.assetName}</code> ({selected.officialSource.releaseTag},{' '}
                {selected.officialSource.assetSize?.toLocaleString()} bytes) · SHA-256 pinned
              </p>
            )}
            {selected.warnings.map((w) => (
              <p key={w} role="alert">{w}</p>
            ))}
            {selected.massEraseNote && <p><em>{selected.massEraseNote}</em></p>}
            {selected.recoveryInterfaces?.length > 0 && (
              <details>
                <summary>Documented recovery interfaces ({selected.recoveryInterfaces.length})</summary>
                <ul>
                  {selected.recoveryInterfaces.map((ri) => (
                    <li key={ri.method}>
                      <strong>{ri.label}</strong> ({ri.supportedInApp ? 'supported in Aerovhyn' : 'external procedure'}) — {ri.entryProcedure}
                      {ri.tools ? ` Tools: ${ri.tools}.` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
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
          <Section title="2 · Detect bootloader state & back up readable memory">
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
                  first sector {(board.layout.sectors[0]?.bytes ?? 0) / 1024} KiB · {board.layout.sectors.length} sectors
                </span>
                <small>Backup SHA-256: <code>{board.hash}</code></small>
              </div>
            )}
            {geometryCheck && !geometryCheck.ok && (
              <div role="alert">
                <strong>Hardware / memory layout mismatch — recovery blocked</strong>
                <ul>
                  {geometryCheck.errors.map((err) => <li key={err}>{err}</li>)}
                </ul>
              </div>
            )}
            {detection && (
              <div role={detection.canRecover ? 'status' : 'alert'}>
                <strong>{detection.summary}</strong>
                <p>{detection.detail}</p>
                {detection.detectedVersion && <p>Detected version: <code>{detection.detectedVersion}</code></p>}
                {detection.detectedMarker && <p>Detected marker: <code>{detection.detectedMarker}</code></p>}
                {detection.state === 'bootloader-present' && (
                  <button disabled={busy} onClick={back}>
                    Return to normal {stack === 'radiolink' ? 'RadioLink' : 'PX4'} firmware wizard
                  </button>
                )}
              </div>
            )}
          </Section>

          {canProceedToImage && (
            <Section title="3 · Obtain & validate bootloader image">
              {selected.officialSource?.downloadAvailable && (
                <div className="tool-row">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => run(fetchOfficial)}
                  >
                    Download official {selected.stack === 'radiolink' ? 'RadioLink' : 'PX4'} bootloader ({selected.officialSource.releaseTag})
                  </button>
                </div>
              )}
              <div className="fw-fields">
                <label>
                  Write mode
                  <select value={mode} disabled={busy} onChange={(e) => { setMode(e.target.value as 'bootloader' | 'combined'); setInspected(undefined); }}>
                    <option value="bootloader">Bootloader only (0x08000000, max {selected.bootloaderBytes / 1024} KiB)</option>
                    <option value="combined">Combined bootloader + app (0x08000000)</option>
                  </select>
                </label>
                <label>
                  Local bootloader file (.bin or .hex)
                  <input type="file" accept=".bin,.hex" disabled={busy} onChange={(e) => { setFile(e.target.files?.[0]); setInspected(undefined); }} />
                </label>
                <label>
                  Trusted SHA-256 (64 hex characters)
                  <input value={sha} disabled={busy} onChange={(e) => { setSha(e.target.value); setInspected(undefined); }} placeholder="64 hexadecimal characters" />
                </label>
              </div>
              <button
                disabled={busy || !file || !/^[a-f0-9]{64}$/i.test(sha.trim())}
                onClick={() => run(verifyImage)}
              >
                Verify local image headers &amp; SHA-256
              </button>
            </Section>
          )}

          {canProceedToImage && inspected && (
            <Section title="4 · Confirm and program bootloader">
              <p>
                <strong>{inspected.target}</strong>{inspected.officialPinned ? ` (Official ${inspected.officialReleaseTag} pinned)` : ''} ·{' '}
                {inspected.imageBytes.toLocaleString()} bytes ·{' '}
                Erase range <code>{fmtHex(inspected.startAddress)}–{fmtHex(inspected.eraseEndAddress - 1)}</code> ({inspected.sectorsCovered} sector(s)) ·{' '}
                SP <code>{inspected.stackPointer}</code> · Entry <code>{inspected.entryPoint}</code>
              </p>
              {inspected.embeddedMarker && (
                <p>Verified embedded marker: <code>{inspected.embeddedMarker}</code>{inspected.bootloaderVersion ? ` · ${inspected.bootloaderVersion}` : ''}</p>
              )}
              <p>SHA-256: <code>{inspected.sha256}</code></p>
              <p>Full internal flash ({board!.layout.size.toLocaleString()} bytes) will be read back and verified before requesting automatic restart.</p>
              <label>
                Re-select saved flash backup (.bin)
                <input type="file" accept=".bin" disabled={busy} onChange={(e) => setBackupFile(e.target.files?.[0])} />
              </label>
              <label>
                Confirm USB serial ({board!.serial})
                <input value={typedSerial} disabled={busy} onChange={(e) => setTypedSerial(e.target.value)} autoComplete="off" />
              </label>
              <label>
                Type exact target ({inspected.target})
                <input value={typedTarget} disabled={busy} onChange={(e) => setTypedTarget(e.target.value)} autoComplete="off" spellCheck={false} />
              </label>
              {inspected.requiresRevisionConfirm && (
                <label className="fw-check">
                  <input type="checkbox" checked={confirmRevision} disabled={busy} onChange={(e) => setConfirmRevision(e.target.checked)} />
                  I inspected the physical PCB/label and confirmed the exact hardware revision: {inspected.hardwareRevision}.
                </label>
              )}
              <label className="fw-check">
                <input type="checkbox" checked={confirmBl} disabled={busy} onChange={(e) => setConfirmBl(e.target.checked)} />
                I saved the flash backup, verified MCU ({inspected.mcu}), and explicitly authorize erasing {fmtHex(inspected.startAddress)}–{fmtHex(inspected.eraseEndAddress - 1)}.
              </label>
              <button
                className="primary"
                disabled={
                  busy ||
                  !backupFile ||
                  !confirmBl ||
                  (inspected.requiresRevisionConfirm && !confirmRevision) ||
                  typedSerial.trim() !== board!.serial ||
                  typedTarget.trim() !== inspected.target
                }
                onClick={() => run(flash)}
              >
                Erase and program verified bootloader
              </button>
            </Section>
          )}
        </>
      )}

      {!isDfu && isHc32 && selected && (
        <Section title="2 · HC32F4A0 manufacturer recovery & read-only verifier">
          <p role="alert">
            <strong>In-app DFU recovery is unavailable for {selected.model} (HC32F4A0).</strong>{' '}
            This processor does not implement STM32 USB DFU (0483:DF11). Follow the official RadioLink
            Mission Planner / QGroundControl or SWD/ISP recovery steps listed above.
          </p>
          <p>
            Official pinned reference: <code>{selected.officialSource.assetName}</code> ({selected.officialSource.releaseTag},{' '}
            {selected.officialSource.assetSize?.toLocaleString()} bytes) · SHA-256:{' '}
            <code>{selected.officialSource.sha256}</code>
          </p>
          <div className="fw-fields">
            <label>
              Verify local HC32F4A0 bootloader binary for external SWD/ISP (read-only)
              <input
                type="file"
                accept=".bin"
                disabled={busy}
                onChange={(e) => {
                  setHc32File(e.target.files?.[0]);
                  setHc32Result(undefined);
                }}
              />
            </label>
          </div>
          <div className="tool-row">
            <button disabled={busy || !hc32File} onClick={() => run(verifyHc32Local)}>
              Verify HC32F4A0 file (read-only)
            </button>
            {selected.officialDownloadUrl && (
              <a href={selected.officialDownloadUrl} target="_blank" rel="noreferrer">
                View official file on GitHub
              </a>
            )}
          </div>
          {hc32Result && (
            <div role="status">
              <p>
                <strong>Verified official {hc32Result.model} HC32F4A0 bootloader</strong> ·{' '}
                {hc32Result.imageBytes.toLocaleString()} bytes · SP <code>{hc32Result.stackPointer}</code> ·
                Entry <code>{hc32Result.entryPoint}</code> · USB board string <code>{hc32Result.usbBoardString}</code>
              </p>
              <p>{hc32Result.note}</p>
            </div>
          )}
          <div className="tool-row">
            <button disabled={busy} onClick={() => run(async () => { checkHc32Restored(); return 'Checking for the restored serial bootloader…'; })}>
              Check for restored bootloader and continue
            </button>
          </div>
          <p>
            After completing the official procedure externally, connect the controller by USB (without holding
            BOOT) and use this check: a uniquely detected {selected.model} serial bootloader
            ({selected.bootloaderUsbIds.join(', ').toUpperCase()}) continues straight into RadioLink firmware
            installation with the model locked. Ambiguous or conflicting labels stay blocked.
          </p>
        </Section>
      )}

      {unrecordedReadback && (
        <Section title="Readback verified — recording failed">
          <p role="alert">
            The bootloader on the controller passed complete flash readback, but writing that evidence to
            install session <code>{unrecordedReadback.sessionId.slice(0, 8)}…</code> failed. Startup/bootloader
            verification cannot complete until it is recorded. Do not reflash or re-erase — retry the recording only.
          </p>
          <div className="tool-row">
            <button type="button" disabled={busy} onClick={() => run(async () => unrecordedReadback.retry())}>
              Retry recording readback
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Leave this verified bootloader unrecorded on its install session? Flashing stays blocked in this view until you dismiss.')) {
                  setUnrecordedReadback(undefined);
                }
              }}
            >
              Dismiss recording
            </button>
          </div>
        </Section>
      )}
      {outcome && (
        <Section title="5 · Restored serial bootloader detection">
          <p role="status">{outcome}</p>
          {serialMatch && (
            <div role={serialMatch.status === 'detected' ? 'status' : serialMatch.status === 'waiting' ? 'status' : 'alert'}>
              {serialMatch.status === 'detected' ? (
                <>
                  <p>
                    <strong>Restored serial bootloader detected:</strong>{' '}
                    <code>{serialMatch.device.path}</code> · USB {serialMatch.vidPid.toUpperCase()} · Serial <code>{serialMatch.device.serialNumber}</code>
                  </p>
                  {serialMatch.matchMethod === 'usb-id-new-device' && (
                    <p role="alert">
                      This device has the expected bootloader USB IDs but a <strong>different serial number</strong>{' '}
                      {verifiedInfo ? `(recorded DFU serial ${verifiedInfo.serial})` : ''}. It is not accepted
                      automatically — confirm this is the same physical controller before continuing. The
                      bootloader install record stays unconfirmed until the firmware wizard verifies it.
                      <label className="fw-check">
                        <input
                          type="checkbox"
                          checked={confirmedNewSerial === serialMatch.device.serialNumber}
                          onChange={(e) => {
                            if (e.target.checked) confirmReplacementSerial(serialMatch.device.serialNumber);
                            else setConfirmedNewSerial('');
                          }}
                        />
                        I confirm this is the same physical controller (its serial changed after recovery).
                      </label>
                    </p>
                  )}
                  {onContinueToFirmware && verifiedInfo && (
                    <button
                      className="primary"
                      disabled={serialMatch.matchMethod === 'usb-id-new-device' && confirmedNewSerial !== serialMatch.device.serialNumber}
                      onClick={() =>
                        onContinueToFirmware({
                          device: serialMatch.device,
                          stack: verifiedInfo.stack,
                          target: verifiedInfo.target,
                          model: verifiedInfo.model,
                          expectedBoardId: verifiedInfo.boardId,
                          firmwareTarget: verifiedInfo.firmwareTarget,
                        })
                      }
                    >
                      Continue to {verifiedInfo.stack === 'radiolink' ? 'RadioLink' : 'PX4'} firmware installation
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p>{serialMatch.message}</p>
                  <button disabled={busy} onClick={() => setPollAttempt((n) => n + 1)}>
                    Rescan serial bootloaders
                  </button>
                </>
              )}
            </div>
          )}
        </Section>
      )}
      {feedback}
    </div>
  );
}
