import { externalImage } from './external.js';
import {
  ExternalBootloaderSerialAdapter,
  buildInterruptedRecoveryGuidance,
  type RegionExecutionState,
} from './storage-adapters.js';
import { assertImageTarget, assertUsbFirmwareTarget } from './compatibility.js';
import {
  assertRadioLinkBoard, assertRadioLinkSelection, checkRadioLinkBytes, checkRadioLinkImage,
  radioLinkProbe, type RadioLinkModel, type RadioLinkSelection, type RadioLinkProbe,
} from './radiolink.js';
import type { FirmwareInstallSessionService } from './install-sessions.js';
import type { SerialDeviceInfo } from '../../transport/index.js';
import zlib from 'node:zlib';
import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth } from '../../models/index.js';
import { createDefaultSerialPort, type SerialPortFactory, type SerialPortLike } from '../../transport/index.js';

export interface ParsedFirmwareImage {
  format: 'apj' | 'px4';
  boardId: number;
  boardRevision?: number;
  imageSize: number;
  flashSize?: number;
  description?: string;
  model?: string;
  imageBytes: Uint8Array;
  externalBytes?: Uint8Array;
  crc32: number;
}

export interface FlashProgress {
  phase: 'sync' | 'identify' | 'erase' | 'program' | 'verify' | 'boot' | 'done';
  progressPct: number;
  message: string;
}

// Open PX4/ArduPilot Serial Bootloader protocol constants
const BL_NOP = 0x00;
const BL_OK = 0x10;
const BL_FAILED = 0x11;
const BL_INSYNC = 0x12;
const BL_EOC = 0x20;
const BL_GET_SYNC = 0x21;
const BL_GET_DEVICE = 0x22;
const BL_CHIP_ERASE = 0x23;
const BL_PROG_MULTI = 0x27;
const BL_GET_CRC = 0x29;
const BL_BOOT = 0x30;

const INFO_BL_REV = 1;
const INFO_BOARD_ID = 2;
const INFO_BOARD_REV = 3;
const INFO_FLASH_SIZE = 4;

const PROG_MULTI_MAX = 252;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array, padToSize?: number, padByte = 0xff): number {
  // The serial bootloader uses zero as the initial state and no final XOR.
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  if (padToSize && padToSize > bytes.length) {
    for (let i = bytes.length; i < padToSize; i++) {
      crc = CRC32_TABLE[(crc ^ padByte) & 0xff]! ^ (crc >>> 8);
    }
  }
  return crc >>> 0;
}

/**
 * Parses ArduPilot (.apj) or PX4 (.px4) JSON+zlib+base64 firmware container images.
 */
export function parseFirmwareImage(rawJsonBytes: Uint8Array): ParsedFirmwareImage {
  const text = new TextDecoder('utf-8').decode(rawJsonBytes);
  const doc = JSON.parse(text) as Record<string, unknown>;
  const boardId = Number(doc.board_id);
  const b64Image = doc.image;
  if (!Number.isSafeInteger(boardId) || boardId <= 0 || typeof b64Image !== 'string') {
    throw new GcsError('VALIDATION_ERROR', 'Invalid .apj/.px4 firmware image (missing board_id or image)');
  }
  const compressed = Buffer.from(b64Image, 'base64');
  const imageBytes = new Uint8Array(zlib.inflateSync(compressed, { maxOutputLength: 16 * 1024 * 1024 }));
  if (!imageBytes.length || (doc.image_size !== undefined && doc.image_size !== imageBytes.length)) {
    throw new GcsError('VALIDATION_ERROR', 'Empty firmware or image_size mismatch');
  }
  const externalBytes=externalImage(doc);
  const format: 'apj' | 'px4' =
    doc.mav_autopilot === 3 || doc.format === 'apj' || doc.magic === 'APJFWv1' ? 'apj' : 'px4';
  // The original RadioLink Sub APJ gives its application capacity only as flash_total.
  const legacySub = boardId === 3 && doc.summary === 'Crossflight' && doc.git_identity === 'abc2ee04' &&
    doc.USBID === '0x8836/0x1717' && doc.image_maxsize === undefined && doc.flash_total === 1908736;
  const flashSize = typeof doc.image_maxsize === 'number' ? doc.image_maxsize : legacySub ? 1908736 : undefined;
  if (
    flashSize !== undefined &&
    (!Number.isSafeInteger(flashSize) || flashSize < imageBytes.length || flashSize > 16777216)
  ) {
    throw new GcsError('VALIDATION_ERROR', 'Invalid firmware capacity');
  }
  return {
    format,
    boardId,
    boardRevision: typeof doc.board_revision === 'number' ? doc.board_revision : undefined,
    imageSize: imageBytes.length,
    externalBytes,
    flashSize,
    description: typeof doc.description === 'string' ? doc.description : undefined,
    model: typeof doc.summary === 'string' ? doc.summary : undefined,
    imageBytes,
    crc32: computeCrc32(imageBytes, flashSize),
  };
}

