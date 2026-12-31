import { SerialPort } from 'serialport';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';

// Read-only MSP v1 commands for automatic post-DFU startup verification.
// Completely isolated from MAVLink — never imports protocol/vehicle/microservices.
// Strictly read-only: NEVER sends configuration writes, EEPROM saves, or reboot commands.
export const MSP_API_VERSION = 1;
export const MSP_FC_VARIANT = 2;
export const MSP_FC_VERSION = 3;
export const MSP_BOARD_INFO = 4;
export const MSP_BUILD_INFO = 5;

export const READ_ONLY_MSP_COMMANDS = new Set<number>([
  MSP_API_VERSION,
  MSP_FC_VARIANT,
  MSP_FC_VERSION,
  MSP_BOARD_INFO,
  MSP_BUILD_INFO,
]);

export type MspStartupStatus = 'confirmed' | 'mismatch' | 'unconfirmed';

export interface MspBoardInfo {
  boardId: string;
  hardwareRevision: number;
  boardType?: number;
  targetCapabilities?: number;
  targetName?: string;
  boardName?: string;
  manufacturerId?: string;
}

export interface MspProbeResult {
  port: string;
  responded: boolean;
  status: MspStartupStatus;
  connectionReleased: boolean;
  variant?: 'BTFL' | 'INAV' | string;
  version?: string;
  apiVersion?: string;
  boardId?: string;
  hardwareRevision?: number;
  targetName?: string;
  boardName?: string;
  manufacturerId?: string;
  buildInfo?: string;
  matchesExpected?: boolean;
  mismatchReason?: string;
  autoReflashAllowed: false;
}

export interface MspSerialPortLike {
  isOpen: boolean;
  open(cb: (err?: Error | null) => void): void;
  close(cb: (err?: Error | null) => void): void;
  write(data: Buffer | Uint8Array, cb: (err?: Error | null) => void): boolean;
  on(event: 'data', handler: (chunk: Buffer) => void): unknown;
  off(event: 'data', handler: (chunk: Buffer) => void): unknown;
}

export const mspProbeSchema = z.strictObject({
  port: z.string().min(1).max(256),
  baudRate: z.number().int().min(9600).max(921600).default(115200),
  expectedVariant: z.enum(['BTFL', 'INAV']).optional(),
  expectedVersion: z.string().regex(/^\d+\.\d+\.\d+(?:\.\d+|[-+][0-9A-Za-z.-]+)?$/).optional(),
  expectedTarget: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/i).optional(),
  expectedManufacturer: z.string().regex(/^[A-Z0-9]{4}$/i).optional(),
  timeoutMs: z.number().int().min(500).max(10000).default(2500),
});

export function encodeMspV1Request(cmd: number, allowedCommands: ReadonlySet<number> = READ_ONLY_MSP_COMMANDS): Buffer {
  if (!allowedCommands.has(cmd)) {
    throw new GcsError('VALIDATION_ERROR', `MSP command ${cmd} is blocked. Only read-only queries are permitted.`);
  }
  const frame = Buffer.alloc(6);
  frame[0] = 0x24; // '$'
  frame[1] = 0x4d; // 'M'
  frame[2] = 0x3c; // '<' (request to FC)
  frame[3] = 0;    // payload length (always 0 for read-only queries)
  frame[4] = cmd & 0xff;
  frame[5] = frame[3]! ^ frame[4]!;
  return frame;
}

export function tryDecodeMspV1Response(buf: Buffer, expectedCmd: number): { payload: Buffer; consumed: number } | null {
  for (let i = 0; i <= buf.length - 6; i++) {
    if (buf[i] !== 0x24 || buf[i + 1] !== 0x4d || buf[i + 2] !== 0x3e) continue; // "$M>"
    const len = buf[i + 3]!;
    const cmd = buf[i + 4]!;
    const total = 6 + len;
    if (i + total > buf.length) return null; // wait for remaining bytes
    let checksum = len ^ cmd;
    for (let j = 0; j < len; j++) checksum ^= buf[i + 5 + j]!;
    if (checksum !== buf[i + 5 + len]) continue;
    if (cmd === expectedCmd) {
      return { payload: buf.subarray(i + 5, i + 5 + len), consumed: i + total };
    }
  }
  return null;
}

function readPString(buf: Buffer, offset: number): { value?: string; next: number } {
  if (offset >= buf.length) return { next: offset };
  const len = buf[offset]!;
  const start = offset + 1;
  if (start + len > buf.length) return { next: buf.length };
  const value = len > 0 ? buf.subarray(start, start + len).toString('ascii').replace(/\0/g, '').trim() : undefined;
  return { value: value || undefined, next: start + len };
}

