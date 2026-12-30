import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';
import { Fields as FieldEditor, Section, station, useTask, download } from './Tools.tsx';
import { px4Target } from '../planning/firmwareTargets.ts';
import { compatibleLibraryQuery, libraryPackageMetaLabel } from '../planning/firmwareLibrary.ts';
interface FirmwareLibraryProps {
  boardId: any;
  onPackage: (image: Fields, filename: string) => void;
  target: any;
  family: string;
  stack: any;
}

export function FirmwareLibrary({ boardId, onPackage, target, family, stack }: FirmwareLibraryProps) {
  const [catalog, load] = useState<Fields | null>(null),
    [file, select] = useState('');
  const [legacy, edit] = useState({ file: '', sha256: '' });
  const [model, set] = useState({
    family: target && !target.families.includes(family) ? '' : family || '',
    board: target?.name || '',
  });
  const [px4, setPx4] = useState(stack === 'px4');
  const [version, setVersion] = useState(''),
    [release, setRelease] = useState('');
  const { run, busy, feedback } = useTask();
  // Offline library (Prompt 14): cached packages for this board/stack, verified by
  // the engine (SHA-256) before use — works without network.
  const [offlinePkgs, setOfflinePkgs] = useState<Fields[]>([]);
  const [offlineId, setOfflineId] = useState('');
  React.useEffect(() => {
    const libraryStack = px4 ? 'px4' : 'ardupilot';
    const libraryTarget = px4 ? target?.name : model.board;
    if (!libraryTarget) { setOfflinePkgs([]); return; }
    let stale = false;
    // Automatic suggestion: as soon as a controller is identified, offer the
    // locally cached packages compatible with its board (and vehicle type),
    // exact hardware-metadata matches ranked first by the engine.
    const query = compatibleLibraryQuery({
      stack: libraryStack,
      target: libraryTarget,
      ...(boardId > 0 ? { boardId } : {}),
      ...(!px4 && model.family ? { vehicleType: model.family } : {}),
    });
    station(`firmware/library/compatible?${query}`)
      .then((res: any) => { if (!stale) setOfflinePkgs(res?.packages ?? []); })
      .catch(() => { if (!stale) setOfflinePkgs([]); });
    return () => { stale = true; };
  }, [px4, target?.name, model.board, boardId, model.family]);
  const live = React.useRef(true);
  React.useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  return (
    <Section title="">
      {offlinePkgs.length > 0 && (
        <div className="tool-row">
          <label>
            Compatible locally available firmware (offline library)
            <select value={offlineId} disabled={busy} onChange={(e) => setOfflineId(e.target.value)}>
              <option value="">Select cached package</option>
              {offlinePkgs.map((p: any) => (
                <option key={p.packageId} value={p.packageId}>
                  {p.version} · {p.fileName}
                  {libraryPackageMetaLabel(p) ? ` · ${libraryPackageMetaLabel(p)}` : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy || !offlineId || !(boardId > 0)}
            onClick={() =>
              run(async () => {
                const data = await station('firmware/library/package', { packageId: offlineId });
                if (data.package.boardId !== undefined && data.package.boardId !== boardId)
                  throw Error('Cached package board ID differs from the connected controller. Refusing to use it.');
                if (!live.current) return;
                onPackage(
                  {
                    base64: data.base64, boardId, sha256: data.package.sha256,
                    version: data.package.version, family: data.package.vehicleType,
                    manufacturer: data.package.manufacturer, hardwareRevision: data.package.hardwareRevision,
                  },
                  data.package.fileName,
                );
                return { source: 'offline library (SHA-256 verified)', boardId, sha256: data.package.sha256 };
              })
            }
          >
            Use offline package
          </button>
        </div>
      )}
      <label>
        Firmware
        <select
          value={px4 ? 'PX4' : 'ArduPilot'}
          disabled={busy}
          onChange={(e) => setPx4(e.target.value === 'PX4')}
        >
          <option>ArduPilot</option>
          <option>PX4</option>
        </select>
      </label>
      {!px4 ? (
        <>
          <label>
            Vehicle
            <select
              disabled={busy}
              value={model.family}
              onChange={(e) => set({ ...model, family: e.target.value })}
            >
              <option value="">Select vehicle type</option>
              {(target?.families ?? ['Copter', 'Plane', 'Rover', 'Sub', 'Helicopter', 'AntennaTracker']).map(
                (value: any) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </label>
          {!target && (
            <label>
              Official board directory
              <input
                disabled={busy}
                value={model.board}
                onChange={(e) => set({ ...model, board: e.target.value.trim() })}
              />
            </label>
          )}
          <details>
            <summary>Specific version</summary>
            <label>
              Stable version
              <input
                disabled={busy}
                placeholder="Latest stable"
                value={version}
                onChange={(e) => setVersion(e.target.value.trim())}
              />
            </label>
          </details>
          <button
            disabled={busy || !(boardId > 0) || !model.board || !model.family}
            onClick={() =>
              run(async () => {
                const image = await station('firmware/stable', {
                  ...model,
                  boardId,
                  version: version || undefined,
                });
                if (image.boardId !== boardId) throw Error('Wrong board ID');
                if (!live.current) return;
                onPackage(
                  { ...image, version: version || image.version, family: model.family },
                  model.board + '-' + model.family + '.apj',
                );
                download(
                  model.board + '-' + model.family + '-' + (version || 'stable') + '.apj',
                  image.base64,
                  true,
                );
                return { source: image.url, boardId, sha256: image.sha256 };
              })
            }
          >
            Download {model.board} {model.family} {version || 'stable'}
          </button>
        </>
      ) : (
        <>
          <label>
            Stable release tag (blank for latest)
            <input
              disabled={busy}
              value={release}
              placeholder="v1.17.0"
              onChange={(e) => {
                load(null);
                select('');
                edit({ file: '', sha256: '' });
                setRelease(e.target.value.trim());
              }}
            />
          </label>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const next = await station('firmware/px4', release ? { release } : {});
                load(next);
                select(px4Target(target?.name, next.images));
                return next.release + ' · ' + next.images.length + ' default board builds';
              })
            }
          >
            {release ? 'Load selected release' : 'Find latest stable PX4'}
          </button>
          {catalog && (
            <>
              <label>
                Release {catalog.release} · Board target
                <select aria-label="PX4 board target" value={file} onChange={(e) => select(e.target.value)}>
                  <option value="">Select exact hardware</option>
                  {catalog.images.map((i: any) => (
                    <option key={i.file} value={i.file}>
                      {i.file.replace('_default.px4', '')}
                    </option>
                  ))}
                </select>
              </label>

              <button
                disabled={!file || busy || !(boardId > 0)}
                onClick={() =>
                  run(async () => {
                    const image = await station('firmware/px4', { file, release: catalog.release, boardId });
                    if (
                      image.boardId !== boardId ||
                      image.sha256 !== catalog.images.find((i: Fields) => i.file === file)?.sha256
                    )
                      throw Error('Release changed. Reload the catalog.');
                    if (!live.current) return;
                    onPackage({ ...image, version: catalog.release }, file);
                    download(catalog.release + '-' + file, image.base64, true);
                    return { source: image.url, boardId, sha256: image.sha256 };
                  })
                }
              >
                Verify and download PX4
              </button>
            </>
          )}
          <details>
            <summary>Older PX4 release with independent checksum</summary>
            <p>
              Enter the stable release tag above, exact asset filename and SHA-256 from a trusted independent
              source.{' '}
            </p>
            <FieldEditor
              values={legacy}
              change={edit}
              titles={{ file: 'Filename ending in _default.px4', sha256: 'Expected SHA-256' }}
            />
            <button
              disabled={
                busy ||
                !/^v\d+\.\d+\.\d+$/.test(release) ||
                !/^\w[\w-]*_default\.px4$/i.test(legacy.file) ||
                !/^[a-f0-9]{64}$/i.test(legacy.sha256) ||
                !(boardId > 0)
              }
              onClick={() =>
                run(async () => {
                  const sha256 = legacy.sha256.toLowerCase();
                  const image = await station('firmware/px4', { file: legacy.file, release, boardId, sha256 });
                  if (image.boardId !== boardId || image.sha256 !== sha256)
                    throw Error('Board or checksum mismatch.');
                  if (!live.current) return;
                  onPackage({ ...image, version: release }, legacy.file);
                  download(release + '-' + legacy.file, image.base64, true);
                  return { source: image.url, boardId, sha256 };
                })
              }
            >
              Verify pinned image and download
            </button>
          </details>
          <a
            href="https://github.com/PX4/PX4-Autopilot/releases"
            target="_blank"
            rel="noreferrer"
            style={{ color: 'inherit' }}
          >
            Browse official PX4 release assets ↗
          </a>
        </>
      )}
      {feedback}
    </Section>
  );
}
