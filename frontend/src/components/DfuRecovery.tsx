import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';
import { DfuTransport, applicationPlan, digest } from '../planning/dfuse.ts';
import { station, useTask, base64 } from './Tools.tsx';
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
export default function DfuRecovery() {
  const [file, pick] = useState<File | null>(null),
    [hash, setHash] = useState(''),
    [stage, setStage] = useState<Fields | null>(null),
    [backup, setBackup] = useState<Fields | null | undefined>(null);
  const [progress, update] = useState(''),
    [confirmed, confirmBench] = useState(false);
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
              return Date.now() <= s.expires;
            },
            (pct: any) => update(pct === 100 ? 'Checking full readback…' : 'Programming ' + pct + '%'),
          );
        });
        update('Application readback verified. ' + restartNotice(restart) + ' Check startup and calibration.');
      } catch (e) {
        update('Recovery stopped. Check the board before rebooting.');
        throw e;
      }
    });
  return (
    <details>
      <summary>STM32 DfuSe application recovery · WebUSB</summary>
      <p>
        Experimental. Tested with a USB test double only. For standalone STM32 0483:df11 boards with matching
        single-region application images and complete flash sectors starting at or above 0x08020000. USB IDs cannot
        identify the airframe or board model. Confirm the exact board revision and memory map with the
        manufacturer. An incompatible image can disable the board.
      </p>
      <p>
        Disconnect propulsion and flight links, disable USB discovery and use stable power. Keep this tab open. The
        backup covers only the affected sectors. Save parameters separately.
      </p>
      {!navigator.usb ? (
        <p>WebUSB unavailable. Use a supported secure browser on localhost.</p>
      ) : (
        <fieldset disabled={busy}>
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
        </fieldset>
      )}
      <p role="status">{progress}</p>
      {feedback}
    </details>
  );
}
