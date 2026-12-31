import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { SerialPortLike } from '../../src/transport/index.js';
import { canFrames } from '../../src/services/firmware-flash/dronecan.js';
import { DroneCanNodeRegistry } from '../../src/services/firmware-flash/dronecan-nodes.js';
import {
  buildDroneCanMessageId,
  buildDroneCanServiceId,
  decodeParamGetSetResponse,
  DRONECAN_MSG_NODE_STATUS,
  DRONECAN_SVC_PARAM_GET_SET,
  DroneCanSlcanClient,
  encodeParamGetSetRequest,
  encodeSlcanExtendedFrame,
  parseNodeStatusPayload,
  parseSlcanLine,
} from '../../src/services/firmware-flash/dronecan-transport.js';

class MockSlcanPort extends EventEmitter implements SerialPortLike {
  isOpen = false;
  readonly written: string[] = [];
  private onWriteHandler?: (ascii: string, port: MockSlcanPort) => void;

  setHandler(fn: (ascii: string, port: MockSlcanPort) => void): void {
    this.onWriteHandler = fn;
  }

  open(cb?: (err: Error | null) => void): void {
    this.isOpen = true;
    cb?.(null);
  }

  close(cb?: (err: Error | null) => void): void {
    this.isOpen = false;
    this.emit('close');
    cb?.(null);
  }

  write(data: Uint8Array | Buffer, cb?: (err: Error | null | undefined) => void): boolean {
    const ascii = Buffer.from(data).toString('ascii');
    this.written.push(ascii);
    cb?.(null);
    this.onWriteHandler?.(ascii, this);
    return true;
  }

  drain(cb?: (err: Error | null) => void): void {
    cb?.(null);
  }

  emitRx(ascii: string): void {
    this.emit('data', Buffer.from(ascii, 'ascii'));
  }
}

function makeNodeInfoPayload(name: string, boardId: number, uidByte: number, major = 1, minor = 4, commit = 0xdeadbeef): Buffer {
  const nameBuf = Buffer.from(name, 'utf8');
  const buf = Buffer.alloc(41 + nameBuf.length);
  buf.writeUInt32LE(42, 0); // uptimeSec
  buf[4] = 0; // HEALTH_OK, MODE_OPERATIONAL
  buf[7] = major;
  buf[8] = minor;
  buf[9] = 1; // vcs_commit flag
  buf.writeUInt32LE(commit, 10);
  buf.writeUInt16BE(boardId, 22);
  buf.fill(uidByte, 24, 40);
  buf[40] = 0; // cert len
  nameBuf.copy(buf, 41);
  return buf;
}

