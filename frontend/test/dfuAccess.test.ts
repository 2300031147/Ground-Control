import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describeWebUsbError,
  inspectAuthorizedDfuDevices,
  probeWebUsbDevice,
  type UsbDeviceLike,
} from '../src/planning/dfuAccess.ts';

function fakeDevice(overrides: Partial<UsbDeviceLike> & { closed?: { count: number } } = {}): UsbDeviceLike {
  const closed = overrides.closed ?? { count: 0 };
  return {
    vendorId: 0x0483,
    productId: 0xdf11,
    serialNumber: '3756335A3236',
    configuration: {
      interfaces: [
        {
          interfaceNumber: 0,
          alternates: [
            { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2 },
          ],
        },
      ],
    },
    async open() {},
    async close() {
      closed.count++;
    },
    async selectConfiguration() {},
    async claimInterface() {},
    ...overrides,
  };
}

test('inspectAuthorizedDfuDevices filters strictly to 0483:df11', async () => {
  assert.deepEqual(await inspectAuthorizedDfuDevices(undefined), { available: false, devices: [] });
  const result = await inspectAuthorizedDfuDevices({
    getDevices: async () => [
      fakeDevice({ vendorId: 0x2dae, productId: 0x1058 }),
      fakeDevice({ vendorId: 0x0483, productId: 0xdf11 }),
    ],
  });
  assert.equal(result.available, true);
  assert.equal(result.devices.length, 1);
  assert.equal(result.devices[0]!.productId, 0xdf11);
});

test('probeWebUsbDevice validates DFU interface and always closes device', async () => {
  const closed = { count: 0 };
  const ok = await probeWebUsbDevice(fakeDevice({ closed }), 'win32');
  assert.equal(ok.accessible, true);
  assert.equal(closed.count, 1);

  const wrongIface = await probeWebUsbDevice(
    fakeDevice({
      closed,
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            alternates: [{ alternateSetting: 0, interfaceClass: 2, interfaceSubclass: 2, interfaceProtocol: 1 }],
          },
        ],
      },
    }),
    'win32',
  );
  assert.equal(wrongIface.accessible, false);
  assert.match(wrongIface.reason, /DFU interface/i);
  assert.equal(closed.count, 2);

  const denied = await probeWebUsbDevice(
    fakeDevice({
      closed,
      open: async () => {
        const err = Error('Access denied');
        err.name = 'SecurityError';
        throw err;
      },
    }),
    'win32',
  );
  assert.equal(denied.accessible, false);
  assert.equal(denied.errorName, 'SecurityError');
  assert.match(denied.reason, /WinUSB/);
  assert.equal(closed.count, 3);
});

test('describeWebUsbError provides actionable Windows and Linux messages', () => {
  const busy = describeWebUsbError(Object.assign(Error('Claimed'), { name: 'NetworkError' }), 'win32');
  assert.match(busy.reason, /Betaflight Configurator|STM32CubeProgrammer|Zadig/);
  const linuxDenied = describeWebUsbError(Object.assign(Error('Denied'), { name: 'SecurityError' }), 'linux');
  assert.match(linuxDenied.reason, /udev/);
});

