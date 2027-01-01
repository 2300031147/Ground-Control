import React, { useState } from 'react';
import type { Vehicle } from '../../contracts.ts';
import { parseBootloaderUpdateResult } from '../../planning/firmwareContracts.ts';
import { auth, Section } from '../Tools.tsx';
import { post } from '../ReleasePicker.tsx';

const ARDUPILOT = 3;

export function BootloaderUpdate({ controller, locked }: { controller: Vehicle | null | undefined; locked: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const isArduPilot = controller?.identity.autopilotCode === ARDUPILOT;
  const blocked = !controller
    ? ''
    : !isArduPilot
      ? 'Bootloader update over MAVLink is available only for ArduPilot controllers. Use the PX4 or DFU bootloader recovery flow instead.'
      : controller.connectionStatus !== 'connected'
        ? 'Reconnect the controller link before updating its bootloader.'
        : !controller.identity.trusted
          ? 'Trust this controller identity before updating its bootloader.'
          : controller.armed !== false
            ? 'Disarm the controller before updating its bootloader.'
            : '';
  async function update() {
    if (!controller || blocked || !confirm) return;
    setBusy(true);
    setError('');
    setStatus('Sending bootloader update command…');
    try {
      const result = parseBootloaderUpdateResult(
        await post<unknown>('recovery/update-bootloader', {
          vehicleKey: controller.identity.vehicleKey,
          confirmBench: true,
          auth,
        }),
      );
      setStatus(
        result.acknowledged
          ? `Bootloader update accepted (${result.methodLabel}). The controller will restart; keep it powered until it reconnects.`
          : result.fallbackRequired
            ? `Bootloader update rejected${result.reason ? `: ${result.reason}` : ''}. Use USB recovery.`
            : `${result.reason ?? 'No acknowledgement received.'} ${result.note ?? ''}`.trim(),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section title="Update controller bootloader (ArduPilot)">
      <p>
        Asks the connected ArduPilot controller to rewrite its own bootloader over MAVLink
        (MAV_CMD_FLASH_BOOTLOADER) and restart. Keep the vehicle powered, disarmed and USB connected during the update.
      </p>
      {controller && (
        <>
          <label>
            <input
              type="checkbox"
              checked={confirm}
              disabled={busy || locked || !!blocked}
              onChange={(e) => setConfirm(e.target.checked)}
            />{' '}
            Confirm the controller is on the bench, disarmed and must stay powered.
          </label>
          <div className="tool-row">
            <button disabled={busy || locked || !!blocked || !confirm} onClick={update}>
              {busy ? 'Updating bootloader…' : 'Update bootloader'}
            </button>
          </div>
        </>
      )}
      {blocked && <p role="note">{blocked}</p>}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {!controller && <p>Connect a trusted, disarmed ArduPilot controller to update its bootloader.</p>}
    </Section>
  );
}
