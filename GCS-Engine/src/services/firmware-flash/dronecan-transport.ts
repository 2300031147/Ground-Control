import { setTimeout as wait } from 'node:timers/promises';
import { GcsError } from '../../models/index.js';
import type { SerialPortLike } from '../../transport/index.js';
import { canFrames } from './dronecan.js';
import { DroneCanNodeRegistry, type DroneCanNode } from './dronecan-nodes.js';

/**
 * Direct DroneCAN v0 SLCAN serial transport (Task 039).
 *
 * Implements:
 * - SLCAN ASCII extended 29-bit CAN frame framing (`T<8-hex-id><len><data>\r`)
 * - Channel lifecycle (`C\r`, `S<n>\r`, `O\r`) over `SerialPortLike`
 * - `uavcan.protocol.NodeStatus` (message ID 341) ingestion
 * - `uavcan.protocol.GetNodeInfo` (service ID 1) discovery into `DroneCanNodeRegistry`
 * - `uavcan.protocol.param.GetSet` (service ID 11) single-frame read/write with
 *   explicit multi-frame guards, authorization gating, and readback verification.
 */

export const DRONECAN_MSG_NODE_STATUS = 341;
export const DRONECAN_SVC_GET_NODE_INFO = 1;
export const DRONECAN_SVC_PARAM_GET_SET = 11;

/** CRC-16/CCITT-FALSE seed for `uavcan.protocol.GetNodeInfo` (matches `dronecan.ts`). */
const GET_NODE_INFO_CRC_SEED = 0xd9a7;
const MAX_RX_BUFFER_BYTES = 65_536;
const MAX_MULTIFRAME_BYTES = 512;
const MULTIFRAME_TIMEOUT_MS = 1_500;
const SINGLE_FRAME_MAX_PAYLOAD = 7;
const CAN_EXTENDED_ID_MAX = 0x1fff_ffff;
const DEFAULT_PRIORITY = 16;

export const SLCAN_BITRATE_CODES = {
  '10k': 'S0',
  '20k': 'S1',
  '50k': 'S2',
  '100k': 'S3',
  '125k': 'S4',
  '250k': 'S5',
  '500k': 'S6',
  '800k': 'S7',
  '1M': 'S8',
} as const;

export type SlcanBitrateCode = (typeof SLCAN_BITRATE_CODES)[keyof typeof SLCAN_BITRATE_CODES];

export interface SlcanExtendedFrame {
  canId: number;
  dlc: number;
  data: Buffer;
  raw: string;
}

export type DroneCanHealthCode = 0 | 1 | 2 | 3;
export type DroneCanModeCode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface DroneCanNodeStatus {
  nodeId: number;
  uptimeSec: number;
  health: DroneCanHealthCode;
  mode: DroneCanModeCode;
  subMode: number;
  vendorSpecificStatusCode: number;
  lastSeenMs: number;
}

export type DroneCanParamValue =
  | { type: 'empty' }
  | { type: 'boolean'; value: boolean }
  | { type: 'real'; value: number }
  | { type: 'integer'; value: number }
  | { type: 'string'; value: string };

export interface DroneCanParamGetSetResult {
  nodeId: number;
  index: number | null;
  name: string;
  value: DroneCanParamValue;
}

export interface DroneCanParamWriteResult extends DroneCanParamGetSetResult {
  verified: boolean;
  readbackValue: DroneCanParamValue;
}

export interface DroneCanSlcanClientOptions {
  selfNodeId?: number;
  bitrateCode?: SlcanBitrateCode;
  commandTimeoutMs?: number;
  requestTimeoutMs?: number;
  settleDelayMs?: number;
  closeBeforeOpen?: boolean;
  registry?: DroneCanNodeRegistry;
  onNodeStatus?: (status: DroneCanNodeStatus) => void;
  onNodeDiscovered?: (node: DroneCanNode) => void;
  onMalformedFrame?: (raw: string) => void;
}

export interface DroneCanParamReadRequest {
  nodeId: number;
  index?: number;
  name?: string;
  timeoutMs?: number;
}

export interface DroneCanParamWriteRequest {
  nodeId: number;
  index?: number;
  name?: string;
  value: Exclude<DroneCanParamValue, { type: 'empty' }>;
  authorized: boolean;
  timeoutMs?: number;
}

function crc16Ccitt(seed: number, data: Buffer): number {
  let crc = seed;
  for (const b of data) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
  }
  return crc;
}

