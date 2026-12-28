import { expect, it, vi } from 'vitest';
import { Recovery } from '../../src/api/recovery.js';
import type { GcsBackendApi } from '../../src/api/index.js';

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
  const result = await begin();
  expect(rec.exclusive).toBe(true);
  await expect(begin()).rejects.toThrow(/Finish/);
  expect(usb.releaseForFirmware).toHaveBeenCalledOnce();
  await rec.handle(gcs, 'POST cancel', result);
  expect(rec.exclusive).toBe(false);
  expect(usb.resume).toHaveBeenCalledTimes(3);
});
