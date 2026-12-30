import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  encodeMspV1Request,
  MSP_API_VERSION,
  MSP_BOARD_INFO,
  MSP_BUILD_INFO,
  MSP_FC_VARIANT,
  MSP_FC_VERSION,
  parseMspBoardInfo,
  probeMspStartup,
  READ_ONLY_MSP_COMMANDS,
  type MspSerialPortLike,
} from '../../src/services/firmware-flash/msp-probe.js';

function encodeMspResponse(cmd: number, payload: Buffer): Buffer {
  const frame = Buffer.alloc(6 + payload.length);
  frame[0] = 0x24;
  frame[1] = 0x4d;
  frame[2] = 0x3e;
  frame[3] = payload.length;
  frame[4] = cmd & 0xff;
  payload.copy(frame, 5);
  let sum = payload.length ^ (cmd & 0xff);
  for (const b of payload) sum ^= b;
  frame[5 + payload.length] = sum;
  return frame;
}

function makeBoardInfoPayload(opts: {
  boardId: string;
  hwRev?: number;
  targetName: string;
  boardName?: string;
  manufacturerId?: string;
}): Buffer {
  const pstr = (s: string) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s, 'ascii')]);
  const hdr = Buffer.alloc(8);
  hdr.write(opts.boardId.padEnd(4, '\0').slice(0, 4), 0, 'ascii');
  hdr.writeUInt16LE(opts.hwRev ?? 0, 4);
  hdr[6] = 2; // MAX7456 FC
  hdr[7] = 1; // VCP
  const parts = [hdr, pstr(opts.targetName)];
  if (opts.boardName !== undefined) parts.push(pstr(opts.boardName));
  if (opts.manufacturerId !== undefined) parts.push(pstr(opts.manufacturerId));
  return Buffer.concat(parts);
}

function makeMockPort(replies: Record<number, Buffer | null>) {
  const emitter = new EventEmitter();
  let isOpen = false;
  let closedCount = 0;
  const sentCommands: number[] = [];
  const port: MspSerialPortLike = {
    get isOpen() {
      return isOpen;
    },
    open(cb) {
      isOpen = true;
      cb(null);
    },
    close(cb) {
      isOpen = false;
      closedCount++;
      cb(null);
    },
    write(data, cb) {
      const cmd = data[4]!;
      sentCommands.push(cmd);
      cb(null);
      const reply = replies[cmd];
      if (reply) {
        setImmediate(() => emitter.emit('data', encodeMspResponse(cmd, reply)));
      }
      return true;
    },
    on(event, handler) {
      emitter.on(event, handler);
    },
    off(event, handler) {
      emitter.off(event, handler);
    },
  };
  return { port, sentCommands, getClosedCount: () => closedCount, getIsOpen: () => isOpen };
}