/**
 * Encode a 29-bit extended CAN frame into SLCAN ASCII format:
 * `T<8-hex-id><len><uppercase-hex-data>\r`.
 */
export function encodeSlcanExtendedFrame(canId: number, data: Uint8Array | Buffer): string {
  if (!Number.isInteger(canId) || canId < 0 || canId > CAN_EXTENDED_ID_MAX) {
    throw new GcsError('VALIDATION_ERROR', `Invalid 29-bit extended CAN ID: ${canId}`);
  }
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (bytes.length > 8) {
    throw new GcsError('VALIDATION_ERROR', `CAN frame payload exceeds 8 bytes (got ${bytes.length})`);
  }
  const idHex = canId.toString(16).padStart(8, '0').toUpperCase();
  const dataHex = bytes.toString('hex').toUpperCase();
  return `T${idHex}${bytes.length}${dataHex}\r`;
}

/**
 * Parse a single SLCAN line (without or with trailing `\r`/`\n`) representing
 * an extended 29-bit CAN data frame. Returns `null` for malformed or non-`T` lines.
 */
export function parseSlcanLine(line: string): SlcanExtendedFrame | null {
  const cleaned = line.replace(/[\r\n]+$/, '');
  const match = /^T([0-9a-fA-F]{8})([0-8])([0-9a-fA-F]*)$/.exec(cleaned);
  if (!match) return null;

  const canId = parseInt(match[1]!, 16);
  const dlc = Number(match[2]);
  const dataHex = match[3]!;
  if (canId > CAN_EXTENDED_ID_MAX) return null;
  if (dataHex.length !== dlc * 2) return null;

  return {
    canId,
    dlc,
    data: Buffer.from(dataHex, 'hex'),
    raw: cleaned,
  };
}

/** Build a DroneCAN v0 service transfer extended CAN ID. */
export function buildDroneCanServiceId(
  serviceId: number,
  isRequest: boolean,
  sourceNodeId: number,
  destNodeId: number,
  priority = DEFAULT_PRIORITY,
): number {
  if (serviceId < 0 || serviceId > 255) {
    throw new GcsError('VALIDATION_ERROR', `Invalid DroneCAN service ID: ${serviceId}`);
  }
  if (sourceNodeId < 1 || sourceNodeId > 127 || destNodeId < 1 || destNodeId > 127 || sourceNodeId === destNodeId) {
    throw new GcsError('VALIDATION_ERROR', `Invalid DroneCAN node addresses: src=${sourceNodeId} dst=${destNodeId}`);
  }
  return (
    ((priority & 0x1f) << 24) |
    ((serviceId & 0xff) << 16) |
    ((isRequest ? 1 : 0) << 15) |
    ((destNodeId & 0x7f) << 8) |
    0x80 |
    (sourceNodeId & 0x7f)
  );
}

/** Build a DroneCAN v0 message transfer extended CAN ID. */
export function buildDroneCanMessageId(
  messageId: number,
  sourceNodeId: number,
  priority = DEFAULT_PRIORITY,
): number {
  if (messageId < 0 || messageId > 0xffff) {
    throw new GcsError('VALIDATION_ERROR', `Invalid DroneCAN message ID: ${messageId}`);
  }
  if (sourceNodeId < 0 || sourceNodeId > 127) {
    throw new GcsError('VALIDATION_ERROR', `Invalid DroneCAN source node ID: ${sourceNodeId}`);
  }
  return ((priority & 0x1f) << 24) | ((messageId & 0xffff) << 8) | (sourceNodeId & 0x7f);
}

/** Decode a 7-byte `uavcan.protocol.NodeStatus` (message ID 341) payload. */
export function parseNodeStatusPayload(nodeId: number, payload: Buffer, nowMs = Date.now()): DroneCanNodeStatus {
  if (payload.length !== 7) {
    throw new GcsError(
      'PROTOCOL_ERROR',
      `Invalid NodeStatus payload length: expected 7 bytes, got ${payload.length}`,
    );
  }
  const uptimeSec = payload.readUInt32LE(0);
  const statusByte = payload[4]!;
  const health = (statusByte & 0x03) as DroneCanHealthCode;
  const mode = ((statusByte >> 2) & 0x07) as DroneCanModeCode;
  const subMode = (statusByte >> 5) & 0x07;
  const vendorSpecificStatusCode = payload.readUInt16LE(5);
  return {
    nodeId,
    uptimeSec,
    health,
    mode,
    subMode,
    vendorSpecificStatusCode,
    lastSeenMs: nowMs,
  };
}

