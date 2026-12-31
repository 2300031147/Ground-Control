import React, { useEffect, useRef, useState } from 'react';
import { saveBytes } from '../../api/browserFiles.ts';
import {
  cloudBuildOptions,
  defaultCloudSelection,
  isCloudBuildDone,
  isCloudBuildFailed,
  preferredCloudRelease,
  type CloudBuildOptionsCatalog,
  type CloudBuildSelection,
} from '../../planning/betaflightCloud.ts';
import { reviewFpv, type Board, type InstallConsent, type Review } from '../../planning/fpvDfu.ts';
import { maxHexBytes, type FpvIdentity, type FpvRelease } from '../../planning/fpvImage.ts';
import { compatibleLibraryQuery, findConflictingLibraryPackages, libraryPackageMetaLabel } from '../../planning/firmwareLibrary.ts';
import {
  parseCloudBuildHexResponse,
  parseCloudBuildLogResponse,
  parseCloudBuildOptionsResponse,
  parseCloudBuildStatusResponse,
  parseCloudBuildSubmitResponse,
  parseCloudTargetReleasesResponse,
  parseCompatiblePackages,
  parseFpvCatalogResponse,
  parseFpvPackageResponse,
  parseLibraryPackageBytesResponse,
  type CompatibleLibraryPackage,
} from '../../planning/firmwareContracts.ts';
import { Section, station, useTask } from '../Tools.tsx';
import { post } from '../ReleasePicker.tsx';

/**
 * FPV package selection + review presentation (Prompt 118): catalog, local
 * file, offline-library and Betaflight Cloud Build selection, and the
 * consent/review step that gates erase. It performs no flashing itself; the
 * orchestrator in FpvFirmware.tsx receives the reviewed selection/consent.
 */
const stacks = { betaflight: 'Betaflight', inav: 'INAV' } as const;
const backupName = ({ inspection, serial }: Board) =>
  (inspection.state === 'identified' ? inspection.identity.target : inspection.state) + '-' + serial + '-flash.bin';

