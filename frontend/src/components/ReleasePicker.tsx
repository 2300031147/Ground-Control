import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api/gcsClient.ts';
import { optionsFor, type Release, type Stack, type Package, type Probe } from '../planning/firmwareUpdate.ts';
import { Section, base64 } from './Tools.tsx';
import { LibraryPackagePicker, type LibraryPackageSummary } from './LibraryPackagePicker.tsx';
export const post = <T,>(path: string, data: unknown) =>
  apiFetch<T>('/api/' + path, { method: 'POST', body: JSON.stringify(data) });
export function ReleasePicker({
  probe,
  stack,
  initialFamily,
  busy,
  stage,
  back,
}: {
  probe: Probe;
  stack: Stack;
  initialFamily: string;
  busy: boolean;
  stage: (load: () => Promise<Package>) => void;
  back: () => void;
}) {
  const [source, setSource] = useState<Stack | 'file'>(stack);
  const [channel, setChannel] = useState('Stable');
  const [family, setFamily] = useState(initialFamily);
  const [model, setModel] = useState('');
  const [id, setId] = useState('');
  const [list, setList] = useState<Release[]>();
  const [problem, setProblem] = useState('');
  const [retry, setRetry] = useState(0);
  const [file, setFile] = useState<File>();
  const [sha, setSha] = useState('');
  const { boardId, flashSize } = probe;
  useEffect(() => {
    let mounted = true;
    setList(undefined);
    setProblem('');
    if (source !== 'file')
      void post<{ releases: Release[] }>('firmware/catalog', { stack: source, boardId, refresh: retry > 0 })
        .then((data) => {
          if (mounted) setList(data.releases);
        })
        .catch((e) => {
          if (mounted) setProblem(e.message);
        });
    return () => {
      mounted = false;
    };
  }, [source, boardId, retry]);
  const { families, vehicle, models, variant, versions } = optionsFor(list ?? [], channel, source === 'px4' ? 'PX4' : family, model);
  const selected = versions.find((r) => r.id === id) ?? (versions.length === 1 ? versions[0] : undefined);
  const tooLarge = !!selected?.size && selected.size > flashSize;
  const local = source === 'file';
  async function load() {
    if (!local) return post<Package>('firmware/package', { stack: source, boardId, id: selected!.id });
    const payload = { boardId, base64: await base64(file!), sha256: sha.toLowerCase() };
    const report = await post<{ format: string; imageSize: number; digestChecked: boolean }>(
      'firmware/inspect',
      payload,
    );
    if (!report.digestChecked || !['px4', 'apj'].includes(report.format))
      throw Error('Unsupported or unverified package.');
    return {
      ...payload,
      model: file!.name,
      channel: 'Local file',
      stack: report.format === 'px4' ? ('px4' as const) : ('ardupilot' as const),
      family: 'Custom',
      version: 'Custom',
      integrity: 'Provided SHA-256 verified',
      imageSize: report.imageSize,
    };
  }
  return (
    <Section title="Choose firmware">
      <fieldset disabled={busy} className="fw-fields">
        <label>
          Flight stack
          <select
            value={source}
            onChange={(e) => {
              setSource(e.target.value as Stack | 'file');
              setList(undefined);
              setId('');
              setModel('');
              setChannel('Stable');
            }}
          >
            <option value="ardupilot">ArduPilot</option>
            <option value="px4">PX4</option>
            <option value="file">Local file</option>
          </select>
        </label>
        {local ? (
          <>
            <label>
              Firmware package
              <input
                type="file"
                accept=".apj,.px4"
                onChange={(e) => {
                  setFile(e.target.files?.[0]);
                  setSha('');
                }}
              />
            </label>
            <label>
              Expected SHA-256 from a trusted source
              <input value={sha} onChange={(e) => setSha(e.target.value.trim())} />
            </label>
          </>
        ) : (
          <>
            <label>
              Release
              <select
                value={channel}
                onChange={(e) => {
                  setChannel(e.target.value);
                  setId('');
                }}
              >
                {['Stable', 'Previous', 'Beta', 'Development'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {problem ? (
              <div role="alert">
                {problem} <button onClick={() => setRetry(retry + 1)}>Retry</button>
              </div>
            ) : !list ? (
              <p role="status">Finding compatible releases…</p>
            ) : !families.length ? (
              <p role="alert">
                No {channel.toLowerCase()} builds listed for board {boardId}. Choose another release, flight stack
                or local file.
              </p>
            ) : (
              <>
                {source === 'ardupilot' && family && !vehicle && (
                  <p role="alert">No {family} firmware in this release. Choose a different release or vehicle.</p>
                )}
                {source === 'ardupilot' && (
                  <label>
                    Vehicle
                    <select
                      value={vehicle}
                      onChange={(e) => {
                        setFamily(e.target.value);
                        setId('');
                        setModel('');
                      }}
                    >
                      <option value="">Choose vehicle</option>
                      {families.map((f) => (
                        <option key={f}>{f}</option>
                      ))}
                    </select>
                  </label>
                )}
                {vehicle && (
                  <label>
                    Hardware variant
                    <select
                      value={variant}
                      onChange={(e) => {
                        setModel(e.target.value);
                        setId('');
                      }}
                    >
                      <option value="">Confirm exact model</option>
                      {models.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                )}
                {variant && (
                  <label>
                    Version
                    <select value={selected?.id ?? ''} onChange={(e) => setId(e.target.value)}>
                      <option value="">Choose version</option>
                      {versions.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.version}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
          </>
        )}
      </fieldset>
      {!local && selected?.downgradeWarning && (
        <p role="alert">{selected.downgradeWarning}</p>
      )}
      {!local && selected?.publishedAtMs !== undefined && (
        <p>Published {new Date(selected.publishedAtMs).toLocaleDateString()}</p>
      )}
      {!local && channel !== 'Stable' && !selected?.downgradeWarning && (
        <p role="alert">
          {channel === 'Previous'
            ? 'Check parameter compatibility before downgrading.'
            : 'Pre-release build. Use for bench testing only.'}
        </p>
      )}
      {!local && (model || boardId > 0) && (
        <LibraryPackagePicker
          stack={source}
          target={model}
          boardId={boardId}
          {...(source === 'ardupilot' && family ? { vehicleType: family } : {})}
          disabled={busy}
          onUse={(pkg: LibraryPackageSummary) =>
            stage(async () => {
              if (pkg.boardId !== undefined && pkg.boardId !== boardId) {
                throw Error('Cached package board ID differs from the connected controller. Refusing to use it.');
              }
              const data = await post<{ base64: string; package: { sha256: string } }>('firmware/library/package', {
                packageId: pkg.packageId,
              });
              return {
                base64: data.base64,
                sha256: data.package.sha256,
                integrity: 'Offline library package (SHA-256 verified by engine)',
                imageSize: pkg.byteCount,
                stack: source,
                version: pkg.version,
                family: pkg.vehicleType ?? (source === 'ardupilot' ? family : 'PX4'),
                channel: 'Offline library',
                model: pkg.target,
                boardId: pkg.boardId ?? boardId,
                libraryPackageId: pkg.packageId,
                ...(pkg.manufacturer ? { manufacturer: pkg.manufacturer } : {}),
                ...(pkg.hardwareRevision ? { hardwareRevision: pkg.hardwareRevision } : {}),
              };
            })
          }
        />
      )}
      {tooLarge && <p role="alert">The selected image exceeds the detected flash capacity.</p>}
      <div className="tool-row">
        <button disabled={busy} onClick={back}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={
            busy ||
            (local
              ? !file ||
                !file.size ||
                file.size > 8388608 ||
                !/\.(px4|apj)$/i.test(file.name) ||
                !/^[a-f0-9]{64}$/i.test(sha)
              : !selected || tooLarge)
          }
          onClick={() => stage(load)}
        >
          Continue
        </button>
        {!local && list && (
          <button
            disabled={busy}
            onClick={() => {
              setList(undefined);
              setId('');
              setRetry(retry + 1);
            }}
          >
            Reload catalog
          </button>
        )}
      </div>
    </Section>
  );
}