/**
 * Decodes official Betaflight/INAV MSP_BOARD_INFO payload:
 * [0..3] boardIdentifier (4B ASCII)
 * [4..5] hardwareRevision (uint16 LE)
 * [6]    boardType (uint8: 2 = FC with MAX7456, 0 = FC)
 * [7]    targetCapabilities (uint8)
 * [8]    targetName length + ASCII bytes
 * [next] boardName length + ASCII bytes (Betaflight USE_BOARD_INFO / unified target)
 * [next] manufacturerId length + ASCII bytes (e.g. MTKS, IFRC)
 */
export function parseMspBoardInfo(boardBuf: Buffer): MspBoardInfo | undefined {
  if (boardBuf.length < 4) return undefined;
  const boardId = boardBuf.subarray(0, 4).toString('ascii').replace(/\0/g, '').trim();
  const hardwareRevision = boardBuf.length >= 6 ? boardBuf.readUInt16LE(4) : 0;
  const boardType = boardBuf.length >= 7 ? boardBuf[6] : undefined;
  const targetCapabilities = boardBuf.length >= 8 ? boardBuf[7] : undefined;

  let targetName: string | undefined;
  let boardName: string | undefined;
  let manufacturerId: string | undefined;

  if (boardBuf.length >= 9) {
    const t = readPString(boardBuf, 8);
    targetName = t.value?.toUpperCase();
    const b = readPString(boardBuf, t.next);
    boardName = b.value?.toUpperCase();
    const m = readPString(boardBuf, b.next);
    manufacturerId = m.value?.toUpperCase();
  }

  return {
    boardId,
    hardwareRevision,
    boardType,
    targetCapabilities,
    targetName,
    boardName,
    manufacturerId,
  };
}

/**
 * Shared read-only MSP v1 transport: encodes one zero-payload request, waits for the
 * matching response frame, and resolves null on timeout or write error. Adapter modules
 * (e.g. the INAV firmware adapter) reuse this transport with their own allow-lists;
 * configuration-changing commands are rejected before anything is written.
 */