/**
 * Encode a single-frame `uavcan.protocol.param.GetSet.Request` payload.
 * Throws `GcsError('UNSUPPORTED', ...)` whenever the payload exceeds 7 bytes.
 */
export function encodeParamGetSetRequest(input: {
  index?: number;
  name?: string;
  value?: DroneCanParamValue;
}): Buffer {
  const index = input.index ?? 0;
  if (!Number.isInteger(index) || index < 0 || index > 0x1fff) {
    throw new GcsError('VALIDATION_ERROR', `DroneCAN param index out of range (0..8191): ${index}`);
  }

  const value = input.value ?? { type: 'empty' };
  let valueTag = 0;
  let valueBytes: Buffer = Buffer.alloc(0);

  switch (value.type) {
    case 'empty':
      valueTag = 0;
      break;
    case 'integer':
      valueTag = 1;
      // DroneCAN param.Value integer_value is int64 (8 bytes), always exceeds single-frame limit.
      valueBytes = Buffer.alloc(8);
      valueBytes.writeBigInt64LE(BigInt(Math.trunc(value.value)), 0);
      break;
    case 'real':
      valueTag = 2;
      if (!Number.isFinite(value.value)) {
        throw new GcsError('VALIDATION_ERROR', 'DroneCAN real parameter value must be finite');
      }
      valueBytes = Buffer.alloc(4);
      valueBytes.writeFloatLE(value.value, 0);
      break;
    case 'boolean':
      valueTag = 3;
      valueBytes = Buffer.from([value.value ? 1 : 0]);
      break;
    case 'string':
      valueTag = 4;
      valueBytes = Buffer.from(value.value, 'utf8');
      break;
  }

  const header = Buffer.alloc(2);
  header.writeUInt16LE((index & 0x1fff) | ((valueTag & 0x07) << 13), 0);
  const nameBytes = input.name ? Buffer.from(input.name, 'utf8') : Buffer.alloc(0);
  const payload = Buffer.concat([header, valueBytes, nameBytes]);

  if (payload.length > SINGLE_FRAME_MAX_PAYLOAD) {
    throw new GcsError(
      'UNSUPPORTED',
      `DroneCAN param.GetSet payload (${payload.length} bytes) exceeds 7-byte single-frame limit; multi-frame param.GetSet is not supported`,
    );
  }
  return payload;
}

/**
 * Decode a single-frame `uavcan.protocol.param.GetSet.Response` payload.
 * Format: 1-byte union tag (`0`=empty, `2`=real float32 LE, `3`=boolean uint8, `4`=string UTF-8),
 * value bytes, and optional UTF-8 name tail.
 */
export function decodeParamGetSetResponse(payload: Buffer): { value: DroneCanParamValue; name: string } {
  if (payload.length > SINGLE_FRAME_MAX_PAYLOAD) {
    throw new GcsError(
      'UNSUPPORTED',
      `DroneCAN param.GetSet response (${payload.length} bytes) exceeds 7-byte single-frame limit`,
    );
  }
  if (payload.length === 0) {
    return { value: { type: 'empty' }, name: '' };
  }
  const tag = payload[0]! & 0x07;
  switch (tag) {
    case 0:
      return {
        value: { type: 'empty' },
        name: payload.subarray(1).toString('utf8').replace(/\0+$/, ''),
      };
    case 1:
      throw new GcsError(
        'UNSUPPORTED',
        'Multi-frame int64 param.GetSet response is not supported in single-frame mode',
      );
    case 2:
      if (payload.length < 5) {
        throw new GcsError('PROTOCOL_ERROR', `Truncated real param.GetSet response (${payload.length} bytes)`);
      }
      return {
        value: { type: 'real', value: payload.readFloatLE(1) },
        name: payload.subarray(5).toString('utf8').replace(/\0+$/, ''),
      };
    case 3:
      if (payload.length < 2) {
        throw new GcsError('PROTOCOL_ERROR', `Truncated boolean param.GetSet response (${payload.length} bytes)`);
      }
      return {
        value: { type: 'boolean', value: payload[1]! !== 0 },
        name: payload.subarray(2).toString('utf8').replace(/\0+$/, ''),
      };
    case 4:
      return {
        value: { type: 'string', value: payload.subarray(1).toString('utf8').replace(/\0+$/, '') },
        name: '',
      };
    default:
      throw new GcsError('PROTOCOL_ERROR', `Unsupported DroneCAN param.Value tag: ${tag}`);
  }
}

