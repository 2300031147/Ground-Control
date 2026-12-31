import React, { useState } from 'react';
import { Fields as FieldEditor, Section, station, useTask, download } from './Tools.tsx';
import { px4Target, type FirmwareBoard } from '../planning/firmwareTargets.ts';
import { LibraryPackagePicker, type LibraryPackageSummary } from './LibraryPackagePicker.tsx';
import {
  isRecord, parseFirmwareImageDownload, parsePx4Catalog,
  type FirmwareLibraryImage, type Px4Catalog,
} from '../planning/firmwareContracts.ts';

interface FirmwareLibraryProps {
  boardId: number;
  onPackage: (image: FirmwareLibraryImage, filename: string) => void;
  target: FirmwareBoard | null | undefined;
  family: string;
  stack: string | undefined;
}

const optStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

export function FirmwareLibrary({ boardId, onPackage, target, family, stack }: FirmwareLibraryProps) {
  const [catalog, load] = useState<Px4Catalog | null>(null),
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
  // Offline library: shared picker (same component as the guided wizard), so
  // board-ID-only "potential" matches require explicit printed-model
  // confirmation here too, and verified/potential classification is identical
  // in every workflow. Package bytes are fetched through the engine's
  // verify-before-use endpoint (SHA-256 re-checked) and compatibility is
  // enforced again by recovery inspect/prepare on the selected package.
  const live = React.useRef(true);
  React.useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  return (
    <Section title="">
      <LibraryPackagePicker
        stack={px4 ? 'px4' : 'ardupilot'}
        target={px4 ? (target?.name ?? '') : model.board}
        {...(boardId > 0 ? { boardId } : {})}
        {...(!px4 && model.family ? { vehicleType: model.family } : {})}
        disabled={busy}
        onUse={(pkg: LibraryPackageSummary) =>
          run(async () => {
            const raw: unknown = await station('firmware/library/package', { packageId: pkg.packageId });
            if (!isRecord(raw) || !isRecord(raw.package))
              throw Error('Library package response failed validation.');
            const pkgRec = raw.package;
            const parsed = parseFirmwareImageDownload({
              base64: raw.base64,
              sha256: pkgRec.sha256,
              ...(typeof pkgRec.boardId === 'number' ? { boardId: pkgRec.boardId } : {}),
            });
            if (!parsed.ok) throw Error('Library package failed validation: ' + parsed.errors.join('; '));
            const data = parsed.value;
            if (data.boardId !== undefined && boardId > 0 && data.boardId !== boardId)
              throw Error('Cached package board ID differs from the connected controller. Refusing to use it.');
            const fileName = optStr(pkgRec.fileName);
            if (!fileName) throw Error('Library package failed validation: fileName missing.');
            if (!live.current) return;
            onPackage(
              {
                base64: data.base64, boardId, sha256: data.sha256,
                version: optStr(pkgRec.version), family: optStr(pkgRec.vehicleType),
                manufacturer: optStr(pkgRec.manufacturer), hardwareRevision: optStr(pkgRec.hardwareRevision),
                // Exact selected-package identity, forwarded to inspect so
                // the backend binds and validates it before any erase.
                libraryPackageId: pkg.packageId, target: pkg.target, stack: pkg.stack,
              },
              fileName,
            );
            return { source: 'offline library (SHA-256 verified)', boardId, sha256: data.sha256 };
          })
        }
      />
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
                (value) => (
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
                const parsed = parseFirmwareImageDownload(await station('firmware/stable', {
                  ...model,
                  boardId,
                  version: version || undefined,
                }));
                if (!parsed.ok) throw Error('Firmware download failed validation: ' + parsed.errors.join('; '));
                const image = parsed.value;
                if (image.boardId !== boardId) throw Error('Wrong board ID');
                if (!live.current) return;
                onPackage(
                  { base64: image.base64, sha256: image.sha256, boardId: image.boardId, version: version || image.version, family: model.family, stack: 'ardupilot', target: model.board },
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
                const parsed = parsePx4Catalog(await station('firmware/px4', release ? { release } : {}));
                if (!parsed.ok) throw Error('PX4 catalog failed validation: ' + parsed.errors.join('; '));
                const next = parsed.value;
                load(next);
                select(px4Target(target?.name ?? '', next.images));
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
                  {catalog.images.map((i) => (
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
                    const parsed = parseFirmwareImageDownload(await station('firmware/px4', { file, release: catalog.release, boardId }));
                    if (!parsed.ok) throw Error('PX4 download failed validation: ' + parsed.errors.join('; '));
                    const image = parsed.value;
                    if (
                      image.boardId !== boardId ||
                      image.sha256 !== catalog.images.find((i) => i.file === file)?.sha256
                    )
                      throw Error('Release changed. Reload the catalog.');
                    if (!live.current) return;
                    onPackage({ base64: image.base64, sha256: image.sha256, boardId: image.boardId, version: catalog.release, stack: 'px4', target: file.replace('_default.px4', '') }, file);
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
                  const parsed = parseFirmwareImageDownload(await station('firmware/px4', { file: legacy.file, release, boardId, sha256 }));
                  if (!parsed.ok) throw Error('PX4 download failed validation: ' + parsed.errors.join('; '));
                  const image = parsed.value;
                  if (image.boardId !== boardId || image.sha256 !== sha256)
                    throw Error('Board or checksum mismatch.');
                  if (!live.current) return;
                  onPackage({ base64: image.base64, sha256: image.sha256, boardId: image.boardId, version: release, stack: 'px4', target: legacy.file.replace('_default.px4', '') }, legacy.file);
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
