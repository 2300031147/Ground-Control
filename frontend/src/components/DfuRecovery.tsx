import type { Fields } from '../contracts.ts';
import React, { useEffect, useRef, useState } from 'react';
import { DfuTransport, applicationPlan, digest, type Restart } from '../planning/dfuse.ts';
import {
  buildMultiRegionPlan,
  detectDfuStorageLayout,
  executeMultiRegionDfu,
  mandatoryFlashProtection,
  parseMultiRegionDfuSe,
  parseMultiRegionHex,
  selectRecoveryMethod,
  STM32_INTERNAL_BASE,
  type BoardFlashProfile,
  type BoardSelection,
  type DfuStorageDetection,
  type MultiRegionExecutionResult,
  type MandatoryFlashProtection,
  type MultiRegionPayload,
  type PlannedRegion,
  type RecoveryMethodSelection,
  type ReservedRange,
} from '../planning/storageRecovery.ts';
import { station, useTask, base64 } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';
import { saveBytes } from '../api/browserFiles.ts';
import { compatibleLibraryQuery } from '../planning/firmwareLibrary.ts';
import {
  DFU_VEHICLE_TYPES, effectiveDfuVehicleType, normalizeDfuVehicleType,
} from '../planning/dfuVehicleType.ts';
import { postMandatory } from '../planning/installSessionPersistence.ts';

/**
 * Associate a raw .dfu/.hex package with verified library metadata by exact
 * SHA-256: when the identical bytes are in the offline library, its recorded
 * version is trustworthy enough to carry into the install session and
 * verification. Raw containers themselves carry no version.
 */
async function libraryVersionForSha(
  stack: string,
  boardId: number | undefined,
  sha256: string,
): Promise<{ version?: string; libraryPackageId?: string; vehicleType?: string } | undefined> {
  try {
    const query = compatibleLibraryQuery({
      stack,
      target: 'unknown',
      ...(boardId !== undefined ? { boardId } : {}),
    });
    const res = await station(`firmware/library/compatible?${query}`) as any;
    const matches = (res?.packages ?? []).filter(
      (p: any) => p.sha256?.toLowerCase() === sha256.toLowerCase(),
    );
    // Identical bytes under several records (Prompt 10): claim an identity
    // only when every sha match records the same version/target/type —
    // never guess the first match's provenance for the install session.
    if (!matches.length) return undefined;
    const identities = new Set(matches.map((p: any) =>
      `${p.target ?? ''}|${p.version ?? ''}|${normalizeDfuVehicleType(p.vehicleType) ?? ''}`));
    if (identities.size > 1) return undefined;
    const pkg = matches[0];
    const vehicleType = normalizeDfuVehicleType(pkg?.vehicleType);
    return pkg ? { version: pkg.version, libraryPackageId: pkg.packageId, ...(vehicleType ? { vehicleType } : {}) } : undefined;
  } catch {
    return undefined;
  }
}
import { restartNotice, type Stack } from '../planning/firmwareUpdate.ts';
import { PostInstallVerification } from './PostInstallVerification.tsx';
import { persistFirmwareBackup, verifyPersistedFirmwareBackup } from '../planning/backupStore.ts';

/**
 * Effective flash protection for multi-region recovery: the mandatory
 * floor from the verified hardware profile for the detected layout, plus
 * any operator-added reservation. Manual settings can only add protection;
 * they can never weaken or remove the mandatory floor.
 */
function effectiveReserved(
  detection: DfuStorageDetection,
  extraKiB: number,
  selection?: BoardSelection,
): { reserved: ReservedRange[]; mandatory: MandatoryFlashProtection | null; error?: string; candidates: BoardFlashProfile[] } {
  const m = mandatoryFlashProtection(detection, selection);
  if ('error' in m) return { reserved: [], mandatory: null, error: m.error, candidates: m.candidates ?? [] };
  const reserved: ReservedRange[] = [...m.reserved];
  if (extraKiB > 0) {
    // Additional protection starts AT the mandatory boundary (the board's
    // application offset), never from flash base, and its end is rounded
    // up to a sector boundary within the detected capacity.
    const mandatoryEnd = STM32_INTERNAL_BASE + m.board.appOffset;
    let extraEnd = mandatoryEnd + extraKiB * 1024;
    const baseRegion = detection.internal.find((r) => r.baseAddress === STM32_INTERNAL_BASE);
    if (baseRegion) {
      const sectors = [...baseRegion.sectors].sort((a, b) => a.address - b.address);
      let cursor = STM32_INTERNAL_BASE;
      let aligned: number | undefined;
      for (const s of sectors) {
        cursor += s.bytes;
        if (cursor >= extraEnd) { aligned = cursor; break; }
      }
      if (aligned === undefined) {
        return { reserved: [], mandatory: null, candidates: m.candidates, error: 'Additional reserved region exceeds the detected flash capacity.' };
      }
      extraEnd = aligned;
    }
    if (extraEnd > STM32_INTERNAL_BASE + m.board.flashBytes) {
      return { reserved: [], mandatory: null, candidates: m.candidates, error: 'Additional reserved region exceeds the verified flash capacity for this board.' };
    }
    reserved.push({
      destination: 'internal',
      startAddress: mandatoryEnd,
      endAddress: extraEnd,
      label: `Operator-added reservation beyond mandatory boundary (${extraKiB} KiB past ${m.board.model} application offset, sector-aligned)`,
    });
  }
  return { reserved, mandatory: m, candidates: m.candidates };
}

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

