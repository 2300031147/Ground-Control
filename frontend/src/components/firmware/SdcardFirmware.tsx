import React, { useState } from 'react';
import type { Vehicle } from '../../contracts.ts';
import { parseSdcardFirmwareResult } from '../../planning/firmwareContracts.ts';
import { auth, base64, Section, vehicle } from '../Tools.tsx';

const ARDUPILOT = 3;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

export function SdcardFirmware({ controller, locked }: { controller: Vehicle | null | undefined; locked: boolean }) {
  const [image, setImage] = useState<File | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const isArduPilot = controller?.identity.autopilotCode === ARDUPILOT;
  const blocked = !controller
    ? ''
    : !isArduPilot
      ? 'SD-card firmware install is available only for ArduPilot controllers. Use the USB flows for PX4 or other firmware.'
      : controller.connectionStatus !== 'connected'
        ? 'Reconnect the controller link before installing firmware from the SD card.'
        : !controller.identity.trusted
          ? 'Trust this controller identity before installing firmware from the SD card.'
          : controller.armed !== false
            ? 'Disarm the controller before installing firmware from the SD card.'
            : '';
  async function upload() {
    if (!controller || blocked || !confirm || !image) return;
    setBusy(true);
    setError('');
    setStatus('Verifying the .abin image and uploading it to /ardupilot.abin…');
    try {
      if (image.size > MAX_IMAGE_BYTES) throw Error('Firmware image exceeds the 12 MiB SD-card install limit.');
      const result = parseSdcardFirmwareResult(
        await vehicle(controller.identity.vehicleKey, 'files/sdcard-firmware', {
          auth,
          imageBase64: await base64(image),
        }),
      );
      setStatus(
        `Uploaded ${Math.max(1, Math.round(result.bytes / 1024))} KiB to ${result.path} (MD5 ${result.md5}${result.gitVersion ? `, git ${result.gitVersion}` : ''}) and verified the readback. ` +
          'Power-cycle the controller (or send Reboot autopilot in Vehicle Lab) so its bootloader flashes the image on the next boot; it then renames the file to /ardupilot-flashed.abin.' +
          (result.previousFlashMarker ? '' : ' No earlier SD-card flash was found on this card: if the bootloader does not pick the file up, update the bootloader first.'),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section title="Install firmware from SD card (ArduPilot)">
      <p>
        Uploads an ArduPilot <code>.abin</code> image over MAVFTP to <code>/ardupilot.abin</code> on the SD card root and
        verifies the readback. The bootloader checks the image MD5 and flashes it on the next boot.
      </p>
      {controller && (
        <>
          <label>
            Firmware image (.abin){' '}
            <input
              type="file"
              accept=".abin"
              disabled={busy || locked || !!blocked}
              onChange={(e) => setImage(e.target.files?.[0] ?? null)}
            />
          </label>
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
            <button disabled={busy || locked || !!blocked || !confirm || !image} onClick={upload}>
              {busy ? 'Uploading to SD card…' : 'Install from SD card'}
            </button>
          </div>
        </>
      )}
      {blocked && <p role="note">{blocked}</p>}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {!controller && <p>Connect a trusted, disarmed ArduPilot controller to install firmware from its SD card.</p>}
    </Section>
  );
}
