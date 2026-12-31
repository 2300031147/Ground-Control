import type { Fields, Vehicle } from '../contracts.ts';
import React from 'react';
import { auth, Section, vehicle, station, download, useRead, useTask } from './Tools.tsx';
import { currentReview, type InspectionReview } from '../planning/firmwareReview.ts';
import { restartNotice, type Device } from '../planning/firmwareUpdate.ts';
import { detectTarget, type FirmwareBoard } from '../planning/firmwareTargets.ts';
import { parseDiscoveryPorts } from '../planning/firmwareContracts.ts';

interface ControllerBackupProps {
  controller: Vehicle | null | undefined;
  identity?: Fields;
  backups: ReturnType<typeof useTask>;
  locked: boolean;
  discovery: ReturnType<typeof useRead>;
}

export function ControllerBackup({ controller, identity, backups, locked, discovery }: ControllerBackupProps) {
  const live = controller?.identity;
  const discoveryProblem =
    discovery.error ||
    discovery.data?.error ||
    parseDiscoveryPorts(discovery.data).find((p) => p.state === 'retry' || p.state === 'paused')?.detail;
  return (
    <Section
      title={
        live
          ? [live.firmwareFamily, live.firmwareVersion?.formatted, 'System ' + live.systemId]
              .filter(Boolean)
              .join(' · ')
          : 'No active controller'
      }
    >
      {live && (
        <button
          disabled={locked || controller.armed !== false}
          onClick={() =>
            backups.run(async () => {
              const id = live.vehicleKey;
              const setup = await vehicle(id, 'setup');
              if (!setup.indexed || setup.vehicle.firstSeenAtMs !== controller.firstSeenAtMs)
                throw Error('Sync parameters for this controller before backup.');
              const exported = await vehicle(id, 'parameters/export');
              if (!exported.text?.trim()) throw Error('No parameters available');
              download(id.replaceAll(':', '-') + '-before-update.param', exported.text);
              // Also store a firmware-version-stamped engine backup for guided restoration.
              await vehicle(id, 'parameters/backup', { label: 'before-update' });
              return 'Parameter backup saved (file download + engine backup for guided restore). Check the saved file before disconnecting.';
            })
          }
        >
          Download parameter backup
        </button>
      )}
      {backups.feedback}
      {!live && discoveryProblem && <p role="alert">{discoveryProblem}</p>}
      {!live && discovery.data?.enabled === false && (
        <p role="status">USB auto-detection is off. Enable it in Connections.</p>
      )}
      {!live && identity && (
        <p>
          Last connected controller · {identity.firmwareFamily} · System {identity.systemId}. Verify the USB board
          before installing.
        </p>
      )}
      <p>
        Remove propellers and maintain stable power. Disconnect telemetry and other flight links before USB
        inspection. Never flash through a radio.
      </p>
    </Section>
  );
}

interface BoardSelectorProps {
  detection: ReturnType<typeof detectTarget>;
  target: FirmwareBoard | null | undefined;
  board: string;
  candidates: readonly FirmwareBoard[];
  targetConflict: boolean;
  onBoard: (value: string) => void;
  onModel: (value: string) => void;
}

export function BoardSelector({
  detection,
  target,
  board,
  candidates,
  targetConflict,
  onBoard,
  onModel,
}: BoardSelectorProps) {
  return (
    <>
      {' '}
      {detection.conflict && (
        <p role="alert">Reported board ID and USB identity disagree. Reconnect the correct controller.</p>
      )}
      <label>
        {detection.target ? 'Detected board' : 'Select exact board'}
        <select
          value={target?.name ?? ''}
          disabled={detection.conflict || !!(detection.boardId && !detection.candidates.length)}
          onChange={(e) => onModel(e.target.value)}
        >
          <option value="">
            {detection.boardId ? 'Board ID ' + detection.boardId + ' · Confirm model' : 'Choose hardware'}
          </option>
          {candidates.map((b) => (
            <option value={b.name} key={b.id + ':' + b.name}>
              {b.name} · ID {b.id}
            </option>
          ))}
        </select>
      </label>
      {!detection.boardId && !target && (
        <details>
          <summary>Unlisted hardware</summary>
          <label>
            Board ID from manufacturer
            <input type="number" min="1" step="1" value={board} onChange={(e) => onBoard(e.target.value)} />
          </label>
        </details>
      )}
      {detection.boardId && !detection.target && (
        <p>Hardware ID {detection.boardId} needs an exact model check. No image has been chosen automatically.</p>
      )}
      {targetConflict && <p role="alert">Installation blocked until the hardware and package match.</p>}
    </>
  );
}

