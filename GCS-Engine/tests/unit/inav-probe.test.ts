import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  encodeMspV1Request,
  MSP_API_VERSION,
  MSP_BOARD_INFO,
  MSP_BUILD_INFO,
  MSP_FC_VARIANT,
  MSP_FC_VERSION,
  type MspSerialPortLike,
} from '../../src/services/firmware-flash/msp-probe.js';
import {
  evaluateInavSensorHealth,
  INAV_READ_ONLY_MSP_COMMANDS,
  MSP_SENSOR_STATUS,
  MSP_STATUS,
  parseInavActiveSensors,
  parseInavSensorStatus,
  probeInavStartup,
} from '../../src/services/firmware-flash/inav-probe.js';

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

function makeBoardInfoPayload(opts: { boardId: string; targetName: string }): Buffer {
  const pstr = (s: string) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s, 'ascii')]);
  const hdr = Buffer.alloc(8);
  hdr.write(opts.boardId.padEnd(4, '\0').slice(0, 4), 0, 'ascii');
  hdr.writeUInt16LE(1, 4);
  return Buffer.concat([hdr, pstr(opts.targetName)]);
}

function makeStatusPayload(activeMask: number): Buffer {
  const buf = Buffer.alloc(11);
  buf.writeUInt16LE(1000, 0); // cycleTime
  buf.writeUInt16LE(0, 2); // i2c errors
  buf.writeUInt16LE(activeMask, 4); // activeSensors
  return buf;
}

/** healthy byte, then gyro/acc/mag/baro/gps/rangefinder/pitot/opticalFlow hardware states. */
function makeSensorStatusPayload(states: number[], healthy = 1): Buffer {
  return Buffer.from([healthy, ...states], 'ascii');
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
      if (reply) setImmediate(() => emitter.emit('data', encodeMspResponse(cmd, reply)));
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

function inavReplies(overrides: Record<number, Buffer | null> = {}): Record<number, Buffer | null> {
  return {
    [MSP_API_VERSION]: Buffer.from([0, 2, 5]),
    [MSP_FC_VARIANT]: Buffer.from('INAV', 'ascii'),
    [MSP_FC_VERSION]: Buffer.from([9, 1, 0]),
    [MSP_BOARD_INFO]: makeBoardInfoPayload({ boardId: 'MTKS', targetName: 'MATEKF405TE' }),
    [MSP_BUILD_INFO]: Buffer.from('Dec 30 2026 12:00:00abcdef1', 'ascii'),
    // gyro + accelerometer + barometer + gps active
    [MSP_STATUS]: makeStatusPayload((1 << 0) | (1 << 1) | (1 << 2) | (1 << 7)),
    [MSP_SENSOR_STATUS]: makeSensorStatusPayload([1, 1, 0, 1, 0, 0, 0, 0]),
    ...overrides,
  };
}

const expected = {
  port: 'COM14',
  expectedVersion: '9.1.0',
  expectedTarget: 'MATEKF405TE',
  expectedBoardId: 'MTKS',
  timeoutMs: 2400,
};

describe('INAV adapter read-only command set', () => {
  it('allows only documented INAV read-only queries and blocks configuration commands', () => {
    expect([...INAV_READ_ONLY_MSP_COMMANDS].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 101, 151]);
    expect(encodeMspV1Request(MSP_SENSOR_STATUS, INAV_READ_ONLY_MSP_COMMANDS)[4]).toBe(151);
    expect(encodeMspV1Request(MSP_STATUS, INAV_READ_ONLY_MSP_COMMANDS)[4]).toBe(101);
    // Configuration-changing / reboot commands stay blocked even through the INAV adapter.
    expect(() => encodeMspV1Request(250, INAV_READ_ONLY_MSP_COMMANDS)).toThrow(/blocked/i); // MSP_EEPROM_WRITE
    expect(() => encodeMspV1Request(68, INAV_READ_ONLY_MSP_COMMANDS)).toThrow(/blocked/i); // MSP_REBOOT
    expect(() => encodeMspV1Request(208, INAV_READ_ONLY_MSP_COMMANDS)).toThrow(/blocked/i); // MSP_RESET_CONF
    expect(() => encodeMspV1Request(97, INAV_READ_ONLY_MSP_COMMANDS)).toThrow(/blocked/i); // MSP_SET_SENSOR_CONFIG
  });

  it('decodes MSP_SENSOR_STATUS hardware states and the MSP_STATUS active-sensor bitmask', () => {
    const parsed = parseInavSensorStatus(makeSensorStatusPayload([1, 2, 0, 1, 3, 0, 0, 0], 0))!;
    expect(parsed.hardwareHealthy).toBe(false);
    expect(parsed.gyro).toBe('ok');
    expect(parsed.accelerometer).toBe('unavailable');
    expect(parsed.compass).toBe('none');
    expect(parsed.barometer).toBe('ok');
    expect(parsed.gps).toBe('unhealthy');
    expect(parseInavSensorStatus(Buffer.from([1, 1]))).toBeUndefined();

    expect(parseInavActiveSensors(makeStatusPayload((1 << 0) | (1 << 1) | (1 << 2) | (1 << 7)))).toEqual([
      'gyro',
      'accelerometer',
      'barometer',
      'gps',
    ]);
    expect(parseInavActiveSensors(Buffer.alloc(3))).toBeUndefined();
  });

  it('degrades sensor health on unavailable/unhealthy sensors without touching firmware verdict inputs', () => {
    const hardware = parseInavSensorStatus(makeSensorStatusPayload([1, 2, 0, 1, 0, 0, 0, 0], 0))!;
    const health = evaluateInavSensorHealth(hardware, ['gyro', 'barometer']);
    expect(health.state).toBe('degraded');
    expect(health.faults.join(' ')).toMatch(/accelerometer unavailable/);
    expect(health.available).toEqual(expect.arrayContaining(['gyro', 'barometer']));
    expect(evaluateInavSensorHealth(undefined, undefined).state).toBe('unconfirmed');
  });
});