describe('SLCAN framing codec', () => {
  it('encodes and parses valid 29-bit extended CAN frames', () => {
    const payload = Buffer.from([0x11, 0x22, 0x33, 0xc0]);
    const encoded = encodeSlcanExtendedFrame(0x10017d80, payload);
    expect(encoded).toBe('T10017D804112233C0\r');

    const parsed = parseSlcanLine(encoded);
    expect(parsed).not.toBeNull();
    expect(parsed?.canId).toBe(0x10017d80);
    expect(parsed?.dlc).toBe(4);
    expect(parsed?.data).toEqual(payload);
  });

  it('rejects out-of-range CAN IDs, oversized payloads, and malformed lines', () => {
    expect(() => encodeSlcanExtendedFrame(0x2000_0000, Buffer.from([1]))).toThrow(/Invalid 29-bit/);
    expect(() => encodeSlcanExtendedFrame(-1, Buffer.from([1]))).toThrow(/Invalid 29-bit/);
    expect(() => encodeSlcanExtendedFrame(0x100, Buffer.alloc(9))).toThrow(/exceeds 8 bytes/);

    expect(parseSlcanLine('t123100\r')).toBeNull(); // standard frame, not extended
    expect(parseSlcanLine('T10017D8041122\r')).toBeNull(); // length mismatch
    expect(parseSlcanLine('T20000000100\r')).toBeNull(); // > 29 bits
    expect(parseSlcanLine('TZZZZZZZZ100\r')).toBeNull(); // invalid hex
    expect(parseSlcanLine('GARBAGE')).toBeNull();
  });

  it('encodes and decodes single- and multi-frame param.GetSet payloads (incl. int64 and long names)', () => {
    const reqInt = encodeParamGetSetRequest({ index: 1, value: { type: 'integer', value: 100 } });
    expect(reqInt.length).toBe(10);
    expect(reqInt.readBigInt64LE(2)).toBe(100n);
    const reqLong = encodeParamGetSetRequest({ name: 'CAN_NODE_LONG' });
    expect(reqLong.subarray(2).toString('utf8')).toBe('CAN_NODE_LONG');
    const respInt = Buffer.concat([Buffer.from([1]), Buffer.alloc(8), Buffer.from('TEST_INT', 'utf8')]);
    respInt.writeBigInt64LE(-42n, 1);
    expect(decodeParamGetSetResponse(respInt)).toEqual({ value: { type: 'integer', value: -42 }, name: 'TEST_INT' });
    expect(() => encodeParamGetSetRequest({ name: 'A'.repeat(93) })).toThrow(/92 bytes/);
    const readReq = encodeParamGetSetRequest({ index: 5 });
    expect(readReq.length).toBe(2);
    expect(readReq.readUInt16LE(0)).toBe(5);

    const boolReq = encodeParamGetSetRequest({ index: 3, value: { type: 'boolean', value: true } });
    expect(boolReq.length).toBe(3);

    const realReq = encodeParamGetSetRequest({ index: 7, value: { type: 'real', value: 1.5 } });
    expect(realReq.length).toBe(6);

    const resp = Buffer.alloc(5);
    resp[0] = 2; // real
    resp.writeFloatLE(2.25, 1);
    expect(decodeParamGetSetResponse(resp)).toEqual({
      value: { type: 'real', value: 2.25 },
      name: '',
    });
  });

  it('parses NodeStatus payload fields accurately', () => {
    const payload = Buffer.alloc(7);
    payload.writeUInt32LE(1234, 0);
    // health=1 (WARNING), mode=2 (MAINTENANCE), subMode=3 => 1 | (2<<2) | (3<<5)
    payload[4] = 1 | (2 << 2) | (3 << 5);
    payload.writeUInt16LE(0x0456, 5);
    const status = parseNodeStatusPayload(42, payload, 999);
    expect(status).toEqual({
      nodeId: 42,
      uptimeSec: 1234,
      health: 1,
      mode: 2,
      subMode: 3,
      vendorSpecificStatusCode: 0x0456,
      lastSeenMs: 999,
    });
  });
});

