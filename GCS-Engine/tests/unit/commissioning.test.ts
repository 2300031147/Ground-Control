import { expect, it } from 'vitest';
import { stablePose, inferRadio, reassignMotors } from '../../src/api/commissioning.js';
const center = [1000, 1495, 1504, 1500];
const poses = [
  center,
  ...[2, 1, 3, 0].flatMap((i) =>
    (i === 1 ? [1000, 2000] : [2000, 1000]).map((n) => center.map((v, j) => (i === j ? n : v))),
  ),
];
it('infers endpoints, direction, trim and axis mapping on both firmware families', () => {
  expect(inferRadio(poses, false).values).toMatchObject({
    RCMAP_ROLL: 3,
    RCMAP_THROTTLE: 1,
    RC3_TRIM: 1504,
    RC2_REVERSED: 1,
    RC4_MIN: 1000,
    RC4_MAX: 2000,
  });
  expect(inferRadio(poses, true).values).toMatchObject({
    RC_MAP_PITCH: 2,
    RC2_REV: -1,
    RC4_REV: 1,
    RC_MAP_YAW: 4,
  });
  expect(inferRadio(poses, true).values.RC1_TRIM).toBeUndefined();
});
it('rejects jitter, missing data, short travel, mixed and duplicate channels', () => {
  expect(stablePose([center, center, center])).toEqual(center);
  expect(() => stablePose([center, center, [1000, 1595, 1504, 1500]])).toThrow(/Unstable/);
  for (const bad of [
    [1000, 1495, null, 1500],
    [1000, 1495, 1550, 1500],
    [1000, 1000, 2000, 1500],
  ])
    expect(() => inferRadio([center, bad, ...poses.slice(2)], false)).toThrow();
  expect(() => inferRadio([...poses.slice(0, 3), ...poses.slice(1, 3), ...poses.slice(5)], true)).toThrow(
    /Duplicate/,
  );
});
it('maps observed motors by existing function and preserves unrelated servos', () => {
  const ap = { SERVO1_FUNCTION: 34, SERVO2_FUNCTION: 33, SERVO3_FUNCTION: 35, SERVO4_FUNCTION: 1 };
  expect(reassignMotors(ap, [3, 1, 2], false)).toEqual({
    SERVO1_FUNCTION: 33,
    SERVO2_FUNCTION: 35,
    SERVO3_FUNCTION: 34,
  });
  expect(reassignMotors({ PWM_MAIN_FUNC1: 101, PWM_AUX_FUNC2: 102 }, [2, 1], true)).toEqual({
    PWM_MAIN_FUNC1: 102,
    PWM_AUX_FUNC2: 101,
  });
  expect(() => reassignMotors(ap, [1, 1, 2], false)).toThrow();
  expect(() => reassignMotors({ ...ap, SERVO2_FUNCTION: 36 }, [1, 2, 3], false)).toThrow();
});
import { catalogFamily, catalogMatches } from '../../src/services/parameters/reference.js';
import { inspectPackage } from '../../src/api/recovery.js';
import { deflateSync } from 'node:zlib';
it('checks vehicle and release before using tagged metadata', () => {
  expect([2, 1, 22, 10, 12].map(catalogFamily)).toEqual(['Copter', 'Plane', 'Plane', 'Rover', 'Sub']);
  const xml = 'git tag Plane-4.6.2 (sha) <parameters name="ArduPlane">';
  expect(catalogMatches(xml, 'Plane', '4.6.2')).toBe(true);
  expect(catalogMatches(xml, 'Copter', '4.6.2')).toBe(false);
  expect(catalogMatches(xml, 'Plane', '4.6.1')).toBe(false);
});
it('offline package validation cannot flash or issue tickets', () => {
  const base64 = Buffer.from(
    JSON.stringify({ board_id: 7, image: deflateSync(Buffer.from('data')).toString('base64') }),
  ).toString('base64');
  const r = inspectPackage({ base64 });
  expect(r).not.toHaveProperty('ticket');
  expect(r).not.toHaveProperty('imageBytes');
  expect(inspectPackage({ base64, sha256: r.sha256, boardId: 7 }).digestChecked).toBe(true);
  expect(() => inspectPackage({ base64, boardId: 6 })).toThrow();
  expect(() => inspectPackage({ base64, sha256: 'a'.repeat(64) })).toThrow();
});
import { FlightControlService } from '../../src/services/flight-control/index.js';
import { vi } from 'vitest';
it('gates pilot-started tuning by session, flight state, firmware and application policy', async () => {
  const now = Date.now(),
    state = {
      armed: true,
      landedState: 2,
      landedReceivedAtMs: now,
      modeName: 'POSCTL',
      snapshot: () => ({ rcChannels: { freshness: 'current', validity: 'valid', value: { chancount: 8 } } }),
    };
  const session = {
    firstSeenAtMs: 1,
    connectionStatus: 'connected',
    identity: { firmwareFamily: 'px4', mavType: 2, systemId: 1, componentId: 1, linkId: 'mock' },
    lastHeartbeatAtMs: now,
    state,
    parameterCache: new Map([['MC_AT_APPLY', { value: 2 }]]),
  };
  const execute = vi.fn(async () => ({ accepted: false, resultCode: 5, progress: 10, resultName: 'IN_PROGRESS' }));
  let allowed = false;
  const svc = new FlightControlService(
    { getSession: () => session, getActiveVehicleKey: () => 'mock:1:1' } as never,
    {} as never,
    { execute } as never,
    {
      getPolicy: () => ({ allowFlightControlCommands: allowed }),
      assertAuthorized() {},
      assertBenchIdle() {},
      recordEvent() {},
      isVehicleTrusted: () => true,
    } as never,
    { appendAudit() {} } as never,
    {} as never,
  );
  const start = (firstSeen = 1) => svc.startAutoTune('mock:1:1', firstSeen, { actor: 'test', authorized: true });
  await expect(start()).rejects.toThrow(/disabled/);
  allowed = true;
  await expect(start(2)).rejects.toThrow(/session/);
  await expect(start()).rejects.toThrow(/APPLY/);
  session.parameterCache.set('MC_AT_APPLY', { value: 1 });
  state.landedState = 1;
  await expect(start()).rejects.toThrow(/airborne/);
  state.landedState = 2;
  expect(execute).not.toHaveBeenCalled();
  await expect(start()).resolves.toMatchObject({ progress: 10, accepted: true });
  expect(execute).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ command: 212, params: [1, 0], idempotent: false }),
  );
});
import { actuatorValues, px4ControlAllocation } from '../../src/api/actuators.js';
it('keeps plus airframe templates specific to ArduCopter', () => {
  for (const [index, preset] of (['hexaPlus', 'octaPlus', 'octaQuadPlus'] as const).entries()) {
    expect(actuatorValues({ kind: 'airframe', preset }, true)).toEqual({ FRAME_CLASS: index + 2, FRAME_TYPE: 0 });
    expect(() => actuatorValues({ kind: 'airframe', preset }, false)).toThrow();
  }
});
it('maps PX4 dynamic control allocation, PWM reverse, and DShot settings', () => {
  const parsed = px4ControlAllocation.parse({
    kind: 'px4ControlAllocation',
    caAirframe: 1,
    controlSurfaces: [{ index: 0, type: 1, trqR: 0.5, fail: -0.25 }],
    pwmRev: [{ bank: 'MAIN', channel: 1, reversed: true }],
    dshot: { config: 4, bidirEn: true, min: 0.055 },
  });
  const mapped = actuatorValues(parsed, false);
  expect(mapped).toMatchObject({
    CA_AIRFRAME: 1,
    CA_SV_CS_COUNT: 1,
    CA_SV_CS0_TYPE: 1,
    CA_SV_CS0_TRQ_R: 0.5,
    CA_SV_CS0_FAIL: -0.25,
    PWM_MAIN_REV1: 1,
    DSHOT_CONFIG: 4,
    DSHOT_BIDIR_EN: 1,
  });
  expect(mapped.DSHOT_MIN).toBeCloseTo(0.055, 5);
  expect(() => px4ControlAllocation.parse({ kind: 'px4ControlAllocation' })).toThrow();
  expect(() =>
    actuatorValues(
      { kind: 'px4ControlAllocation', pwmRev: [{ bank: 'MAIN', channel: 1, reversed: true }, { bank: 'MAIN', channel: 1, reversed: false }] },
      false,
    ),
  ).toThrow();
  expect(() => actuatorValues({ kind: 'px4ControlAllocation', caAirframe: 0 }, true)).toThrow();
});
it('rejects duplicate non-motor output functions while allowing disabled (0) and passthrough (1)', () => {
  expect(() =>
    actuatorValues(
      {
        kind: 'outputs',
        outputs: [
          { bank: 'SERVO', channel: 1, functionId: 7, min: 1000, max: 2000, trim: 1500 },
          { bank: 'SERVO', channel: 2, functionId: 7, min: 1000, max: 2000, trim: 1500 },
        ],
      },
      true,
    ),
  ).toThrow(/Duplicate output function/);
  expect(
    actuatorValues(
      {
        kind: 'outputs',
        outputs: [
          { bank: 'SERVO', channel: 1, functionId: 0, min: 1000, max: 2000, trim: 1500 },
          { bank: 'SERVO', channel: 2, functionId: 0, min: 1000, max: 2000, trim: 1500 },
          { bank: 'SERVO', channel: 3, functionId: 1, min: 1000, max: 2000, trim: 1500 },
          { bank: 'SERVO', channel: 4, functionId: 1, min: 1000, max: 2000, trim: 1500 },
        ],
      },
      true,
    ),
  ).toMatchObject({ SERVO1_FUNCTION: 0, SERVO2_FUNCTION: 0, SERVO3_FUNCTION: 1, SERVO4_FUNCTION: 1 });
});
import { crc32 } from 'node:zlib';
it('inspects DFU suffix and memory ranges without granting a flash ticket', () => {
  const data = Buffer.alloc(313);
  data.write('DfuSe');
  data[5] = 1;
  data.writeUInt32LE(297, 6);
  data[10] = 1;
  data.write('Target', 11);
  data.writeUInt32LE(12, 277);
  data.writeUInt32LE(1, 281);
  data.writeUInt32LE(0x08000000, 285);
  data.writeUInt32LE(4, 289);
  data.writeUInt16LE(0x0483, 301);
  data.write('UFD', 305);
  data[308] = 16;
  const seal = () => data.writeUInt32LE(~crc32(data.subarray(0, -4)) >>> 0, 309);
  const inspect = () => inspectPackage({ base64: data.toString('base64') });
  seal();
  expect(inspect()).toMatchObject({
    format: 'DfuSe',
    vendorId: '0483',
    flashAllowed: false,
    targets: [{ address: 0x08000000, size: 4 }],
  });
  data[293] = 1;
  expect(inspect).toThrow(/CRC/);
  data.writeUInt32LE(200, 289);
  seal();
  expect(inspect).toThrow(/length/);
});
import { px4Catalog } from '../../src/services/parameters/px4-catalog.js';
it('validates onboard compressed PX4 metadata and rejects damaged input', async () => {
  const bytes = Buffer.from(
    '/Td6WFoAAATm1rRGBMA/OyEBFgAAAAAAAAAAACKXrskBADp7InZlcnNpb24iOjEsInBhcmFtZXRlcnMiOlt7Im5hbWUiOiJSQzFfUkVWIiwiZGVmYXVsdCI6MX1dfQAAaqxLam86EkMAAVs7kNjCyB+2830BAAAAAARZWg==',
    'base64',
  );
  expect((await px4Catalog(bytes)).parameters[0]?.name).toBe('RC1_REV');
  await expect(px4Catalog(bytes.subarray(0, 28))).rejects.toThrow();
  await expect(px4Catalog(Buffer.from('{"version":1,"parameters":[]}'))).rejects.toThrow();
});
