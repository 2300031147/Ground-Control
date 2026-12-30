import React, { useState } from 'react';
import { base64, Section, useRead, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';
import {
  evaluateMspStartupOutcome,
  expectedVariantForStack,
  type MspStartupProbeResponse,
} from '../planning/betaflightStartup.ts';
import {
  evaluateInavStartupOutcome,
  type InavProbeResponse,
} from '../planning/inavStartup.ts';
import {
  FIRMWARE_VERIFICATION_LABELS,
  isStartupConfirmedStatus,
  parseFirmwareVerificationResponse,
  rebootStatus,
  type Device,
  type Installed,
} from '../planning/firmwareUpdate.ts';
import { libraryPackageMetaLabel } from '../planning/firmwareLibrary.ts';

// Interrupted firmware-install recovery (Prompt 12): sessions persisted by the
// engine before erase survive app restarts. The guided wizard below reconnects
// to the intended controller, checks its identity against the record, and
// determines the safest supported operation. Nothing here resumes or replays a
// flash, and an install is marked complete only after startup verification
// confirms the expected firmware running on that controller.
export function IncompleteInstallSessions() {
  const read = useRead('firmware/install-sessions', 5000);
  const sessions: any[] = (read.data?.sessions as any[]) ?? [];
  if (!sessions.length) return null;
  return (
    <Section title="Interrupted firmware installation detected — guided recovery">
      <p>
        A recorded installation did not finish. Recovery never resumes erase or programming automatically and
        never installs onto a different controller. Follow the steps for this session.
      </p>
      {sessions.map((s) => (
        <InterruptedSessionRecovery key={s.sessionId} session={s} />
      ))}
    </Section>
  );
}

function InterruptedSessionRecovery({ session: s }: { session: any }) {
  const devices = useRead('recovery/devices', 2000);
  const discovery = useRead('usb', 2000);
  const links = useRead('vehicles', 2000);
  const [presented, setPresented] = useState('');
  const [assessment, setAssessment] = useState<any>();
  const [probePort, setProbePort] = useState('');
  const [probeNote, setProbeNote] = useState('');
  const [probeConfirmed, setProbeConfirmed] = useState(false);
  const [dismissChecked, setDismissChecked] = useState(false);
  const [serialConfirmed, setSerialConfirmed] = useState(false);
  const { run, busy, feedback } = useTask();

  const recordedSerials: string[] = [s.controllerSerial, s.applicationSerial, ...((s.serialAliases as string[] | undefined) ?? [])].filter(Boolean);
  const recordedSerial: string = recordedSerials.join(' / ');
  const deviceList: Device[] = (devices.data?.devices as Device[] | undefined) ?? [];
  const matchingDevices = recordedSerials.length
    ? deviceList.filter((d) => recordedSerials.includes(d.serialNumber))
    : [];
  const firstMatch = matchingDevices[0];
  const isMsp = s.stack === 'betaflight' || s.stack === 'inav';
  // Bootloader-recovery sessions verify by probing the restored serial
  // bootloader (backend), not by application telemetry/MSP startup.
  const isBootloaderRecovery = s.kind === 'dfu-bootloader';
  // RadioLink controllers report ArduPilot MAVLink telemetry; the frontend
  // reboot check must compare against the ArduPilot stack (the backend
  // applies the same radiolink→ardupilot family rule).
  const isRadioLink = s.stack === 'radiolink';
  const identityOk = assessment?.identityStatus === 'matched' || assessment?.identityStatus === 'not-recorded' ||
    assessment?.identityStatus === 'confirmed-changed';

  // MAVLink stacks: startup verification is fresh telemetry on the recorded
  // serial reporting the expected version/board (same check as the install flow).
  const boardNum = Number(s.boardId);
  const installedFromSession: Installed = {
    serial: recordedSerials[0] ?? '',
    // An operator-confirmed changed serial counts as a recorded alias so the
    // frontend telemetry check can confirm on the new identity (the backend
    // still requires its own fresh evidence before completing).
    serialAliases: [
      ...recordedSerials.slice(1),
      ...(presented.trim() && serialConfirmed &&
        !recordedSerials.some((r) => r.toLowerCase() === presented.trim().toLowerCase())
        ? [presented.trim()]
        : []),
    ],
    started: 0,
    image: {
      sha256: String(s.firmwareSha256 ?? ''),
      integrity: '',
      imageSize: 0,
      stack: isRadioLink ? 'ardupilot' : s.stack,
      version: String(s.firmwareVersion ?? ''),
      family: '',
      channel: isRadioLink ? 'RadioLink' : '',
      // Validated RadioLink model when recorded (Prompt 12) — the generic
      // container description in `target` cannot distinguish the models.
      model: String(s.radioLinkModel ?? s.target ?? ''),
      boardId: Number.isFinite(boardNum) ? boardNum : 0,
    },
  };
  const telemetryMessage = !isMsp && assessment?.action === 'verify-startup' && recordedSerials.length
    ? rebootStatus(
        installedFromSession,
        deviceList,
        (discovery.data?.ports as any[] | undefined) ?? [],
        (links.data?.vehicles as any[] | undefined) ?? [],
      )
    : null;
  const telemetryConfirmed = isStartupConfirmedStatus(telemetryMessage);
  const needsSerialConfirm = !!presented.trim() && recordedSerials.length > 0 &&
    !recordedSerials.some((r) => r.toLowerCase() === presented.trim().toLowerCase());
  // RadioLink and bootloader-recovery verification are backend-probed
  // (telemetry family rule / serial-bootloader probe): the frontend check
  // is advisory there, so it does not gate the complete action — the
  // backend's verified=true remains the only completion evidence.
  const canComplete = !!assessment?.canCompleteOnStartupVerification &&
    (isBootloaderRecovery || isRadioLink ? true : isMsp ? probeConfirmed : telemetryConfirmed) &&
    (!needsSerialConfirm || serialConfirmed);

  const assess = () =>
    run(async () => {
      const res = await post<any>('firmware/install-sessions/assess', {
        sessionId: s.sessionId,
        ...(presented.trim() ? { controllerSerial: presented.trim() } : {}),
        // Explicit operator confirmation that the presented (changed) serial
        // is the same physical controller — without it the backend blocks.
        ...(needsSerialConfirm && serialConfirmed ? { operatorConfirmedSerial: true } : {}),
        // USB-evidenced RadioLink model of the matched controller (Prompt 12):
        // a different model blocking here protects against board-ID-3 mix-ups.
        ...(firstMatch?.firmwareModel &&
        (['CrossFlight', 'CrossFlight-CE', 'CrossRace', 'CrossRace-Pro'] as const).includes(
          firstMatch.firmwareModel as never)
          ? { radioLinkModel: firstMatch.firmwareModel }
          : {}),
      });
      setAssessment(res);
      return `Identity: ${res.identityStatus}. Recommended: ${res.action}.`;
    });

  const probe = () =>
    run(async () => {
      setProbeConfirmed(false);
      if (!probePort) throw Error('Select the reconnected controller serial port first.');
      if (!s.firmwareVersion || !s.target) {
        setProbeNote('This session recorded no firmware version/target to compare against. Use telemetry verification or clear the record after inspection below.');
        return 'No expected version/target recorded in this session.';
      }
      if (s.stack === 'inav') {
        const res = await post<InavProbeResponse>('firmware/fpv/inav-probe', {
          port: probePort,
          expectedVersion: s.firmwareVersion,
          expectedTarget: s.target,
          ...(s.boardId ? { expectedBoardId: String(s.boardId) } : {}),
        });
        const outcome = evaluateInavStartupOutcome(res, {
          version: s.firmwareVersion,
          target: s.target,
          boardId: s.boardId ? String(s.boardId) : undefined,
        });
        setProbeConfirmed(outcome.firmware.state === 'confirmed');
        setProbeNote(
          `${outcome.firmware.headline}: ${outcome.firmware.detail}` +
            (outcome.sensorHealth ? ` Sensor health: ${outcome.sensorHealth.headline}` : ''),
        );
        return outcome.firmware.headline;
      }
      const res = await post<MspStartupProbeResponse>('firmware/fpv/msp-probe', {
        port: probePort,
        expectedVariant: expectedVariantForStack('betaflight'),
        expectedVersion: s.firmwareVersion,
        expectedTarget: s.target,
        ...(s.boardId ? { expectedBoardId: String(s.boardId) } : {}),
      });
      const outcome = evaluateMspStartupOutcome(res, {
        stack: 'betaflight',
        version: s.firmwareVersion,
        target: s.target,
        boardId: s.boardId ? String(s.boardId) : undefined,
      });
      setProbeConfirmed(outcome.state === 'confirmed');
      setProbeNote(`${outcome.headline}: ${outcome.detail}`);
      return outcome.headline;
    });

  const complete = () =>
    run(async () => {
      // Backend verification gathers its own fresh evidence (telemetry or a
      // backend MSP probe on this port) — a frontend assertion alone never
      // completes the session.
      const confirmSerial = presented.trim() &&
        !recordedSerials.some((r) => r.toLowerCase() === presented.trim().toLowerCase())
        ? presented.trim() : undefined;
      const res = parseFirmwareVerificationResponse(await post<unknown>('firmware/install-sessions/verify-complete', {
        sessionId: s.sessionId,
        ...(isMsp && probePort ? { port: probePort } : {}),
        ...(confirmSerial ? { confirmApplicationSerial: confirmSerial, operatorConfirmedSerial: true } : {}),
      }));
      if (!res.verified) {
        throw Error(`Backend startup verification did not confirm completion (${FIRMWARE_VERIFICATION_LABELS[res.outcome]}): ${res.detail || 'unconfirmed'}`);
      }
      return 'Installation marked complete: backend-verified startup on the intended controller.';
    });

  const dismiss = () =>
    run(async () => {
      await post('firmware/install-sessions/dismiss', {
        sessionId: s.sessionId,
        ...(presented.trim() ? { controllerSerial: presented.trim() } : {}),
        note: 'Operator inspected the controller and cleared the interrupted-install record without startup verification.',
      });
      return 'Record cleared as unverified (not marked complete). Reinstall through the wizard with fresh confirmation if needed.';
    });

  return (
    <div key={s.sessionId}>
      <p role="alert">
        <strong>
          Step 1 · Review the interrupted install: {s.stack} {s.firmwareVersion ?? ''} · {s.radioLinkModel ?? s.target ?? 'target unknown'} ·
          phase {s.phase}
        </strong>{' '}
        · controller serial {recordedSerial || 'not recorded'} · firmware SHA-256{' '}
        <code>{String(s.firmwareSha256).slice(0, 12)}…</code>
        {s.verificationStatus ? ` · recorded verification: ${s.verificationStatus}` : ''}
        {s.lastError ? ` · last error: ${s.lastError}` : ''}
      </p>
      <p>{s.recoveryGuidance}</p>

      <p>
        <strong>Step 2 · Reconnect the intended controller and confirm its identity.</strong>{' '}
        {matchingDevices.length > 1
          ? 'Multiple connected controllers report the recorded serial — disconnect the extras; identity will not be guessed.'
          : matchingDevices.length === 1 && firstMatch
            ? `Detected on ${firstMatch.path}${firstMatch.locationId ? ` · USB topology ${firstMatch.locationId}` : ''}${firstMatch.pnpId ? ` · ${firstMatch.pnpId}` : ''}.`
            : recordedSerials.length
              ? 'The recorded controller is not currently detected.'
              : 'No serial was recorded for this session.'}
      </p>
      <div className="tool-row">
        <label>
          Presented controller serial{' '}
          <input
            aria-label="Presented controller serial"
            placeholder={recordedSerial || 'USB serial of the reconnected controller'}
            value={presented}
            onChange={(e) => {
              setPresented(e.target.value);
              // Identity changed: any confirmation, assessment or probe
              // result from the previous serial is stale and must reset.
              setSerialConfirmed(false);
              setAssessment(undefined);
              setProbeNote('');
              setProbeConfirmed(false);
            }}
          />
        </label>
        <button disabled={busy} onClick={assess}>Check identity &amp; assess recovery</button>
      </div>
      {needsSerialConfirm && (
        <label>
          <input type="checkbox" checked={serialConfirmed} onChange={(e) => setSerialConfirmed(e.target.checked)} />
          I confirm serial {presented.trim()} is the same physical controller (its USB serial changed across reboot)
        </label>
      )}

      {assessment && (
        <>
          <p role={assessment.action.startsWith('blocked') ? 'alert' : 'status'}>
            Identity: <strong>{assessment.identityStatus}</strong> · Safest supported operation:{' '}
            <strong>{assessment.action}</strong>
          </p>
          <ol>
            {(assessment.steps as string[]).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </>
      )}

      {assessment?.action === 'verify-startup' && isMsp && identityOk && (
        <div>
          <p>
            <strong>Step 3 · Verify startup (read-only MSP).</strong> Probe the reconnected controller; completion
            unlocks only if the expected {s.stack} firmware is confirmed running.
          </p>
          <div className="tool-row">
            <label>
              Serial port{' '}
              <select aria-label="MSP probe port" value={probePort} onChange={(e) => setProbePort(e.target.value)}>
                <option value="">Select a detected port</option>
                {deviceList.map((d) => (
                  <option key={d.path} value={d.path}>
                    {d.path} · USB {d.serialNumber}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy || !probePort} onClick={probe}>Probe startup (read-only)</button>
          </div>
          {probeNote && <p role={probeConfirmed ? 'status' : 'alert'}>{probeNote}</p>}
        </div>
      )}
      {assessment?.action === 'verify-startup' && isBootloaderRecovery && identityOk && (
        <div>
          <p>
            <strong>Step 3 · Verify the restored bootloader.</strong>{' '}
            Keep only the recovered controller connected in serial-bootloader mode. Marking complete below makes
            the backend probe the bootloader on the recorded serial and check its board ID — USB reappearance
            alone never completes this record.
          </p>
        </div>
      )}
      {assessment?.action === 'verify-startup' && !isMsp && !isBootloaderRecovery && identityOk && (
        <div>
          <p>
            <strong>Step 3 · Verify startup over telemetry.</strong>{' '}
            {telemetryMessage ?? 'Waiting for fresh telemetry from the intended controller… enable USB auto-detection and keep only this controller connected.'}
          </p>
        </div>
      )}
      {(assessment?.action === 'controlled-reinstall' || assessment?.action === 'inspect-then-fresh-install') && (
        <p role="alert">
          Use the firmware installation wizard below for a controlled reinstall of the complete verified image
          with fresh operator confirmation. This record is cleared only after that install&apos;s own startup
          verification succeeds, or via the unverified-clear below.
        </p>
      )}

      {assessment?.canCompleteOnStartupVerification && (
        <p>
          <button className="primary" disabled={busy || !canComplete} onClick={complete}>
            Mark installation complete (startup verified)
          </button>{' '}
          {!canComplete && <span>Unlocks after confirmed startup on the intended controller.</span>}
        </p>
      )}

      {identityOk && (
        <div>
          <label className="fw-check">
            <input
              type="checkbox"
              checked={dismissChecked}
              onChange={(e) => setDismissChecked(e.target.checked)}
            />
            I inspected this controller and understand its recorded install did not complete. Clear this record
            WITHOUT marking the installation complete (startup not verified); automatic resume is never attempted.
          </label>{' '}
          <button disabled={busy || !dismissChecked} onClick={dismiss}>
            Clear record as unverified
          </button>
        </div>
      )}
      {feedback}
    </div>
  );
}

interface LibraryPackage {
  packageId: string;
  stack: string;
  manufacturer?: string;
  target: string;
  version: string;
  boardId?: number;
  hardwareRevision?: string;
  vehicleType?: string;
  mcu?: string;
  fileName: string;
  sha256: string;
  byteCount: number;
  sourceUrl?: string;
  addedAtMs: number;
  lastUsedAtMs?: number;
}

const vehicleTypes = ['Copter', 'Plane', 'Rover', 'Sub', 'Helicopter', 'AntennaTracker'] as const;

const stacks = ['ardupilot', 'px4', 'radiolink', 'betaflight', 'inav'] as const;

// Offline firmware library panel (Prompt 14): packages stored by the engine with
// SHA-256 integrity, verified before every install use. Works without network once
// imported/downloaded.
export function FirmwareLibraryPanel() {
  const list = useRead('firmware/library', 5000);
  const usage = useRead('firmware/library/usage', 5000);
  const packages: LibraryPackage[] = (list.data?.packages as LibraryPackage[]) ?? [];
  const totalBytes = Number(usage.data?.totalBytes ?? list.data?.totalBytes ?? 0);
  const [stack, setStack] = useState<(typeof stacks)[number]>('betaflight');
  const [target, setTarget] = useState('');
  const [version, setVersion] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [boardIdText, setBoardIdText] = useState('');
  const [hardwareRevision, setHardwareRevision] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [mcu, setMcu] = useState('');
  const [apFamily, setApFamily] = useState<(typeof vehicleTypes)[number]>('Copter');
  const [px4File, setPx4File] = useState('');
  const [px4Release, setPx4Release] = useState('');
  const [downloadSha, setDownloadSha] = useState('');
  const [busyPkg, setBusyPkg] = useState('');
  const { run, busy, feedback } = useTask();
  const fmtBytes = (n: number) =>
    n > 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MiB` : n > 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} B`;
  const boardId = /^\d+$/.test(boardIdText.trim()) ? Number(boardIdText.trim()) : undefined;
  const metaFields = {
    ...(boardId !== undefined ? { boardId } : {}),
    ...(hardwareRevision.trim() ? { hardwareRevision: hardwareRevision.trim() } : {}),
    ...(vehicleType ? { vehicleType } : {}),
    ...(mcu.trim() ? { mcu: mcu.trim() } : {}),
  };
  // Organized display: group consecutive packages (list is sorted by
  // stack/target/version) under stack + model headings.
  const groups: { key: string; heading: string; items: LibraryPackage[] }[] = [];
  for (const p of packages) {
    const key = `${p.stack}/${p.target}`;
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(p);
    else groups.push({ key, heading: `${p.stack} · ${p.manufacturer ? `${p.manufacturer} · ` : ''}${p.target}`, items: [p] });
  }

  return (
    <Section title="Offline firmware library">
      <p>
        Stored packages: <strong>{packages.length}</strong> · Storage used: <strong>{fmtBytes(totalBytes)}</strong>.
        Cached files are SHA-256 verified before every installation use and remain available offline.
      </p>
      {packages.length === 0 && <p role="status">No firmware packages stored yet. Import a local file or download a release below.</p>}
      {groups.map((group) => (
        <div key={group.key}>
          <h3>{group.heading}</h3>
          {group.items.map((p) => (
        <div key={p.packageId} className="tool-row">
          <span>
            <strong>{p.stack}</strong> {p.manufacturer ? `${p.manufacturer} · ` : ''}
            {p.target} {p.version}
            {libraryPackageMetaLabel(p) ? ` · ${libraryPackageMetaLabel(p)}` : ''}
            {' '}· {p.fileName} · {fmtBytes(p.byteCount)} · <code>{p.sha256.slice(0, 12)}…</code>
            {p.sourceUrl ? (
              <> · <a href={p.sourceUrl} target="_blank" rel="noreferrer">source</a></>
            ) : ''}
          </span>
          <button
            disabled={busy || !!busyPkg}
            onClick={() =>
              run(async () => {
                setBusyPkg(p.packageId);
                try {
                  const v = await post<{ status: string }>('firmware/library/verify', { packageId: p.packageId });
                  return `Verify ${p.target} ${p.version}: ${v.status}`;
                } finally {
                  setBusyPkg('');
                }
              })
            }
          >
            Verify integrity
          </button>
          <button
            disabled={busy || !!busyPkg}
            onClick={() =>
              run(async () => {
                if (!confirm(`Remove ${p.stack} ${p.target} ${p.version} from the offline library?`)) return 'Removal cancelled.';
                setBusyPkg(p.packageId);
                try {
                  await post('firmware/library/remove', { packageId: p.packageId });
                  return `Removed ${p.target} ${p.version} from the offline library.`;
                } finally {
                  setBusyPkg('');
                }
              })
            }
          >
            Remove
          </button>
        </div>
          ))}
        </div>
      ))}
      <div className="tool-row">
        <label>
          Firmware family (stack){' '}
          <select value={stack} onChange={(e) => setStack(e.target.value as (typeof stacks)[number])}>
            {stacks.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <input aria-label="Library target" placeholder="Target / board (e.g. MATEKF405TE)" value={target} onChange={(e) => setTarget(e.target.value)} />
        <input aria-label="Library version" placeholder="Version (e.g. 9.1.0)" value={version} onChange={(e) => setVersion(e.target.value)} />
        <input aria-label="Library manufacturer" placeholder="Manufacturer (optional)" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
      </div>
      <div className="tool-row">
        <input aria-label="Library board ID" placeholder="Board ID (optional, e.g. 50)" inputMode="numeric" value={boardIdText} onChange={(e) => setBoardIdText(e.target.value)} />
        <input aria-label="Library hardware revision" placeholder="Hardware revision (optional)" value={hardwareRevision} onChange={(e) => setHardwareRevision(e.target.value)} />
        <label>
          Vehicle type{' '}
          <select aria-label="Library vehicle type" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)}>
            <option value="">Not recorded</option>
            {vehicleTypes.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <input aria-label="Library MCU" placeholder="MCU family (optional, e.g. H743)" value={mcu} onChange={(e) => setMcu(e.target.value)} />
      </div>
      <div className="tool-row">
        <label>
          Import local firmware file{' '}
          <input
            type="file"
            aria-label="Firmware library import file"
            disabled={busy || !target.trim() || !/^\d+\.\d+\.\d+$/.test(version.trim())}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void run(async () => {
                const data = await post('firmware/library/import', {
                  stack,
                  target: target.trim(),
                  version: version.trim(),
                  ...(manufacturer.trim() ? { manufacturer: manufacturer.trim() } : {}),
                  ...metaFields,
                  fileName: file.name,
                  base64: await base64(file),
                });
                return `Stored ${(data as LibraryPackage).target} ${(data as LibraryPackage).version} in the offline library.`;
              });
            }}
          />
        </label>
      </div>
      {stack === 'ardupilot' && (
        <div className="tool-row">
          <label>
            Vehicle family{' '}
            <select aria-label="ArduPilot vehicle family" value={apFamily} onChange={(e) => setApFamily(e.target.value as (typeof vehicleTypes)[number])}>
              {vehicleTypes.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <span>Board and version are the Target/Version/Board ID fields above (version required).</span>
          <button
            disabled={busy || !target.trim() || boardId === undefined || !/^\d+\.\d+\.\d+$/.test(version.trim())}
            onClick={() =>
              run(async () => {
                const data = await post('firmware/library/download', {
                  stack: 'ardupilot', family: apFamily, board: target.trim(), boardId, version: version.trim(),
                });
                return `Downloaded and stored ${(data as LibraryPackage).target} ${(data as LibraryPackage).version} offline.`;
              })
            }
          >
            Download ArduPilot release to library
          </button>
        </div>
      )}
      {stack === 'px4' && (
        <div className="tool-row">
          <input aria-label="PX4 firmware file" placeholder="File (e.g. px4_fmu-v6_default.px4)" value={px4File} onChange={(e) => setPx4File(e.target.value.trim())} />
          <input aria-label="PX4 release tag" placeholder="Release (e.g. v1.16.0)" value={px4Release} onChange={(e) => setPx4Release(e.target.value.trim())} />
          <button
            disabled={busy || !/^[\w-]+_default\.px4$/i.test(px4File) || !/^v\d+\.\d+\.\d+$/.test(px4Release) || boardId === undefined}
            onClick={() =>
              run(async () => {
                const data = await post('firmware/library/download', {
                  stack: 'px4', file: px4File, release: px4Release, boardId,
                });
                return `Downloaded and stored ${(data as LibraryPackage).target} ${(data as LibraryPackage).version} offline.`;
              })
            }
          >
            Download PX4 release to library
          </button>
        </div>
      )}
      {(stack === 'betaflight' || stack === 'inav' || stack === 'radiolink') && (
        <div className="tool-row">
          <input
            aria-label="Release SHA-256 for library download"
            placeholder={
              stack === 'radiolink'
                ? 'Release ID / SHA-256 pin for the exact model in Target above'
                : 'Release SHA-256 from the catalog above'
            }
            value={downloadSha}
            onChange={(e) => setDownloadSha(e.target.value.trim())}
          />
          <button
            disabled={busy || !target.trim() || !/^[a-f0-9]{64}$/i.test(downloadSha)}
            onClick={() =>
              run(async () => {
                const data = await post(
                  'firmware/library/download',
                  stack === 'radiolink'
                    ? { stack: 'radiolink', boardId: 3, model: target.trim(), id: downloadSha.toLowerCase() }
                    : {
                        stack,
                        target: target.trim().toUpperCase(),
                        sha256: downloadSha.toLowerCase(),
                        ...(manufacturer.trim() ? { manufacturer: manufacturer.trim() } : {}),
                        ...metaFields,
                      },
                );
                return `Downloaded and stored ${(data as LibraryPackage).target} ${(data as LibraryPackage).version} offline.`;
              })
            }
          >
            Download release to library
          </button>
        </div>
      )}
      {feedback}
    </Section>
  );
}
