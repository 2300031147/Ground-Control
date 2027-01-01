import {PeripheralFirmware} from './PeripheralFirmware.tsx';
import { BootloaderUpdate } from './firmware/BootloaderUpdate.tsx';
import { SdcardFirmware } from './firmware/SdcardFirmware.tsx';
import { FirmwareUpdateCheck } from './firmware/UpdateCheck.tsx';
import { ApiError } from '../api/http.ts';
import React, { useState, useRef, useEffect } from 'react';
import type { Vehicle } from '../contracts.ts';
import { detectTarget, vehicleFamily } from '../planning/firmwareTargets.ts';
import { directUsb } from '../planning/firmwareReview.ts';
import {
  FIRMWARE_VERIFICATION_LABELS,
  parseFirmwareVerificationResponse,
  type FirmwareVerificationOutcome,
  restartNotice,
  rebootStatus,
  verificationAttemptKey,
  type AutoRebootInfo,
  type Device,
  type Package,
  type Review,
  type Probe,
  type Installed,
} from '../planning/firmwareUpdate.ts';
import { ControllerBackup } from './FirmwareSteps.tsx';
import {
  describeDeviceIdentity,
  matchController,
} from '../planning/controllerIdentity.ts';
import type { Restart } from '../planning/dfuse.ts';
import {
  parseParameterBackups, parseRecoveryDevice, parseRecoveryDevices, parseRestorationReport, parseRestorePlan,
  type ParameterBackupSummary, type RestorationReport, type RestorePlan,
} from '../planning/firmwareContracts.ts';
import { Section, auth, useRead, useTask, station, vehicle } from './Tools.tsx';
import ManualFirmware from './ManualFirmware.tsx';
import FpvFirmware from './FpvFirmware.tsx';
import { FirmwareLibraryPanel, IncompleteInstallSessions } from './FirmwareLibraryPanel.tsx';
import DfuRecovery from './DfuRecovery.tsx';
import BootloaderRecovery, { type RestoredBootloaderHandoff } from './BootloaderRecovery.tsx';
import { ReleasePicker, post } from './ReleasePicker.tsx';
import { RadioLinkPicker } from './RadioLinkPicker.tsx';
import './firmware.css';
import {
  FIRMWARE_STEPS, assertInstallResult, blockedReason, deviceKey, duplicatedSerialNumbers,
  errorMessage, needsFamilyChangeConfirm, restoreAliasSerials, serialConfirmCandidates,
  type Session, type Stage,
} from './firmware/guidedFirmwareLogic.ts';