/**
 * Serial Bootloader Flashing Service supporting .apj / .px4 firmware images.
 * Requires explicit bench/operator authorization and board ID match.
 */
type FlashOptions = {
  portPath: string;
  usbDevice?: SerialDeviceInfo;
  radioLink?: { probe: RadioLinkProbe; selection: RadioLinkSelection };
  baudRate?: number;
  firmwareBytes: Uint8Array;
  expectedBoardId: number;
  inspectedGeometry?: { boardRev: number; blRev?: number; flashSize: number; externalCapacity?: number };
  guidedAction?: 'update' | 'reinstall';
  confirmErase: boolean;
  inspectOnly?: boolean;
  verifyInstalled?: boolean;
  eraseTimeoutMs?: number;
  onProgress?: (p: FlashProgress) => void;
  signal?: AbortSignal;
  /** Persistent install session (begun before erase via FirmwareInstallSessionService.begin). */
  installSessionId?: string;
  installSessions?: FirmwareInstallSessionService;
};

export class FirmwareFlashService implements ManagedService {
  public readonly name = 'svc-firmware-flash';

  constructor(private readonly portFactory: SerialPortFactory = createDefaultSerialPort) {}

  async identify(portPath: string, usbModel?: RadioLinkModel) {
    return this.transfer({ portPath, inspectOnly: true, confirmErase: false, identifyOnly: true, usbModel });
  }
  async flashFirmware(opts: FlashOptions) {
    return this.transfer({ ...opts, identifyOnly: false });
  }
  private async transfer(
    opts:
      | (FlashOptions & { identifyOnly: false })
      | (Omit<FlashOptions, 'firmwareBytes' | 'expectedBoardId'> & { identifyOnly: true; usbModel?: RadioLinkModel }),
  ) {
    if (opts.verifyInstalled && (!opts.inspectOnly || opts.confirmErase))
      throw new GcsError('UNAUTHORIZED', 'CRC inspection must be read-only');
    if (opts.guidedAction && (opts.identifyOnly || opts.inspectOnly || !opts.confirmErase ||
        !opts.usbDevice?.serialNumber || !opts.usbDevice.vendorId || !opts.inspectedGeometry?.blRev))
      throw new GcsError('PRECONDITION_FAILED', 'Review the direct USB controller before installing firmware.');
    if (
      (opts.inspectOnly !== true && opts.confirmErase !== true) ||
      (!opts.identifyOnly && !Number.isSafeInteger(opts.expectedBoardId))
    ) {
      throw new GcsError('UNAUTHORIZED', 'Board ID and explicit erase confirmation required');
    }
    if (opts.signal?.aborted) throw new GcsError('CANCELLED', 'Firmware flash cancelled');
    if (opts.usbDevice && opts.usbDevice.path !== opts.portPath)
      throw new GcsError('CONFLICT', 'USB path differs from the inspected device');
    const vendor = opts.radioLink;
    if (!opts.identifyOnly) assertUsbFirmwareTarget(opts.usbDevice, opts.expectedBoardId, vendor?.probe.usbModel);
    const bytes = opts.identifyOnly ? null : Buffer.from(opts.firmwareBytes);
    if (vendor && bytes) {
      const { probe, selection } = vendor;
      assertRadioLinkSelection(probe, selection);
      if (!opts.inspectedGeometry || (opts.inspectOnly && !opts.verifyInstalled))
        throw new GcsError('PRECONDITION_FAILED', 'Inspect the RadioLink flash before installation.');
      checkRadioLinkBytes(selection.model, selection.releaseId, bytes);
    }
    const fw = bytes && parseFirmwareImage(bytes);
    if (vendor && fw) checkRadioLinkImage(vendor.selection.model, vendor.selection.releaseId, fw);
    if (fw && !opts.identifyOnly && fw.boardId !== opts.expectedBoardId) {
      throw new GcsError(
        'VALIDATION_ERROR',
        `Firmware board_id ${fw.boardId} does not match expected ${opts.expectedBoardId}`,
      );
    }

    const port = this.portFactory({
      id: 'bootloader',
      type: 'serial',
      path: opts.portPath,
      baudRate: opts.baudRate ?? 115200,
    });

    // Persistent install-session tracking (Task 014): phase updates during
    // an active erase/program must not abort the physical write (to avoid
    // stranding the controller mid-flash), but failures are NEVER silently
    // swallowed — they are recorded, emitted via onProgress, and returned
    // on the result so callers and operators know the recovery record is out
    // of sync.
    let eraseHappened = false;
    const sessionPersistenceErrors: string[] = [];
    const markSession = (
      phase: Parameters<FirmwareInstallSessionService['setPhase']>[1],
      details?: Parameters<FirmwareInstallSessionService['setPhase']>[2],
    ) => {
      if (!opts.installSessions || !opts.installSessionId) return;
      try {
        opts.installSessions.setPhase(opts.installSessionId, phase, details);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sessionPersistenceErrors.push(`phase '${phase}': ${msg}`);
        opts.onProgress?.({
          phase: phase === 'erasing' ? 'erase' : phase === 'verifying' ? 'verify' : phase === 'restart-requested' ? 'boot' : 'program',
          progressPct: phase === 'restart-requested' ? 100 : 50,
          message: `Warning: failed to persist install-session phase '${phase}': ${msg}`,
        });
      }
    };

    let disconnected: Error | undefined;
    port.on('error', (cause: Error) => {
      disconnected = cause;
      waiter?.();
    });
    port.on('close', () => {
      disconnected = Error('USB disconnected');
      waiter?.();
    });
    const rxBuffer: number[] = [];
    let waiter: (() => void) | null = null;
    port.on('data', (chunk: Buffer | Uint8Array) => {
      for (const b of chunk) rxBuffer.push(b);
      waiter?.();
    });

    const readBytes = async (count: number, timeoutMs: number): Promise<Uint8Array> => {
      const deadline = Date.now() + timeoutMs;
      while (rxBuffer.length < count) {
        if (opts.signal?.aborted) throw new GcsError('CANCELLED', 'Firmware flash cancelled');
        if (disconnected) throw new GcsError('TRANSPORT_ERROR', disconnected.message);
        const rem = deadline - Date.now();
        if (rem <= 0) throw new GcsError('TIMEOUT', `Bootloader response timed out waiting for ${count} bytes`);
        await new Promise<void>((resolve) => {
          const t = setTimeout(
            () => {
              waiter = null;
              resolve();
            },
            Math.min(rem, 50),
          );
          waiter = () => {
            clearTimeout(t);
            waiter = null;
            resolve();
          };
        });
      }
      return Uint8Array.from(rxBuffer.splice(0, count));
    };

    const writeBytes = async (bytes: Uint8Array): Promise<void> => {
      await new Promise<void>((resolve, reject) => {
        port.write(bytes, (err) => (err ? reject(new GcsError('TRANSPORT_ERROR', err.message)) : resolve()));
      });
    };

    const getSync = async (timeoutMs = 1500): Promise<void> => {
      const resp = await readBytes(2, timeoutMs);
      if (resp[0] !== BL_INSYNC || resp[1] !== BL_OK) {
        if (resp[0] === BL_INSYNC && resp[1] === BL_FAILED) {
          throw new GcsError('PROTOCOL_ERROR', 'Bootloader reported FAILED');
        }
        throw new GcsError(
          'PROTOCOL_ERROR',
          `Unexpected bootloader sync bytes: 0x${resp[0]!.toString(16)} 0x${resp[1]!.toString(16)}`,
        );
      }
    };

    const getInfo = async (param: number): Promise<number> => {
      await writeBytes(new Uint8Array([BL_GET_DEVICE, param, BL_EOC]));
      const valBytes = await readBytes(4, 1500);
      await getSync();
      return new DataView(valBytes.buffer).getUint32(0, true);
    };

    await new Promise<void>((resolve, reject) => {
      port.open((err) => (err ? reject(new GcsError('TRANSPORT_ERROR', err.message)) : resolve()));
    });

    try {
      opts.onProgress?.({ phase: 'sync', progressPct: 5, message: 'Syncing with bootloader' });
      await writeBytes(new Uint8Array([BL_NOP, BL_NOP, BL_GET_SYNC, BL_EOC]));
      await getSync();

      opts.onProgress?.({ phase: 'identify', progressPct: 10, message: 'Reading board identity' });
      const blRev = await getInfo(INFO_BL_REV);
      const boardId = await getInfo(INFO_BOARD_ID);
      const boardRev = await getInfo(INFO_BOARD_REV);
      const flashSize = await getInfo(INFO_FLASH_SIZE);

      if (!boardId || blRev < 3 || !flashSize || flashSize > 16777216 || flashSize % 4 !== 0)
        throw new GcsError('UNSUPPORTED', 'Unsupported board ID, bootloader revision or flash size');
      const readCrc = async () => {
        await writeBytes(new Uint8Array([BL_GET_CRC, BL_EOC]));
        const value = await readBytes(4, 10000);
        await getSync();
        return new DataView(value.buffer, value.byteOffset, 4).getUint32(0, true);
      };
      if (!fw) {
        const usbModel = opts.identifyOnly && opts.usbModel;
        const radioLink = usbModel ? radioLinkProbe(usbModel, await readCrc(), blRev, flashSize) : undefined;
        if (usbModel) assertRadioLinkBoard(boardId, boardRev, flashSize, blRev, radioLink?.model ?? usbModel);
        return { boardId, boardRev, flashSize, blRev, crcVerified: false, radioLink };
      }
      if (boardId !== fw.boardId) {
        throw new GcsError('VALIDATION_ERROR', `Connected board ID ${boardId} != firmware board ID ${fw.boardId}`);
      }
      if (vendor) {
        assertRadioLinkBoard(boardId, boardRev, flashSize, blRev, vendor.selection.model);
        if (blRev !== vendor.probe.blRev || await readCrc() !== vendor.probe.installedCrc)
          throw new GcsError('CONFLICT', 'RadioLink bootloader or installed firmware changed. Identify again.');
      } else assertImageTarget(fw, flashSize);
      if (
        opts.inspectedGeometry &&
        (boardRev !== opts.inspectedGeometry.boardRev || flashSize !== opts.inspectedGeometry.flashSize ||
          (opts.inspectedGeometry.blRev !== undefined && blRev !== opts.inspectedGeometry.blRev))
      ) {
        throw new GcsError('CONFLICT', 'Board revision, bootloader or flash capacity changed after inspection');
      }
      if (fw.imageBytes.length > flashSize) {
        throw new GcsError(
          'VALIDATION_ERROR',
          `Firmware size ${fw.imageBytes.length} exceeds board flash ${flashSize}`,
        );
      }

      const externalCapacity = fw.externalBytes ? await getInfo(6) : 0;
      const extAdapter = new ExternalBootloaderSerialAdapter();
      if (fw.externalBytes) {
        const extCheck = extAdapter.validateRegion(
          {
            alternate: 1,
            name: 'External Serial Bootloader Flash',
            rawDescriptor: `extf/${externalCapacity}`,
            kind: 'external-bootloader-serial',
            bankTopology: 'external-linear',
            baseAddress: 0,
            size: externalCapacity,
            sectors: [],
            readable: true,
            erasable: true,
            writable: true,
            protectedFlags: [],
          },
          {
            id: 'external@extf',
            destination: 'external',
            address: 0,
            size: fw.externalBytes.length,
            bytes: Buffer.from(fw.externalBytes),
            crc32: computeCrc32(fw.externalBytes),
            sha256: '',
          },
          [],
        );
        if (
          !extCheck.ok ||
          (opts.inspectedGeometry?.externalCapacity !== undefined &&
            opts.inspectedGeometry.externalCapacity !== externalCapacity)
        ) {
          throw new GcsError('UNSUPPORTED', extCheck.errors[0] ?? 'External storage is missing, changed or too small');
        }
      }
      const ext = fw.externalBytes
        ? extAdapter.createTransfer(fw.externalBytes, computeCrc32(fw.externalBytes), {
            read: readBytes,
            write: writeBytes,
            sync: getSync,
          })
        : undefined;
      const regionStates: RegionExecutionState[] = [
        ...(ext
          ? [{ regionId: 'external@extf', destination: 'external' as const, address: 0, status: 'pending' as const }]
          : []),
        { regionId: 'internal@flash', destination: 'internal' as const, address: 0x08000000, status: 'pending' as const },
      ];
      const setRegion = (id: string, status: RegionExecutionState['status'], error?: string) => {
        const slot = regionStates.find((s) => s.regionId === id);
        if (slot) {
          slot.status = status;
          if (error) slot.error = error;
        }
      };
      const throwWithGuidance = (failedId: string, err: unknown): never => {
        const msg = err instanceof Error ? err.message : String(err);
        setRegion(failedId, 'failed', msg);
        const { recoveryGuidance } = buildInterruptedRecoveryGuidance(regionStates);
        throw new GcsError('PROTOCOL_ERROR', `${msg} ${recoveryGuidance}`);
      };
      const compareFlash = async (beforeErase = false) => {
        opts.onProgress?.({ phase: 'verify', progressPct: beforeErase ? 15 : 90,
          message: beforeErase ? 'Checking installed firmware before erase' : 'Verifying flash CRC32' });
        const deviceCrc = await readCrc();
        const expectedCrc = computeCrc32(fw.imageBytes, flashSize > 0 ? flashSize : fw.flashSize);
        return { deviceCrc, expectedCrc };
      };
      const matchesInstalled = async () => {
        // The RadioLink probe CRC was checked against this connection above.
        if (vendor) return vendor.probe.installedCrc === fw.crc32;
        const { deviceCrc, expectedCrc } = await compareFlash(!opts.inspectOnly);
        return deviceCrc === expectedCrc && (!ext || await ext.verify());
      };
      if (opts.verifyInstalled) {
        return { boardId, boardRev, flashSize, blRev, externalCapacity, crcVerified: await matchesInstalled() };
      }
      if (opts.inspectOnly === true) return { boardId, boardRev, flashSize, blRev, externalCapacity, crcVerified: false };
      if (opts.guidedAction) {
        if (await matchesInstalled() !== (opts.guidedAction === 'reinstall'))
          throw new GcsError('CONFLICT', 'Installed firmware changed since review. No erase performed.');
      } else if (vendor && vendor.probe.installedCrc === fw.crc32) {
        throw new GcsError('CONFLICT', 'RadioLink firmware already matches. Erase blocked.');
      }
      if (ext && opts.inspectedGeometry?.externalCapacity !== externalCapacity)
        throw new GcsError('PRECONDITION_FAILED','Inspect both flash banks before erasing');
      opts.onProgress?.({ phase: 'erase', progressPct: 20, message: `Erasing flash (blRev=${blRev})` });
      if (opts.signal?.aborted) throw new GcsError('CANCELLED', 'Cancelled before erase');
      markSession('erasing');
      await writeBytes(new Uint8Array([BL_CHIP_ERASE, BL_EOC]));
      await getSync(opts.eraseTimeoutMs ?? (vendor ? 30000 : 15000));
      setRegion('internal@flash', 'erased');
      eraseHappened = true;
      markSession('programming');

      if (ext) {
        opts.onProgress?.({ phase: 'program', progressPct: 20, message: 'Programming and verifying external flash' });
        try {
          setRegion('external@extf', 'erased');
          await ext.program();
          setRegion('external@extf', 'written');
        } catch (err) {
          throwWithGuidance('external@extf', err);
        }
      }

      // Program in aligned chunks <= 252 bytes
      let offset = 0;
      try {
        while (offset < fw.imageBytes.length) {
          if (opts.signal?.aborted) throw new GcsError('CANCELLED', 'Firmware flash cancelled');
          const chunkLen = Math.min(PROG_MULTI_MAX, fw.imageBytes.length - offset);
          // Pad to 4-byte alignment
          const paddedLen = (chunkLen + 3) & ~3;
          const pkt = new Uint8Array(3 + paddedLen);
          pkt[0] = BL_PROG_MULTI;
          pkt[1] = paddedLen;
          pkt.fill(0xff, 2, 2 + paddedLen);
          pkt.set(fw.imageBytes.subarray(offset, offset + chunkLen), 2);
          pkt[2 + paddedLen] = BL_EOC;
          await writeBytes(pkt);
          await getSync(2000);
          offset += chunkLen;
          const pct = 20 + Math.round((offset / fw.imageBytes.length) * 65);
          opts.onProgress?.({
            phase: 'program',
            progressPct: pct,
            message: `Programmed ${offset}/${fw.imageBytes.length} bytes`,
          });
        }
        setRegion('internal@flash', 'written');
      } catch (err) {
        throwWithGuidance('internal@flash', err);
      }

      // Verify ALL programmed regions (internal AND external) before requesting restart!
      markSession('verifying');
      const { deviceCrc, expectedCrc } = await compareFlash();
      if (deviceCrc !== expectedCrc) {
        throwWithGuidance(
          'internal@flash',
          Error(`Flash CRC mismatch: device=0x${deviceCrc.toString(16)}, expected=0x${expectedCrc.toString(16)}`),
        );
      }
      setRegion('internal@flash', 'verified');
      if (ext) {
        opts.onProgress?.({ phase: 'verify', progressPct: 95, message: 'Re-verifying external flash CRC32' });
        let extOk = false;
        try {
          extOk = await ext.verify();
        } catch (err) {
          throwWithGuidance('external@extf', err);
        }
        if (!extOk) {
          throwWithGuidance('external@extf', Error('Final external flash CRC mismatch before restart.'));
        }
        setRegion('external@extf', 'verified');
      }

      const verifiedAt = Date.now();
      opts.onProgress?.({ phase: 'boot', progressPct: 98, message: 'Checksum verified. Requesting automatic restart.' });
      // Some bootloaders remove the serial port before the final ACK.
      // A new telemetry session must independently confirm the running version.
      let bootRequested = false, bootAcknowledged = false;
      let bootError: string | undefined;
      // Typed outcome (Prompt 15): derived from the actual write/ACK
      // evidence below — never assumed. 'failed' = BL_BOOT could not be
      // sent; 'requested' = sent, no ACK before disconnect/timeout.
      let rebootOutcome: 'acknowledged' | 'requested' | 'failed' = 'failed';
      try {
        await writeBytes(new Uint8Array([BL_BOOT, BL_EOC]));
        bootRequested = true;
        rebootOutcome = 'requested';
        markSession('restart-requested', { bootRequested: true, bootAcknowledged: false, rebootOutcome: 'requested' });
        await getSync(1500);
        bootAcknowledged = true;
        rebootOutcome = 'acknowledged';
      } catch (error) {
        // The write was independently verified. Never repeat erase or issue another
        // reboot on a new connection just because the original bootloader disappeared.
        bootError = error instanceof Error ? error.message : 'Restart unconfirmed.';
      }
      opts.onProgress?.({
        phase: 'done',
        progressPct: 100,
        message: bootAcknowledged ? 'Restart accepted. Keep USB connected for the startup check.'
          : 'Write verified. Restart unconfirmed. Keep USB connected and check telemetry.',
      });

      // Flash readback is verified, but the install is NOT complete yet: the
      // session stays in restart-requested until the running firmware is
      // confirmed after restart (telemetry/MSP startup verification, which
      // completes the session via completeWithStartupVerification).
      markSession('restart-requested', {
        verificationStatus: 'flash-readback-verified',
        bootRequested,
        bootAcknowledged,
        rebootOutcome,
        ...(bootError ? { bootError } : {}),
      });
      return {
        boardId,
        boardRev,
        flashSize,
        blRev,
        externalCapacity,
        ...(ext ? { externalVerified: true } : {}),
        regionsVerified: regionStates.map((s) => s.destination),
        verifiedAt,
        bootRequested,
        bootAcknowledged,
        rebootOutcome,
        bootError,
        crcVerified: true,
        ...(sessionPersistenceErrors.length ? { sessionPersistenceErrors } : {}),
      };
    } catch (err) {
      if (opts.installSessions && opts.installSessionId) {
        try {
          opts.installSessions.fail(opts.installSessionId, err, !eraseHappened);
        } catch (persistErr) {
          const origMsg = err instanceof Error ? err.message : String(err);
          const persistMsg = persistErr instanceof Error ? persistErr.message : String(persistErr);
          throw new GcsError(
            err instanceof GcsError ? err.code : 'PROTOCOL_ERROR',
            `${origMsg} (additionally failed to persist failure state on session ${opts.installSessionId}: ${persistMsg})`,
          );
        }
      }
      throw err;
    } finally {
      await closePort(port);
    }
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: 'ready',
      lastUpdatedAtMs: Date.now(),
    };
  }
}

async function closePort(port: SerialPortLike): Promise<void> {
  if (!port.isOpen) return;
  await new Promise<void>((resolve) => {
    port.close(() => resolve());
  });
}
