import type { Fields, Vehicle } from '../contracts.ts';
import React, { useState, useEffect, useRef } from 'react';
import { boards, detectTarget } from '../planning/firmwareTargets.ts';
import { ControllerBackup, BoardSelector, BootloaderCheck, EraseReview } from './FirmwareSteps.tsx';
import { FirmwareLibrary } from './FirmwareLibrary.tsx';
import { PostInstallVerification } from './PostInstallVerification.tsx';
import { IncompleteInstallSessions } from './FirmwareLibraryPanel.tsx';
import { Section, station, useTask, useRead, base64, vehicle, auth } from './Tools.tsx';
import { directUsb, readyForInspection, currentReview, type InspectionReview } from '../planning/firmwareReview.ts';
import {
  isRecord, parseDiscoveryPorts, parseInspectionReview, parseParameterBackups,
  type FirmwareLibraryImage,
} from '../planning/firmwareContracts.ts';
import type { Device } from '../planning/firmwareUpdate.ts';

export interface ManualInstalledInfo {
  started: number;
  installSessionId?: string;
  serial: string;
  serialAliases?: string[];
  image: { stack: 'ardupilot' | 'px4'; version: string; family: string; channel: string; model: string; boardId: number };
}

const MANUAL_INSTALLED_STORAGE_KEY = 'aerovhyn.manualFirmware.installed.v1';
const MANUAL_INSTALLED_TTL_MS = 24 * 60 * 60 * 1000;

function loadStoredInstalled(): ManualInstalledInfo | null {
  try {
    const raw = localStorage.getItem(MANUAL_INSTALLED_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed.started !== 'number' || typeof parsed.serial !== 'string' || !isRecord(parsed.image))
      return null;
    const img = parsed.image;
    if (
      (img.stack !== 'ardupilot' && img.stack !== 'px4') ||
      typeof img.version !== 'string' || typeof img.family !== 'string' ||
      typeof img.channel !== 'string' || typeof img.model !== 'string' ||
      typeof img.boardId !== 'number'
    )
      return null;
    if (Date.now() - parsed.started > MANUAL_INSTALLED_TTL_MS) return null;
    return {
      started: parsed.started,
      serial: parsed.serial,
      ...(typeof parsed.installSessionId === 'string' ? { installSessionId: parsed.installSessionId } : {}),
      ...(Array.isArray(parsed.serialAliases)
        ? { serialAliases: parsed.serialAliases.filter((x): x is string => typeof x === 'string') }
        : {}),
      image: {
        stack: img.stack,
        version: img.version,
        family: img.family,
        channel: img.channel,
        model: img.model,
        boardId: img.boardId,
      },
    };
  } catch {
    return null;
  }
}

function storeInstalled(info: ManualInstalledInfo | null) {
  try {
    if (info) localStorage.setItem(MANUAL_INSTALLED_STORAGE_KEY, JSON.stringify(info));
    else localStorage.removeItem(MANUAL_INSTALLED_STORAGE_KEY);
  } catch {
    // Storage unavailable (private mode): in-memory state still works.
  }
}

