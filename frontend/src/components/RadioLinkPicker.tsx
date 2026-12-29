import React, { useEffect, useState } from 'react';
import type { Package, RadioLinkModel, RadioLinkProbe, Release } from '../planning/firmwareUpdate.ts';
import { Section } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';

const names: Record<string, string> = {
  Copter: 'Multicopter', Plane: 'Airplane', Helicopter: 'Helicopter',
  Rover: 'Car or boat', Sub: 'Submarine', AntennaTracker: 'Antenna tracker',
};

export function RadioLinkPicker({ probe, initialFamily, busy, stage, back }: {
  probe: RadioLinkProbe;
  initialFamily: string;
  busy: boolean;
  stage: (load: () => Promise<Package>) => void;
  back: () => void;
}) {
  const [model, setModel] = useState<RadioLinkModel | ''>(probe.model ?? '');
  const [family, setFamily] = useState(initialFamily || probe.installed?.family || '');
  const [confirmed, confirm] = useState(false);
  const [list, setList] = useState<Release[]>();
  const [error, setError] = useState('');
  const [retry, reload] = useState(0);
  useEffect(() => {
    setList(undefined);
    setError('');
    if (!model) return;
    let stale = false;
    post<{ releases: Release[] }>('firmware/catalog', { stack: 'radiolink', boardId: 3, model })
      .then(({ releases }) => {
        if (stale) return;
        const options = releases.filter(r => r.model === model && r.channel === 'RadioLink');
        if (!options.length) throw Error('No reviewed RadioLink firmware is available for this model.');
        setList(options);
      })
      .catch(e => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [model, retry]);
  const selected = list?.find(r => r.model === model && r.family === family);
  async function download() {
    if (!confirmed || !selected || !model) throw Error('Check the CrossFlight label before continuing.');
    const pkg = await post<Package>('firmware/package', {
      stack: 'radiolink', model, boardId: 3, id: selected.id,
    });
    if (pkg.model !== model || pkg.sha256 !== selected.id || pkg.channel !== 'RadioLink' ||
        pkg.family !== family || pkg.version !== selected.version || pkg.stack !== 'ardupilot')
      throw Error('The downloaded package differs from the selected RadioLink release.');
    return pkg;
  }
  return (
    <Section title="RadioLink firmware">
      {probe.installed ? (
        <p>Installed image matches {probe.model} · {names[probe.installed.family]} {probe.installed.version}</p>
      ) : probe.model ? (
        <p>USB model · {probe.model}</p>
      ) : (
        <p>Both variants share a USB ID. Check the model printed on the case.</p>
      )}
      <fieldset disabled={busy} className="fw-fields">
        {!probe.model && (
          <label>
            Printed model
            <select value={model} onChange={e => {
              setModel(e.target.value as RadioLinkModel | '');
              confirm(false);
            }}>
              <option value="">Select the exact model</option>
              <option>CrossFlight</option>
              <option>CrossFlight-CE</option>
            </select>
          </label>
        )}
        {model && list && (
          <label>
            Vehicle firmware
            <select value={selected?.family ?? ''} onChange={e => setFamily(e.target.value)}>
              <option value="">Choose a vehicle</option>
              {list.filter(r => r.model === model).map(r => (
                <option key={r.id} value={r.family}>{names[r.family] ?? r.family} · {r.version}</option>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      {model && !list && !error && <p role="status">Loading RadioLink releases…</p>}
      {error && <p role="alert">{error} <button disabled={busy} onClick={() => reload(retry + 1)}>Retry</button></p>}
      {model && (
        <>
          <p>Use RadioLink’s updater first if bootloader compatibility is unknown. Changing vehicle type can reset settings.</p>
          {model === 'CrossFlight' && (
            <details>
              <summary>Check an older CrossFlight</summary>
              <p>RadioLink identifies standard update support by the d5a4c778 marker in its Mission Planner.
                If the marker is absent, follow RadioLink’s firmware and bootloader upgrade instructions first.
                Aerovhyn only writes the flight firmware.</p>
            </details>
          )}
          <label className="fw-check">
            <input type="checkbox" checked={confirmed} disabled={busy} onChange={e => confirm(e.target.checked)} />
            I checked the {model} label and confirmed the bootloader supports standard USB updates.
          </label>
        </>
      )}
      <div className="tool-row">
        <button disabled={busy} onClick={back}>Cancel</button>
        <button className="primary" disabled={busy || !selected || !confirmed}
          onClick={() => stage(download)}>Download and review</button>
      </div>
    </Section>
  );
}