interface BootloaderCheckProps {
  linked: boolean;
  links: ReturnType<typeof useRead>;
  port: string;
  ports: Device[];
  device: Device | undefined;
  devices: ReturnType<typeof useRead>;
  secured: boolean;
  secure: (confirmed: boolean) => void;
  setPort: (value: string) => void;
  eligible: boolean;
  inspect: (compare: boolean) => void;
}

export function BootloaderCheck({
  linked,
  links,
  port,
  ports,
  device,
  devices,
  secured,
  secure,
  setPort,
  eligible,
  inspect,
}: BootloaderCheckProps) {
  return (
    <Section title="2 · Check USB bootloader">
      {linked && <p role="status">{links.error || 'Waiting for all vehicle connections to close.'}</p>}
      <label>
        Direct USB device
        <select
          value={port}
          onChange={(e) => {
            setPort(e.target.value);
            secure(false);
          }}
        >
          <option value="">Select bootloader port</option>
          {ports.map((d) => (
            <option key={d.path} value={d.path} disabled={!d.serialNumber || !d.vendorId}>
              {d.path} · {d.manufacturer} · {d.serialNumber || 'Missing USB serial'}
            </option>
          ))}
        </select>
      </label>
      {!ports.length && !devices.error && <p>No direct USB target detected. Radio adapters are excluded.</p>}
      {devices.error && <p role="alert">{devices.error}</p>}
      <label>
        <input
          type="checkbox"
          disabled={linked || !device}
          checked={secured}
          onChange={(e) => secure(e.target.checked)}
        />{' '}
        Direct USB bootloader, propellers removed and power secured
      </label>
      <div className="tool-row">
        <button disabled={!eligible} onClick={() => inspect(true)}>
          Compare installed CRC
        </button>
        <button disabled={!eligible} onClick={() => inspect(false)}>
          Inspect board and package
        </button>
      </div>
    </Section>
  );
}

interface EraseReviewProps {
  review: InspectionReview | null;
  device: Device | undefined;
  file: File | null;
  now: number;
  locked: boolean;
  run: ReturnType<typeof useTask>['run'];
  invalidate: () => void;
  /** Reports a completed write to the persistent parent, which owns the
   *  post-installation verification panel. This component unmounts when
   *  the review is invalidated, so it must not hold verification state. */
  onInstalled: (info: { started: number; installSessionId?: string }) => void;
}

export function EraseReview({ review, device, file, now, locked, run, invalidate, onInstalled }: EraseReviewProps) {
  const [backup, confirmBackup] = React.useState(false);
  if (!file || !review) return null;
  return (
    <Section title="3 · Review before erase">
      <p>
        {file.name} · Board {review.boardId} rev {review.boardRev} · {review.port} · USB {review.serial}
      </p>
      <p>
        {review.imageSize} bytes / {review.flashSize} bytes · Review expires in{' '}
        {Math.ceil((review.expires - now) / 1000)} s
      </p>
      <code>{review.sha256}</code>
      <label>
        <input type="checkbox" checked={backup} onChange={(e) => confirmBackup(e.target.checked)} /> I verified the
        target and completed the backup.
      </label>
      <div className="tool-row">
        <button
          disabled={locked}
          onClick={() => {
            invalidate();
            run(() => station('recovery/cancel', {}));
          }}
        >
          Discard review
        </button>
        <button
          disabled={!backup || locked}
          onClick={() =>
            run(async () => {
              if (
                !window.confirm(
                  'Erase board ' +
                    review.boardId +
                    ' (USB ' +
                    review.serial +
                    ') and install ' +
                    file.name +
                    '? Keep USB power connected until verification finishes.',
                )
              )
                return;
              if (!currentReview(review, device, Date.now()))
                throw Error('Review expired. Inspect the board again.');
              // Capture the start before programming: the rebooted vehicle
              // is first seen after this point, never before it.
              const started = Date.now();
              const result = await station('recovery/execute', {
                ticket: review.ticket,
                auth,
                confirmErase: true,
                confirmBackup: true,
              });
              if (!result.crcVerified) throw Error('Flash verification was not confirmed.');
              onInstalled({ started, installSessionId: result.installSessionId });
              return 'Write checksum matched. ' + restartNotice(result) +
                ' Startup verification below must confirm the running version before this install is complete.';
            })
          }
        >
          Erase and install
        </button>
      </div>
    </Section>
  );
}