export function SelectImage({ board, identity, next, back }: {
  board: Board; identity: FpvIdentity; next: (review: Review) => void; back: () => void;
}) {
  const { stack, target, mcu } = identity;
  const [list, setList] = useState<FpvRelease[]>();
  const [error, setError] = useState('');
  const [selected, choose] = useState('');
  const [local, useLocalFile] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [cloudReleases, setCloudReleases] = useState<{ release: string; type?: string; date?: string }[]>([]);
  const [cloudRelease, setCloudRelease] = useState('');
  const [cloudCatalog, setCloudCatalog] = useState<CloudBuildOptionsCatalog>();
  const [cloudCatalogError, setCloudCatalogError] = useState('');
  const [cloudSelection, setCloudSelection] = useState<CloudBuildSelection>({ radio: [], telemetry: '', motor: [], general: [] });
  const [cloudKey, setCloudKey] = useState('');
  const [cloudPhase, setCloudPhase] = useState<'idle' | 'waiting' | 'downloading' | 'downloaded' | 'failed'>('idle');
  const [cloudStatus, setCloudStatus] = useState('');
  const [cloudLog, setCloudLog] = useState('');
  const [cloudHex, setCloudHex] = useState<{ base64: string; sha256: string; bytes: number; libraryPackage?: unknown }>();
  const cloudStartedAt = useRef(0);
  const cloudDownloadedFor = useRef('');
  const cloudDownloadingFor = useRef('');
  const cloudDownloadToken = useRef(0);
  const cloudReadyFor = useRef('');
  const cloudDownloadFailedFor = useRef('');
  const cloudContextRef = useRef({ target, release: cloudRelease, manufacturer: identity.manufacturer, mcu: identity.mcu });
  cloudContextRef.current = { target, release: cloudRelease, manufacturer: identity.manufacturer, mcu: identity.mcu };
  const [file, pick] = useState<File>();
  const [hash, setHash] = useState('');
  const [libraryPkgs, setLibraryPkgs] = useState<CompatibleLibraryPackage[]>([]);
  const [libraryId, setLibraryId] = useState('');
  const { run, busy, feedback } = useTask();
  useEffect(() => {
    let stale = false;
    post<unknown>('firmware/fpv/catalog', { stack, target })
      .then((raw) => {
        if (stale) return;
        const parsed = parseFpvCatalogResponse(raw);
        if (!parsed.ok) {
          setError('Catalog response failed validation: ' + parsed.errors.join('; '));
          useLocalFile(true);
          return;
        }
        const options = parsed.value.releases.filter(r => r.target === target && r.mcu === mcu);
        setList(options);
        choose(options[0]?.sha256 ?? '');
        if (!options.length) useLocalFile(true);
      })
      .catch(e => {
        if (stale) return;
        setError(e.message);
        useLocalFile(true);
      });
    return () => { stale = true; };
  }, [stack, target, mcu]);
  useEffect(() => {
    let stale = false;
    // Automatic suggestion for the identified controller in DFU mode:
    // locally cached packages for this stack/target, filtered and ranked by
    // recorded manufacturer/MCU hardware metadata.
    const query = compatibleLibraryQuery({
      stack, target,
      ...(identity.manufacturer ? { manufacturer: identity.manufacturer } : {}),
      ...(identity.mcu ? { mcu: identity.mcu } : {}),
    });
    station(`firmware/library/compatible?${query}`)
      .then((res: unknown) => { if (!stale) setLibraryPkgs(parseCompatiblePackages(res)); })
      .catch(() => { if (!stale) setLibraryPkgs([]); });
    return () => { stale = true; };
  }, [stack, target, identity.manufacturer, identity.mcu]);
  // Cloud Build: releases supported for this exact board target.
  useEffect(() => {
    if (!cloud || stack !== 'betaflight') return;
    let stale = false;
    post<unknown>('firmware/betaflight-cloud/target-releases', { target })
      .then((raw) => {
        if (stale) return;
        const parsed = parseCloudTargetReleasesResponse(raw);
        if (!parsed.ok) {
          setCloudCatalogError('Release list failed validation: ' + parsed.errors.join('; '));
          return;
        }
        const { releases } = parsed.value;
        setCloudReleases(releases);
        setCloudRelease((current) =>
          current && releases.some((r) => r.release === current) ? current : preferredCloudRelease(releases));
      })
      .catch((e) => { if (!stale) setCloudCatalogError(`Release list unavailable: ${e instanceof Error ? e.message : String(e)}`); });
    return () => { stale = true; };
  }, [cloud, stack, target]);
  // Cloud Build: selectable options (receiver/telemetry/motor/general) for the chosen release.
  useEffect(() => {
    if (!cloud || stack !== 'betaflight' || !cloudRelease) return;
    let stale = false;
    setCloudCatalog(undefined);
    post<unknown>('firmware/betaflight-cloud/options', { release: cloudRelease })
      .then((raw) => {
        if (stale) return;
        const parsed = parseCloudBuildOptionsResponse(raw);
        if (!parsed.ok) {
          setCloudCatalogError('Build options failed validation: ' + parsed.errors.join('; '));
          return;
        }
        setCloudCatalog(parsed.value);
        setCloudSelection(defaultCloudSelection(parsed.value));
        setCloudCatalogError('');
      })
      .catch((e) => { if (!stale) setCloudCatalogError(`Build options unavailable for ${cloudRelease}: ${e instanceof Error ? e.message : String(e)}`); });
    return () => { stale = true; };
  }, [cloud, stack, cloudRelease]);
  // Cloud Build: automatic status polling until success/failure/timeout.
  useEffect(() => {
    if (!cloudKey || cloudPhase !== 'waiting') return;
    let stale = false;
    const poll = async () => {
      try {
        const parsedStatus = parseCloudBuildStatusResponse(
          await post<unknown>('firmware/betaflight-cloud/status', { buildKey: cloudKey }),
        );
        if (stale) return;
        if (!parsedStatus.ok) {
          setCloudStatus(`Status response failed validation: ${parsedStatus.errors.join('; ')}. Will retry automatically.`);
          return;
        }
        const info = parsedStatus.value;
        const state = info.state;
        if (info.target && info.target.toUpperCase() !== target.toUpperCase()) {
          setCloudPhase('failed');
          setCloudStatus(`Build ${cloudKey} finished for a different target (${info.target}). Refusing to download it for ${target}.`);
          return;
        }
        if (isCloudBuildFailed(state)) {
          setCloudPhase('failed');
          setCloudStatus(`Cloud Build failed (state: ${state}). The build log tail is shown below.`);
          post<unknown>('firmware/betaflight-cloud/log', { buildKey: cloudKey })
            .then((rawLog) => {
              if (stale) return;
              const parsedLog = parseCloudBuildLogResponse(rawLog);
              if (parsedLog.ok) setCloudLog(parsedLog.value.log.slice(-3000));
            })
            .catch(() => undefined);
          return;
        }
        if (isCloudBuildDone(state)) {
          // Hand off to the separate download effect: polling cleanup must
          // never discard an in-flight download response.
          if (cloudDownloadedFor.current === cloudKey) { setCloudPhase('downloaded'); return; }
          if (cloudDownloadFailedFor.current === cloudKey) {
            setCloudStatus('Build succeeded; HEX download is pending — use “Retry HEX download”.');
            return;
          }
          cloudReadyFor.current = cloudKey;
          setCloudPhase('downloading');
          setCloudStatus(`Build succeeded. Downloading HEX for ${target} ${cloudRelease}…`);
          return;
        }
        const elapsed = Math.round((Date.now() - cloudStartedAt.current) / 1000);
        if (elapsed > 480) {
          setCloudPhase('idle');
          setCloudStatus(`Still ${state} after ${elapsed}s. Automatic polling stopped; use “Check build status now” to resume checking.`);
          return;
        }
        setCloudStatus(`Build ${state} (key ${cloudKey}, ${elapsed}s)… checking again automatically.`);
      } catch (e) {
        if (!stale) setCloudStatus(`Status check failed: ${e instanceof Error ? e.message : String(e)}. Will retry automatically.`);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 4000);
    return () => { stale = true; clearInterval(timer); };
  }, [cloudKey, cloudPhase, target, cloudRelease, identity.manufacturer]);
  // Cloud Build HEX download: separate lifecycle from polling (effect cleanup
  // of the poller cannot cancel it), bounded retries, duplicate prevention.
  async function downloadCloudHex(buildKey: string) {
    if (cloudDownloadingFor.current === buildKey || cloudDownloadedFor.current === buildKey) return;
    cloudDownloadingFor.current = buildKey;
    cloudDownloadFailedFor.current = '';
    const token = ++cloudDownloadToken.current;
    const { target: dlTarget, release: dlRelease, manufacturer, mcu } = cloudContextRef.current;
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (cloudDownloadToken.current !== token) return;
      try {
        const parsedHex = parseCloudBuildHexResponse(await post<unknown>(
          'firmware/betaflight-cloud/hex',
          { buildKey, target: dlTarget, release: dlRelease, ...(manufacturer ? { manufacturer } : {}), ...(mcu ? { mcu } : {}) },
        ));
        if (!parsedHex.ok) throw Error('Cloud Build HEX response failed validation: ' + parsedHex.errors.join('; '));
        const hex = parsedHex.value;
        if (cloudDownloadToken.current !== token) return;
        cloudDownloadedFor.current = buildKey;
        cloudDownloadFailedFor.current = '';
        setCloudHex(hex);
        setCloudPhase('downloaded');
        setCloudStatus(
          `HEX downloaded and validated (${hex.bytes} bytes, SHA-256 ${hex.sha256.slice(0, 12)}…)` +
          (hex.libraryPackage ? '. Saved to the offline firmware library.' : '.') +
          ' Continue to review to verify it against this board before installing.',
        );
        return;
      } catch (e) {
        lastError = e;
        if (attempt < 3) {
          setCloudStatus(`HEX download attempt ${attempt} failed (${e instanceof Error ? e.message : String(e)}). Retrying…`);
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
        }
      } finally {
        if (attempt === 3 || cloudDownloadToken.current !== token) cloudDownloadingFor.current = '';
      }
    }
    if (cloudDownloadToken.current !== token) return;
    cloudDownloadFailedFor.current = buildKey;
    setCloudPhase('waiting');
    setCloudStatus(
      `Build succeeded but HEX download failed after 3 attempts: ${lastError instanceof Error ? lastError.message : String(lastError)}. Use “Retry HEX download”.`,
    );
  }
  useEffect(() => {
    if (cloudPhase === 'downloading' && cloudKey) void downloadCloudHex(cloudKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudPhase, cloudKey]);
  const release = list?.find(r => r.sha256 === selected);
  async function prepare() {
    if (libraryId) {
      // Offline path: engine verifies SHA-256 before returning the cached bytes.
      const parsed = parseLibraryPackageBytesResponse(await post<unknown>('firmware/library/package', { packageId: libraryId }));
      if (!parsed.ok) throw Error('Offline library package response failed validation: ' + parsed.errors.join('; '));
      next(await reviewFpv(board, Uint8Array.from(atob(parsed.value.base64), c => c.charCodeAt(0)), parsed.value.sha256));
    } else if (local) {
      if (!file || !/\.hex$/i.test(file.name) || file.size > maxHexBytes) throw Error('Choose an Intel HEX file up to 6 MB.');
      next(await reviewFpv(board, new Uint8Array(await file.arrayBuffer()), hash.trim().toLowerCase()));
    } else if (release) {
      const parsed = parseFpvPackageResponse(await post<unknown>('firmware/fpv/package', { stack, target, sha256: release.sha256 }));
      if (!parsed.ok) throw Error('Firmware package response failed validation: ' + parsed.errors.join('; '));
      next(await reviewFpv(board, Uint8Array.from(atob(parsed.value.base64), c => c.charCodeAt(0)), release.sha256, release));
    }
  }
  async function submitCloudBuild() {
    const options = cloudBuildOptions(cloudSelection);
    if (!window.confirm(
      `Submit Betaflight Cloud Build for ${target} ${cloudRelease} with ${options.length} option(s) to build.betaflight.com?`,
    )) return;
    setCloudLog('');
    setCloudHex(undefined);
    const parsedSubmit = parseCloudBuildSubmitResponse(await post<unknown>('firmware/betaflight-cloud/submit', {
      release: cloudRelease.trim(),
      target,
      options,
    }));
    if (!parsedSubmit.ok) throw Error('Cloud Build submit response failed validation: ' + parsedSubmit.errors.join('; '));
    const submitted = parsedSubmit.value;
    cloudStartedAt.current = Date.now();
    cloudDownloadedFor.current = '';
    cloudDownloadingFor.current = '';
    cloudReadyFor.current = '';
    cloudDownloadFailedFor.current = '';
    cloudDownloadToken.current++;
    setCloudKey(submitted.buildKey);
    setCloudPhase('waiting');
    setCloudStatus(`Build queued (${submitted.buildKey}). Checking status automatically…`);
  }
  function resetCloudBuild() {
    cloudDownloadToken.current++;
    cloudDownloadingFor.current = '';
    cloudDownloadedFor.current = '';
    cloudReadyFor.current = '';
    cloudDownloadFailedFor.current = '';
    setCloudKey('');
    setCloudPhase('idle');
    setCloudStatus('');
    setCloudLog('');
    setCloudHex(undefined);
  }
  const toggleCloudOption = (group: 'radio' | 'motor' | 'general', value: string) =>
    setCloudSelection((s) => ({
      ...s,
      [group]: s[group].includes(value) ? s[group].filter((v) => v !== value) : [...s[group], value],
    }));
  return (
    <Section title="Choose firmware">
      <div className="tool-row">
        <button disabled={busy || !list?.length} aria-pressed={!local && !cloud} onClick={() => { useLocalFile(false); setCloud(false); }}>Official releases</button>
        <button disabled={busy} aria-pressed={local && !cloud} onClick={() => { useLocalFile(true); setCloud(false); }}>Local HEX</button>
        {stack === 'betaflight' && (
          <button disabled={busy} aria-pressed={cloud} onClick={() => { setCloud(true); useLocalFile(false); }}>Betaflight Cloud Build</button>
        )}
      </div>
      {error && <p role="alert">Online catalog unavailable. {error}</p>}
      {list?.length === 0 && !cloud && <p>No recent prebuilt release for {target}. Select Local HEX or Betaflight Cloud Build.</p>}
      {cloud ? (
        <>
          <p>Build firmware for <strong>{target}</strong> on the official Betaflight Cloud Build service
            (<code>build.betaflight.com</code>). The downloaded HEX is validated and cached in the offline
            library before it enters the normal review/install/verification wizard.</p>
          <label>Betaflight release
            {cloudReleases.length ? (
              <select value={cloudRelease} disabled={busy || !!cloudKey} onChange={e => setCloudRelease(e.target.value)}>
                {cloudReleases.map(r => (
                  <option key={r.release} value={r.release}>
                    {r.release}{r.type ? ` · ${r.type}` : ''}{r.date ? ` · ${r.date}` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input value={cloudRelease} disabled={busy || !!cloudKey} onChange={e => setCloudRelease(e.target.value)} placeholder="Loading releases for this target…" />
            )}
          </label>
          {cloudCatalogError && <p role="alert">{cloudCatalogError}</p>}
          {!cloudCatalog && !cloudCatalogError && <p role="status">Loading build options for {cloudRelease || 'the selected release'}…</p>}
          {cloudCatalog && (
            <>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Receiver protocols (radio)</legend>
                {cloudCatalog.radioProtocols.map(o => (
                  <label key={o.value} className="fw-check">
                    <input type="checkbox" checked={cloudSelection.radio.includes(o.value)}
                      onChange={() => toggleCloudOption('radio', o.value)} />
                    {o.name}{o.includesTelemetry ? ' (with telemetry)' : ''}
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Telemetry protocol</legend>
                {cloudCatalog.telemetryProtocols.map(o => (
                  <label key={o.name} className="fw-check">
                    <input type="radio" name="cloud-telemetry" checked={cloudSelection.telemetry === o.value}
                      onChange={() => setCloudSelection(s => ({ ...s, telemetry: o.value }))} />
                    {o.name}
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Motor protocols</legend>
                {cloudCatalog.motorProtocols.map(o => (
                  <label key={o.value} className="fw-check">
                    <input type="checkbox" checked={cloudSelection.motor.includes(o.value)}
                      onChange={() => toggleCloudOption('motor', o.value)} />
                    {o.name}
                  </label>
                ))}
              </fieldset>
              <fieldset disabled={busy || !!cloudKey}>
                <legend>Features (GPS, OSD, LED, VTX, …)</legend>
                {cloudCatalog.generalOptions.map(o => (
                  <label key={o.value} className="fw-check">
                    <input type="checkbox" checked={cloudSelection.general.includes(o.value)}
                      onChange={() => toggleCloudOption('general', o.value)} />
                    {o.name}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          {cloudStatus && <p role={cloudPhase === 'failed' ? 'alert' : 'status'}>{cloudStatus}</p>}
          {cloudLog && <pre className="cloud-build-log">{cloudLog}</pre>}
          <div className="tool-row">
            {cloudKey && <button disabled={busy} onClick={resetCloudBuild}>New build</button>}
            {!cloudKey && (
              <button className="primary" disabled={busy || !cloudCatalog || !cloudRelease}
                onClick={() => run(submitCloudBuild)}>
                Submit Cloud Build ({cloudBuildOptions(cloudSelection).length} options)
              </button>
            )}
            {cloudKey && cloudPhase === 'idle' && (
              <button disabled={busy} onClick={() => { cloudStartedAt.current = Date.now(); setCloudPhase('waiting'); }}>
                Check build status now
              </button>
            )}
            {cloudKey && cloudPhase === 'waiting' && cloudReadyFor.current === cloudKey && (
              <button disabled={busy} onClick={() => setCloudPhase('downloading')}>
                Retry HEX download
              </button>
            )}
            {cloudPhase === 'downloaded' && cloudHex && (
              <button className="primary" disabled={busy}
                onClick={() => run(async () => {
                  next(await reviewFpv(board, Uint8Array.from(atob(cloudHex.base64), c => c.charCodeAt(0)), cloudHex.sha256));
                })}>
                Review downloaded firmware
              </button>
            )}
          </div>
        </>
      ) : local ? (
        <>
          <p>{stack === 'betaflight' ? 'Use the HEX exported from Betaflight Cloud Build' : 'Use the INAV release HEX'} for {target}.</p>
          <input type="file" aria-label="Firmware HEX file" accept=".hex" disabled={busy}
            onChange={e => { pick(e.target.files?.[0]); setHash(''); }} />
          <label>Expected SHA-256 from a trusted source
            <input value={hash} disabled={busy} onChange={e => setHash(e.target.value)} placeholder="64 hexadecimal characters" />
          </label>
        </>
      ) : list ? (
        <label>Stable release
          <select value={selected} disabled={busy || !!libraryId} onChange={e => choose(e.target.value)}>
            {list.map(r => <option key={r.sha256} value={r.sha256}>{r.version} · {r.target}</option>)}
          </select>
        </label>
      ) : <p role="status">Reading releases…</p>}
      {libraryPkgs.length > 0 && (() => {
        const conflicts = findConflictingLibraryPackages(libraryPkgs);
        return (
          <>
            {conflicts.length > 0 && (
              <p role="alert">
                Conflicting offline library records share identical SHA-256 bytes with different metadata (
                {conflicts.map((c) => `${c.sha256.slice(0, 12)}…: ${c.conflictingFields.join(', ')}`).join('; ')}
                ). Both records are preserved — select the exact package by ID below after reviewing its metadata.
              </p>
            )}
            <label>Compatible locally available firmware (offline library)
              <select value={libraryId} disabled={busy} onChange={e => setLibraryId(e.target.value)}>
                <option value="">Network release above</option>
                {libraryPkgs.map((p) => (
                  <option key={p.packageId} value={p.packageId}>
                    {p.version} · {p.target} · {p.fileName}
                    {libraryPackageMetaLabel(p) ? ` · ${libraryPackageMetaLabel(p)}` : ''} [{p.packageId.slice(0, 8)}] (offline, SHA-256 verified)
                  </option>
                ))}
              </select>
            </label>
          </>
        );
      })()}
      {!cloud && (
        <div className="tool-row">
          <button disabled={busy} onClick={back}>Start over</button>
          <button className="primary" disabled={busy || (libraryId ? false : local ? !file || !/^[a-f0-9]{64}$/i.test(hash.trim()) : !release)}
            onClick={() => run(prepare)}>{libraryId ? 'Review offline package' : local ? 'Check file' : 'Download and review'}</button>
        </div>
      )}
      {feedback}
    </Section>
  );
}

export function ConfirmImage({ review, back, install }: {
  review: Review; back: () => void;
  install: (consent: InstallConsent) => void;
}) {
  const [saved, select] = useState<File>();
  const [serial, enter] = useState('');
  const [confirmed, confirm] = useState(false);
  const [rewrite, request] = useState(false);
  const [typedTarget, typeTarget] = useState('');
  const [bootloader, allowBootloader] = useState(false);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { board, plan, expires, sha256, recovery, verifiedRevision } = review;
  const combined = recovery?.stack === 'ardupilot';
  const needsRevConfirm = !!recovery?.requiresRevisionConfirm;
  const [revChecked, setRevChecked] = useState(false);
  const offer = plan.matching && !rewrite;
  return (
    <Section title={offer ? 'Stored image matches' : recovery ? 'Review recovery' : 'Review firmware'}>
      <strong>{plan.image.stack === 'ardupilot' ? 'Ardu' + plan.image.family : stacks[plan.image.stack]} {plan.image.version} · {plan.image.target}</strong>
      {expires <= now ? <p role="alert">Review expired. Choose the image again.</p> : offer ? (
        <p>Nothing was erased. Reinstalling rewrites the matching firmware.</p>
      ) : (
        <>
          {recovery && (
            <p role="alert">
              Manually selected {recovery.brand ? `${recovery.brand} ` : ''}{recovery.model}
              {verifiedRevision ? ` (${verifiedRevision})` : ''} · {recovery.cpu}. Check the printed model, revision, and chip again.
            </p>
          )}
          <p>{plan.sectors.length} flash sectors will be erased and rewritten.
            {recovery ? ' This includes the settings area. A blank backup cannot restore earlier settings.' : ' This may reset your settings.'}</p>
          <details><summary>Firmware SHA-256</summary><code>{sha256}</code></details>
          <label>Choose the saved backup to verify it
            <input type="file" accept=".bin" onChange={e => { select(e.target.files?.[0]); confirm(false); }} />
          </label>
          <label>Enter the USB serial number shown above
            <input autoComplete="off" value={serial} onChange={e => enter(e.target.value.trim())} />
          </label>
          {recovery && <label>Enter the exact firmware target ({recovery.target})
            <input autoComplete="off" spellCheck={false} value={typedTarget}
              onChange={e => { typeTarget(e.target.value.trim().toUpperCase()); confirm(false); }} />
          </label>}
          {needsRevConfirm && <label className="fw-check">
            <input type="checkbox" checked={revChecked} onChange={e => setRevChecked(e.target.checked)} />
            I re-verified the printed PCB model and revision{verifiedRevision ? `: ${verifiedRevision}` : ''}.
          </label>}
          {combined && <label className="fw-check">
            <input type="checkbox" checked={bootloader} onChange={e => allowBootloader(e.target.checked)} />
            Install the ArduPilot bootloader and Ardu{recovery.family} on board ID {recovery.boardId}.
          </label>}
          <label className="fw-check">
            <input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} />
            {recovery ? 'I verified the model, processor and target, have stable USB power, and accept losing settings.'
              : 'I checked the board label, saved settings and confirmed stable USB power for this erase.'}
          </label>
        </>
      )}
      <div className="tool-row">
        <button onClick={back}>Back</button>
        <button onClick={() => saveBytes(backupName(board), board.backup)}>Save backup again</button>
        {expires > now && (offer ? (
          <button onClick={() => request(true)}>Reinstall same firmware</button>
        ) : (
          <button className="primary" disabled={!confirmed || !saved || serial !== board.serial ||
            (!!recovery && typedTarget !== recovery.target.toUpperCase()) || (needsRevConfirm && !revChecked) || (combined && !bootloader)}
            onClick={() => saved && install({ saved, serial, confirmed, typedTarget,
              confirmBootloader: bootloader || undefined,
              ...(needsRevConfirm ? { confirmRevision: true as const, revision: verifiedRevision } : {}),
              action: recovery ? 'recover' : plan.matching ? 'reinstall' : 'update' })}>
            {recovery ? 'Erase and recover' : plan.matching ? 'Erase and reinstall' : 'Erase and install'}
          </button>
        ))}
      </div>
    </Section>
  );
}
