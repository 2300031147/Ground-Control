import type { Fields, Vehicle } from '../contracts.ts';
import React, { useState, useEffect } from 'react';
import { boards, detectTarget } from '../planning/firmwareTargets.ts';
import { ControllerBackup, BoardSelector, BootloaderCheck, EraseReview } from './FirmwareSteps.tsx';
import { FirmwareLibrary } from './FirmwareLibrary.tsx';
import { IncompleteInstallSessions } from './FirmwareLibraryPanel.tsx';
import { Section, station, useTask, useRead, base64 } from './Tools.tsx';
import { directUsb, readyForInspection, currentReview } from '../planning/firmwareReview.ts';

export default function ManualFirmware({ controller }: { controller: Vehicle | null | undefined }) {
  // Retain the package through the deliberate disconnect into bootloader mode.
  // A different vehicle session remounts the complete workflow, including async feedback.
  const [last, setLast] = useState<Fields | null>(null);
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
  return <FirmwareSession key={key} controller={controller} identity={id} />;
}

function FirmwareSession({ controller, identity }: { controller: Vehicle | null | undefined; identity: Fields }) {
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
  const [securedDevice, setSecuredDevice] = useState<Fields | null>(null);
  const [review, setReview] = useState<Fields | null>(null);
  const [now, tick] = useState(Date.now);
  const [report, show] = useState<Fields | null>(null);
  const [source, setSource] = useState('Stable releases');
  const { run, busy, feedback } = useTask();
  const backups = useTask();
  const devices = useRead('recovery/devices', 2000);
  const status = useRead('recovery/status', 1000);
  const links = useRead('vehicles', 2000);
  const linked =
    !!controller || !links.data || links.data.vehicles.some((v: any) => v.connectionStatus === 'connected');
  const ports = (devices.data?.devices ?? []).filter(directUsb);
  const solePort = !linked && ports.length === 1 ? ports[0]?.path : '';
  const selectedPort = ports.some((d: Fields) => d.path === port) ? port : solePort || '';
  const device = ports.find((d: any) => d.path === selectedPort);
  const deviceKey =
    device && JSON.stringify([device.path, device.serialNumber, device.vendorId, device.productId]);
  const secured = Boolean(deviceKey && deviceKey === securedDevice);
  const secure = (confirmed: any) => setSecuredDevice(confirmed ? deviceKey : null);
  const autoPort = discovery.data?.ports.find((p: any) => !p.radio && p.linkId === live?.linkId);
  const attached = live ? ports.find((p: any) => p.path === autoPort?.path) : device;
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
  function selectFile(next: any) {
    invalidate();
    pick(next);
    setHash('');
    show(null);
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
  function packageFromLibrary(image: any, name: string) {
    const bytes = Uint8Array.from(atob(image.base64), (c) => c.charCodeAt(0));
    selectFile(new File([bytes], name));
    setBoard(String(image.boardId));
    show({ boardId: image.boardId, sha256: image.sha256, description: name });
    setHash(image.sha256);
    setSource('Downloaded');
  }
  function inspect(compare: any) {
    invalidate();
    run(async () => {
      if (!file) throw Error('Select a firmware file.');
      const result = await station('recovery/inspect', {
        port: selectedPort,
        boardId,
        sha256,
        base64: await base64(file),
        confirmBench: secured,
        verifyInstalled: compare,
      });
      if (compare)
        return result.crcVerified
          ? 'Installed image matches the package CRC. No erase performed.'
          : 'Installed image differs. No erase performed.';
      tick(Date.now());
      setReview({
        ...result,
        port: selectedPort,
        serial: device.serialNumber,
        productId: device.productId,
        vendorId: device.vendorId,
      });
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
        {valid && (
          <EraseReview key={review?.ticket} {...{ review, device, file, now, locked, run, invalidate, secure }} />
        )}

        {status.error && <p role="alert">{status.error}</p>}
        {feedback}
      </>}
    </div>
  );
}