const message = errorMessage;
const cancel = (session: string) => post('recovery/cancel', { session });
export default function Firmware({ controller }: { controller: Vehicle | null | undefined }) {
  const [mode, setMode] = useState<'guided' | 'manual' | 'fpv' | 'bootloader' | 'dfu-recovery'>('guided');
  const [restored, setRestored] = useState<RestoredBootloaderHandoff>();
  if (mode === 'bootloader') {
    return (
      <BootloaderRecovery
        back={() => setMode('guided')}
        onContinueToFirmware={(handoff) => {
          setRestored(handoff);
          setMode('guided');
        }}
      />
    );
  }
  if (mode === 'fpv') return <FpvFirmware back={() => setMode('guided')} />;
  if (mode === 'dfu-recovery')
    return (
      <>
        <div className="tools">
          <button onClick={() => setMode('guided')}>Back to guided update</button>
        </div>
        <DfuRecovery open />
      </>
    );
  if (mode === 'manual')
    return (
      <>
        <div className="tools">
          <button onClick={() => setMode('guided')}>Back to guided update</button>
        </div>
        <ManualFirmware controller={controller} />
      </>
    );
  return (
    <GuidedUpdate
      controller={controller}
      restored={restored}
      clearRestored={() => setRestored(undefined)}
      manual={() => setMode('manual')}
      fpv={() => setMode('fpv')}
      bootloader={() => setMode('bootloader')}
      dfuRecovery={() => setMode('dfu-recovery')}
    />
  );
}
function GuidedUpdate({ controller, restored, clearRestored, manual, fpv, bootloader, dfuRecovery }: {
  controller: Vehicle | null | undefined;
  restored?: RestoredBootloaderHandoff;
  clearRestored?: () => void;
  manual: () => void;
  fpv: () => void;
  bootloader: () => void;
  dfuRecovery: () => void;
}) {
  const discovery = useRead('usb', 1100);
  const devices = useRead('recovery/devices', 850);
  const links = useRead('vehicles', 1200);
  const status = useRead('recovery/status', 600);
  const backups = useTask();
  const [advanced, expand] = useState(false);
  const [recovery, recover] = useState(false);
  const [selected, select] = useState('');
  const [confirmed, confirm] = useState('');
  const [autoRebootEnabled, setAutoRebootEnabled] = useState(true);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [sawDetach, setSawDetach] = useState(false);
  const [session, setSession] = useState<Session>();
  // Ambiguous post-reboot identity (identical controllers): auto-selection stops and
  // the operator must confirm the exact physical port before probing.
  const [ambiguousIdentity, setAmbiguousIdentity] = useState<{ candidates: Device[]; reason: string } | null>(null);
  const [backupFailed, setBackupFailed] = useState('');
  const [backupAck, setBackupAck] = useState(false);
  const [restorePlan, setRestorePlan] = useState<RestorePlan | null>(null);
  const [restoreSelected, setRestoreSelected] = useState<string[]>([]);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [restoreReport, setRestoreReport] = useState<RestorationReport | null>(null);
  const [restoreBlank, setRestoreBlank] = useState(false);
  const [chosenPort, setChosenPort] = useState('');
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [probe, identify] = useState<Probe>();
  const [stage, setStage] = useState<Stage>();
  const [installed, finish] = useState<Installed>();
  const [approved, approve] = useState(false);
  const [changeAccepted, acceptChange] = useState(false);
  const currentFamily = session?.family || probe?.radioLink?.installed?.family;
  const familyChange = needsFamilyChangeConfirm(stage, currentFamily);
  const confirmChange = familyChange && !changeAccepted;
  const [work, working] = useState('');
  const [error, warn] = useState('');
  const [now, tick] = useState(Date.now);
  const [retry, attempt] = useState(0);
  const alive = useRef(false);
  const active = useRef('');
  const executing = useRef(false);
  const ports: Device[] = (devices.data?.devices ?? []).filter(directUsb);
  const keyOf = deviceKey;
  useEffect(() => {
    if (!restored) return;
    select(keyOf(restored.device));
    confirm('');
    warn('');
  }, [restored]);
  const device =
    ports.find((d) => keyOf(d) === selected) ?? (!selected && ports.length === 1 ? ports[0] : undefined);
  // Identical controllers can share a USB serial; never auto-select between them.
  const duplicatedSerials = duplicatedSerialNumbers(ports);
  const linkedPath = discovery.data?.ports.find(
    (p: { linkId: string }) => p.linkId === controller?.identity.linkId,
  )?.path;
  const live = controller && linkedPath === device?.path ? controller : null;
  // Remember the APPLICATION-mode USB serial while the vehicle is live, so
  // inspection can record both identities (bootloader serial often differs).
  const appSerialRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (live && device?.serialNumber) appSerialRef.current = device.serialNumber;
  }, [live, device?.serialNumber]);
  // Selecting a different device invalidates the captured application
  // serial (it belonged to the previously selected controller).
  const prevSelected = useRef(selected);
  useEffect(() => {
    if (prevSelected.current !== selected) {
      appSerialRef.current = undefined;
      prevSelected.current = selected;
    }
  }, [selected]);
  const hint = detectTarget(device ? live?.identity : controller?.identity, device);
  const restoredMatch = !!(restored && device && restored.device.serialNumber === device.serialNumber);
  const restoredRadioLinkModel =
    restoredMatch &&
    restored?.stack === 'radiolink' &&
    device?.firmwareModel !== 'conflict' &&
    device?.firmwareModel !== 'mini-pix'
      ? restored.target
      : undefined;
  const vendor = !!(
    restoredRadioLinkModel ||
    (device && hint.radioLink && device.firmwareModel !== 'conflict' &&
      device.firmwareModel !== 'mini-pix' && (!hint.boardId || hint.boardId === 3))
  );
  const restriction = vendor ? null : hint.restriction;
  const busy = !!work || backups.busy || status.data?.busy;
  const step = installed || executing.current ? 3 : stage ? 2 : probe ? 1 : 0;
  const current = session
    ? ports.find((d) => d.serialNumber === session.device.serialNumber && d.path === probe?.port)
    : undefined;
  const connected = !!probe && !!current && keyOf(current) === confirmed;
  const blocked = blockedReason({ probe, current, sessionRadioLink: session?.radioLink });
  const expired = stage && now >= stage.review.expires;
  const timedOut = session && !installed && status.data?.state === 'session expired' && !busy;
  const reboot =
    installed && rebootStatus(installed, ports, discovery.data?.ports ?? [], links.data?.vehicles ?? []);
  const restartOverdue = installed && !reboot && now - installed.started > 90000;
  // The persistent install session is marked complete only now — after the
  // restarted controller confirmed the expected firmware over telemetry.
  // Flash readback alone left it in restart-requested.
  const completedSessions = useRef(new Set<string>());
  // Backend startup verdict for the current install session. The frontend
  // telemetry check alone never completes a session or enables restoration.
  const [backendVerified, setBackendVerified] = useState<{ sessionId: string; detail: string; outcome: FirmwareVerificationOutcome; reasonCode: string } | null>(null);
  const [backendUnverified, setBackendUnverified] = useState<{ sessionId: string; detail: string; outcome: FirmwareVerificationOutcome; reasonCode: string } | null>(null);
  // Prompt 5: a new installation attempt (session/controller/firmware
  // change) must never inherit the previous attempt's verification or
  // restoration state — including while a verify request is in flight.
  const installedAttemptKey = installed
    ? verificationAttemptKey({
        sessionId: installed.installSessionId,
        serial: installed.serial,
        firmware: `${installed.image.stack}@${installed.image.version}#${installed.image.boardId}@${installed.started}`,
        method: 'guided',
      })
    : '';
  const installedAttemptKeyRef = useRef(installedAttemptKey);
  installedAttemptKeyRef.current = installedAttemptKey;
  const prevInstalledAttemptKeyRef = useRef(installedAttemptKey);
  if (prevInstalledAttemptKeyRef.current !== installedAttemptKey) {
    prevInstalledAttemptKeyRef.current = installedAttemptKey;
    if (backendVerified) setBackendVerified(null);
    if (backendUnverified) setBackendUnverified(null);
    if (restorePlan) setRestorePlan(null);
    if (restoreReport) setRestoreReport(null);
    if (restoreBlank) setRestoreBlank(false);
    if (restoreConfirmed) setRestoreConfirmed(false);
    if (restoreSelected.length) setRestoreSelected([]);
  }
  const verifyWithBackend = (sessionId: string, confirmSerial?: string) => {
    const capturedAttemptKey = installedAttemptKeyRef.current;
    completedSessions.current.add(sessionId);
    return post<unknown>('firmware/install-sessions/verify-complete', {
      sessionId,
      ...(confirmSerial ? { confirmApplicationSerial: confirmSerial, operatorConfirmedSerial: true } : {}),
    })
      .then((raw) => {
        const res = parseFirmwareVerificationResponse(raw);
        // Ignore late responses from an earlier attempt: the installed
        // identity has changed since this request was issued.
        if (installedAttemptKeyRef.current !== capturedAttemptKey) return res;
        if (res.verified) {
          setBackendVerified({ sessionId, detail: res.detail, outcome: res.outcome, reasonCode: res.reasonCode });
          setBackendUnverified(null);
          // Prompt 4 sync: adopt the backend-confirmed session identities
          // so rebootStatus/restoration recognize this controller even
          // when its USB serial changed across reboot. Session-scoped:
          // a late response for another session never mutates this one.
          if (res.confirmedSerials?.length) {
            const confirmed = res.confirmedSerials;
            finish((cur) => cur && cur.installSessionId === sessionId
              ? { ...cur, serialAliases: [...new Set([cur.serial, ...(cur.serialAliases ?? []), ...confirmed].filter((x): x is string => typeof x === 'string' && x.length > 0))] }
              : cur);
          }
        } else {
          completedSessions.current.delete(sessionId);
          setBackendVerified(null);
          setBackendUnverified({ sessionId, detail: res.detail, outcome: res.outcome, reasonCode: res.reasonCode });
        }
        return res;
      })
      .catch((err) => {
        completedSessions.current.delete(sessionId);
        if (installedAttemptKeyRef.current === capturedAttemptKey) {
          const detail = err instanceof Error ? err.message : String(err);
          setBackendUnverified({ sessionId, detail, outcome: 'unavailable', reasonCode: 'insufficient-evidence' });
        }
        throw err;
      });
  };
  useEffect(() => {
    const sessionId = installed?.installSessionId;
    if (!sessionId || reboot?.kind !== 'confirmed-exact' || completedSessions.current.has(sessionId)) return;
    void verifyWithBackend(sessionId).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installed, reboot]);
  useEffect(() => {
    alive.current = true;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => {
      alive.current = false;
      clearInterval(timer);
      if (active.current && !executing.current) void cancel(active.current).catch(() => {});
    };
  }, []);
  function reset() {
    active.current = '';
    setAmbiguousIdentity(null);
    setChosenPort('');
    setIdentityConfirmed(false);
    setBackupFailed('');
    setBackupAck(false);
    setRestorePlan(null);
    setRestoreReport(null);
    setRestoreBlank(false);
    setBackendVerified(null);
    setBackendUnverified(null);
    setSession(undefined);
    identify(undefined);
    setStage(undefined);
    approve(false);
    finish(undefined);
    setFallbackMode(false);
    setSawDetach(false);
    confirm('');
    warn('');
    working('');
    select('');
    clearRestored?.();
    attempt(0);
  }
  async function stop() {
    working('Closing USB session…');
    try {
      if (active.current) await cancel(active.current);
      reset();
    } catch (e) {
      warn(message(e));
      working('');
    }
  }
  async function begin() {
    if (!device || restriction || confirmed !== keyOf(device)) return;
    warn('');
    setFallbackMode(false);
    setSawDetach(false);
    const canAutoReboot = !!(autoRebootEnabled && live && live.identity.trusted && live.armed === false);
    // Automatic configuration backup BEFORE any bootloader entry: capture the complete
    // synced parameter set against this controller's USB serial, firmware family and
    // version. Blank/DFU-only controllers (no running vehicle) skip capture.
    let preUpdateBackupId: string | undefined;
    if (live) {
      try {
        working('Synchronizing parameters before backup…');
        const sync = await vehicle(live.identity.vehicleKey, 'parameters/sync', {});
        if (!sync.complete) {
          throw Error(
            `Parameter sync incomplete (received ${sync.receivedCount ?? '?'}/${sync.totalExpected ?? '?'}). ` +
            'Refusing to treat a partial parameter set as a backup.',
          );
        }
        working('Capturing complete configuration backup…');
        const backup = await vehicle(live.identity.vehicleKey, 'parameters/backup', {
          label: 'before-update',
          deviceSerial: device.serialNumber,
        });
        if (typeof backup.backupId !== 'string' || !backup.backupId) throw Error('Backup response missing backupId.');
        preUpdateBackupId = backup.backupId;
        setBackupFailed('');
      } catch (e) {
        if (!backupAck) {
          setBackupFailed(message(e));
          warn('Automatic configuration backup failed. Tick the acknowledgement below to continue without a backup, or reconnect the running vehicle and retry.');
          working('');
          return;
        }
      }
    }
    working(canAutoReboot ? 'Sending reboot-to-bootloader and releasing USB…' : 'Releasing USB for identification…');
    try {
      const result = await post<{ session: string; autoReboot?: AutoRebootInfo }>('recovery/begin', {
        port: device.path,
        serial: device.serialNumber,
        confirmBench: true,
        // The bench confirmation above is for this exact selected port; pass its USB
        // topology so the engine can lock the session to this physical controller
        // even when an identical twin shares the serial number.
        confirmIdentity: true,
        ...(device.pnpId ? { pnpId: device.pnpId } : {}),
        ...(device.locationId ? { locationId: device.locationId } : {}),
        ...(restoredRadioLinkModel ? { radioLinkModelHint: restoredRadioLinkModel } : {}),
        ...(canAutoReboot ? { autoReboot: true, auth } : {}),
      });
      if (!alive.current) {
        await cancel(result.session);
        return;
      }
      active.current = result.session;
      const ar = result.autoReboot;
      if (ar?.fallbackRequired) setFallbackMode(true);
      setSession({
        id: result.session,
        device,
        stack: restored && restored.device.serialNumber === device.serialNumber
          ? (restored.stack === 'px4' ? 'px4' : 'ardupilot')
          : live?.identity.firmwareFamily === 'px4' ? 'px4' : 'ardupilot',
        family: vehicleFamily(live?.identity.mavType),
        reported: live?.identity.hardware?.apjBoardId ??
          (restored && restored.device.serialNumber === device.serialNumber ? restored.expectedBoardId : undefined),
        currentVersion: live?.identity.firmwareVersion?.formatted,
        radioLink: vendor,
        autoReboot: ar,
        ...(preUpdateBackupId ? { preUpdateBackupId } : {}),
        ...(preUpdateBackupId && live ? { backupVehicleKey: live.identity.vehicleKey } : {}),
        startedAt: Date.now(),
      });
      // NOTE: the backup is bound to the firmware *install* session after
      // recovery/execute succeeds (that is when the backend creates the
      // install-session record and returns its ID). Binding here with the
      // recovery session ID from recovery/begin would point at a different
      // record namespace and block restoration after a successful install.
    } catch (e) {
      warn(message(e));
    } finally {
      working('');
    }
  }
  async function probeChosenDevice(s: Session, d: Device, opts: { allowReidentify: boolean; confirmIdentity: boolean }) {
    const info = await post<Probe>('recovery/probe', {
      session: s.id,
      port: d.path,
      serial: d.serialNumber,
      confirmBench: true,
      ...(opts.allowReidentify ? { allowReidentify: true } : {}),
      ...(opts.confirmIdentity ? { confirmIdentity: true } : {}),
    });
    if (s.reported && info.boardId !== s.reported) {
      warn('Bootloader and connected controller report different board IDs. Cancel and verify the device.');
      return;
    }
    if (opts.allowReidentify && info.serial !== s.device.serialNumber) {
      setSession((prev) => (prev && prev.id === s.id ? { ...prev, device: d } : prev));
    }
    setAmbiguousIdentity(null);
    confirm(keyOf(d));
    identify(info);
    warn('');
  }

  // Automatically detect USB re-enumeration (including COM/tty port changes) and probe the bootloader.
  // Preserves manual unplug/replug seamlessly if automatic reboot is unsupported, disabled, or times out.
  // When identity is ambiguous (identical controllers), polling stops and the operator confirms the exact port.
  useEffect(() => {
    if (!session || probe || installed) return;
    let done = false,
      timer: ReturnType<typeof setTimeout>;
    const ar = session.autoReboot;
    const isAuto = !!(ar?.sent && !ar.fallbackRequired);
    const fallbackAt = session.startedAt + (ar?.expectedTimeoutMs ?? 12000);
    const end = Date.now() + (isAuto ? 60000 : 30000);
    let detached = false;
    async function poll(s: Session) {
      try {
        if (isAuto && Date.now() >= fallbackAt) {
          setFallbackMode(true);
        }
        const resultDevices = parseRecoveryDevices(await station('recovery/devices'));
        if (done) return;
        const eligible = resultDevices.filter(directUsb);
        const match = matchController(eligible, s.device, {
          mode: 're-enumeration',
          allowNewDevice: isAuto && !!s.reported,
          baselineSerials: new Set(s.autoReboot?.baselineSerials ?? []),
        });
        if (match.state === 'ambiguous') {
          // Identical controllers: stop auto-probing and ask the operator to confirm
          // the exact physical port. Another identical board is never selected silently.
          setAmbiguousIdentity({
            candidates: match.candidates.flatMap((c) => { const d = parseRecoveryDevice(c); return d ? [d] : []; }),
            reason: match.reason,
          });
          return;
        }
        if (match.state === 'not-found') {
          detached = true;
          setSawDetach(true);
          if (Date.now() >= end) {
            setFallbackMode(true);
            throw Error(
              'Waiting for the selected serial number. If it changed in bootloader mode, unplug/replug manually or cancel and select that port directly.',
            );
          }
          timer = setTimeout(() => void poll(s), 500);
          return;
        }
        const d = parseRecoveryDevice(match.device);
        if (!d) {
          if (Date.now() >= end) {
            setFallbackMode(true);
            throw Error('Matched controller reported no usable USB identity. Select that port directly.');
          }
          timer = setTimeout(() => void poll(s), 500);
          return;
        }
        if (match.method === 'serial' && isAuto && !detached && d.path === s.autoReboot?.initialPort && Date.now() - s.startedAt < 900) {
          // Give USB CDC a brief window to detach after the reboot command before probing the port.
          timer = setTimeout(() => void poll(s), 450);
          return;
        }
        await probeChosenDevice(s, d, {
          allowReidentify: match.method === 'new-device',
          confirmIdentity: match.method === 'serial+topology',
        });
        return;
      } catch (e) {
        if (done) return;
        if (e instanceof ApiError && e.details?.recoveryRequired === 'radiolink') {
          warn(message(e));
          return;
        }
        if (Date.now() >= end) {
          setFallbackMode(true);
          warn(message(e) + ' Check USB bootloader mode and retry.');
          return;
        }
        timer = setTimeout(() => void poll(s), 600);
      }
    }
    void poll(session);
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [session?.id, probe, retry, installed]);
  async function prepare(load: () => Promise<Package>) {
    if (!probe || !session || !connected || blocked) return;
    warn('');
    approve(false);
    acceptChange(false);
    working('Downloading and checking the package…');
    try {
      const image = await load();
      if (!alive.current || active.current !== session.id) return;
      if (image.boardId !== probe.boardId || image.imageSize > probe.flashSize)
        throw Error('Board or image size mismatch.');
      working('Comparing firmware with installed flash…');
      const review = await post<Review>('recovery/inspect', {
        session: session.id,
        port: probe.port,
        boardId: probe.boardId,
        base64: image.base64,
        sha256: image.sha256,
        confirmBench: true,
        skipMatching: true,
        offerReinstall: true,
        version: image.version,
        family: image.family,
        stack: image.stack,
        ...(image.manufacturer ? { manufacturer: image.manufacturer } : {}),
        ...(image.hardwareRevision ? { hardwareRevision: image.hardwareRevision } : {}),
        ...(image.libraryPackageId ? { libraryPackageId: image.libraryPackageId } : {}),
        ...(image.model ? { target: image.model } : {}),
        ...(appSerialRef.current ? { applicationSerial: appSerialRef.current } : {}),
        ...(probe.radioLink && { radioLink: {
          model: image.model, releaseId: image.sha256, confirmModelAndBootloader: true,
          ...(image.legacy && { confirmLegacy: true }),
        } }),
      });
      if (!alive.current) {
        await cancel(session.id);
        return;
      }
      if (review.sha256 !== image.sha256) throw Error('Package changed during review.');
      if (review.crcVerified !== (review.alreadyInstalled === true))
        throw Error('Could not confirm the installed firmware. Identify the controller again.');
      if (!review.ticket || !Number.isFinite(review.expires)) throw Error('No installation authorization was issued.');
      tick(Date.now());
      setStage({ image, review, action: review.alreadyInstalled ? 'offer' : 'update' });
    } catch (e) {
      warn(message(e));
    } finally {
      working('');
    }
  }
  async function install() {
    if (
      !stage ||
      stage.action === 'offer' ||
      (stage.action === 'reinstall') !== stage.review.crcVerified ||
      !session ||
      !probe ||
      !approved ||
      blocked ||
      confirmChange ||
      executing.current ||
      !connected ||
      stage.review.expires <= Date.now()
    )
      return;
    executing.current = true;
    warn('');
    working('Installing firmware. Keep USB connected.');
    try {
      const result = await post<{
        crcVerified: boolean;
        externalVerified?: boolean;
        regionsVerified?: string[];
        boardId: number;
        installSessionId?: string;
      } & Partial<Restart>>('recovery/execute', {
        ticket: stage.review.ticket,
        confirmErase: true,
        confirmBackup: true,
        ...(stage.action === 'reinstall' && { confirmReinstall: true }),
        auth,
      });
      assertInstallResult(result, stage, probe.boardId);
      active.current = '';
      const { base64, ...image } = stage.image;
      finish({ serial: probe.serial,
        ...(appSerialRef.current && appSerialRef.current !== probe.serial ? { serialAliases: [appSerialRef.current] } : {}),
        started: result.verifiedAt ?? Date.now(), image, restart: result,
        installSessionId: result.installSessionId });
      // Bind the pre-update backup to this firmware installation session so
      // post-installation restoration requires the verified session + the
      // same physical controller (including same-version reinstalls).
      // Best-effort: the wizard also presents the session ID at restore time.
      if (result.installSessionId && session?.preUpdateBackupId && session.backupVehicleKey) {
        void vehicle(session.backupVehicleKey, 'parameters/backup-install-session', {
          backupId: session.preUpdateBackupId,
          installSessionId: result.installSessionId,
          auth,
        }).catch(() => undefined);
      }
      setStage(undefined);
    } catch (e) {
      setStage(undefined);
      approve(false);
      warn(
        'Installation result unconfirmed. ' +
          message(e) +
          ' Check the controller before starting another session. Use USB recovery if it does not start.',
      );
      setSession(undefined);
      identify(undefined);
      confirm('');
      if (!status.data?.busy) void cancel(session.id).catch(() => {});
      active.current = '';
    } finally {
      executing.current = false;
      working('');
    }
  }
  return (
    <div className="tools firmware-flow fw-wizard">
      <IncompleteInstallSessions />
      <FirmwareLibraryPanel />
      {!recovery && <FirmwareUpdateCheck controller={controller} />}
      <header className="firmware-heading">
        <h2>Firmware</h2>
        {!session && <button disabled={busy || !!controller} onClick={fpv}
          title={controller ? 'Disconnect the vehicle link first' : 'Open USB DFU updates and blank board recovery'}>
          Betaflight &amp; INAV{!controller && ' · DFU'}
        </button>}
        {!session && !controller && <button disabled={busy} onClick={dfuRecovery}
          title="Open STM32 DfuSe application, dual-bank and external-flash recovery">
          STM32 DFU recovery
        </button>}
        {!session && (
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={advanced}
              onChange={(e) => {
                expand(e.target.checked);
                recover(false);
              }}
            />{' '}
            Advanced
          </label>
        )}
      </header>
      <ol>
        {FIRMWARE_STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? 'step' : undefined}>
            {i + 1} · {s}
          </li>
        ))}
      </ol>
      {!session && (
        <>
          {(advanced || recovery || !controller) && (
            <div className="tool-row">
              <button disabled={busy} aria-pressed={recovery} onClick={() => recover(!recovery)}>
                USB recovery
              </button>
              {advanced && <button disabled={busy || vendor} onClick={manual}>
                Manual package tools
              </button>}
            </div>
          )}
          {advanced && !recovery && <PeripheralFirmware />}
          {advanced && !recovery && <BootloaderUpdate controller={controller} locked={busy} />}
          {advanced && !recovery && <SdcardFirmware controller={controller} locked={busy} />}
          {recovery && (
            <Section title="Recover a board that will not start">
              <p>ArduPilot, PX4 or RadioLink · Connect the serial bootloader by direct USB and select Identify controller below.</p>
              <p>Blank board or damaged Betaflight, INAV or ArduPilot image · Disconnect all vehicle links and use the board’s DFU boot procedure. Recovery automatically filters verified compatible packages by processor and flash layout.</p>
              <p>Missing PX4 or RadioLink bootloader · Use STM32 DFU recovery (PX4 &amp; CrossRace-Pro H743) or guided RadioLink HC32F4A0 manufacturer recovery.</p>
              <div className="tool-row">
                <button disabled={busy || !!controller || vendor} onClick={fpv}>Recover in USB DFU mode</button>
                <button disabled={busy || !!controller} onClick={bootloader}>PX4 &amp; RadioLink bootloader recovery</button>
              </div>
            </Section>
          )}
          {restored && !session && (
            <Section title={restored.stack === 'radiolink' ? 'Restored RadioLink bootloader ready' : 'Restored PX4 bootloader ready'}>
              <p role="status">
                Bootloader recovered for <strong>{restored.model}</strong> (board ID {restored.expectedBoardId}) on{' '}
                <code>{restored.device.path}</code> · USB serial <code>{restored.device.serialNumber}</code>.
                {restored.firmwareTarget ? ` Expected firmware target: ${restored.firmwareTarget}.` : ''}
                {' '}Confirm the bench safety check below and click Identify controller to install{' '}
                {restored.stack === 'radiolink' ? 'official RadioLink' : 'PX4'} firmware.
              </p>
            </Section>
          )}
          <ControllerBackup
            controller={controller}
            identity={controller?.identity}
            backups={backups}
            locked={busy}
            discovery={discovery}
          />
          <Section title={vendor ? 'RadioLink ' + (restoredRadioLinkModel || hint.radioLink) : hint.target?.name || 'Flight controller'}>
            {ports.length > 0 && (
              <label>
                Direct USB device
                <select
                  disabled={busy}
                  value={device ? keyOf(device) : ''}
                  onChange={(e) => {
                    select(e.target.value);
                    confirm('');
                    warn('');
                  }}
                >
                  <option value="">Select a controller</option>
                  {ports.map((d) => (
                    <option key={keyOf(d)} value={keyOf(d)}>
                      {describeDeviceIdentity(d)}
                      {duplicatedSerials.has(d.serialNumber) ? ' · ⚠ same serial as another controller' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {device && duplicatedSerials.has(device.serialNumber) && (
              <p role="alert">
                Multiple controllers report USB serial {device.serialNumber}. You are selecting this exact port:{' '}
                {describeDeviceIdentity(device)}. Disconnect the others if unsure — the other identical controller
                will not be touched.
              </p>
            )}
            {restriction ? (
              <p role="alert">{restriction}</p>
            ) : device ? (
              <>
                <p>{vendor ? 'RadioLink detected. Only matching manufacturer firmware will be offered.' :
                  'USB device detected. Identify the board before choosing firmware.'}</p>
                <label className="fw-check">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={confirmed === keyOf(device)}
                    onChange={(e) => confirm(e.target.checked ? keyOf(device) : '')}
                  />
                  Direct USB, battery disconnected and propellers removed
                </label>
                {backupFailed && (
                  <>
                    <p role="alert">
                      Automatic configuration backup could not be captured ({backupFailed}). The running
                      controller's complete configuration has not been stored, so restoration after this
                      update may be impossible.
                    </p>
                    <label className="fw-check">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={backupAck}
                        onChange={(e) => setBackupAck(e.target.checked)}
                      />
                      Continue without a configuration backup for this update
                    </label>
                  </>
                )}
                {live && live.identity.trusted && live.armed === false && (
                  <label className="fw-check">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={autoRebootEnabled}
                      onChange={(e) => setAutoRebootEnabled(e.target.checked)}
                    />
                    Reboot automatically into bootloader mode (uncheck for manual unplug/replug)
                  </label>
                )}
                {live && live.armed !== false && (
                  <p role="alert">Disarm the controller before entering bootloader mode.</p>
                )}
                <div className="tool-row">
                  <button
                    className="primary"
                    disabled={busy || confirmed !== keyOf(device) || !!(controller && controller.armed !== false) || (!!backupFailed && !backupAck)}
                    onClick={begin}
                  >
                    {autoRebootEnabled && live && live.identity.trusted && live.armed === false
                      ? 'Reboot & identify controller'
                      : 'Identify controller'}
                  </button>
                </div>
              </>
            ) : (
              <p>{ports.length ? 'Select a USB device.' : 'Connect your flight controller directly by USB.'}</p>
            )}
            {!hint.restriction && hint.boardId && !hint.target && <p>Board ID {hint.boardId} · Confirm model after identification</p>}
            {devices.error && <p role="alert">{devices.error}</p>}
            {!ports.length && !!devices.data?.devices.length && (
              <p>No eligible serial bootloader found. A direct USB connection with a serial number is required.</p>
            )}
          </Section>
        </>
      )}
      {timedOut && (
        <Section title="USB session expired">
          <p>Identify the board again before continuing.</p>
          <div>
            <button onClick={reset}>Start over</button>
          </div>
        </Section>
      )}
      {session && !timedOut && !probe && (
        <Section title={
          session.autoReboot?.sent && !fallbackMode
            ? 'Rebooting into bootloader mode'
            : 'Waiting for bootloader (manual fallback)'
        }>
          {session.autoReboot?.sent && !fallbackMode ? (
            <>
              <p role="status">
                {session.autoReboot.methodLabel ?? 'Bootloader reboot command'} sent
                {session.autoReboot.acknowledged ? ' and accepted.' : ' (awaiting USB reset).'}
                {' '}Telemetry link released.
              </p>
              <p role="status">
                {sawDetach
                  ? 'Controller detached from USB. Waiting for bootloader port to re-enumerate…'
                  : 'Waiting for controller to reset and re-enumerate on USB…'}
              </p>
            </>
          ) : (
            <>
              {session.autoReboot?.reason && <p role="status">{session.autoReboot.reason}</p>}
              <p>Unplug and reconnect the selected controller by USB now. Leave it connected once detected.</p>
            </>
          )}
          <p>
            {describeDeviceIdentity(session.device)}
          </p>
          {ambiguousIdentity && (
            <div role="alert">
              <p><strong>Controller identity needs confirmation.</strong> {ambiguousIdentity.reason}</p>
              {ambiguousIdentity.candidates.map((d) => (
                <label key={keyOf(d)} className="fw-check">
                  <input
                    type="radio"
                    name="ambiguous-controller"
                    checked={chosenPort === d.path}
                    onChange={() => { setChosenPort(d.path); setIdentityConfirmed(false); }}
                  />{' '}
                  {describeDeviceIdentity(d)}
                </label>
              ))}
              <label className="fw-check">
                <input
                  type="checkbox"
                  checked={identityConfirmed}
                  onChange={(e) => setIdentityConfirmed(e.target.checked)}
                />
                This is the same physical controller I started with (same USB port/topology). Continue with this
                exact port only.
              </label>
              <div className="tool-row">
                <button
                  className="primary"
                  disabled={busy || !identityConfirmed || !chosenPort}
                  onClick={() => {
                    const chosen = ambiguousIdentity.candidates.find((d) => d.path === chosenPort);
                    if (!chosen) return;
                    void (async () => {
                      try {
                        await probeChosenDevice(session, chosen, {
                          allowReidentify: chosen.serialNumber !== session.device.serialNumber,
                          confirmIdentity: true,
                        });
                      } catch (e) {
                        warn(message(e));
                      }
                    })();
                  }}
                >
                  Confirm this controller and identify
                </button>
              </div>
            </div>
          )}
          <div className="tool-row">
            <button onClick={stop} disabled={busy}>
              Cancel
            </button>
            {error && (
              <button
                onClick={() => {
                  warn('');
                  setAmbiguousIdentity(null);
                  setChosenPort('');
                  setIdentityConfirmed(false);
                  attempt(retry + 1);
                }}
                disabled={busy}
              >
                Retry identification
              </button>
            )}
          </div>
        </Section>
      )}
      {session && !timedOut && probe && step < 3 && (
        <>
          {session.currentVersion && (
            <p>
              Current firmware · {session.stack === 'px4' ? 'PX4' : 'ArduPilot'} {session.currentVersion}
            </p>
          )}
          <div className="fw-board">
            Board {probe.boardId} · {probe.port}{probe.portChanged && probe.previousPort ? ` (was ${probe.previousPort})` : ''} · USB {probe.serial}
            <small>
              Bootloader {probe.blRev} · {probe.flashSize.toLocaleString()} bytes
              {probe.reidentifiedBy === 'board-id-after-reboot' ? ' · Re-identified via matching board ID after USB reset' : ''}
            </small>
          </div>
          {blocked ? (
            <Section title="Firmware installation blocked">
              <p role="alert">{blocked}</p>
              <button onClick={stop} disabled={busy}>Close USB session</button>
            </Section>
          ) : !connected ? (
            <Section title="Controller disconnected">
              <p>Reconnect the same board or cancel and identify it again.</p>
              <div>
                <button disabled={busy} onClick={stop}>
                  Cancel
                </button>
              </div>
            </Section>
          ) : !stage && probe.radioLink ? (
            <RadioLinkPicker
              probe={probe.radioLink}
              initialFamily={session.family}
              busy={busy}
              stage={prepare}
              back={stop}
            />
          ) : !stage ? (
            <ReleasePicker
              probe={probe}
              stack={session.stack}
              initialFamily={session.family}
              busy={busy}
              stage={prepare}
              back={stop}
            />
          ) : stage.action === 'offer' ? (
            <Section title="Stored image matches">
              <strong>{stage.image.model} · {stage.image.family} · {stage.image.version}</strong>
              <p>The firmware checksum matches. Nothing was erased. Reconnect USB and check telemetry if you finish here.</p>
              <p>Reinstalling erases and rewrites this firmware. You’ll review it before erasing.</p>
              <div className="tool-row">
                <button disabled={busy} onClick={() => setStage(undefined)}>Back</button>
                <button className="primary" disabled={busy} onClick={stop}>Done without changes</button>
                {expired ? (
                  <button disabled={busy} onClick={() => prepare(async () => stage.image)}>Refresh review</button>
                ) : (
                  <button disabled={busy} onClick={() => setStage({ ...stage, action: 'reinstall' })}>
                    Reinstall same firmware
                  </button>
                )}
              </div>
            </Section>
          ) : (
            <Section title={stage.action === 'reinstall' ? 'Review firmware reinstall' : 'Review firmware installation'}>
              <strong>
                {stage.image.model} · {stage.image.family} · {stage.image.version}
              </strong>
              <p>
                {stage.image.channel} · {stage.review.imageSize.toLocaleString()} bytes{stage.review.externalSize ? " + " + stage.review.externalSize.toLocaleString() + " external bytes (both banks will be erased)" : ""} · {stage.image.integrity}
              </p>
              <p>{stage.action === 'reinstall'
                ? 'The stored image matches. Keep USB connected through the erase, rewrite and restart check.'
                : 'Board and flash capacity checked. The installed image differs.'}</p>
              {stage.image.legacy && <p role="alert">Older RadioLink release. Recheck settings and safety features after restart.</p>}
              {familyChange && (
                <label className="fw-check" role="alert">
                  <input type="checkbox" disabled={busy || expired} checked={changeAccepted}
                    onChange={e => acceptChange(e.target.checked)} />
                  I intend to change vehicle firmware from {currentFamily} to {stage.image.family}.
                  {probe.radioLink && ' Changing vehicle type resets RadioLink parameters.'}
                </label>
              )}
              <details>
                <summary>Package SHA-256</summary>
                <code>{stage.image.sha256}</code>
              </details>
              <label className="fw-check">
                <input
                  type="checkbox"
                  disabled={busy || expired}
                  checked={approved}
                  onChange={(e) => approve(e.target.checked)}
                />
                I verified the target and backed up available settings. Install will erase the current firmware.
              </label>
              <div className="tool-row">
                <button disabled={busy} onClick={stop}>
                  Cancel
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    setStage(stage.action === 'reinstall' ? { ...stage, action: 'offer' } : undefined);
                    approve(false);
                    acceptChange(false);
                    warn('');
                  }}
                >
                  Back
                </button>
                {expired ? (
                  <button disabled={busy} onClick={() => prepare(async () => stage.image)}>
                    Refresh review
                  </button>
                ) : (
                  <button className="primary" disabled={busy || !approved || !!confirmChange} onClick={install}>
                    {stage.action === 'reinstall' ? 'Erase and reinstall' : 'Erase and install'}
                  </button>
                )}
                <small>
                  {expired ? 'Review expired' : Math.ceil((stage.review.expires - now) / 1000) + ' s to confirm'}
                </small>
              </div>
            </Section>
          )}
        </>
      )}
      {(work || status.data?.busy) && (
        <Section title={work || 'Firmware operation in progress'}>
          <progress
            max={100}
            value={status.data?.busy ? status.data.progress?.progressPct : undefined}
            aria-label="Firmware installation"
          />
          {status.data?.busy && <p role="status">{status.data.progress?.message}</p>}
        </Section>
      )}
      {installed && (
        <Section title={reboot ? 'Controller restart check' : restartOverdue ? 'Restart unconfirmed' : 'Keep USB connected'}>
          {!reboot && <p role={installed.restart?.bootRequested === false ? 'alert' : 'status'}>
            {restartNotice(installed.restart)}
          </p>}
          <p role={restartOverdue ? 'alert' : 'status'}>
            {reboot?.message ??
              (restartOverdue
                ? 'No confirmed startup. Do not fly or repeat the flash. Check the USB connection and manufacturer recovery instructions.'
                : 'Write checksum matched. Waiting for the same controller to report its firmware version…')}
            {reboot?.kind === 'confirmed-exact' && !(backendVerified && backendVerified.sessionId === installed.installSessionId) &&
              ' Frontend telemetry check only — awaiting backend startup confirmation before this installation is reported successful.'}
          </p>
          {!reboot && discovery.data?.enabled === false && (
            <p role="alert">Enable USB auto-detection in Connections to verify the running version.</p>
          )}
          {backendVerified && backendVerified.sessionId === installed.installSessionId && (
            <p role="status">Backend startup verification confirmed ({FIRMWARE_VERIFICATION_LABELS[backendVerified.outcome]}){backendVerified.detail ? ` — ${backendVerified.detail}` : ''}. Installation record completed.</p>
          )}
          {backendUnverified && backendUnverified.sessionId === installed.installSessionId && (
            <p role="alert">
              Backend startup verification did not confirm completion ({FIRMWARE_VERIFICATION_LABELS[backendUnverified.outcome]}): {backendUnverified.detail || 'unconfirmed'}.
              The installation record remains incomplete and configuration restoration stays disabled.
            </p>
          )}
          {installed.installSessionId && !(backendVerified && backendVerified.sessionId === installed.installSessionId) && (
            <div className="tool-row">
              <button onClick={() => void verifyWithBackend(installed.installSessionId!).catch(() => undefined)}>
                Verify startup with backend
              </button>
              {/* Changed-serial resolution must be reachable even when the
                  frontend reboot check cannot confirm (it requires the
                  recorded serial): offer one explicit confirmation per
                  other detected serial; the backend still requires fresh
                  version/board evidence on that exact identity. */}
              {(() => {
                const candidates = serialConfirmCandidates(ports, installed);
                return candidates.map((c) => (
                  <button
                    key={c.path}
                    onClick={() => void verifyWithBackend(installed.installSessionId!, c.serialNumber).catch(() => undefined)}
                  >
                    Confirm serial {c.serialNumber} on {c.path} is this controller
                  </button>
                ));
              })()}
            </div>
          )}
          {(reboot || restartOverdue) && <div><button onClick={reset}>Close</button></div>}
        </Section>
      )}
      {installed && reboot?.kind === 'confirmed-exact' && backendVerified?.sessionId === installed.installSessionId && session && (
        <Section title="Configuration restoration">
          {restoreReport ? (
            <p role={restoreReport.complete ? 'status' : 'alert'}>
              Restoration {restoreReport.complete ? 'complete' : 'finished with failures'}: restored{' '}
              {restoreReport.counts?.restored ?? 0} · failed {restoreReport.counts?.failed ?? 0} · excluded{' '}
              {restoreReport.counts?.skippedExcluded ?? 0} · missing {restoreReport.counts?.skippedMissing ?? 0}.
              Safety backup {restoreReport.safetyBackupId}.
              {restoreReport.entries.filter((e) => e.status === 'failed').map((e) => (
                <span key={e.name}> Failed: {e.name} — {e.error}.</span>
              ))}
            </p>
          ) : restorePlan ? (
            <>
              <p>
                Backup firmware: {restorePlan.backupFirmwareVersion ?? 'unknown'} ({restorePlan.backupFamily ?? 'unknown'})
                {' '}· Current: {restorePlan.currentFirmwareVersion ?? 'unknown'} ({restorePlan.currentFamily ?? 'unknown'})
                {restorePlan.backupDeviceSerial ? ` · Controller serial ${restorePlan.backupDeviceSerial}` : ''}
              </p>
              <p role={restorePlan.compatible ? 'status' : 'alert'}>
                {restorePlan.compatible ? 'Backup is compatible with the installed firmware.' : 'Backup is not fully compatible.'}{' '}
                {restorePlan.note}
              </p>
              <p>
                Restorable: {restorePlan.counts?.restorable ?? 0} · Unchanged: {restorePlan.counts?.unchanged ?? 0} · Excluded:{' '}
                {restorePlan.counts?.excluded ?? 0} · Missing in current firmware: {restorePlan.counts?.['missing-in-current'] ?? 0}
              </p>
              {restorePlan.excluded.length > 0 && (
                <p>
                  Excluded (never written):{' '}
                  {restorePlan.excluded.map((e) => `${e.name} (${e.category}${e.reason ? ': ' + e.reason : ''})`).join('; ')}
                </p>
              )}
              <div style={{ maxHeight: 180, overflow: 'auto' }}>
                {restorePlan.entries
                  .filter((e) => e.status === 'restorable')
                  .map((e) => (
                    <label key={e.name} className="fw-check">
                      <input
                        type="checkbox"
                        checked={restoreSelected.includes(e.name)}
                        onChange={(ev) =>
                          setRestoreSelected((sel) =>
                            ev.target.checked ? [...sel, e.name] : sel.filter((n) => n !== e.name),
                          )
                        }
                      />{' '}
                      {e.name}: {e.currentValue} → {e.backupValue}
                    </label>
                  ))}
              </div>
              <label className="fw-check">
                <input
                  type="checkbox"
                  checked={restoreConfirmed}
                  onChange={(e) => setRestoreConfirmed(e.target.checked)}
                />
                Restore the selected parameters now. A safety backup is taken first and every value is read-back
                verified. Calibration, actuator/output, safety, identity and incompatible firmware-specific
                settings are excluded and never restored automatically.
              </label>
              <div className="tool-row">
                <button
                  className="primary"
                  disabled={busy || !restoreConfirmed || !restoreSelected.length || !auth}
                  onClick={() =>
                    backups.run(async () => {
                      const vk = controller?.identity.vehicleKey;
                      if (!vk) throw Error('Reconnect the controller so its parameters sync before restoring.');
                      const parsedReport = parseRestorationReport(await vehicle(vk, 'parameters/restore-apply', {
                        backupId: restorePlan.backupId,
                        selectedNames: restoreSelected,
                        revision: restorePlan.revision,
                        // The backup's own recorded serial (echoed by the
                        // preview), not the current bootloader-mode serial.
                        deviceSerial: restorePlan.backupDeviceSerial ?? session.device.serialNumber,
                        ...(installed.installSessionId ? { installSessionId: installed.installSessionId } : {}),
                        auth,
                      }));
                      if (!parsedReport.ok) throw Error('Restore response failed validation: ' + parsedReport.errors.join('; '));
                      const report = parsedReport.value;
                      setRestoreReport(report);
                      return report.complete
                        ? `Restored ${report.counts.restored} parameters, each read-back verified.`
                        : `Restore finished with ${report.counts.failed} failure(s).`;
                    })
                  }
                >
                  Apply guided restoration ({restoreSelected.length} selected)
                </button>
              </div>
            </>
          ) : restoreBlank ? (
            <>
              <p role="status">
                No previous configuration exists for this controller (serial {session.device.serialNumber}) — it
                starts from firmware defaults. If the board is blank or unresponsive, use guided recovery:
              </p>
              <div className="tool-row">
                <button onClick={dfuRecovery}>STM32 DFU recovery</button>
                <button onClick={bootloader}>Bootloader recovery</button>
              </div>
            </>
          ) : (
            <>
              <p>
                {session.preUpdateBackupId
                  ? 'A configuration backup was captured automatically before this update.'
                  : 'No automatic backup was captured for this session (no running vehicle was connected).'}
                {' '}Preview shows compatibility, parameter differences and excluded calibration/output/safety
                settings before anything is written.
              </p>
              <button
                disabled={busy || !controller}
                onClick={() =>
                  backups.run(async () => {
                    const vk = controller?.identity.vehicleKey;
                    if (!vk) throw Error('Reconnect the controller so its parameters sync before restoring.');
                    // Resolve the backup across ALL backend-verified
                    // identities of this controller (application serial
                    // captured before bootloader entry, bootloader serial,
                    // and the aliases recorded at startup verification):
                    // after a USB serial change, session.device carries
                    // the new bootloader-mode serial while the backup is
                    // stamped with the original application serial.
                    const aliasSerials = restoreAliasSerials({
                      appSerial: appSerialRef.current,
                      sessionSerial: session.device.serialNumber,
                      installed,
                    });
                    let backup: ParameterBackupSummary | undefined;
                    for (const serial of aliasSerials) {
                      const list: unknown = await vehicle(vk, `parameters/backups?deviceSerial=${encodeURIComponent(serial)}`);
                      backup = parseParameterBackups(list).find((b) =>
                        session.preUpdateBackupId ? b.backupId === session.preUpdateBackupId : true);
                      if (backup) break;
                    }
                    if (!backup && session.preUpdateBackupId) {
                      const list: unknown = await vehicle(vk, 'parameters/backups');
                      backup = parseParameterBackups(list).find((b) => b.backupId === session.preUpdateBackupId);
                    }
                    if (!backup?.backupId) {
                      setRestoreBlank(true);
                      return 'No previous configuration backup exists for this controller.';
                    }
                    const backupId = backup.backupId;
                    // Present the backup's OWN recorded serial: the backend
                    // identity gate compares it against the backup record
                    // and the verified install session's aliases.
                    const parsedPlan = parseRestorePlan(await vehicle(vk, 'parameters/restore-preview', {
                      backupId,
                      deviceSerial: backup.deviceSerial ?? aliasSerials[0],
                      ...(installed.installSessionId ? { installSessionId: installed.installSessionId } : {}),
                    }));
                    if (!parsedPlan.ok) throw Error('Restore preview failed validation: ' + parsedPlan.errors.join('; '));
                    const plan = parsedPlan.value;
                    setRestorePlan(plan);
                    setRestoreConfirmed(false);
                    setRestoreSelected(
                      plan.entries.filter((e) => e.status === 'restorable').map((e) => e.name),
                    );
                    return 'Restoration preview ready — review differences and exclusions before applying.';
                  })
                }
              >
                Preview guided restoration
              </button>
              {!controller && <p role="alert">Reconnect the updated controller and wait for parameter sync, then preview restoration.</p>}
            </>
          )}
        </Section>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