export default function ManualFirmware({ controller }: { controller: Vehicle | null | undefined }) {
  // Retain the package through the deliberate disconnect into bootloader mode.
  // A different vehicle session remounts the complete workflow, including async feedback.
  const [last, setLast] = useState<Fields | null>(null);
  // Post-installation verification state is owned here, ABOVE the keyed
  // FirmwareSession below, and persisted to localStorage: the session
  // remounts whenever the reconnected vehicle produces a new firstSeenAtMs,
  // and verification must survive that (and even a full page reload) with
  // the exact reviewed-package metadata and install session id intact.
  const [installed, setInstalled] = useState<ManualInstalledInfo | null>(loadStoredInstalled);
  const changeInstalled = (next: ManualInstalledInfo | null) => {
    setInstalled(next);
    storeInstalled(next);
  };
  // Capture the controller's APPLICATION-mode USB serial while it is still
  // connected (before bootloader entry changes it): join discovery ports
  // (path + linkId) with recovery devices (path + serialNumber), persist
  // per link, and hand it to inspection so the install session records
  // both USB identities from the start.
  const discoveryOuter = useRead('usb', 2500);
  const devicesOuter = useRead('recovery/devices', 2500);
  const appSerialByLink = useRef(new Map<string, string>());
  useEffect(() => {
    const devs: Device[] = devicesOuter.data?.devices ?? [];
    for (const p of parseDiscoveryPorts(discoveryOuter.data)) {
      if (!p.linkId || p.radio) continue;
      const serial = devs.find((d) => d.path === p.path)?.serialNumber;
      if (serial) appSerialByLink.current.set(p.linkId, serial);
    }
  }, [discoveryOuter.data, devicesOuter.data]);
  // Switching to a different vehicle invalidates previously captured
  // application serials (a different controller may share the same link).
  const prevVehicleKey = useRef<string | undefined>(undefined);
  useEffect(() => {
    const vk = controller?.identity.vehicleKey;
    if (vk && prevVehicleKey.current && vk !== prevVehicleKey.current) {
      appSerialByLink.current.clear();
    }
    if (vk) prevVehicleKey.current = vk;
  }, [controller?.identity.vehicleKey]);
  const session = controller ?? last;
  const id = session?.identity;
  const hw = id?.hardware;
  const key = [
    id?.vehicleKey,
    session?.firstSeenAtMs,
    id?.mavType,
    id?.firmwareFamily,
    hw?.apjBoardId,
    hw?.vendorId,
    hw?.productId,
  ].join('/');
  useEffect(() => {
    if (controller) setLast(controller);
  }, [controller]);
  return (
    <FirmwareSession
      key={key}
      controller={controller}
      identity={id}
      installed={installed}
      onInstalledChange={changeInstalled}
      applicationSerial={id?.linkId ? appSerialByLink.current.get(id.linkId) : undefined}
    />
  );
}

