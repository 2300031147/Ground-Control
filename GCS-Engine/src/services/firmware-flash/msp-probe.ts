import { SerialPort } from 'serialport';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';

// Read-only MSP v1 commands for automatic post-DFU startup verification.
// Never sends configuration writes, EEPROM saves, or reboot commands.
const MSP_API_VERSION = 1;
const MSP_FC_VARIANT = 2;
const MSP_FC_VERSION = 3;
const MSP_BOARD_INFO = 4;

export interface MspProbeResult {
  port: string;
  responded: boolean;
  variant?: 'BTFL' | 'INAV' | string;
  version?: string;
  apiVersion?: string;
  boardId?: string;
  targetName?: string;
  matchesExpected?: boolean;
  mismatchReason?: string;
}

export const mspProbeSchema = z.strictObject({
  port: z.string().min(1).max(256),
  baudRate: z.number().int().min(9600).max(921600).default(115200),
  expectedVariant: z.enum(['BTFL', 'INAV']).optional(),
  expectedVersion: z.string().regex(/^\d+\.\d+\.\d+$/).optional(),
  expectedTarget: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/i).optional(),
  timeoutMs: z.number().int().min(500).max(10000).default(2500),
});

function encodeMspV1Request(cmd: number): Buffer {
  const frame = Buffer.alloc(6);
  frame[0] = 0x24; // '$'
  frame[1] = 0x4d; // 'M'
  frame[2] = 0x3c; // '<' (to FC)
  frame[3] = 0;    // payload length
  frame[4] = cmd & 0xff;
  frame[5] = frame[3]! ^ frame[4]!;
  return frame;
}

function tryDecodeMspV1Response(buf: Buffer, expectedCmd: number): { payload: Buffer; consumed: number } | null {
  for (let i = 0; i <= buf.length - 6; i++) {
    if (buf[i] !== 0x24 || buf[i + 1] !== 0x4d || buf[i + 2] !== 0x3e) continue; // "$M>"
    const len = buf[i + 3]!;
    const cmd = buf[i + 4]!;
    const total = 6 + len;
    if (i + total > buf.length) return null; // wait for more bytes
    let checksum = len ^ cmd;
    for (let j = 0; j < len; j++) checksum ^= buf[i + 5 + j]!;
    if (checksum !== buf[i + 5 + len]) continue;
    if (cmd === expectedCmd) {
      return { payload: buf.subarray(i + 5, i + 5 + len), consumed: i + total };
    }
  }
  return null;
}

async function queryMsp(port: SerialPort, cmd: number, timeoutMs: number): Promise<Buffer | null> {
  let rx = Buffer.alloc(0);
  return new Promise<Buffer | null>((resolve) => {
    const finish = (value: Buffer | null) => {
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
    port.write(encodeMspV1Request(cmd), (err) => {
      if (err) finish(null);
    });
  });
}

/**
 * Probes a serial port using strictly read-only MSP v1 identity queries to confirm
 * Betaflight or INAV booted properly after DFU flashing.
 */
export async function probeMspStartup(body: unknown): Promise<MspProbeResult> {
  const input = mspProbeSchema.parse(body);
  const perCmdTimeout = Math.max(400, Math.floor(input.timeoutMs / 2));

  const serial = new SerialPort({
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

  try {
    const apiBuf = await queryMsp(serial, MSP_API_VERSION, perCmdTimeout);
    const variantBuf = await queryMsp(serial, MSP_FC_VARIANT, perCmdTimeout);
    const versionBuf = await queryMsp(serial, MSP_FC_VERSION, perCmdTimeout);
    const boardBuf = await queryMsp(serial, MSP_BOARD_INFO, perCmdTimeout);

    if (!apiBuf && !variantBuf && !versionBuf) {
      return { port: input.port, responded: false };
    }

    const apiVersion = apiBuf && apiBuf.length >= 3 ? `${apiBuf[1]}.${apiBuf[2]}` : undefined;
    const variant = variantBuf && variantBuf.length >= 4 ? variantBuf.subarray(0, 4).toString('ascii').replace(/\0/g, '') : undefined;
    const version = versionBuf && versionBuf.length >= 3 ? `${versionBuf[0]}.${versionBuf[1]}.${versionBuf[2]}` : undefined;

    let boardId: string | undefined;
    let targetName: string | undefined;
    if (boardBuf && boardBuf.length >= 4) {
      boardId = boardBuf.subarray(0, 4).toString('ascii').replace(/\0/g, '');
      // Betaflight/INAV extend MSP_BOARD_INFO with targetName length + ASCII string after byte 9
      if (boardBuf.length >= 10) {
        const nameLen = boardBuf[9]!;
        if (nameLen > 0 && 10 + nameLen <= boardBuf.length) {
          targetName = boardBuf.subarray(10, 10 + nameLen).toString('ascii').replace(/\0/g, '').toUpperCase();
        }
      }
    }

    const mismatches: string[] = [];
    if (input.expectedVariant && variant !== input.expectedVariant) {
      mismatches.push(`variant ${variant ?? 'unknown'} != ${input.expectedVariant}`);
    }
    if (input.expectedVersion && version !== input.expectedVersion) {
      mismatches.push(`version ${version ?? 'unknown'} != ${input.expectedVersion}`);
    }
    if (input.expectedTarget && targetName && targetName !== input.expectedTarget.toUpperCase()) {
      mismatches.push(`target ${targetName} != ${input.expectedTarget.toUpperCase()}`);
    }

    return {
      port: input.port,
      responded: true,
      variant,
      version,
      apiVersion,
      boardId,
      targetName,
      matchesExpected: mismatches.length === 0,
      ...(mismatches.length ? { mismatchReason: mismatches.join('; ') } : {}),
    };
  } finally {
    await new Promise<void>((resolve) => {
      if (!serial.isOpen) return resolve();
      serial.close(() => resolve());
    });
  }
}
