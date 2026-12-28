import React, { useState } from 'react';
import type { Fields } from '../contracts.ts';
import { station, useRead, useTask } from './Tools.tsx';

export function PeripheralFirmware() {
  const [open, expand] = useState(false),
    [kind, choose] = useState('sik'),
    [path, select] = useState('');
  const [node, setNode] = useState(1),
    [self, setSelf] = useState(125),
    [model, setModel] = useState('');
  const [review, stage] = useState<Fields>(),
    [bench, secure] = useState(false),
    [backup, save] = useState(false);
  const { data: ports } = useRead(open ? 'serial-devices' : null, 3000);
  const { data: catalog, error } = useRead(open && kind === 'can' ? 'peripherals/models' : null);
  const { data: status } = useRead(open ? 'peripherals/status' : null, 1200);
  const { run, busy, feedback } = useTask();
  const device = ports?.devices?.find((p: Fields) => p.path === path);
  const target = {
    path,
    serial: device?.serialNumber,
    kind,
    confirmBench: bench,
    ...(kind === 'can' ? { model, node, self } : {}),
  };
  const identity = JSON.stringify(target);
  const locked = busy || status?.busy;
  return (
    <details onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>Peripheral firmware · SiK radio and DroneCAN</summary>
      {open && (
        <fieldset disabled={locked}>
          <p>
            Disconnect aircraft links. Use one isolated USB adapter. Keep stable power through verification.
          </p>
          <select
            aria-label="Peripheral family"
            value={kind}
            onChange={(e) => {
              choose(e.target.value);
              stage(undefined);
            }}
          >
            <option value="sik">SiK radio</option>
            <option value="can">DroneCAN · AP_Periph</option>
          </select>
          <select
            aria-label="Peripheral USB port"
            value={path}
            onChange={(e) => {
              select(e.target.value);
              stage(undefined);
            }}
          >
            <option value="">Choose adapter</option>
            {ports?.devices?.map((p: Fields) => (
              <option disabled={!p.serialNumber} key={p.path} value={p.path}>
                {p.path} · {p.serialNumber || 'Serial missing'}
              </option>
            ))}
          </select>
          {kind === 'sik' ? (
            <p>Connect an HM-TRP, RF50 or HB1060 radio in its bootloader mode at 115200 baud.</p>
          ) : (
            <>
              <p>
                Use an SLCAN adapter at 115200 baud on an isolated 1 Mbit/s bus. Use a static target ID and a
                free local ID.
              </p>
              <label>
                Node{' '}
                <input
                  type="number"
                  min={1}
                  max={127}
                  value={node}
                  onChange={(e) => setNode(e.target.valueAsNumber)}
                />
              </label>
              <label>
                Local ID{' '}
                <input
                  type="number"
                  min={1}
                  max={127}
                  value={self}
                  onChange={(e) => setSelf(e.target.valueAsNumber)}
                />
              </label>
              <select aria-label="AP_Periph board" value={model} onChange={(e) => setModel(e.target.value)}>
                <option value="">Select board</option>
                {catalog?.models?.map((m: string) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              {error && <p role="alert">{error}</p>}
            </>
          )}
          <label>
            <input type="checkbox" checked={bench} onChange={(e) => secure(e.target.checked)} /> Propulsion
            disconnected and peripheral isolated
          </label>
          <button
            disabled={!bench || !device?.serialNumber || (kind === 'can' && !model)}
            onClick={() =>
              run(async () => {
                save(false);
                stage(undefined);
                const result = await station('peripherals/review', target);
                stage({ ...result, target: identity });
              })
            }
          >
            Identify and check stable firmware
          </button>
          {review?.target === identity && (
            <>
              <p>
                {review.model} · {review.url}
              </p>
              <pre>{JSON.stringify(review.identity, null, 2)}</pre>
              <p style={{ overflowWrap: 'anywhere' }}>SHA-256 · {review.sha256}</p>
              <label>
                <input type="checkbox" checked={backup} onChange={(e) => save(e.target.checked)} /> Settings
                backed up and exact model checked
              </label>
              <button
                disabled={!backup || Date.now() >= review.expires}
                onClick={() =>
                  run(async () => {
                    if (
                      !confirm(
                        'Erase and install ' +
                          review.model +
                          ' on ' +
                          path +
                          '? Interrupting power may require hardware recovery.',
                      )
                    )
                      return;
                    stage(undefined);
                    const r = await station('peripherals/install', {
                      ticket: review.ticket,
                      confirmErase: true,
                      confirmBackup: true,
                    });
                    return r.message;
                  })
                }
              >
                Erase and install
              </button>
            </>
          )}
          <p role="status">
            {status?.phase} {status?.busy ? status.progress + '%' : ''}
          </p>
          {feedback}
        </fieldset>
      )}
    </details>
  );
}