describe('isolated read-only MSP startup verification', () => {
  it('blocks non-read-only MSP commands at encoding time', () => {
    expect([...READ_ONLY_MSP_COMMANDS].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(() => encodeMspV1Request(250)).toThrow(/blocked/i); // MSP_EEPROM_WRITE
    expect(() => encodeMspV1Request(68)).toThrow(/blocked/i);  // MSP_REBOOT
    expect(() => encodeMspV1Request(200)).toThrow(/blocked/i); // MSP_SET_RAW_RC
    expect(encodeMspV1Request(MSP_FC_VARIANT)[4]).toBe(MSP_FC_VARIANT);
  });

  it('decodes official Betaflight MSP_BOARD_INFO PString layout accurately', () => {
    const buf = makeBoardInfoPayload({
      boardId: 'MTKS',
      hwRev: 2,
      targetName: 'STM32F405',
      boardName: 'MATEKF405TE',
      manufacturerId: 'MTKS',
    });
    const parsed = parseMspBoardInfo(buf)!;
    expect(parsed.boardId).toBe('MTKS');
    expect(parsed.hardwareRevision).toBe(2);
    expect(parsed.targetName).toBe('STM32F405');
    expect(parsed.boardName).toBe('MATEKF405TE');
    expect(parsed.manufacturerId).toBe('MTKS');
  });

  it('returns confirmed when variant, version, target, and manufacturer match and releases port', async () => {
    const mock = makeMockPort({
      [MSP_API_VERSION]: Buffer.from([0, 1, 47]),
      [MSP_FC_VARIANT]: Buffer.from('BTFL', 'ascii'),
      [MSP_FC_VERSION]: Buffer.from([4, 5, 2]),
      [MSP_BOARD_INFO]: makeBoardInfoPayload({
        boardId: 'IFRC',
        targetName: 'STM32F722',
        boardName: 'IFLIGHT_BLITZ_F722',
        manufacturerId: 'IFRC',
      }),
      [MSP_BUILD_INFO]: Buffer.from('Dec 30 2026 12:00:00abcdef1', 'ascii'),
    });

    const res = await probeMspStartup(
      {
        port: 'COM12',
        expectedVariant: 'BTFL',
        expectedVersion: '4.5.2',
        expectedTarget: 'IFLIGHT_BLITZ_F722',
        expectedManufacturer: 'IFRC',
        timeoutMs: 1200,
      },
      { createPort: () => mock.port },
    );

    expect(res.status).toBe('confirmed');
    expect(res.matchesExpected).toBe(true);
    expect(res.variant).toBe('BTFL');
    expect(res.version).toBe('4.5.2');
    expect(res.apiVersion).toBe('1.47');
    expect(res.boardName).toBe('IFLIGHT_BLITZ_F722');
    expect(res.manufacturerId).toBe('IFRC');
    expect(res.autoReflashAllowed).toBe(false);
    expect(res.connectionReleased).toBe(true);
    expect(mock.getIsOpen()).toBe(false);
    expect(mock.getClosedCount()).toBe(1);
    expect(mock.sentCommands.every((c) => READ_ONLY_MSP_COMMANDS.has(c))).toBe(true);
  });

  it('returns mismatch on version or target discrepancy and still releases port cleanly', async () => {
    const mock = makeMockPort({
      [MSP_API_VERSION]: Buffer.from([0, 1, 46]),
      [MSP_FC_VARIANT]: Buffer.from('BTFL', 'ascii'),
      [MSP_FC_VERSION]: Buffer.from([4, 5, 0]),
      [MSP_BOARD_INFO]: makeBoardInfoPayload({
        boardId: 'MTKS',
        targetName: 'STM32F405',
        boardName: 'WRONG_TARGET',
        manufacturerId: 'MTKS',
      }),
      [MSP_BUILD_INFO]: null,
    });

    const res = await probeMspStartup(
      {
        port: 'COM19',
        expectedVariant: 'BTFL',
        expectedVersion: '4.5.2',
        expectedTarget: 'MATEKF405TE',
        timeoutMs: 1200,
      },
      { createPort: () => mock.port },
    );

    expect(res.status).toBe('mismatch');
    expect(res.matchesExpected).toBe(false);
    expect(res.mismatchReason).toMatch(/4\.5\.0 != 4\.5\.2/);
    expect(res.mismatchReason).toMatch(/WRONG_TARGET != MATEKF405TE/);
    expect(res.autoReflashAllowed).toBe(false);
    expect(mock.getClosedCount()).toBe(1);
  });

  it('returns unconfirmed when silent (timeout) and always closes port without requesting reflash', async () => {
    const mock = makeMockPort({});
    const res = await probeMspStartup(
      {
        port: '/dev/ttyACM3',
        expectedVariant: 'BTFL',
        expectedVersion: '4.5.2',
        expectedTarget: 'MATEKF405TE',
        timeoutMs: 600,
      },
      { createPort: () => mock.port },
    );

    expect(res.responded).toBe(false);
    expect(res.status).toBe('unconfirmed');
    expect(res.autoReflashAllowed).toBe(false);
    expect(mock.getClosedCount()).toBe(1);
  });
});
