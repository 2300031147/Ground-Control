import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { Recovery } from '../../src/api/recovery.js';
import type { GcsBackendApi } from '../../src/api/index.js';
import { assertImageTarget, assertUsbFirmwareTarget, usbFirmwareModel } from '../../src/services/firmware-flash/compatibility.js';

it('refuses unguided CrossFlight installation before inspection, including a Windows COM port with no model text', async () => {
  const recovery = new Recovery();
  const device = { path: 'COM8', serialNumber: 'board', vendorId: '8836', productId: '1717' };
  const flashFirmware = vi.fn();
  const gcs = {
    connections: { listSerialDevices: async () => [device] },
    firmwareFlash: { flashFirmware },
  } as unknown as GcsBackendApi;
  expect(await recovery.handle(gcs, 'GET devices', undefined)).toMatchObject({
    devices: [{ firmwareModel: 'CrossFlight' }],
  });
  await expect(recovery.handle(gcs, 'POST inspect', {
    port: device.path, boardId: 3, sha256: 'b'.repeat(64), base64: 'YQ==', confirmBench: true,
  })).rejects.toThrow(/CrossFlight requires RadioLink/);
  expect(flashFirmware).not.toHaveBeenCalled();
  expect(usbFirmwareModel({ path: 'COM7', pnpId: 'USB\\VID_8836&PID_1717' })).toBe('CrossFlight');
  expect(usbFirmwareModel({ path: '/dev/ttyACM0', friendlyName: 'ArduPilot Crossflight-BL' })).toBe('CrossFlight');
});