function valuesMatch(expected: DroneCanParamValue, actual: DroneCanParamValue): boolean {
  if (expected.type !== actual.type) return false;
  switch (expected.type) {
    case 'empty':
      return true;
    case 'boolean':
      return expected.value === (actual as { type: 'boolean'; value: boolean }).value;
    case 'integer':
      return expected.value === (actual as { type: 'integer'; value: number }).value;
    case 'string':
      return expected.value === (actual as { type: 'string'; value: string }).value;
    case 'real': {
      const f32 = Math.fround(expected.value);
      const actualVal = (actual as { type: 'real'; value: number }).value;
      return Math.abs(f32 - actualVal) <= Math.max(1e-5, Math.abs(f32) * 1e-5);
    }
  }
}

interface PendingMultiFrame {
  tid: number;
  toggle: number;
  data: Buffer;
  startedAtMs: number;
}

interface PendingServiceWaiter {
  key: string;
  resolve: (data: Buffer) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface PendingCommandAck {
  resolve: () => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const VALID_SLCAN_BITRATES = new Set<string>(Object.values(SLCAN_BITRATE_CODES));

export class DroneCanSlcanClient {
  public readonly selfNodeId: number;
  public readonly bitrateCode: SlcanBitrateCode;
  public readonly registry: DroneCanNodeRegistry;

  private readonly commandTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly settleDelayMs: number;
  private readonly closeBeforeOpen: boolean;
  private readonly opts: DroneCanSlcanClientOptions;

  private rxBuffer = '';
  private channelOpen = false;
  private listenersAttached = false;
  private fault: Error | null = null;
  private seq = 0;

  private pendingAck: PendingCommandAck | null = null;
  private readonly partialTransfers = new Map<number, PendingMultiFrame>();
  private readonly serviceWaiters = new Map<string, PendingServiceWaiter>();
  private readonly nodeStatuses = new Map<number, DroneCanNodeStatus>();

  private readonly onDataBound: (chunk: Buffer | Uint8Array) => void;
  private readonly onErrorBound: (err: Error) => void;
  private readonly onCloseBound: () => void;

  constructor(
    private readonly port: SerialPortLike,
    opts: DroneCanSlcanClientOptions = {},
  ) {
    const selfNodeId = opts.selfNodeId ?? 125;
    if (!Number.isInteger(selfNodeId) || selfNodeId < 1 || selfNodeId > 127) {
      throw new GcsError('VALIDATION_ERROR', `Invalid local DroneCAN node ID: ${selfNodeId}`);
    }
    const bitrateCode = opts.bitrateCode ?? 'S8';
    if (!VALID_SLCAN_BITRATES.has(bitrateCode)) {
      throw new GcsError('VALIDATION_ERROR', `Unsupported SLCAN bitrate code: ${bitrateCode}`);
    }
    this.selfNodeId = selfNodeId;
    this.bitrateCode = bitrateCode;
    this.registry = opts.registry ?? new DroneCanNodeRegistry();
    this.commandTimeoutMs = opts.commandTimeoutMs ?? 1_200;
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 2_500;
    this.settleDelayMs = opts.settleDelayMs ?? 50;
    this.closeBeforeOpen = opts.closeBeforeOpen ?? true;
    this.opts = opts;

    this.onDataBound = (chunk) => this.handleData(chunk);
    this.onErrorBound = (err) => this.handleFault(err);
    this.onCloseBound = () => this.handleFault(new GcsError('TRANSPORT_ERROR', 'SLCAN serial port closed'));
  }

  get isOpen(): boolean {
    return this.channelOpen && this.port.isOpen;
  }

  /** Open the serial port (if closed) and initialize the SLCAN channel (`C`, `S<n>`, `O`). */
  async open(): Promise<void> {
    if (this.channelOpen) return;
    this.fault = null;
    this.rxBuffer = '';
    this.attachListeners();

    if (!this.port.isOpen) {
      await new Promise<void>((resolve, reject) => {
        this.port.open((err) => {
          if (err) reject(new GcsError('TRANSPORT_ERROR', `Failed to open SLCAN port: ${err.message}`, { cause: err }));
          else resolve();
        });
      });
    }

    try {
      if (this.closeBeforeOpen) {
        await this.writeRaw('C\r');
        if (this.settleDelayMs > 0) await wait(this.settleDelayMs);
        this.rxBuffer = '';
      }

      await this.sendChannelCommand(`${this.bitrateCode}\r`, `SLCAN bitrate ${this.bitrateCode} rejected`);
      await this.sendChannelCommand('O\r', 'SLCAN adapter rejected open command');
      this.channelOpen = true;
    } catch (err) {
      this.detachListeners();
      throw err;
    }
  }

  /** Close the SLCAN channel (`C\r`), detach listeners, and close the underlying port. */
  async close(): Promise<void> {
    const wasChannelOpen = this.channelOpen;
    this.channelOpen = false;
    this.failAllPending(new GcsError('CANCELLED', 'SLCAN client closed'));

    if (wasChannelOpen && this.port.isOpen) {
      await this.writeRaw('C\r').catch(() => {});
    }

    this.detachListeners();
    if (this.port.isOpen) {
      await new Promise<void>((resolve) => {
        this.port.close(() => resolve());
      });
    }
  }

  /** Send an extended 29-bit CAN frame over the open SLCAN channel. */
  async sendFrame(canId: number, data: Uint8Array | Buffer): Promise<void> {
    this.assertReady();
    const encoded = encodeSlcanExtendedFrame(canId, data);
    await this.writeRaw(encoded);
  }

  /** Query `uavcan.protocol.GetNodeInfo` (service ID 1) from `nodeId` and register it in `registry`. */
  async requestNodeInfo(nodeId: number, timeoutMs = this.requestTimeoutMs): Promise<DroneCanNode> {
    this.assertReady();
    this.assertRemoteNodeId(nodeId);
    const tid = this.nextTid();
    const waiterPromise = this.waitForServiceResponse(DRONECAN_SVC_GET_NODE_INFO, nodeId, tid, timeoutMs);
    const frames = canFrames(DRONECAN_SVC_GET_NODE_INFO, true, this.selfNodeId, nodeId, tid, Buffer.alloc(0));
    try {
      for (const frame of frames) {
        await this.writeRaw(frame);
      }
      const payload = await waiterPromise;
      const node = this.registry.observeFromNodeInfo(nodeId, payload, Date.now(), { parametersAvailable: true });
      this.opts.onNodeDiscovered?.(node);
      return node;
    } catch (err) {
      this.cancelWaiter(DRONECAN_SVC_GET_NODE_INFO, nodeId, tid);
      throw err;
    }
  }

  /**
   * Issue a single-frame `uavcan.protocol.param.GetSet` (service ID 11) read request.
   * Rejects payloads exceeding 7 bytes with `GcsError('UNSUPPORTED', ...)`.
   */
  async readParam(req: DroneCanParamReadRequest): Promise<DroneCanParamGetSetResult> {
    this.assertReady();
    this.assertRemoteNodeId(req.nodeId);
    if (req.index === undefined && req.name === undefined) {
      throw new GcsError('VALIDATION_ERROR', 'readParam requires either index or name');
    }
    const payload = encodeParamGetSetRequest({ index: req.index, name: req.name, value: { type: 'empty' } });
    const response = await this.sendSingleFrameParamGetSet(req.nodeId, payload, req.timeoutMs ?? this.requestTimeoutMs);
    const decoded = decodeParamGetSetResponse(response);
    return {
      nodeId: req.nodeId,
      index: req.index ?? null,
      name: decoded.name || req.name || '',
      value: decoded.value,
    };
  }

  /**
   * Issue a single-frame `uavcan.protocol.param.GetSet` (service ID 11) write request.
   * Gated behind explicit `authorized: true` and verified with a readback request.
   */
  async writeParam(req: DroneCanParamWriteRequest): Promise<DroneCanParamWriteResult> {
    if (req.authorized !== true) {
      throw new GcsError('UNAUTHORIZED', 'DroneCAN parameter write requires explicit authorized: true');
    }
    this.assertReady();
    this.assertRemoteNodeId(req.nodeId);
    if (req.index === undefined && req.name === undefined) {
      throw new GcsError('VALIDATION_ERROR', 'writeParam requires either index or name');
    }
    const timeoutMs = req.timeoutMs ?? this.requestTimeoutMs;
    const writePayload = encodeParamGetSetRequest({ index: req.index, name: req.name, value: req.value });
    const writeResp = await this.sendSingleFrameParamGetSet(req.nodeId, writePayload, timeoutMs);
    const decodedWrite = decodeParamGetSetResponse(writeResp);

    const readPayload = encodeParamGetSetRequest({ index: req.index, name: req.name, value: { type: 'empty' } });
    const readResp = await this.sendSingleFrameParamGetSet(req.nodeId, readPayload, timeoutMs);
    const decodedRead = decodeParamGetSetResponse(readResp);

    if (!valuesMatch(req.value, decodedRead.value)) {
      throw new GcsError('PROTOCOL_ERROR', 'DroneCAN parameter readback mismatch', {
        details: {
          nodeId: req.nodeId,
          index: req.index ?? null,
          name: decodedRead.name || req.name || '',
          expected: req.value,
          actual: decodedRead.value,
        },
      });
    }

    return {
      nodeId: req.nodeId,
      index: req.index ?? null,
      name: decodedRead.name || decodedWrite.name || req.name || '',
      value: decodedWrite.value,
      verified: true,
      readbackValue: decodedRead.value,
    };
  }

  getNodeStatus(nodeId: number): DroneCanNodeStatus | undefined {
    return this.nodeStatuses.get(nodeId);
  }

  listNodeStatuses(): DroneCanNodeStatus[] {
    return [...this.nodeStatuses.values()].sort((a, b) => a.nodeId - b.nodeId);
  }

  private async sendSingleFrameParamGetSet(nodeId: number, payload: Buffer, timeoutMs: number): Promise<Buffer> {
    if (payload.length > SINGLE_FRAME_MAX_PAYLOAD) {
      throw new GcsError(
        'UNSUPPORTED',
        `DroneCAN param.GetSet payload (${payload.length} bytes) exceeds 7-byte single-frame limit`,
      );
    }
    const tid = this.nextTid();
    const canId = buildDroneCanServiceId(DRONECAN_SVC_PARAM_GET_SET, true, this.selfNodeId, nodeId);
    const tail = 0x80 | 0x40 | (tid & 0x1f); // SOT=1, EOT=1, toggle=0
    const frame = Buffer.concat([payload, Buffer.from([tail])]);
    const waiterPromise = this.waitForServiceResponse(DRONECAN_SVC_PARAM_GET_SET, nodeId, tid, timeoutMs);
    try {
      await this.writeRaw(encodeSlcanExtendedFrame(canId, frame));
      return await waiterPromise;
    } catch (err) {
      this.cancelWaiter(DRONECAN_SVC_PARAM_GET_SET, nodeId, tid);
      throw err;
    }
  }

  private waiterKey(serviceId: number, nodeId: number, tid: number): string {
    return `${serviceId}:${nodeId}:${tid}`;
  }

  private waitForServiceResponse(serviceId: number, nodeId: number, tid: number, timeoutMs: number): Promise<Buffer> {
    const key = this.waiterKey(serviceId, nodeId, tid);
    const existing = this.serviceWaiters.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      existing.reject(new GcsError('CANCELLED', `Superseded DroneCAN request ${key}`));
      this.serviceWaiters.delete(key);
    }
    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.serviceWaiters.delete(key);
        reject(
          new GcsError(
            'TIMEOUT',
            `DroneCAN service ${serviceId} response timed out for node ${nodeId} (tid=${tid})`,
          ),
        );
      }, timeoutMs);
      timer.unref?.();
      this.serviceWaiters.set(key, { key, resolve, reject, timer });
    });
  }

  private cancelWaiter(serviceId: number, nodeId: number, tid: number): void {
    const key = this.waiterKey(serviceId, nodeId, tid);
    const waiter = this.serviceWaiters.get(key);
    if (!waiter) return;
    clearTimeout(waiter.timer);
    this.serviceWaiters.delete(key);
  }

  private sendChannelCommand(cmd: string, errorMessage: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingAck) {
          this.pendingAck = null;
          reject(new GcsError('TIMEOUT', `${errorMessage} (timeout)`));
        }
      }, this.commandTimeoutMs);
      timer.unref?.();
      this.pendingAck = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
        timer,
      };
      this.writeRaw(cmd).catch((err) => {
        if (this.pendingAck) {
          clearTimeout(this.pendingAck.timer);
          this.pendingAck = null;
        }
        reject(err);
      });
    });
  }

  private handleData(chunk: Buffer | Uint8Array): void {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('ascii') : Buffer.from(chunk).toString('ascii');
    if (this.rxBuffer.length + text.length > MAX_RX_BUFFER_BYTES) {
      this.handleFault(new GcsError('TRANSPORT_ERROR', 'SLCAN receive buffer overflow'));
      return;
    }
    this.rxBuffer += text;

    while (this.rxBuffer.length > 0) {
      // Handle SLCAN BEL error response when awaiting command ACK.
      if (this.pendingAck && this.rxBuffer[0] === '\x07') {
        this.rxBuffer = this.rxBuffer.slice(1);
        const ack = this.pendingAck;
        this.pendingAck = null;
        ack.reject(new GcsError('PROTOCOL_ERROR', 'SLCAN adapter returned BEL error'));
        continue;
      }

      const crIdx = this.rxBuffer.indexOf('\r');
      if (crIdx < 0) break;
      const line = this.rxBuffer.slice(0, crIdx);
      this.rxBuffer = this.rxBuffer.slice(crIdx + 1);

      if (this.pendingAck) {
        const ack = this.pendingAck;
        this.pendingAck = null;
        if (line.length === 0) ack.resolve();
        else ack.reject(new GcsError('PROTOCOL_ERROR', `Unexpected SLCAN command reply: ${line}`));
        continue;
      }

      if (line.length === 0) continue;
      const frame = parseSlcanLine(line);
      if (!frame) {
        this.opts.onMalformedFrame?.(line);
        continue;
      }
      this.handleFrame(frame);
    }
  }

  private handleFrame(frame: SlcanExtendedFrame): void {
    const { canId, data } = frame;
    if (data.length === 0) {
      this.opts.onMalformedFrame?.(frame.raw);
      return;
    }

    const isService = (canId & 0x80) !== 0;
    const srcNodeId = canId & 0x7f;
    const tail = data.at(-1)!;
    const payload = data.subarray(0, -1);
    const sot = (tail & 0x80) !== 0;
    const eot = (tail & 0x40) !== 0;
    const toggle = tail & 0x20;
    const tid = tail & 0x1f;

    if (!isService) {
      const messageId = (canId >>> 8) & 0xffff;
      if (messageId === DRONECAN_MSG_NODE_STATUS && srcNodeId >= 1 && srcNodeId <= 127 && sot && eot && toggle === 0) {
        if (payload.length === 7) {
          const nowMs = Date.now();
          const status = parseNodeStatusPayload(srcNodeId, payload, nowMs);
          this.nodeStatuses.set(srcNodeId, status);
          // Refresh registry freshness only for nodes with verified identity (never fabricate UIDs).
          const existing = this.registry.get(srcNodeId);
          if (existing) {
            this.registry.observe(
              {
                nodeId: existing.nodeId,
                uid: existing.uid,
                name: existing.name,
                boardId: existing.boardId,
                version: existing.version,
                commit: existing.commit,
              },
              nowMs,
            );
          }
          this.opts.onNodeStatus?.(status);
        } else {
          this.opts.onMalformedFrame?.(frame.raw);
        }
      }
      return;
    }

    // Service frame handling
    const dstNodeId = (canId >>> 8) & 0x7f;
    const isRequest = (canId & 0x8000) !== 0;
    const serviceId = (canId >>> 16) & 0xff;
    if (isRequest || dstNodeId !== this.selfNodeId) return;

    if (serviceId === DRONECAN_SVC_PARAM_GET_SET) {
      const key = this.waiterKey(serviceId, srcNodeId, tid);
      const waiter = this.serviceWaiters.get(key);
      if (!sot || !eot || toggle !== 0) {
        if (waiter) {
          clearTimeout(waiter.timer);
          this.serviceWaiters.delete(key);
          waiter.reject(
            new GcsError(
              'UNSUPPORTED',
              'Multi-frame param.GetSet response is not supported in single-frame mode',
            ),
          );
        }
        return;
      }
      if (waiter) {
        clearTimeout(waiter.timer);
        this.serviceWaiters.delete(key);
        waiter.resolve(payload);
      }
      return;
    }

    if (serviceId === DRONECAN_SVC_GET_NODE_INFO) {
      const transferBody = this.reassembleMultiFrame(canId, sot, eot, toggle, tid, payload, GET_NODE_INFO_CRC_SEED);
      if (!transferBody) return;
      const key = this.waiterKey(serviceId, srcNodeId, tid);
      const waiter = this.serviceWaiters.get(key);
      if (waiter) {
        clearTimeout(waiter.timer);
        this.serviceWaiters.delete(key);
        waiter.resolve(transferBody);
      } else {
        // Opportunistic discovery if another node broadcasts/replies with GetNodeInfo.
        try {
          const node = this.registry.observeFromNodeInfo(srcNodeId, transferBody, Date.now(), {
            parametersAvailable: true,
          });
          this.opts.onNodeDiscovered?.(node);
        } catch {
          this.opts.onMalformedFrame?.(frame.raw);
        }
      }
    }
  }

  private reassembleMultiFrame(
    canId: number,
    sot: boolean,
    eot: boolean,
    toggle: number,
    tid: number,
    payload: Buffer,
    crcSeed: number,
  ): Buffer | null {
    if (sot) {
      this.partialTransfers.delete(canId);
      if (toggle !== 0) return null;
      if (eot) return payload;
      if (payload.length === SINGLE_FRAME_MAX_PAYLOAD) {
        this.partialTransfers.set(canId, {
          tid,
          toggle: 0x20,
          data: payload,
          startedAtMs: Date.now(),
        });
      }
      return null;
    }

    const prev = this.partialTransfers.get(canId);
    if (
      !prev ||
      prev.tid !== tid ||
      prev.toggle !== toggle ||
      Date.now() - prev.startedAtMs > MULTIFRAME_TIMEOUT_MS ||
      prev.data.length + payload.length > MAX_MULTIFRAME_BYTES
    ) {
      this.partialTransfers.delete(canId);
      return null;
    }

    prev.data = Buffer.concat([prev.data, payload]);
    prev.toggle ^= 0x20;
    if (!eot) return null;

    this.partialTransfers.delete(canId);
    if (prev.data.length < 2) return null;
    const expectedCrc = prev.data.readUInt16LE(0);
    const body = prev.data.subarray(2);
    if (crc16Ccitt(crcSeed, body) !== expectedCrc) return null;
    return body;
  }

  private writeRaw(ascii: string): Promise<void> {
    if (this.fault) return Promise.reject(this.fault);
    const bytes = Buffer.from(ascii, 'ascii');
    return new Promise<void>((resolve, reject) => {
      this.port.write(bytes, (writeErr) => {
        if (writeErr) {
          reject(new GcsError('TRANSPORT_ERROR', writeErr.message, { cause: writeErr }));
          return;
        }
        if (this.port.drain) {
          this.port.drain((drainErr) => {
            if (drainErr) reject(new GcsError('TRANSPORT_ERROR', drainErr.message, { cause: drainErr }));
            else resolve();
          });
        } else {
          resolve();
        }
      });
    });
  }

  private attachListeners(): void {
    if (this.listenersAttached) return;
    this.port.on('data', this.onDataBound);
    this.port.on('error', this.onErrorBound);
    this.port.on('close', this.onCloseBound);
    this.listenersAttached = true;
  }

  private detachListeners(): void {
    if (!this.listenersAttached) return;
    this.port.removeListener('data', this.onDataBound);
    this.port.removeListener('error', this.onErrorBound);
    this.port.removeListener('close', this.onCloseBound);
    this.listenersAttached = false;
  }

  private handleFault(err: Error): void {
    this.fault = err;
    this.channelOpen = false;
    this.failAllPending(err);
  }

  private failAllPending(err: Error): void {
    if (this.pendingAck) {
      const ack = this.pendingAck;
      this.pendingAck = null;
      clearTimeout(ack.timer);
      ack.reject(err);
    }
    for (const waiter of this.serviceWaiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(err);
    }
    this.serviceWaiters.clear();
    this.partialTransfers.clear();
  }

  private assertReady(): void {
    if (this.fault) throw this.fault;
    if (!this.channelOpen || !this.port.isOpen) {
      throw new GcsError('TRANSPORT_ERROR', 'SLCAN channel is not open');
    }
  }

  private assertRemoteNodeId(nodeId: number): void {
    if (!Number.isInteger(nodeId) || nodeId < 1 || nodeId > 127 || nodeId === this.selfNodeId) {
      throw new GcsError('VALIDATION_ERROR', `Invalid target DroneCAN node ID: ${nodeId}`);
    }
  }

  private nextTid(): number {
    const tid = this.seq & 0x1f;
    this.seq = (this.seq + 1) & 0x1f;
    return tid;
  }
}