async function connectMultiRegion(device: Fields, fn: (detection: DfuStorageDetection) => Promise<any>) {
  if (!device.serialNumber) throw Error('No stable USB serial number.');
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const detection = detectDfuStorageLayout(device.configuration.interfaces ?? []);
    const primary = detection.internal[0] ?? detection.external[0];
    if (!primary) throw Error('No readable, erasable, writable STM32 DFU storage region detected.');
    await device.claimInterface(primary.interfaceNumber);
    await device.selectAlternateInterface(primary.interfaceNumber, primary.alternate);
    return await fn(detection);
  } finally {
    await device.close().catch(() => {});
  }
}

const fmtHex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(8, '0');

export default function DfuRecovery({ open = false }: { open?: boolean }) {
  const [file, pick] = useState<File | null>(null),
    [hash, setHash] = useState(''),
    [stage, setStage] = useState<Fields | null>(null),
    [backup, setBackup] = useState<Fields | null | undefined>(null);
  const [progress, update] = useState(''),
    [confirmed, confirmBench] = useState(false);
  const [verifyState, setVerifyState] = useState<{
    serial: string; started: number; installSessionId?: string; stack: Stack;
    version?: string; family?: string; channel?: string; model?: string; boardId?: number;
    recoveryKind?: 'dfu-single-region' | 'dfu-multi-region';
    restart?: Restart;
  }>();
  const [multiFile, setMultiFile] = useState<File | null>(null);
  const [multiHash, setMultiHash] = useState('');
  /** Firmware family of the multi-region package, selected by the operator
   *  (.dfu/.hex containers carry no family identity of their own). */
  const [multiFamily, setMultiFamily] = useState<'ardupilot' | 'px4' | ''>('');
  const [multiState, setMultiState] = useState<{
    device: Fields;
    serial: string;
    detection: DfuStorageDetection;
    payloads: MultiRegionPayload[];
    plan: PlannedRegion[];
    errors: string[];
    selection: RecoveryMethodSelection;
    /** Mandatory bootloader protection from the verified hardware profile. */
    mandatory: MandatoryFlashProtection | null;
    /** Reviewed board candidates when the geometry is ambiguous. */
    boardCandidates: BoardFlashProfile[];
    /** Exact board selection snapshot used for this plan. */
    boardSelection?: BoardSelection;
  } | null>(null);
  const [chosenBoardId, setChosenBoardId] = useState('');
  const [chosenRevision, setChosenRevision] = useState('');
  // Board candidates persist across selection changes (unlike multiState,
  // which is cleared for revalidation): a single-candidate geometry that
  // still needs revision confirmation must keep its selectors reachable.
  const [multiCandidates, setMultiCandidates] = useState<BoardFlashProfile[]>([]);
  const [singleFamily, setSingleFamily] = useState<'ardupilot' | 'px4' | ''>('');
  // Operator-selected aircraft type for raw packages with no library
  // claim (Prompt 13); recorded on the session and compared against
  // the post-restart MAV_TYPE. Reset whenever the attempt is cleared.
  const [singleVehicleType, setSingleVehicleType] = useState('');
  const [multiVehicleType, setMultiVehicleType] = useState('');
  const [singleBoardId, setSingleBoardId] = useState('');
  const [singleRevision, setSingleRevision] = useState('');
  const [singleCandidates, setSingleCandidates] = useState<BoardFlashProfile[]>([]);
  // A readback-verified flash whose restart-requested recording failed
  // (Prompt 14): programming/erasing is blocked until the SAME
  // idempotent transition is recorded — never reflash a verified image
  // because the session write transiently failed.
  const [unrecordedReadback, setUnrecordedReadback] = useState<{
    sessionId: string; retry: () => Promise<void>;
  } | undefined>();
  function assertRecordable() {
    if (unrecordedReadback) {
      throw Error(
        'A verified DFU readback is not yet recorded on its install session. ' +
        'Retry recording below — do not inspect or program again (that would re-erase a verified flash).',
      );
    }
  }
  const [multiConfirm, setMultiConfirm] = useState(false);
  const [multiResult, setMultiResult] = useState<MultiRegionExecutionResult | null>(null);
  /** Operator-added reservation beyond the mandatory profile floor (KiB). */
  const [extraReserveKiB, setExtraReserveKiB] = useState(0);
  const { run, busy, feedback } = useTask();
  // Prompt 5: attempt generation. Every new inspection/selection change
  // invalidates in-flight completions from earlier attempts, and prior
  // verification results never survive into a new attempt.
  const attemptRef = useRef(0);
  function clear() {
    attemptRef.current += 1;
    setStage(null);
    setBackup(null);
    setVerifyState(undefined);
    setMultiResult(null);
    setSingleVehicleType('');
    setMultiVehicleType('');
    confirmBench(false);
    update('');
  }
  // Multi-region selection changes start a new attempt: drop any previous
  // attempt's startup-verification panel immediately.
  useEffect(() => {
    setVerifyState(undefined);
  }, [multiFile, multiHash, multiFamily, chosenBoardId, chosenRevision, extraReserveKiB]);
  const inspect = () =>
    run(async () => {
      assertRecordable();
      clear();
      const device = await navigator.usb.requestDevice({ filters: [{ vendorId: 0x0483, productId: 0xdf11 }] });
      await isolated();
      if (!file) throw Error('Select a firmware file.');
      const report = await station('firmware/inspect', { base64: await base64(file), sha256: hash.toLowerCase() });
      await connect(device, async (io: any, descriptor: string) => {
        // Automatic method selection: dual-bank/external layouts must use the
        // multi-region flow below — the single-region plan would mis-map banks.
        const layout = detectDfuStorageLayout(device.configuration?.interfaces ?? []);
        if (layout.hasExternalFlash || layout.hasDualBank) {
          throw Error(
            `Detected ${layout.summary}. Use the multi-region / dual-bank / external flash flow below — single-region recovery is blocked for this layout.`,
          );
        }
        if (!singleFamily) throw Error('Select the firmware family (ArduPilot or PX4) for this package.');
        const singleSelection: BoardSelection | undefined = singleBoardId
          ? { boardId: singleBoardId, ...(singleRevision ? { revision: singleRevision } : {}) }
          : undefined;
        const protection = mandatoryFlashProtection(layout, singleSelection);
        if ('error' in protection) {
          setSingleCandidates(protection.candidates ?? []);
          if ((protection.candidates ?? []).length === 1) setSingleBoardId(protection.candidates![0]!.id);
          throw Error(protection.error);
        }
        setSingleCandidates(protection.candidates);
        const board = protection.board;
        const supported = singleFamily === 'px4' ? board.px4BoardId !== undefined : board.ardupilotBoardId !== undefined;
        if (!supported) {
          throw Error(`Board ${board.manufacturer} ${board.model} has no reviewed ${singleFamily} target. Unsupported firmware/board combination blocked.`);
        }
        const plan = applicationPlan(descriptor, report, {
          applicationBase: STM32_INTERNAL_BASE + board.appOffset,
          flashBytes: board.flashBytes,
          ...(board.reservedTailBytes ? { reservedTailBytes: board.reservedTailBytes } : {}),
        });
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
          mandatory: protection,
          expires: Date.now() + 300000,
        });
        update('Backup downloaded. Select the saved copy below for comparison.');
      });
    });
  const program = () =>
    run(async () => {
      assertRecordable();
      // Persistent install session recorded before erase: an interrupted
      // WebUSB recovery is found again after an app restart. Session
      // completion still requires post-restart startup verification.
      let sessionId: string | undefined;
      let erased = false;
      const attempt = attemptRef.current;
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
        const singleBoard = (s.mandatory as MandatoryFlashProtection | undefined)?.board;
        // The firmware family is mandatory: the backend session stack must
        // be the real family so post-reboot verification uses the matching
        // protocol/board expectations (a generic 'dfu' stack can never
        // verify). Re-enforce profile support at program time as in inspect.
        if (!singleFamily) throw Error('Select the firmware family (ArduPilot or PX4) for this package.');
        if (singleBoard) {
          const supported = singleFamily === 'px4' ? singleBoard.px4BoardId !== undefined : singleBoard.ardupilotBoardId !== undefined;
          if (!supported) {
            throw Error(`Board ${singleBoard.manufacturer} ${singleBoard.model} has no reviewed ${singleFamily} target. Unsupported firmware/board combination blocked.`);
          }
        }
        const singleProfileBoardId = singleFamily === 'px4' ? singleBoard?.px4BoardId : singleBoard?.ardupilotBoardId;
        const singleSha = await digest(bytes);
        const singleLibraryPkg = await libraryVersionForSha(singleFamily, singleProfileBoardId, singleSha);
        const singleLibraryVersion = singleLibraryPkg?.version;
        // Validated aircraft type (Prompt 13): digest-bound library claim
        // or explicit operator selection, recorded so startup
        // verification compares it against the live MAV_TYPE.
        const singleVehicleTypeResolved = effectiveDfuVehicleType(singleLibraryPkg?.vehicleType, singleVehicleType);
        const begun = await post<{ sessionId: string }>('firmware/install-sessions', {
          kind: 'dfu',
          stack: singleFamily,
          target: file.name,
          ...(singleProfileBoardId !== undefined ? { boardId: String(singleProfileBoardId) } : {}),
          ...(singleLibraryVersion ? { firmwareVersion: singleLibraryVersion } : {}),
          ...(singleVehicleTypeResolved ? { vehicleType: singleVehicleTypeResolved } : {}),
          ...(singleLibraryPkg?.libraryPackageId ? { libraryPackageId: singleLibraryPkg.libraryPackageId } : {}),
          controllerSerial: s.serial,
          firmwareSha256: singleSha,
        });
        sessionId = begun.sessionId;
        await post('firmware/install-sessions/phase', { sessionId, phase: 'programming' });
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
              const allowed = Date.now() <= s.expires;
              if (allowed) erased = true;
              return allowed;
            },
            (pct: any) => update(pct === 100 ? 'Checking full readback…' : 'Programming ' + pct + '%'),
            singleBoard ? {
              applicationBase: STM32_INTERNAL_BASE + singleBoard.appOffset,
              flashBytes: singleBoard.flashBytes,
              ...(singleBoard.reservedTailBytes ? { reservedTailBytes: singleBoard.reservedTailBytes } : {}),
            } : undefined,
          );
        });
        const showVerifyState = () => setVerifyState({
          serial: s.serial, started: Date.now(), installSessionId: sessionId,
          stack: singleFamily === 'px4' ? 'px4' : 'ardupilot',
          version: singleLibraryVersion ?? '',
          family: singleVehicleTypeResolved ?? '',
          boardId: singleProfileBoardId ?? 0,
          model: singleBoard?.model ?? '',
          channel: 'DFU single-region',
          recoveryKind: 'dfu-single-region',
          restart,
        });
        const showVerified = () => update('Application readback verified. ' + restartNotice(restart) + ' Confirm startup below before flying. Not marked complete until startup is verified.');
        if (sessionId) {
          // Mandatory, idempotent recording of the readback evidence
          // (Prompt 14): retried, never swallowed. On ultimate failure
          // the verified image is preserved as evidence in the UI and
          // only the recording may be retried — no reflash, and NOT the
          // fail path (the flash succeeded).
          try {
            await postMandatory(() => post('firmware/install-sessions/phase', {
              sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
            }), { label: 'DFU readback verification (single-region)' });
          } catch (recordError) {
            if (attemptRef.current === attempt) {
              setUnrecordedReadback({
                sessionId,
                retry: async () => {
                  await postMandatory(() => post('firmware/install-sessions/phase', {
                    sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
                  }), { label: 'DFU readback verification (single-region) retry' });
                  setUnrecordedReadback(undefined);
                  if (attemptRef.current === attempt) { showVerifyState(); showVerified(); }
                },
              });
            }
            update('Application readback verified on the controller, but recording it on the install session failed: ' +
              (recordError instanceof Error ? recordError.message : String(recordError)) +
              ' The verified image stays on the controller — do not reflash. Retry recording below.');
            return;
          }
        }
        if (attemptRef.current === attempt) showVerifyState();
        showVerified();
      } catch (e) {
        if (sessionId) {
          // Failure recording is mandatory too, but must not mask the
          // original error: combine both if recording also fails.
          try {
            await postMandatory(() => post('firmware/install-sessions/fail', {
              sessionId, error: e instanceof Error ? e.message : String(e), beforeErase: !erased,
            }), { label: 'DFU failure state (single-region)', attempts: 2 });
          } catch (recordError) {
            update('Recovery stopped. Check the board before rebooting.');
            throw new Error(
              (e instanceof Error ? e.message : String(e)) +
              ' Also, the failure state could not be recorded on the install session: ' +
              (recordError instanceof Error ? recordError.message : String(recordError)),
            );
          }
        }
        update('Recovery stopped. Check the board before rebooting.');
        throw e;
      }
    });

  const inspectMulti = () =>
    run(async () => {
      assertRecordable();
      attemptRef.current += 1;
      setVerifyState(undefined);
      setMultiState(null);
      setMultiResult(null);
      setMultiConfirm(false);
      if (!multiFile || !/^[0-9a-f]{64}$/i.test(multiHash)) {
        throw Error('Select a .dfu/.hex package and supply its 64-character SHA-256.');
      }
      const raw = new Uint8Array(await multiFile.arrayBuffer());
      const actualHash = await digest(raw);
      if (actualHash !== multiHash.toLowerCase()) throw Error('Package SHA-256 mismatch.');
      const isHex = /\.hex$/i.test(multiFile.name);
      const payloads = isHex ? await parseMultiRegionHex(raw) : await parseMultiRegionDfuSe(raw);
      const device = await navigator.usb.requestDevice({ filters: [{ vendorId: 0x0483, productId: 0xdf11 }] });
      await isolated();
      await connectMultiRegion(device, async (detection) => {
        const boardSelection: BoardSelection | undefined = chosenBoardId
          ? { boardId: chosenBoardId, ...(chosenRevision ? { revision: chosenRevision } : {}) }
          : undefined;
        const { reserved, mandatory, error: mandatoryError, candidates } =
          effectiveReserved(detection, extraReserveKiB, boardSelection);
        setMultiCandidates(candidates);
        if (candidates.length === 1 && !candidates.some((b) => b.id === chosenBoardId)) {
          setChosenBoardId(candidates[0]!.id);
        }
        const { plan, errors } = buildMultiRegionPlan(detection, payloads, reserved);
        if (mandatoryError) errors.push(mandatoryError);
        // The selected firmware family must have a reviewed target on the
        // resolved board profile (most ArduPilot-only boards have no PX4
        // target); block the combination instead of programming blind.
        if (multiFamily && mandatory?.board) {
          const supported = multiFamily === 'px4'
            ? mandatory.board.px4BoardId !== undefined
            : mandatory.board.ardupilotBoardId !== undefined;
          if (!supported) {
            errors.push(`Board ${mandatory.board.manufacturer} ${mandatory.board.model} has no reviewed ${multiFamily} target. Unsupported firmware/board combination blocked.`);
          }
        }
        const selection = selectRecoveryMethod(detection, payloads);
        setMultiState({
          device,
          serial: device.serialNumber,
          detection,
          payloads,
          plan,
          errors,
          selection,
          mandatory,
          boardCandidates: candidates,
          boardSelection,
        });
        update(errors.length ? 'Validation blocked one or more regions.' : 'All storage regions validated independently.');
      });
    });

  const programMulti = () =>
    run(async () => {
      assertRecordable();
      const attempt = attemptRef.current;
      if (!multiState || multiState.selection.method === 'blocked' || multiState.errors.length || !multiConfirm || !multiState.plan.length) {
        throw Error('Resolve validation errors and confirm all regions before programming.');
      }
      if (!multiFamily) throw Error('Select the firmware family (ArduPilot or PX4) for this package before programming.');
      // Re-enforce family support against the resolved profile at program
      // time (the family/board selection may have changed after inspect).
      const programBoard = multiState.mandatory?.board;
      if (programBoard) {
        const supported = multiFamily === 'px4'
          ? programBoard.px4BoardId !== undefined
          : programBoard.ardupilotBoardId !== undefined;
        if (!supported) {
          throw Error(`Board ${programBoard.manufacturer} ${programBoard.model} has no reviewed ${multiFamily} target. Unsupported firmware/board combination blocked.`);
        }
      }
      await isolated();
      // Persistent session before any region erase; completion waits for
      // post-restart startup verification like every other install path.
      // The resolved board profile contributes the target board ID for the
      // selected family; version stays unrecorded for raw .dfu/.hex
      // packages, so backend verification stays explicitly unconfirmed
      // until identity evidence matches what was recorded.
      const profileBoardId = multiFamily === 'px4'
        ? multiState.mandatory?.board.px4BoardId
        : multiState.mandatory?.board.ardupilotBoardId;
      const libraryPkg = await libraryVersionForSha(multiFamily, profileBoardId, multiHash.toLowerCase());
      const libraryVersion = libraryPkg?.version;
      const multiVehicleTypeResolved = effectiveDfuVehicleType(libraryPkg?.vehicleType, multiVehicleType);
      const begun = await post<{ sessionId: string }>('firmware/install-sessions', {
        kind: 'dfu-multi-region',
        stack: multiFamily,
        target: multiFile?.name,
        ...(profileBoardId !== undefined ? { boardId: String(profileBoardId) } : {}),
        ...(libraryVersion ? { firmwareVersion: libraryVersion } : {}),
        ...(multiVehicleTypeResolved ? { vehicleType: multiVehicleTypeResolved } : {}),
        ...(libraryPkg?.libraryPackageId ? { libraryPackageId: libraryPkg.libraryPackageId } : {}),
        controllerSerial: multiState.serial,
        firmwareSha256: multiHash.toLowerCase(),
      });
      const sessionId = begun.sessionId;
      await post('firmware/install-sessions/phase', { sessionId, phase: 'programming' });
      // Actual erase state, preserved through every exception path: the
      // executor fires onFlashModified the moment the first erase is
      // issued; identity/layout validation failures before that never
      // modified flash and must record as before-erase failures.
      let flashModified = false;
      try {
        const result = await connectMultiRegion(multiState.device, async (detection) => {
          if (multiState.device.serialNumber !== multiState.serial) {
            throw Error('USB serial changed before erase.');
          }
          if (detection.summary !== multiState.detection.summary) {
            throw Error('Storage layout changed before erase. Re-inspect device.');
          }
          const mandatoryNow = mandatoryFlashProtection(detection, multiState.boardSelection);
          if ('error' in mandatoryNow) throw Error(mandatoryNow.error);
          return executeMultiRegionDfu(multiState.device, multiState.plan, (label, pct) => {
            update(`${label} · ${pct}%`);
          }, {
            // Persist every pre-erase backup (IndexedDB + downloadable copy)
            // and read it back before any sector is erased; execution aborts
            // if persistence or read-back verification fails.
            onBackup: async (info, bytes) => {
              const key = `${multiState.serial}-0x${info.address.toString(16)}-${info.sha256.slice(0, 16)}`;
              const id = await persistFirmwareBackup(key, bytes);
              saveBytes(
                `multiregion-backup-${info.regionName.replace(/[^\w.-]+/g, '_')}-0x${info.address.toString(16)}-${info.sha256.slice(0, 12)}.bin`,
                bytes,
              );
              update(`Backup persisted for ${info.regionName} @ 0x${info.address.toString(16)} (SHA-256 ${info.sha256.slice(0, 12)}…).`);
              return id;
            },
            verifyBackup: async (info, persistedId) => {
              const ok = await verifyPersistedFirmwareBackup(persistedId, info.sha256);
              if (ok) update(`Persisted backup read-back verified for ${info.regionName}.`);
              return ok;
            },
            reserved: effectiveReserved(detection, extraReserveKiB, multiState.boardSelection).reserved,
            onFlashModified: () => { flashModified = true; },
          });
        });
        if (attemptRef.current === attempt) setMultiResult(result);
        setMultiConfirm(false);
        const showMultiVerifyState = () => setVerifyState({
          serial: multiState.serial, started: Date.now(), installSessionId: sessionId,
          stack: multiFamily,
          version: libraryVersion ?? '',
          family: multiVehicleTypeResolved ?? '',
          boardId: profileBoardId ?? 0,
          model: multiState.mandatory?.board.model ?? '',
          channel: 'DFU multi-region',
          recoveryKind: 'dfu-multi-region',
          ...(result.restart ? { restart: result.restart } : {}),
        });
        if (result.overallStatus === 'complete-verified') {
          // Mandatory idempotent recording (Prompt 14), as in the
          // single-region flow: failure keeps the verified result
          // visible and offers recording-retry only — never reflash.
          try {
            await postMandatory(() => post('firmware/install-sessions/phase', {
              sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
            }), { label: 'DFU readback verification (multi-region)' });
          } catch (recordError) {
            if (attemptRef.current === attempt) {
              setUnrecordedReadback({
                sessionId,
                retry: async () => {
                  await postMandatory(() => post('firmware/install-sessions/phase', {
                    sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
                  }), { label: 'DFU readback verification (multi-region) retry' });
                  setUnrecordedReadback(undefined);
                  if (attemptRef.current === attempt) {
                    showMultiVerifyState();
                    update(`All ${result.regions.length} region(s) verified. ${result.restart ? restartNotice(result.restart) : 'Restart manually.'} Not marked complete until startup is confirmed.`);
                  }
                },
              });
            }
            update('All regions verified on the controller, but recording it on the install session failed: ' +
              (recordError instanceof Error ? recordError.message : String(recordError)) +
              ' The verified image stays on the controller — do not reflash. Retry recording below.');
            return;
          }
          if (attemptRef.current === attempt) showMultiVerifyState();
        } else {
          try {
            await postMandatory(() => post('firmware/install-sessions/fail', {
              sessionId, error: 'Multi-region programming did not verify every region.',
              // Derive from the actual execution outcome: a failure is
              // "before erase" only when no region was actually modified.
              beforeErase: !result.regions.some((r: any) => r.flashModified),
            }), { label: 'DFU failure state (multi-region incomplete)', attempts: 2 });
          } catch (recordError) {
            throw new Error(
              'Multi-region programming did not verify every region. Also, the failure state could not be recorded on the install session: ' +
              (recordError instanceof Error ? recordError.message : String(recordError)),
            );
          }
        }
        update(
          result.overallStatus === 'complete-verified'
            ? `All ${result.regions.length} region(s) verified. ${result.restart ? restartNotice(result.restart) : 'Restart manually.'} Not marked complete until startup is confirmed.`
            : result.recoveryGuidance,
        );
      } catch (e) {
        try {
          await postMandatory(() => post('firmware/install-sessions/fail', {
            sessionId, error: e instanceof Error ? e.message : String(e),
            // Actual erase state (see onFlashModified above): validation
            // failures before the first erase are before-erase failures.
            beforeErase: !flashModified,
          }), { label: 'DFU failure state (multi-region)', attempts: 2 });
        } catch (recordError) {
          throw new Error(
            (e instanceof Error ? e.message : String(e)) +
            ' Also, the failure state could not be recorded on the install session: ' +
            (recordError instanceof Error ? recordError.message : String(recordError)),
          );
        }
        throw e;
      }
    });

  return (
    <details open={open}>
      <summary>STM32 DfuSe application, dual-bank &amp; external flash recovery · WebUSB</summary>
      <p>
        Supports internal single-bank/dual-bank flash and external QSPI/OSPI/SPI DFU alternates with independent
        capacity checks, reserved bootloader preservation, ordered external-then-internal programming, and full
        readback verification across all regions before restart.
      </p>
      <p>
        Disconnect propulsion and flight links, disable USB discovery and use stable power. Keep this tab open.
        Option Bytes, OTP, and protected sectors remain blocked.
      </p>
      {!navigator.usb ? (
        <p>WebUSB unavailable. Use a supported secure browser on localhost.</p>
      ) : (
        <fieldset disabled={busy}>
          <legend>Single-region application (.dfu)</legend>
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
          <label>
            Firmware family in this package
            <select
              value={singleFamily}
              onChange={(e) => { setSingleFamily(e.target.value as 'ardupilot' | 'px4' | ''); clear(); }}
            >
              <option value="">Select firmware family</option>
              <option value="ardupilot">ArduPilot</option>
              <option value="px4">PX4</option>
            </select>
          </label>
          <label>
            Aircraft type in this package
            <select value={singleVehicleType} onChange={(e) => setSingleVehicleType(e.target.value)}>
              <option value="">Unspecified</option>
              {DFU_VEHICLE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          {singleCandidates.length > 0 && (
            <>
              <p role="alert">
                Confirm the exact printed board model and revision for this flash geometry, then select the
                device again — programming stays blocked until the board is resolved.
              </p>
              <label>
                Exact board model
                <select
                  value={singleBoardId}
                  onChange={(e) => { setSingleBoardId(e.target.value); setSingleRevision(''); clear(); }}
                >
                  <option value="">Confirm printed model</option>
                  {singleCandidates.map((b) => (
                    <option key={b.id} value={b.id}>{b.manufacturer} {b.model} ({b.processor})</option>
                  ))}
                </select>
              </label>
              {singleCandidates.find((b) => b.id === singleBoardId)?.requiresRevisionConfirm && (
                <label>
                  Hardware revision
                  <select
                    value={singleRevision}
                    onChange={(e) => { setSingleRevision(e.target.value); clear(); }}
                  >
                    <option value="">Confirm revision</option>
                    {(singleCandidates.find((b) => b.id === singleBoardId)?.revisions ?? []).map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          {stage?.mandatory && (
            <p>
              Mandatory protection ({(stage.mandatory as MandatoryFlashProtection).board.manufacturer}{' '}
              {(stage.mandatory as MandatoryFlashProtection).board.model}): application writes start at or after
              0x{(STM32_INTERNAL_BASE + (stage.mandatory as MandatoryFlashProtection).board.appOffset).toString(16)}.
            </p>
          )}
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

          <hr />
          <legend>Multi-region / dual-bank / external flash (.dfu or .hex)</legend>
          <div className="fw-fields">
            <label>
              Multi-region firmware package (.dfu or .hex)
              <input
                type="file"
                accept=".dfu,.hex"
                onChange={(e) => {
                  setMultiFile(e.target.files?.[0] ?? null);
                  setMultiState(null);
                  setMultiResult(null);
                }}
              />
            </label>
            <label>
              Trusted package SHA-256
              <input
                value={multiHash}
                onChange={(e) => {
                  setMultiHash(e.target.value.trim());
                  setMultiState(null);
                  setMultiResult(null);
                }}
                placeholder="64 hexadecimal characters"
              />
            </label>
            <label>
              Firmware family in this package
              <select
                value={multiFamily}
                onChange={(e) => {
                  setMultiFamily(e.target.value as 'ardupilot' | 'px4' | '');
                  setMultiVehicleType('');
                  setMultiState(null);
                  setMultiResult(null);
                }}
              >
                <option value="">Select firmware family</option>
                <option value="ardupilot">ArduPilot</option>
                <option value="px4" disabled={!!multiState?.mandatory?.board && multiState.mandatory.board.px4BoardId === undefined}>
                  PX4{multiState?.mandatory?.board && multiState.mandatory.board.px4BoardId === undefined ? ' (no reviewed PX4 target for this board)' : ''}
                </option>
              </select>
            </label>
            <label>
              Aircraft type in this package
              <select value={multiVehicleType} onChange={(e) => setMultiVehicleType(e.target.value)}>
                <option value="">Unspecified</option>
                {DFU_VEHICLE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <div>
              <p>
                Bootloader protection is mandatory and derived from the verified hardware profile for the
                detected flash geometry. It cannot be reduced or disabled; layouts with no verified profile
                are blocked. You may reserve additional internal flash beyond that minimum.
              </p>
              {multiState?.mandatory && (
                <p>
                  Mandatory protection for this layout ({multiState.mandatory.board.manufacturer}{' '}
                  {multiState.mandatory.board.model}, {multiState.mandatory.processor}): first{' '}
                  {multiState.mandatory.bootloaderKiB} KiB from 0x08000000
                  {multiState.mandatory.board.reservedTailBytes
                    ? `, plus the last ${multiState.mandatory.board.reservedTailBytes / 1024} KiB manufacturer-reserved tail`
                    : ''}
                  .
                </p>
              )}
              {multiCandidates.length > 0 && !multiState?.mandatory && (
                <>
                  <p role="alert">
                    {multiCandidates.length > 1
                      ? 'Several reviewed boards share this flash geometry. Select the exact printed model and revision, then detect again — programming stays blocked until the board is resolved.'
                      : 'The single reviewed board for this geometry requires confirmation. Select its hardware revision, then detect again — programming stays blocked until then.'}
                  </p>
                  <label>
                    Exact board model
                    <select
                      value={chosenBoardId}
                      onChange={(e) => { setChosenBoardId(e.target.value); setChosenRevision(''); setMultiState(null); }}
                    >
                      <option value="">Confirm printed model</option>
                      {multiCandidates.map((b) => (
                        <option key={b.id} value={b.id}>{b.manufacturer} {b.model} ({b.processor})</option>
                      ))}
                    </select>
                  </label>
                  {(multiCandidates.find((b) => b.id === chosenBoardId)?.requiresRevisionConfirm) && (
                    <label>
                      Hardware revision
                      <select
                        value={chosenRevision}
                        onChange={(e) => { setChosenRevision(e.target.value); setMultiState(null); }}
                      >
                        <option value="">Confirm revision</option>
                        {(multiCandidates.find((b) => b.id === chosenBoardId)?.revisions ?? []).map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              <label>
                Additional reserved internal bootloader region beyond the mandatory minimum (KiB)
                <input
                  type="number"
                  min={0}
                  max={1024}
                  step={16}
                  value={extraReserveKiB}
                  onChange={(e) => {
                    setExtraReserveKiB(Math.max(0, Number(e.target.value) || 0));
                    setMultiState(null);
                  }}
                />
              </label>
            </div>
          </div>
          <button
            disabled={!multiFile || !/^[0-9a-f]{64}$/i.test(multiHash)}
            onClick={inspectMulti}
          >
            Detect storage regions &amp; validate package
          </button>

          {multiState && (
            <div className="fw-board">
              <strong>{multiState.detection.summary}</strong>
              <p role={multiState.selection.method === 'blocked' ? 'alert' : 'status'}>
                Recovery method auto-selected: <strong>{multiState.selection.method}</strong> —{' '}
                {multiState.selection.reasons.join(' ')}
                {multiState.selection.method === 'single-region' &&
                  ' The multi-region executor runs the verified single internal adapter for this layout.'}
              </p>
              <ul>
                {multiState.detection.internal.map((r) => (
                  <li key={`int-${r.alternate}`}>
                    Alt {r.alternate}: <strong>{r.name}</strong> · {r.size / 1024} KiB · <code>{r.bankTopology}</code>{' '}
                    ({fmtHex(r.baseAddress)})
                    {r.bankSummary?.bankCount === 2 &&
                      ` · Bank 1: ${r.bankSummary.bank1Sectors} sectors, Bank 2: ${r.bankSummary.bank2Sectors} sectors`}
                  </li>
                ))}
                {multiState.detection.external.map((r) => (
                  <li key={`ext-${r.alternate}`}>
                    Alt {r.alternate}: <strong>{r.name}</strong> · {r.size / 1024} KiB · <code>{r.kind}</code>{' '}
                    ({fmtHex(r.baseAddress)})
                  </li>
                ))}
                {multiState.detection.blocked.map((r) => (
                  <li key={`blk-${r.alternate}`}>
                    Alt {r.alternate}: <strong>{r.name}</strong> — BLOCKED ({r.blockReason})
                  </li>
                ))}
              </ul>
              {multiState.errors.length > 0 ? (
                <div role="alert">
                  <strong>Validation failed — erase blocked</strong>
                  <ul>{multiState.errors.map((err) => <li key={err}>{err}</li>)}</ul>
                </div>
              ) : (
                <>
                  <p>
                    Validated execution order ({multiState.plan.length} region(s)):{' '}
                    {multiState.plan.map((p, i) => `${i + 1}. ${p.region.name} (${p.affectedSectors.length} sectors)`).join(' → ')}
                  </p>
                  <label className="fw-check">
                    <input type="checkbox" checked={multiConfirm} onChange={(e) => setMultiConfirm(e.target.checked)} />
                    I verified all storage regions, capacities, bank layout, bootloader preservation, and stable USB power.
                  </label>
                  <button className="primary" disabled={!multiConfirm} onClick={programMulti}>
                    Back up, program &amp; verify all regions
                  </button>
                </>
              )}
            </div>
          )}

          {multiResult && (
            <div role={multiResult.overallStatus === 'complete-verified' ? 'status' : 'alert'}>
              <strong>
                {multiResult.overallStatus === 'complete-verified'
                  ? 'All regions verified'
                  : multiResult.overallStatus === 'partial-interrupted'
                    ? 'Partial / interrupted installation — restart blocked'
                    : 'Failed before erase'}
              </strong>
              <p>{multiResult.recoveryGuidance}</p>
              <ul>
                {multiResult.regions.map((r) => (
                  <li key={r.regionId}>
                    <strong>{r.regionName}</strong> ({fmtHex(r.address)}, {r.size.toLocaleString()} B):{' '}
                    <code>{r.status}</code>
                    {r.error ? ` — ${r.error}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </fieldset>
      )}
      <p role="status">{progress}</p>
      {unrecordedReadback && (
        <div role="alert">
          <p>
            <strong>Readback verified, recording failed.</strong> The image on the controller passed full
            readback, but writing that evidence to install session <code>{unrecordedReadback.sessionId.slice(0, 8)}…</code> failed.
            Startup verification cannot complete until it is recorded. Do not reflash or re-erase — retry the recording only.
            Dismissing leaves the session unrecorded (it will surface later as an interrupted install).
          </p>
          <div className="tool-row">
            <button type="button" disabled={busy} onClick={() => run(async () => unrecordedReadback.retry())}>
              Retry recording readback
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Leave this verified flash unrecorded on its install session? Programming stays blocked in this attempt until you inspect again.')) {
                  setUnrecordedReadback(undefined);
                  update('Readback recording dismissed by the operator; the session record was left unrecorded.');
                }
              }}
            >
              Dismiss recording
            </button>
          </div>
        </div>
      )}
      {verifyState && (
        <PostInstallVerification
          serial={verifyState.serial}
          started={verifyState.started}
          installSessionId={verifyState.installSessionId}
          restart={verifyState.restart}
          image={{
            stack: verifyState.stack,
            version: verifyState.version ?? '',
            family: verifyState.family ?? '',
            channel: verifyState.channel ?? '',
            model: verifyState.model ?? '',
            boardId: verifyState.boardId ?? 0,
            ...(verifyState.recoveryKind ? { recoveryKind: verifyState.recoveryKind } : {}),
          }}
        />
      )}
      {feedback}
    </details>
  );
}