it('enforces offline library package identity in the backend at inspect', async () => {
  const recovery = new Recovery();
  const device = { path: 'COM6', serialNumber: 'abc', vendorId: '2dae', productId: '1058' };
  const imageBytes = deflateSync(Buffer.from('firmware-bytes-for-test'));
  const apj = Buffer.from(JSON.stringify({
    board_id: 50,
    mav_autopilot: 3,
    format: 'apj',
    summary: 'Pixhawk4',
    image: imageBytes.toString('base64'),
    image_size: Buffer.from('firmware-bytes-for-test').length,
  }));
  const sha256 = createHash('sha256').update(apj).digest('hex');
  const record = (over: Record<string, unknown>) => ({
    packageId: 'pkg-1', stack: 'ardupilot', target: 'Pixhawk4', version: '4.7.0',
    boardId: 50, manufacturer: 'Holybro', hardwareRevision: 'rev2', vehicleType: 'Copter',
    fileName: 'firmware.apj', sha256, byteCount: apj.length, storedPath: 'x', addedAtMs: 1, lastUsedAtMs: 1,
    ...over,
  });
  const makeGcs = (pkg: unknown) => ({
    vehicles: { listVehicles: () => [] },
    connections: { listSerialDevices: async () => [device], serialInUse: () => false },
    firmwareFlash: {
      flashFirmware: vi.fn(async () => ({ crcVerified: true, boardRev: 2, blRev: 5, flashSize: 2097152 })),
    },
    firmwareLibrary: { list: async () => ({ packages: pkg ? (Array.isArray(pkg) ? pkg : [pkg]) : [], totalBytes: 0, count: pkg ? (Array.isArray(pkg) ? pkg.length : 1) : 0 }) },
  } as unknown as GcsBackendApi);
  const body = (extra: Record<string, unknown>) => ({
    port: device.path, boardId: 50, sha256, base64: apj.toString('base64'), confirmBench: true, ...extra,
  });

  // Recorded board ID disagrees with the image header: blocked in backend.
  await expect(recovery.handle(makeGcs(record({ boardId: 999 })), 'POST inspect', body({})))
    .rejects.toThrow(/records board ID 999.*reports board ID 50/);
  // Client-declared manufacturer disagrees with the library record: blocked.
  await expect(recovery.handle(makeGcs(record({})), 'POST inspect', body({ manufacturer: 'WrongCo' })))
    .rejects.toThrow(/manufacturer 'WrongCo' does not match/);
  // Client-declared hardware revision disagrees: blocked.
  await expect(recovery.handle(makeGcs(record({})), 'POST inspect', body({ hardwareRevision: 'rev9' })))
    .rejects.toThrow(/hardware revision 'rev9' does not match/);
  // Agreeing declarations inspect successfully.
  const ok = await recovery.handle(makeGcs(record({})), 'POST inspect',
    body({ manufacturer: 'Holybro', hardwareRevision: 'rev2', family: 'Copter' }));
  expect(ok).toMatchObject({ format: 'apj', sha256 });
  // Prompt 6: a declared stack that contradicts the validated contents
  // format is refused — the connected controller's current family (or any
  // client claim) never overrides the parsed package identity.
  await expect(recovery.handle(makeGcs(record({})), 'POST inspect', body({ stack: 'px4' })))
    .rejects.toThrow(/Selected package stack 'px4' does not match the firmware contents format 'apj'/);
  await expect(recovery.handle(makeGcs(record({})), 'POST inspect', body({ stack: 'radiolink' })))
    .rejects.toThrow(/Selected package stack 'radiolink' does not match the firmware contents format 'apj'/);
  const okStack = await recovery.handle(makeGcs(record({})), 'POST inspect', body({ stack: 'ardupilot' }));
  expect(okStack).toMatchObject({ format: 'apj', sha256 });
  // Declared version must agree with the resolved record's version.
  await expect(recovery.handle(makeGcs(record({})), 'POST inspect', body({ version: '4.6.0' })))
    .rejects.toThrow(/does not match the offline library record version '4.7.0'/);
  // Prompt 10: identical bytes under two records with conflicting metadata
  // and no declared version to disambiguate — never guess the first match.
  const conflictPair = [
    record({}),
    record({ packageId: 'pkg-2', version: '4.6.0', storedPath: 'y' }),
  ];
  await expect(recovery.handle(makeGcs(conflictPair), 'POST inspect', body({})))
    .rejects.toThrow(/Multiple offline library packages contain identical firmware bytes but record conflicting metadata/);
  // Declared version matching exactly one candidate resolves that record.
  const disambiguated = await recovery.handle(makeGcs(conflictPair), 'POST inspect', body({ version: '4.6.0' }));
  expect(disambiguated).toMatchObject({ format: 'apj', sha256 });
  // True duplicates (identical identity metadata) resolve deterministically.
  const duplicates = [
    record({}),
    record({ packageId: 'pkg-1-dup', storedPath: 'z' }),
  ];
  const dupOk = await recovery.handle(makeGcs(duplicates), 'POST inspect', body({}));
  expect(dupOk).toMatchObject({ format: 'apj', sha256 });
  // Exact target: record target disagrees with the image model: blocked.
  await expect(recovery.handle(makeGcs(record({ target: 'CubeOrange' })), 'POST inspect', body({})))
    .rejects.toThrow(/target 'CubeOrange' does not match the image hardware target 'Pixhawk4'/);
  // Declared package ID must be the record for these bytes: blocked.
  await expect(recovery.handle(makeGcs(record({})), 'POST inspect', body({ libraryPackageId: 'pkg-other' })))
    .rejects.toThrow(/does not match the stored package 'pkg-1'/);
  // Declared package ID with no stored record for the digest: blocked.
  await expect(recovery.handle(makeGcs(null), 'POST inspect', body({ libraryPackageId: 'pkg-1' })))
    .rejects.toThrow(/does not match any stored package/);
  // Declared target must match the record target: blocked.
  await expect(recovery.handle(makeGcs(record({})), 'POST inspect', body({ target: 'CubeOrange' })))
    .rejects.toThrow(/Selected package target 'CubeOrange' does not match/);
  // Similar-but-different model names never match by substring:
  // 'Pixhawk4Mini' record must not accept a 'Pixhawk4' image.
  await expect(recovery.handle(makeGcs(record({ target: 'Pixhawk4Mini' })), 'POST inspect', body({})))
    .rejects.toThrow(/target 'Pixhawk4Mini' does not match the image hardware target 'Pixhawk4'/);
  // Manufacturer-wrapped record target matches the bare image model.
  const wrapped = await recovery.handle(makeGcs(record({ target: 'Holybro Pixhawk4' })), 'POST inspect', body({}));
  expect(wrapped).toMatchObject({ format: 'apj', sha256 });
  // Declared package resolves BY ID first: a stored record for different
  // bytes is rejected on its checksum even when another record matches
  // these bytes by digest.
  await expect(recovery.handle(
    makeGcs([record({}), record({ packageId: 'pkg-other', sha256: 'f'.repeat(64) })]),
    'POST inspect', body({ libraryPackageId: 'pkg-other' }),
  )).rejects.toThrow(/has stored checksum .* does not match this firmware digest/);
});

