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