describe('probeInavStartup', () => {
  it('confirms firmware against the reviewed package and reports healthy sensors separately', async () => {
    const mock = makeMockPort(inavReplies());
    const res = await probeInavStartup(expected, { createPort: () => mock.port });

    expect(res.firmware.status).toBe('confirmed');
    expect(res.firmware.matchesExpected).toBe(true);
    expect(res.firmware.variant).toBe('INAV');
    expect(res.firmware.version).toBe('9.1.0');
    expect(res.firmware.boardId).toBe('MTKS');
    expect(res.firmware.targetName).toBe('MATEKF405TE');
    expect(res.firmware.apiVersion).toBe('2.5');

    expect(res.sensorHealth.state).toBe('healthy');
    expect(res.sensorHealth.available).toEqual(
      expect.arrayContaining(['gyro', 'accelerometer', 'barometer', 'gps']),
    );
    expect(res.sensorHealth.faults).toEqual([]);
    expect(res.sensorHealth.hardware?.gyro).toBe('ok');

    expect(res.autoReflashAllowed).toBe(false);
    expect(res.firmware.autoReflashAllowed).toBe(false);
    expect(res.connectionReleased).toBe(true);
    expect(mock.getIsOpen()).toBe(false);
    expect(mock.getClosedCount()).toBe(1);
    expect(mock.sentCommands.every((c) => INAV_READ_ONLY_MSP_COMMANDS.has(c))).toBe(true);
    expect(mock.sentCommands).toEqual(expect.arrayContaining([MSP_STATUS, MSP_SENSOR_STATUS]));
  });

  it('keeps firmware confirmed when a sensor is degraded — verdicts stay separate', async () => {
    const mock = makeMockPort(
      inavReplies({
        // accelerometer selected but not detected, compass unhealthy, hardware flag unhealthy
        [MSP_SENSOR_STATUS]: makeSensorStatusPayload([1, 2, 3, 1, 0, 0, 0, 0], 0),
      }),
    );
    const res = await probeInavStartup(expected, { createPort: () => mock.port });

    expect(res.firmware.status).toBe('confirmed');
    expect(res.sensorHealth.state).toBe('degraded');
    expect(res.sensorHealth.faults.join(' ')).toMatch(/accelerometer unavailable/);
    expect(res.sensorHealth.faults.join(' ')).toMatch(/compass unhealthy/);
    expect(res.autoReflashAllowed).toBe(false);
    expect(mock.getClosedCount()).toBe(1);
  });

  it('keeps sensor health healthy when firmware mismatches — verdicts stay separate', async () => {
    const mock = makeMockPort(
      inavReplies({
        [MSP_FC_VERSION]: Buffer.from([8, 0, 1]),
        [MSP_BOARD_INFO]: makeBoardInfoPayload({ boardId: 'IFRC', targetName: 'WRONGTARGET' }),
      }),
    );
    const res = await probeInavStartup(expected, { createPort: () => mock.port });

    expect(res.firmware.status).toBe('mismatch');
    expect(res.firmware.matchesExpected).toBe(false);
    expect(res.firmware.mismatchReason).toMatch(/8\.0\.1 != 9\.1\.0/);
    expect(res.firmware.mismatchReason).toMatch(/WRONGTARGET != MATEKF405TE/);
    expect(res.firmware.mismatchReason).toMatch(/board identifier IFRC != MTKS/);
    expect(res.sensorHealth.state).toBe('healthy');
    expect(mock.getClosedCount()).toBe(1);
  });

  it('reports a non-INAV variant as a firmware mismatch, not a sensor fault', async () => {
    const mock = makeMockPort(inavReplies({ [MSP_FC_VARIANT]: Buffer.from('BTFL', 'ascii') }));
    const res = await probeInavStartup(expected, { createPort: () => mock.port });
    expect(res.firmware.status).toBe('mismatch');
    expect(res.firmware.mismatchReason).toMatch(/variant BTFL != INAV/);
    expect(res.sensorHealth.state).toBe('healthy');
  });

  it('leaves firmware confirmed but sensor health unconfirmed when sensor queries time out', async () => {
    const mock = makeMockPort(inavReplies({ [MSP_STATUS]: null, [MSP_SENSOR_STATUS]: null }));
    const res = await probeInavStartup(expected, { createPort: () => mock.port });
    expect(res.firmware.status).toBe('confirmed');
    expect(res.sensorHealth.state).toBe('unconfirmed');
    expect(mock.getClosedCount()).toBe(1);
  });

  it('threads expected board ID and manufacturer from selection, comparing the identifier INAV actually reports', async () => {
    // Real INAV MSP_BOARD_INFO: boardIdentifier (e.g. MF4T) + hardware revision +
    // targetName only — no manufacturer string is ever reported.
    const mock = makeMockPort(
      inavReplies({ [MSP_BOARD_INFO]: makeBoardInfoPayload({ boardId: 'MF4T', targetName: 'MATEKF405TE' }) }),
    );
    const res = await probeInavStartup(
      { ...expected, expectedBoardId: 'MF4T', expectedManufacturer: 'Matek' },
      { createPort: () => mock.port },
    );
    expect(res.firmware.status).toBe('confirmed');
    expect(res.firmware.boardId).toBe('MF4T');
    expect(res.firmware.manufacturerId).toBeUndefined();
    expect(res.sensorHealth.state).toBe('healthy');
    expect(mock.getClosedCount()).toBe(1);

    const wrongId = makeMockPort(
      inavReplies({ [MSP_BOARD_INFO]: makeBoardInfoPayload({ boardId: 'MF4T', targetName: 'MATEKF405TE' }) }),
    );
    const res2 = await probeInavStartup(
      { ...expected, expectedBoardId: 'OMNI', expectedManufacturer: 'Matek' },
      { createPort: () => wrongId.port },
    );
    expect(res2.firmware.status).toBe('mismatch');
    expect(res2.firmware.mismatchReason).toMatch(/board identifier MF4T != OMNI/);
  });

  it('returns unconfirmed firmware and sensor health when the controller is silent, and still releases the port', async () => {
    const mock = makeMockPort({});
    const res = await probeInavStartup({ ...expected, port: '/dev/ttyACM3', timeoutMs: 1400 }, { createPort: () => mock.port });
    expect(res.responded).toBe(false);
    expect(res.firmware.status).toBe('unconfirmed');
    expect(res.sensorHealth.state).toBe('unconfirmed');
    expect(res.autoReflashAllowed).toBe(false);
    expect(mock.getClosedCount()).toBe(1);
    expect(mock.sentCommands.every((c) => INAV_READ_ONLY_MSP_COMMANDS.has(c))).toBe(true);
  });
});