it('requires independent USB, processor and flash geometry evidence for shared board ID 3', () => {
  const mini = { path: 'COM2', friendlyName: 'Mini-Pix (COM2)' };
  const image = { boardId: 3, model: 'mini-pix', description: 'Firmware for a STM32F405xx board',
    format: 'apj', flashSize: 1032192 };
  expect(() => assertUsbFirmwareTarget(undefined, 3)).toThrow(/shared/);
  expect(() => assertUsbFirmwareTarget({ path: 'COM8', vendorId: '1209', productId: '5741' }, 3)).toThrow(/shared/);
  expect(() => assertUsbFirmwareTarget(mini, 3)).not.toThrow();
  expect(() => assertImageTarget(image, 1032192)).not.toThrow();
  expect(() => assertImageTarget(image, 1908736)).toThrow(/capacity/);
  expect(() => assertImageTarget({ ...image, description: 'HC32F4A0xx' }, 1032192)).toThrow(/processor/);
  expect(() => assertImageTarget({ ...image, model: 'Crossflight' }, 1032192)).toThrow(/CrossFlight/);
});

it('rejects the FTDI telemetry adapter before any bootloader traffic', async () => {
  const radio = { path: '/dev/ttyUSB0', serialNumber: 'radio', vendorId: '0403', productId: '6001' };
  const flashFirmware = vi.fn();
  const gcs = {
    connections: { listSerialDevices: async () => [radio] },
    firmwareFlash: { flashFirmware },
  } as unknown as GcsBackendApi;
  const recovery = new Recovery();
  expect(await recovery.handle(gcs, 'GET devices', undefined)).toMatchObject({
    devices: [{ radioAdapter: true }],
  });
  await expect(
    recovery.handle(gcs, 'POST inspect', {
      port: radio.path,
      boardId: 1,
      sha256: 'a'.repeat(64),
      base64: 'YQ==',
      confirmBench: true,
    }),
  ).rejects.toThrow(/USB-UART/);
  expect(flashFirmware).not.toHaveBeenCalled();
});

it('refuses armed and ambiguous controllers and restores USB scanning on cancellation', async () => {
  const device = { path: 'COM6', serialNumber: 'abc', vendorId: '2dae', productId: '1058' };
  let devices = [device];
  let armed = true;
  const gcs = {
    vehicles: { listVehicles: () => [{ connectionStatus: 'connected', identity: { linkId: 'test' }, armed }] },
    connections: { serialInUse: () => false, listSerialDevices: async () => devices },
  } as unknown as GcsBackendApi;
  const usb = {
    suspend: vi.fn(),
    resume: vi.fn(),
    releaseForFirmware: vi.fn(),
    status: () => ({
      ports: [
        {
          linkId: 'test',
          radio: false,
          path: 'COM6',
          baudRate: 115200,
          state: 'connected',
          detail: undefined,
          accessDenied: undefined,
        },
      ],
      enabled: true,
      radios: true,
      error: '',
      candidates: [],
    }),
  };
  const rec = new Recovery(usb);
  const begin = () => rec.handle(gcs, 'POST begin', { port: 'COM6', serial: 'abc', confirmBench: true });
  await expect(begin()).rejects.toThrow(/Disarm/);
  armed = false;
  devices = [device, { ...device, path: 'COM7' }];
  await expect(begin()).rejects.toThrow(/Multiple boards/);
  expect(usb.releaseForFirmware).not.toHaveBeenCalled();
  devices = [device];
  const result = await begin() as { session: string };
  expect(rec.exclusive).toBe(true);
  await expect(begin()).rejects.toThrow(/Finish/);
  expect(usb.releaseForFirmware).toHaveBeenCalledOnce();
  await rec.handle(gcs, 'POST cancel', { session: result.session });
  expect(rec.exclusive).toBe(false);
  expect(usb.resume).toHaveBeenCalledTimes(3);
});