describe('DroneCanSlcanClient', () => {
  it('opens SLCAN channel, ingests NodeStatus, discovers GetNodeInfo, and reports malformed frames', async () => {
    const port = new MockSlcanPort();
    const registry = new DroneCanNodeRegistry();
    const statuses: number[] = [];
    const malformed: string[] = [];

    port.setHandler((ascii) => {
      if (ascii === 'S8\r' || ascii === 'O\r') {
        queueMicrotask(() => port.emitRx('\r'));
        return;
      }
      const parsed = parseSlcanLine(ascii);
      if (!parsed) return;
      const serviceId = (parsed.canId >>> 16) & 0xff;
      const src = parsed.canId & 0x7f;
      const dst = (parsed.canId >>> 8) & 0x7f;
      const tid = parsed.data.at(-1)! & 0x1f;
      if (serviceId === 1 && dst === 42) {
        const infoPayload = makeNodeInfoPayload('org.ardupilot.gps', 81, 0xaa, 1, 7, 0x12345678);
        const replyFrames = canFrames(1, false, 42, src, tid, infoPayload);
        // Split across chunks to verify stream reassembly.
        queueMicrotask(() => {
          const joined = replyFrames.join('');
          port.emitRx(joined.slice(0, 15));
          port.emitRx(joined.slice(15));
        });
      }
    });

    const client = new DroneCanSlcanClient(port, {
      selfNodeId: 125,
      registry,
      settleDelayMs: 0,
      onNodeStatus: (s) => statuses.push(s.nodeId),
      onMalformedFrame: (raw) => malformed.push(raw),
    });

    await client.open();
    expect(client.isOpen).toBe(true);
    expect(port.written.slice(0, 3)).toEqual(['C\r', 'S8\r', 'O\r']);

    // Emit a NodeStatus frame before discovery (should record status without fabricating UID in registry).
    const nsPayload = Buffer.alloc(8);
    nsPayload.writeUInt32LE(55, 0);
    nsPayload[4] = 0; // OK, OPERATIONAL
    nsPayload.writeUInt16LE(0, 5);
    nsPayload[7] = 0xc1; // SOT|EOT|tid=1
    port.emitRx(encodeSlcanExtendedFrame(buildDroneCanMessageId(DRONECAN_MSG_NODE_STATUS, 42), nsPayload));

    expect(statuses).toEqual([42]);
    expect(client.getNodeStatus(42)?.uptimeSec).toBe(55);
    expect(registry.get(42)).toBeUndefined();

    // Emit malformed frame.
    port.emitRx('BADFRAME\r');
    expect(malformed).toEqual(['BADFRAME']);

    // Discover via multi-frame GetNodeInfo.
    const node = await client.requestNodeInfo(42, 500);
    expect(node.nodeId).toBe(42);
    expect(node.boardId).toBe(81);
    expect(node.name).toBe('org.ardupilot.gps');
    expect(node.version).toBe('1.7');
    expect(node.commit).toBe(0x12345678);
    expect(registry.get(42)?.parametersAvailable).toBe(true);

    await client.close();
    expect(client.isOpen).toBe(false);
    expect(port.written.at(-1)).toBe('C\r');
  });

  it('supports param.GetSet read, authorized write with readback, and rejects unauthorized / mismatch / timeout', async () => {
    const port = new MockSlcanPort();
    let storedBool = false;
    let simulateMismatch = false;
    let dropReplies = false;

    port.setHandler((ascii) => {
      if (ascii === 'S8\r' || ascii === 'O\r') {
        queueMicrotask(() => port.emitRx('\r'));
        return;
      }
      if (dropReplies) return;
      const frame = parseSlcanLine(ascii);
      if (!frame) return;
      const serviceId = (frame.canId >>> 16) & 0xff;
      const src = frame.canId & 0x7f;
      const dst = (frame.canId >>> 8) & 0x7f;
      const tail = frame.data.at(-1)!;
      const tid = tail & 0x1f;
      if (serviceId !== DRONECAN_SVC_PARAM_GET_SET) return;

      const reqPayload = frame.data.subarray(0, -1);
      const header = reqPayload.readUInt16LE(0);
      const tag = (header >>> 13) & 0x07;
      if (tag === 3 && !simulateMismatch) {
        storedBool = reqPayload[2] !== 0;
      }

      const respBody = Buffer.from([3, storedBool ? 1 : 0, ...Buffer.from('LED', 'utf8')]);
      const respFrame = Buffer.concat([respBody, Buffer.from([0xc0 | tid])]);
      const respId = buildDroneCanServiceId(DRONECAN_SVC_PARAM_GET_SET, false, dst, src);
      queueMicrotask(() => port.emitRx(encodeSlcanExtendedFrame(respId, respFrame)));
    });

    const client = new DroneCanSlcanClient(port, { selfNodeId: 125, settleDelayMs: 0, requestTimeoutMs: 120 });
    await client.open();

    // Unauthorized write is rejected immediately without sending CAN frames.
    await expect(
      client.writeParam({
        nodeId: 42,
        index: 1,
        value: { type: 'boolean', value: true },
        authorized: false,
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    // Read initial value.
    const initial = await client.readParam({ nodeId: 42, index: 1 });
    expect(initial.value).toEqual({ type: 'boolean', value: false });
    expect(initial.name).toBe('LED');

    // Authorized write with verified readback succeeds.
    const written = await client.writeParam({
      nodeId: 42,
      index: 1,
      value: { type: 'boolean', value: true },
      authorized: true,
    });
    expect(written.verified).toBe(true);
    expect(written.readbackValue).toEqual({ type: 'boolean', value: true });

    // Mismatch on readback throws PROTOCOL_ERROR.
    simulateMismatch = true;
    await expect(
      client.writeParam({
        nodeId: 42,
        index: 1,
        value: { type: 'boolean', value: false },
        authorized: true,
      }),
    ).rejects.toMatchObject({ code: 'PROTOCOL_ERROR' });

    // Timeout when peer drops replies.
    dropReplies = true;
    await expect(client.readParam({ nodeId: 42, index: 1, timeoutMs: 60 })).rejects.toMatchObject({
      code: 'TIMEOUT',
    });

    await client.close();
  });
});