function FirmwareSession({ controller, identity, installed, onInstalledChange, applicationSerial }: {
  controller: Vehicle | null | undefined;
  identity: Fields;
  installed: ManualInstalledInfo | null;
  onInstalledChange: (next: ManualInstalledInfo | null) => void;
  applicationSerial?: string;
}) {
  const live = controller?.identity;
  const [chosen, chooseBoard] = useState('');
  const discovery = useRead('usb', 2500);
  const [mode, choose] = useState('Install / Update');
  const [advanced, setAdvanced] = useState(true);
  const [manual, setManual] = useState(false);
  const [board, setBoard] = useState('');
  const [file, pick] = useState<File | null>(null);
  const [hash, setHash] = useState('');
  const [port, setPort] = useState('');
  const [securedDevice, setSecuredDevice] = useState<string | null>(null);
  const [review, setReview] = useState<InspectionReview | null>(null);
  // Reviewed-package metadata captured from the catalog/library selection.
  // Kept separate from `report` so an offline package inspection (whose
  // manifest has no version/family) does not erase it before verification.
  const [pkgMeta, setPkgMeta] = useState<Fields>({});
  // Post-installation verification state is owned by the parent above the
  // remount key (and persisted), not here and not in EraseReview: the
  // review is invalidated as soon as the board leaves bootloader mode, and
  // this session remounts when the rebooted vehicle is first seen.
  const [now, tick] = useState(Date.now);
  const [report, show] = useState<Fields | null>(null);
  const [source, setSource] = useState('Stable releases');
  const { run, busy, feedback } = useTask();
  const backups = useTask();
  const devices = useRead('recovery/devices', 2000);
  const status = useRead('recovery/status', 1000);
  const links = useRead('vehicles', 2000);
  const linked =
    !!controller || !links.data || links.data.vehicles.some((v: Vehicle) => v.connectionStatus === 'connected');
  const ports = (devices.data?.devices ?? []).filter(directUsb);
  const solePort = !linked && ports.length === 1 ? ports[0]?.path : '';
  const selectedPort = ports.some((d: Fields) => d.path === port) ? port : solePort || '';
  const device = ports.find((d: Device) => d.path === selectedPort);
  const deviceKey =
    device && JSON.stringify([device.path, device.serialNumber, device.vendorId, device.productId]);
  const secured = Boolean(deviceKey && deviceKey === securedDevice);
  const secure = (confirmed: boolean) => setSecuredDevice(confirmed && deviceKey ? deviceKey : null);
  const autoPort = parseDiscoveryPorts(discovery.data).find((p) => !p.radio && p.linkId === live?.linkId);
  const attached = live ? ports.find((p: Device) => p.path === autoPort?.path) : device;
  const detection = detectTarget(identity, attached);
  const candidates = detection.candidates.length || detection.boardId ? detection.candidates : boards;
  const target = candidates.find((b) => b.name === chosen) ?? detection.target;
  const boardId = detection.boardId || target?.id || Number(board);
  const targetConflict =
    !!detection.restriction ||
    detection.conflict ||
    !!(!target && detection.candidates.length > 1) ||
    !!(report?.boardId && boardId && report.boardId !== boardId);
  const sha256 = hash.trim().toLowerCase();
  const eligible =
    !targetConflict && readyForInspection({ device, boardId, file, sha256, secured, connected: linked });
  const valid = eligible && currentReview(review, device, now);
  const locked = busy || backups.busy || status.data?.busy;
  function invalidate() {
    setReview(null);
  }
  function selectFile(next: File | null | undefined) {
    invalidate();
    pick(next ?? null);
    setHash('');
    setBoard('');
    show(null);
    setPkgMeta({});
    onInstalledChange(null);
  }
  useEffect(() => {
    if (!review) return;
    if (!valid) {
      invalidate();
      return;
    }
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [review, valid]);
  useEffect(() => {
    if (linked || !deviceKey || !secured) {
      secure(false);
      invalidate();
    }
  }, [linked, deviceKey, secured]);
  function packageFromLibrary(image: FirmwareLibraryImage, name: string) {
    const bytes = Uint8Array.from(atob(image.base64), (c) => c.charCodeAt(0));
    selectFile(new File([bytes], name));
    setBoard(image.boardId !== undefined ? String(image.boardId) : '');
    show({ boardId: image.boardId, sha256: image.sha256, description: name });
    setPkgMeta({
      ...(image.version ? { version: String(image.version) } : {}),
      ...(image.family ? { family: String(image.family) } : {}),
      ...(image.manufacturer ? { manufacturer: String(image.manufacturer) } : {}),
      ...(image.hardwareRevision ? { hardwareRevision: String(image.hardwareRevision) } : {}),
      // Selected-package identity: inspection expects these later, so
      // manual ArduPilot/PX4 switching records the package being installed
      // (never the previously installed firmware family as fallback).
      ...(image.stack ? { stack: String(image.stack) } : {}),
      ...(image.target ? { target: String(image.target) } : {}),
      ...(image.libraryPackageId ? { libraryPackageId: String(image.libraryPackageId) } : {}),
    });
    setHash(image.sha256);
    setSource('Downloaded');
  }
  function handleInstalled(info: { started: number; installSessionId?: string }) {
    if (!review) return;
    // Bind the pre-update backup (if one was captured in this session) to this
    // installation session so post-installation restoration requires the
    // verified session + physical controller, including same-version reinstalls.
    const vehicleKey = identity?.vehicleKey;
    if (vehicleKey && info.installSessionId) {
      void (async () => {
        try {
          const list: unknown = await vehicle(vehicleKey, 'parameters/backups');
          const backup = parseParameterBackups(list).find(
            (b) => b.label === 'before-update' && !b.installSessionId,
          );
          if (backup?.backupId) {
            await vehicle(vehicleKey, 'parameters/backup-install-session', {
              backupId: backup.backupId,
              installSessionId: info.installSessionId,
              auth,
            });
          }
        } catch { /* best-effort binding; restore-time checks still apply */ }
      })();
    }
    onInstalledChange({
      started: info.started,
      installSessionId: info.installSessionId,
      serial: String(review.serial ?? ''),
      ...(applicationSerial && applicationSerial !== String(review.serial ?? '') ? { serialAliases: [applicationSerial] } : {}),
      image: {
        stack: review.format === 'px4' ? 'px4' : 'ardupilot',
        version: typeof pkgMeta.version === 'string' ? pkgMeta.version : '',
        family: typeof pkgMeta.family === 'string' ? pkgMeta.family : '',
        channel: pkgMeta.version ? 'Library' : '',
        model: target?.name ?? '',
        boardId: Number(review.boardId ?? boardId ?? 0),
      },
    });
  }
  function inspect(compare: boolean) {
    invalidate();
    run(async () => {
      if (!file) throw Error('Select a firmware file.');
      // Prompt 6: the selected package's identity comes from validated
      // contents or trusted library metadata — never from the connected
      // controller's currently installed firmware family. A declared
      // stack that contradicts the inspected contents blocks inspection.
      const contentsStack = report?.format === 'apj' ? 'ardupilot' : report?.format === 'px4' ? 'px4' : undefined;
      if (typeof pkgMeta.stack === 'string' && contentsStack && pkgMeta.stack !== contentsStack) {
        throw Error(`Selected package metadata declares stack '${pkgMeta.stack}' but the inspected package contents are '${String(report?.format)}'. Resolve the conflict before inspecting the board.`);
      }
      const result = await station('recovery/inspect', {
        port: selectedPort,
        boardId,
        sha256,
        base64: await base64(file),
        confirmBench: secured,
        verifyInstalled: compare,
        // Reviewed-package identity, recorded on the persistent install
        // session so post-restart verification compares the exact package.
        // The stack is the SELECTED package's family (switching between
        // ArduPilot and PX4 must record the package being installed, not
        // the previously installed firmware): trusted library metadata,
        // else the format parsed from the inspected contents, else the
        // backend derives it from the contents themselves.
        ...(typeof pkgMeta.version === 'string' ? { version: pkgMeta.version } : {}),
        ...(typeof pkgMeta.family === 'string' ? { family: pkgMeta.family } : {}),
        ...(typeof pkgMeta.manufacturer === 'string' ? { manufacturer: pkgMeta.manufacturer } : {}),
        ...(typeof pkgMeta.hardwareRevision === 'string' ? { hardwareRevision: pkgMeta.hardwareRevision } : {}),
        ...(typeof pkgMeta.libraryPackageId === 'string' ? { libraryPackageId: pkgMeta.libraryPackageId } : {}),
        ...(typeof pkgMeta.target === 'string' ? { target: pkgMeta.target } : {}),
        ...(pkgMeta.stack === 'ardupilot' || pkgMeta.stack === 'px4' || pkgMeta.stack === 'radiolink'
          ? { stack: pkgMeta.stack }
          : contentsStack
            ? { stack: contentsStack }
            : {}),
        ...(applicationSerial ? { applicationSerial } : {}),
      });
      if (compare)
        return result.crcVerified
          ? 'Installed image matches the package CRC. No erase performed.'
          : 'Installed image differs. No erase performed.';
      tick(Date.now());
      const parsedReview = parseInspectionReview(result, {
        port: selectedPort,
        serial: device.serialNumber ?? '',
        productId: device.productId,
        vendorId: device.vendorId,
      });
      if (!parsedReview.ok) throw Error('Inspection response failed validation: ' + parsedReview.errors.join('; '));
      setReview(parsedReview.value);
      return 'Board inspection complete. No erase performed.';
    });
  }
  const chooseUsb = !linked && !file && ports.length > 1 && mode !== 'USB recovery';
  function nextStep() {
    if (detection.restriction) return detection.restriction;
    if (status.data?.busy) return status.data.progress?.message || 'Checking device…';
    if (valid) return 'Check the board and firmware before installing.';
    if (targetConflict) return 'Resolve the board model or package mismatch before continuing.';
    if (file) {
      if (!/^[a-f0-9]{64}$/.test(sha256) || (report?.sha256 && sha256 !== report.sha256))
        return 'Verify the package checksum before continuing.';
      if (linked) return 'Disconnect all vehicle links, then reconnect the board in USB bootloader mode.';
      if (!device) return 'Select the flight controller’s USB bootloader port.';
      return 'Confirm the USB device and inspect the board.';
    }
    if (live) return 'Back up your settings and choose firmware for the detected board.';
    if (device) return 'USB device detected. Verify the board model before choosing firmware.';
    if (ports.length > 1 && !linked) return 'Select the USB board to identify its firmware.';
    return 'Connect your flight controller directly by USB.';
  }
  return (
    <div className="tools firmware-flow">
      <IncompleteInstallSessions />
      <header className="firmware-heading">
        <h2>Manual firmware tools</h2>
        <label>
          <input
            type="checkbox"
            checked={advanced}
            disabled={locked || !!review || !!file}
            onChange={(e) => {
              setAdvanced(e.target.checked);
              if (!e.target.checked) {
                choose('Install / Update');
                setSource('Stable releases');
                setManual(false);
                secure(false);
              }
            }}
          />{' '}
          Advanced
        </label>
      </header>
      <div className="firmware-next">
        <progress
          aria-label="Firmware installation"
          value={status.data?.busy ? status.data.progress?.progressPct : 0}
          max={100}
        />
        <p role="status">{nextStep()}</p>
      </div>
      {chooseUsb && (
        <label>
          Direct USB device
          <select
            disabled={locked}
            value={selectedPort}
            onChange={(event) => {
              setPort(event.target.value);
              chooseBoard('');
              setBoard('');
              secure(false);
              invalidate();
            }}
          >
            <option value="">Select a board</option>
            {ports.map((d: Fields) => (
              <option key={d.path} value={d.path}>
                {d.path} · {d.serialNumber}
              </option>
            ))}
          </select>
        </label>
      )}
      {advanced && (
        <div className="setup-choices">
          {['Install / Update', 'USB recovery'].map((item) => (
            <button
              key={item}
              disabled={locked}
              aria-pressed={mode === item}
              onClick={() => {
                invalidate();
                secure(false);
                choose(item);
              }}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      <ControllerBackup
        controller={controller}
        identity={identity}
        backups={backups}
        locked={locked}
        discovery={discovery}
      />
      {!detection.restriction && <>
        {mode === 'USB recovery' && (
          <Section title="Recover a board that will not start">
            <p>
              Use a direct data cable and enter the board’s USB bootloader mode. If the serial bootloader is
              missing, use the board manufacturer’s bootloader repair procedure before returning here.
            </p>
          </Section>
        )}
        {advanced && !identity && mode !== 'USB recovery' && !manual && (
          <button className="btn-ghost" onClick={() => setManual(true)}>
            Choose hardware manually
          </button>
        )}
        {(identity || manual || device || file || mode === 'USB recovery') && (
          <fieldset disabled={locked || !!review}>
            {file && (
              <button
                type="button"
                onClick={() => {
                  selectFile(null);
                  if (source === 'Downloaded') setSource('Stable releases');
                }}
              >
                Change package
              </button>
            )}
            <Section title={file ? 'Selected package' : 'Choose firmware'}>
              {!file && (
                <>
                  {target && !targetConflict && detection.target ? (
                    <strong>{target.name}</strong>
                  ) : (
                    <BoardSelector
                      {...{ detection, target, board, candidates, targetConflict }}
                      onBoard={(value) => {
                        setBoard(value);
                        selectFile(null);
                      }}
                      onModel={(name: string) => {
                        chooseBoard(name);
                        setBoard('');
                        selectFile(null);
                        setSource('Stable releases');
                      }}
                    />
                  )}
                  {advanced && (
                    <div className="setup-choices">
                      {['Stable releases', 'Local file'].map((s) => (
                        <button
                          key={s}
                          aria-pressed={source === s}
                          onClick={() => {
                            selectFile(null);
                            setSource(s);
                          }}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                  {source === 'Stable releases' && !target && !boardId ? (
                    <p>Choose the exact board to see releases.</p>
                  ) : source === 'Stable releases' ? (
                    <FirmwareLibrary
                      key={[identity?.vehicleKey, target?.name, boardId, identity?.firmwareFamily].join('/')}
                      target={target}
                      stack={identity?.firmwareFamily}
                      family={detection.family}
                      boardId={targetConflict ? 0 : boardId}
                      onPackage={packageFromLibrary}
                    />
                  ) : source === 'Local file' ? (
                    <input
                      aria-label="Firmware package"
                      type="file"
                      accept=".px4,.apj"
                      onChange={(e) => selectFile(e.target.files?.[0])}
                    />
                  ) : null}
                </>
              )}
              {file && (
                <>
                  <strong>{file.name}</strong>
                  <details open>
                    <summary>Package verification</summary>
                    <button
                      onClick={() =>
                        run(async () => {
                          if (file.size > 8388608) throw Error('Maximum package size is 8 MB.');
                          show(null);
                          const result = await station('firmware/inspect', {
                            base64: await base64(file),
                            boardId: boardId || undefined,
                            sha256: sha256 || undefined,
                          });
                          // Adopt the identity parsed from the validated
                          // package contents (Prompt 6). A conflicting
                          // library-declared stack rejects the package
                          // instead of silently overriding either source.
                          const contentsStack =
                            result.format === 'apj' ? 'ardupilot' : result.format === 'px4' ? 'px4' : undefined;
                          if (contentsStack) {
                            if (typeof pkgMeta.stack === 'string' && pkgMeta.stack !== contentsStack) {
                              throw Error(`Selected package metadata declares stack '${pkgMeta.stack}' but the package contents are '${String(result.format)}'. Refusing this package.`);
                            }
                            setPkgMeta((prev) => ({ ...prev, stack: contentsStack }));
                          }
                          if (typeof result.boardId === 'number') setBoard(String(result.boardId));
                          show(result);
                          return 'Package inspected offline. Hardware has not been checked.';
                        })
                      }
                    >
                      Inspect package offline
                    </button>
                    {report && (
                      <p>
                        Package board ID {report.boardId} · {report.description}
                        <br />
                        File SHA-256
                        <br />
                        <code>{report.sha256}</code>
                      </p>
                    )}
                    <label>
                      Expected SHA-256 from a trusted independent source
                      <input
                        value={hash}
                        onChange={(e) => setHash(e.target.value)}
                        placeholder="64 hexadecimal characters"
                      />
                    </label>
                    {report && sha256 && sha256 !== report.sha256 && (
                      <p role="alert">Checksum does not match the package.</p>
                    )}
                  </details>
                </>
              )}
            </Section>
            {(file || mode === 'USB recovery') && (
              <BootloaderCheck
                {...{
                  linked,
                  links,
                  port: selectedPort,
                  ports,
                  device,
                  devices,
                  secured,
                  secure,
                  setPort,
                  eligible,
                  inspect,
                }}
              />
            )}
          </fieldset>
        )}
        {valid && !installed && (
          <EraseReview key={review?.ticket} {...{ review, device, file, now, locked, run, invalidate }} onInstalled={handleInstalled} />
        )}
        {installed && (
          <PostInstallVerification
            serial={installed.serial}
            serialAliases={installed.serialAliases}
            started={installed.started}
            installSessionId={installed.installSessionId}
            image={installed.image}
          />
        )}

        {status.error && <p role="alert">{status.error}</p>}
        {feedback}
      </>}
    </div>
  );
}