export async function queryMspV1(
  port: MspSerialPortLike,
  cmd: number,
  timeoutMs: number,
  allowedCommands: ReadonlySet<number> = READ_ONLY_MSP_COMMANDS,
): Promise<Buffer | null> {
  const frame = encodeMspV1Request(cmd, allowedCommands);
  let rx = Buffer.alloc(0);
  return new Promise<Buffer | null>((resolve) => {
    let settled = false;
    const finish = (value: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      port.off('data', onData);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const onData = (chunk: Buffer) => {
      rx = Buffer.concat([rx, chunk]);
      const decoded = tryDecodeMspV1Response(rx, cmd);
      if (decoded) finish(Buffer.from(decoded.payload));
    };
    port.on('data', onData);
    port.write(frame, (err) => {
      if (err) finish(null);
    });
  });
}

export interface ProbeMspOptions {
  createPort?: (path: string, baudRate: number) => MspSerialPortLike;
}

/** Opens a serial port for a read-only MSP probe, mapping failure to PRECONDITION_FAILED. */
export async function openMspSerialPort(
  path: string,
  baudRate: number,
  options?: ProbeMspOptions,
): Promise<MspSerialPortLike> {
  const serial: MspSerialPortLike = options?.createPort
    ? options.createPort(path, baudRate)
    : new SerialPort({ path, baudRate, autoOpen: false });
  try {
    await new Promise<void>((resolve, reject) => {
      serial.open((err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    throw new GcsError(
      'PRECONDITION_FAILED',
      `Cannot open ${path} for MSP startup verification: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return serial;
}

/** Closes a probe port if it is still open; resolves once released. */
export async function closeMspSerialPort(serial: MspSerialPortLike): Promise<void> {
  await new Promise<void>((resolve) => {
    if (!serial.isOpen) return resolve();
    serial.close(() => resolve());
  });
}

/**
 * Probes a serial port using strictly read-only MSP v1 identity queries to confirm
 * Betaflight or INAV booted properly after DFU flashing. Always releases the port cleanly.
 */
export async function probeMspStartup(body: unknown, options?: ProbeMspOptions): Promise<MspProbeResult> {
  const input = mspProbeSchema.parse(body);
  const perCmdTimeout = Math.max(350, Math.floor(input.timeoutMs / 3));

  const serial: MspSerialPortLike = options?.createPort
    ? options.createPort(input.port, input.baudRate)
    : new SerialPort({
        path: input.port,
        baudRate: input.baudRate,
        autoOpen: false,
      });

  try {
    await new Promise<void>((resolve, reject) => {
      serial.open((err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    throw new GcsError(
      'PRECONDITION_FAILED',
      `Cannot open ${input.port} for MSP startup verification: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let connectionReleased = false;
  try {
    const apiBuf = await queryMspV1(serial, MSP_API_VERSION, perCmdTimeout);
    const variantBuf = await queryMspV1(serial, MSP_FC_VARIANT, perCmdTimeout);
    const versionBuf = await queryMspV1(serial, MSP_FC_VERSION, perCmdTimeout);
    const boardBuf = await queryMspV1(serial, MSP_BOARD_INFO, perCmdTimeout);
    const buildBuf = await queryMspV1(serial, MSP_BUILD_INFO, perCmdTimeout);

    if (!apiBuf && !variantBuf && !versionBuf) {
      return {
        port: input.port,
        responded: false,
        status: 'unconfirmed',
        connectionReleased: true,
        autoReflashAllowed: false,
      };
    }

    const apiVersion = apiBuf && apiBuf.length >= 3 ? `${apiBuf[1]}.${apiBuf[2]}` : undefined;
    const variant =
      variantBuf && variantBuf.length >= 4
        ? variantBuf.subarray(0, 4).toString('ascii').replace(/\0/g, '').trim()
        : undefined;
    const version = versionBuf && versionBuf.length >= 3 ? `${versionBuf[0]}.${versionBuf[1]}.${versionBuf[2]}` : undefined;
    const boardInfo = boardBuf ? parseMspBoardInfo(boardBuf) : undefined;
    const buildInfo =
      buildBuf && buildBuf.length >= 19
        ? buildBuf.toString('ascii').replace(/\0/g, ' ').trim()
        : undefined;

    const reportedTarget = boardInfo?.boardName || boardInfo?.targetName;
    const mismatches: string[] = [];
    const missingChecks: string[] = [];

    if (input.expectedVariant) {
      if (!variant) missingChecks.push('firmware variant');
      else if (variant !== input.expectedVariant) mismatches.push(`variant ${variant} != ${input.expectedVariant}`);
    }
    if (input.expectedVersion) {
      if (!version) missingChecks.push('firmware version');
      else if (version !== input.expectedVersion) mismatches.push(`version ${version} != ${input.expectedVersion}`);
    }
    if (input.expectedTarget) {
      const want = input.expectedTarget.toUpperCase();
      const candidates = [boardInfo?.boardName, boardInfo?.targetName].filter((v): v is string => !!v);
      if (!candidates.length) {
        missingChecks.push('hardware target');
      } else if (!candidates.includes(want)) {
        mismatches.push(`target ${reportedTarget} != ${want}`);
      }
    }
    if (input.expectedManufacturer) {
      const wantMfr = input.expectedManufacturer.toUpperCase();
      const gotMfr = boardInfo?.manufacturerId || (boardInfo?.boardId?.length === 4 ? boardInfo.boardId.toUpperCase() : undefined);
      if (gotMfr && gotMfr !== wantMfr) {
        mismatches.push(`manufacturer ${gotMfr} != ${wantMfr}`);
      }
    }

    const status: MspStartupStatus =
      mismatches.length > 0
        ? 'mismatch'
        : missingChecks.length > 0
          ? 'unconfirmed'
          : 'confirmed';

    return {
      port: input.port,
      responded: true,
      status,
      connectionReleased: true,
      variant,
      version,
      apiVersion,
      boardId: boardInfo?.boardId,
      hardwareRevision: boardInfo?.hardwareRevision,
      targetName: reportedTarget,
      boardName: boardInfo?.boardName,
      manufacturerId: boardInfo?.manufacturerId,
      buildInfo,
      matchesExpected: status === 'confirmed',
      ...(mismatches.length
        ? { mismatchReason: mismatches.join('; ') }
        : missingChecks.length
          ? { mismatchReason: `Missing identity field(s): ${missingChecks.join(', ')}` }
          : {}),
      autoReflashAllowed: false,
    };
  } finally {
    await new Promise<void>((resolve) => {
      if (!serial.isOpen) {
        connectionReleased = true;
        return resolve();
      }
      serial.close(() => {
        connectionReleased = true;
        resolve();
      });
    });
    void connectionReleased;
  }
}
