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
