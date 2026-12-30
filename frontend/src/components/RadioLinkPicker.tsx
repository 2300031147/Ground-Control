import React, { useEffect, useState } from 'react';
import type { Package, RadioLinkModel, RadioLinkProbe, Release } from '../planning/firmwareUpdate.ts';
import { Section, base64 } from './Tools.tsx';
import { digest } from '../planning/dfuse.ts';
import { post } from './ReleasePicker.tsx';
import { LibraryPackagePicker, type LibraryPackageSummary } from './LibraryPackagePicker.tsx';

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
  const [releaseId, chooseRelease] = useState('');
  const [local, setLocal] = useState<File>();
  const [legacyConfirmed, confirmLegacy] = useState(false);
  const [list, setList] = useState<Release[]>();
  const [error, setError] = useState('');
  const [retry, reload] = useState(0);
  const [libraryPkg, setLibraryPkg] = useState<LibraryPackageSummary>();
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
  const available = list?.filter(r => r.model === model) ?? [];
  const versions = available.filter(r => r.family === family);
  const selected = releaseId ? versions.find(r => r.id === releaseId) : versions.find(r => !r.legacy);
  function resetRelease() {
    chooseRelease('');
    setLocal(undefined);
    setLibraryPkg(undefined);
    confirmLegacy(false);
    confirm(false);
  }
  async function download() {
    if (!confirmed || !model) throw Error('Check the RadioLink model before continuing.');
    if (libraryPkg) {
      const fam = libraryPkg.vehicleType ?? family;
      if (!fam) throw Error('Choose the vehicle firmware for the offline package.');
      const legacy = list?.find(r => r.id === libraryPkg.sha256)?.legacy ?? false;
      if (legacy && !legacyConfirmed) throw Error('Confirm the older release before continuing.');
      const data = await post<{ base64: string; package: { sha256: string } }>('firmware/library/package', {
        packageId: libraryPkg.packageId,
      });
      if (data.package.sha256 !== libraryPkg.sha256) {
        throw Error('Offline package integrity check failed. Refusing to use it.');
      }
      return {
        model, family: fam, boardId: 3, channel: 'RadioLink', stack: 'ardupilot' as const,
        version: libraryPkg.version, imageSize: libraryPkg.byteCount, legacy,
        sha256: libraryPkg.sha256, base64: data.base64,
        integrity: 'Offline library package (SHA-256 verified by engine)',
        libraryPackageId: libraryPkg.packageId,
        ...(libraryPkg.manufacturer ? { manufacturer: libraryPkg.manufacturer } : {}),
        ...(libraryPkg.hardwareRevision ? { hardwareRevision: libraryPkg.hardwareRevision } : {}),
      };
    }
    if (!selected) throw Error('Select a RadioLink release before continuing.');
    if (selected.legacy && !legacyConfirmed) throw Error('Confirm the older release before continuing.');
    if (local) {
      if (!/\.apj$/i.test(local.name) || local.size > 8 * 1024 * 1024 || !selected.size ||
          await digest(await local.arrayBuffer()) !== selected.id)
        throw Error('The file does not match the selected RadioLink model, vehicle and version. Check the download.');
      return {
        model, family, boardId: 3, channel: 'RadioLink', stack: 'ardupilot' as const,
        version: selected.version, imageSize: selected.size, legacy: selected.legacy,
        sha256: selected.id, base64: await base64(local), integrity: 'Local APJ matches the pinned RadioLink download',
      };
    }
    const pkg = await post<Package>('firmware/package', {
      stack: 'radiolink', model, boardId: 3, id: selected.id,
    });
    if (pkg.model !== model || pkg.sha256 !== selected.id || pkg.channel !== 'RadioLink' ||
        pkg.family !== family || pkg.version !== selected.version || pkg.stack !== 'ardupilot' ||
        !!pkg.legacy !== !!selected.legacy)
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
              resetRelease();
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
            <select value={selected?.family ?? ''} onChange={e => { setFamily(e.target.value); resetRelease(); }}>
              <option value="">Choose a vehicle</option>
              {available.filter(r => !r.legacy).map(r => (
                <option key={r.id} value={r.family}>{names[r.family] ?? r.family}{model !== 'CrossFlight' && ' · ' + r.version}</option>
              ))}
            </select>
          </label>
        )}
        {versions.length > 1 && (
          <label>
            Version
            <select value={selected?.id ?? ''} onChange={e => { resetRelease(); chooseRelease(e.target.value); }}>
              {versions.map(r => <option key={r.id} value={r.id}>
                {r.version} · {r.legacy ? 'Older release' : 'Current'}
              </option>)}
            </select>
          </label>
        )}
        {model && (
          <LibraryPackagePicker
            stack="radiolink"
            target={model}
            boardId={3}
            {...(family ? { vehicleType: family } : {})}
            disabled={busy}
            onUse={(pkg) => {
              setLibraryPkg(pkg);
              if (pkg.vehicleType) setFamily(pkg.vehicleType);
              setLocal(undefined);
              confirm(false);
            }}
          />
        )}
      </fieldset>
      {model && !list && !error && <p role="status">Loading RadioLink releases…</p>}
      {selected && (
        <details key={selected.id} open={!!local || undefined}>
          <summary>{local ? 'Local APJ · ' + local.name : 'Use a saved RadioLink APJ'}</summary>
          <p>Only the exact file for {model} · {names[family]} {selected.version} is accepted.</p>
          {!local && <input type="file" aria-label="Saved RadioLink APJ" disabled={busy} accept=".apj"
            onChange={e => { setLocal(e.target.files?.[0]); confirm(false); confirmLegacy(false); }} />}
          {local && <button disabled={busy} onClick={() => { setLocal(undefined); confirm(false); confirmLegacy(false); }}>
            Use online download
          </button>}
        </details>
      )}
      {error && <p role="alert">{error} <button disabled={busy} onClick={() => reload(retry + 1)}>Retry</button></p>}
      {model && (
        <>
          <p>Use RadioLink’s updater first if bootloader compatibility is unknown. Changing vehicle type can reset settings.</p>
          {(selected?.legacy || (libraryPkg && list?.find(r => r.id === libraryPkg.sha256)?.legacy)) && (
            <label className="fw-check" role="alert">
              <input type="checkbox" disabled={busy} checked={legacyConfirmed} onChange={e => confirmLegacy(e.target.checked)} />
              I chose {libraryPkg?.version ?? selected?.version}. Older firmware may change settings or lack newer features, including Remote ID.
            </label>
          )}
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
        <button className="primary" disabled={busy || !confirmed ||
          (libraryPkg
            ? !(libraryPkg.vehicleType || family) || (!!list?.find(r => r.id === libraryPkg.sha256)?.legacy && !legacyConfirmed)
            : !selected || (selected.legacy && !legacyConfirmed))}
          onClick={() => stage(download)}>{libraryPkg ? 'Use offline package and review' : local ? 'Check file and review' : 'Download and review'}</button>
      </div>
    </Section>
  );
}
