import {PeripheralFirmware} from './PeripheralFirmware.tsx';
import React, { useState, useRef, useEffect } from 'react';
import type { Vehicle } from '../contracts.ts';
import { detectTarget, firmwareRestriction, vehicleFamily } from '../planning/firmwareTargets.ts';
import { directUsb } from '../planning/firmwareReview.ts';
import {
  radioLinkMatches,
  restartNotice,
  rebootStatus,
  type AutoRebootInfo,
  type Device,
  type Package,
  type Review,
  type Probe,
  type Installed,
  type Stack,
} from '../planning/firmwareUpdate.ts';
import { ControllerBackup } from './FirmwareSteps.tsx';
import type { Restart } from '../planning/dfuse.ts';
import { Section, auth, useRead, useTask, station } from './Tools.tsx';
import ManualFirmware from './ManualFirmware.tsx';
import FpvFirmware from './FpvFirmware.tsx';
import BootloaderRecovery, { type RestoredBootloaderHandoff } from './BootloaderRecovery.tsx';
import { ReleasePicker, post } from './ReleasePicker.tsx';
import { RadioLinkPicker } from './RadioLinkPicker.tsx';
import './firmware.css';

interface Session {
  id: string;
  device: Device;
  reported?: number;
  stack: Stack;
  family: string;
  currentVersion?: string;
  radioLink: boolean;
  autoReboot?: AutoRebootInfo;
  startedAt: number;
}
type Stage = { image: Package; review: Review; action: 'offer' | 'reinstall' | 'update' };
const steps = ['Connect', 'Choose', 'Review', 'Install'];
const message = (e: unknown) => (e instanceof Error ? e.message : 'Operation failed');
const cancel = (session: string) => post('recovery/cancel', { session });
export default function Firmware({ controller }: { controller: Vehicle | null | undefined }) {
  const [mode, setMode] = useState<'guided' | 'manual' | 'fpv' | 'bootloader'>('guided');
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
    />
  );
}
function GuidedUpdate({ controller, restored, clearRestored, manual, fpv, bootloader }: {
  controller: Vehicle | null | undefined;
  restored?: RestoredBootloaderHandoff;
  clearRestored?: () => void;
  manual: () => void;
  fpv: () => void;
  bootloader: () => void;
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
  const [probe, identify] = useState<Probe>();
  const [stage, setStage] = useState<Stage>();
  const [installed, finish] = useState<Installed>();
  const [approved, approve] = useState(false);
  const [changeAccepted, acceptChange] = useState(false);
  const currentFamily = session?.family || probe?.radioLink?.installed?.family;
  const familyChange = stage && currentFamily && stage.image.stack === 'ardupilot' &&
    stage.image.family !== 'Custom' && currentFamily !== stage.image.family;
  const confirmChange = familyChange && !changeAccepted;
  const [work, working] = useState('');
  const [error, warn] = useState('');
  const [now, tick] = useState(Date.now);
  const [retry, attempt] = useState(0);
  const alive = useRef(false);
  const active = useRef('');
  const executing = useRef(false);
  const ports: Device[] = (devices.data?.devices ?? []).filter(directUsb);
  const keyOf = (d: Device) => JSON.stringify([d.path, d.vendorId, d.productId, d.serialNumber]);
  useEffect(() => {
    if (!restored) return;
    select(keyOf(restored.device));
    confirm('');
    warn('');
  }, [restored]);
  const device =
    ports.find((d) => keyOf(d) === selected) ?? (!selected && ports.length === 1 ? ports[0] : undefined);
  const linkedPath = discovery.data?.ports.find(
    (p: { linkId: string }) => p.linkId === controller?.identity.linkId,
  )?.path;
  const live = controller && linkedPath === device?.path ? controller : null;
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
  const blocked = probe?.radioLink
    ? (probe.boardId !== 3 || current?.firmwareModel === 'mini-pix' || current?.firmwareModel === 'conflict' ||
        !radioLinkMatches(current?.firmwareModel, probe.radioLink.model)
      ? 'RadioLink identity changed. Identify the controller again.' : null)
    : session?.radioLink ? 'RadioLink verification unavailable. Update the GCS or use RadioLink recovery.'
      : firmwareRestriction(probe?.boardId, current);
  const expired = stage && now >= stage.review.expires;
  const timedOut = session && !installed && status.data?.state === 'session expired' && !busy;
  const reboot =
    installed && rebootStatus(installed, ports, discovery.data?.ports ?? [], links.data?.vehicles ?? []);
  const restartOverdue = installed && !reboot && now - installed.started > 90000;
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
    working(canAutoReboot ? 'Sending reboot-to-bootloader and releasing USB…' : 'Releasing USB for identification…');
    try {
      const result = await post<{ session: string; autoReboot?: AutoRebootInfo }>('recovery/begin', {
        port: device.path,
        serial: device.serialNumber,
        confirmBench: true,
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
        startedAt: Date.now(),
      });
    } catch (e) {
      warn(message(e));
    } finally {
      working('');
    }
  }
  // Automatically detect USB re-enumeration (including COM/tty port changes) and probe the bootloader.
  // Preserves manual unplug/replug seamlessly if automatic reboot is unsupported, disabled, or times out.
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
        const result = (await station('recovery/devices')) as { devices: Device[] };
        if (done) return;
        const eligible = result.devices.filter(directUsb);
        let candidates = eligible.filter((d) => d.serialNumber === s.device.serialNumber);
        let allowReidentify = false;
        if (!candidates.length) {
          detached = true;
          setSawDetach(true);
          if (isAuto && s.reported) {
            const baseline = new Set(s.autoReboot?.baselineSerials ?? []);
            const newlyArrived = eligible.filter((d) => d.serialNumber && !baseline.has(d.serialNumber));
            if (newlyArrived.length === 1) {
              candidates = newlyArrived;
              allowReidentify = true;
            }
          }
        } else if (isAuto && !detached && candidates[0]?.path === s.autoReboot?.initialPort && Date.now() - s.startedAt < 900) {
          // Give USB CDC a brief window to detach after the reboot command before probing the port.
          timer = setTimeout(() => void poll(s), 450);
          return;
        }
        if (candidates.length !== 1) {
          if (Date.now() >= end) {
            setFallbackMode(true);
            throw Error(
              'Waiting for the selected serial number. If it changed in bootloader mode, unplug/replug manually or cancel and select that port directly.',
            );
          }
          timer = setTimeout(() => void poll(s), 500);
          return;
        }
        const d = candidates[0]!;
        const info = await post<Probe>('recovery/probe', {
          session: s.id,
          port: d.path,
          serial: d.serialNumber,
          confirmBench: true,
          ...(allowReidentify ? { allowReidentify: true } : {}),
        });
        if (done) return;
        if (s.reported && info.boardId !== s.reported) {
          warn('Bootloader and connected controller report different board IDs. Cancel and verify the device.');
          return;
        }
        if (allowReidentify && info.serial !== s.device.serialNumber) {
          setSession((prev) => (prev && prev.id === s.id ? { ...prev, device: d } : prev));
        }
        confirm(keyOf(d));
        identify(info);
        warn('');
        return;
      } catch (e) {
        if (done) return;
        if (message(e).includes('RadioLink recovery')) {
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
      } & Partial<Restart>>('recovery/execute', {
        ticket: stage.review.ticket,
        confirmErase: true,
        confirmBackup: true,
        ...(stage.action === 'reinstall' && { confirmReinstall: true }),
        auth,
      });
      if (
        !result.crcVerified ||
        result.boardId !== probe.boardId ||
        (!!stage.review.externalSize && result.externalVerified !== true)
      )
        throw Error('Complete internal and external flash verification was not confirmed.');
      active.current = '';
      const { base64, ...image } = stage.image;
      finish({ serial: probe.serial, started: result.verifiedAt ?? Date.now(), image, restart: result });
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
      <header className="firmware-heading">
        <h2>Firmware</h2>
        {!session && <button disabled={busy || !!controller} onClick={fpv}
          title={controller ? 'Disconnect the vehicle link first' : 'Open USB DFU updates and blank board recovery'}>
          Betaflight &amp; INAV{!controller && ' · DFU'}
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
        {steps.map((s, i) => (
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
                      {d.path} · {d.friendlyName ?? d.manufacturer} · {d.serialNumber}
                    </option>
                  ))}
                </select>
              </label>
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
                    disabled={busy || confirmed !== keyOf(device) || !!(controller && controller.armed !== false)}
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
            {session.device.path} · {session.device.serialNumber}
          </p>
          <div className="tool-row">
            <button onClick={stop} disabled={busy}>
              Cancel
            </button>
            {error && (
              <button
                onClick={() => {
                  warn('');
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
            {reboot ??
              (restartOverdue
                ? 'No confirmed startup. Do not fly or repeat the flash. Check the USB connection and manufacturer recovery instructions.'
                : 'Write checksum matched. Waiting for the same controller to report its firmware version…')}
          </p>
          {!reboot && discovery.data?.enabled === false && (
            <p role="alert">Enable USB auto-detection in Connections to verify the running version.</p>
          )}
          {(reboot || restartOverdue) && <div><button onClick={reset}>Close</button></div>}
        </Section>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
