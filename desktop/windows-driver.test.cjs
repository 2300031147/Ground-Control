const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  monitorDrivers,
  monitorDfuDrivers,
  scanCommand,
  installCommand,
  scanDfuCommand,
  precheckDfuCommand,
  installDfuCommand,
  checkDfuDriverStatus,
  setupDfuDriver,
  validInstanceId,
} = require('./windows-driver.cjs');

const DFU_INSTANCE = 'USB\\VID_0483&PID_DF11\\3756335A3236';
const DFU_INSTANCE_2 = 'USB\\VID_0483&PID_DF11\\ABCDEF012345';

test('only hardware keys are accepted as PowerShell inputs', () => {
  for (const key of ["a';exit", 'COM1', '1234:12345', '1234:abcd;', 'USB\\VID_1234']) {
    assert.throws(() => scanCommand([key]));
    assert.throws(() => installCommand(key));
  }
  const command = installCommand('2dae:1058');
  const encoded = command.match(/EncodedCommand ([a-zA-Z0-9+/=]+)/)[1];
  assert.match(Buffer.from(encoded, 'base64').toString('utf16le'), /Install-ControllerDriver '2dae:1058'/);
  assert.ok(command.length < 32000, `installCommand length ${command.length}`);
});

test('DFU commands restrict to supported DFU IDs, validate instance IDs, and stay under 32 KiB', () => {
  // Serial flight controllers, telemetry radios, and injection attempts must all be rejected.
  for (const bad of ['2dae:1058', '8836:1717', '0483:5740', '0403:6001', "0483:df11';exit", 'COM3']) {
    assert.throws(() => scanDfuCommand([bad]));
    assert.throws(() => precheckDfuCommand(bad));
    assert.throws(() => installDfuCommand(bad));
  }
  assert.equal(validInstanceId(DFU_INSTANCE, '0483:df11'), true);
  assert.equal(validInstanceId('USB\\VID_0483&PID_DF11&MI_00\\6&1A2B3C4D&0&0000', '0483:df11'), true);
  assert.equal(validInstanceId('USB\\VID_2DAE&PID_1058\\12345', '0483:df11'), false);
  assert.equal(validInstanceId("USB\\VID_0483&PID_DF11\\bad';id", '0483:df11'), false);
  assert.throws(() => installDfuCommand('0483:df11', 'USB\\VID_2DAE&PID_1058\\12345'));
  assert.throws(() => precheckDfuCommand('0483:df11', "USB\\VID_0483&PID_DF11\\bad'id"));

  const scan = scanDfuCommand(['0483:df11']);
  const precheck = precheckDfuCommand('0483:df11', DFU_INSTANCE);
  const install = installDfuCommand('0483:df11', DFU_INSTANCE);
  assert.match(precheck, /Search-DfuDriverMatch -Key '0483:df11' -InstanceId 'USB\\VID_0483&PID_DF11\\3756335A3236'/);
  const encoded = install.match(/EncodedCommand ([a-zA-Z0-9+/=]+)/)[1];
  const decoded = Buffer.from(encoded, 'base64').toString('utf16le');
  assert.match(decoded, /Install-DfuWinUsbDriver -Key '0483:df11' -InstanceId 'USB\\VID_0483&PID_DF11\\3756335A3236'/);
  assert.ok(scan.length < 32000, `scanDfuCommand length ${scan.length}`);
  assert.ok(precheck.length < 32000, `precheckDfuCommand length ${precheck.length}`);
  assert.ok(install.length < 32000, `installDfuCommand length ${install.length}`);
});

for (const approved of [true, false]) {
  test('USB arrival, approval ' + approved + ', reconnect and close', async (t) => {
    const win = new EventEmitter();
    let hook;
    win.hookWindowMessage = (id, cb) => {
      assert.equal(id, 0x219);
      hook = cb;
    };
    t.after(() => win.emit('closed'));
    let result = 'unknown',
      prompts = 0,
      installs = 0;
    const dialog = {
      showMessageBox: async (w, options) => {
        if (options.buttons) prompts++;
        return { response: approved ? 1 : 0 };
      },
    };
    const check = monitorDrivers(win, dialog, ['2dae:1058'], async (command) => {
      if (command.includes('-Verb RunAs')) {
        installs++;
        return '0';
      }
      return result;
    });
    await check();
    assert.equal(prompts, 0);
    hook();
    result = '2dae:1058';
    await check();
    await check();
    assert.equal(prompts, 1);
    assert.equal(installs, Number(approved));
    result = '';
    await check();
    result = '2dae:1058';
    await check();
    assert.equal(prompts, 2);
    assert.equal(installs, 2 * Number(approved));
    win.emit('closed');
    await check();
    assert.equal(prompts, 2);
  });
}

test('checkDfuDriverStatus classifies ready, missing, incompatible, reboot-required, problem, and query errors', async () => {
  const ready = await checkDfuDriverStatus(async () =>
    JSON.stringify({
      Key: '0483:df11',
      Instance: DFU_INSTANCE,
      Name: 'STM32 BOOTLOADER',
      Service: 'winusb',
      ErrorCode: 0,
      DriverState: 'ready',
      NeedsSetup: false,
      WebUsbAccessible: true,
      SerialNumber: '3756335A3236',
    }),
  );
  assert.equal(ready.needsSetup, false);
  assert.equal(ready.devices.length, 1);
  assert.equal(ready.devices[0].webUsbAccessible, true);
  assert.equal(ready.devices[0].driverState, 'ready');

  const multi = await checkDfuDriverStatus(async () =>
    JSON.stringify([
      {
        Key: '0483:df11',
        Instance: DFU_INSTANCE,
        Name: 'STM Device in DFU Mode',
        Service: 'sttub30',
        ErrorCode: 0,
      },
      {
        Key: '0483:df11',
        Instance: DFU_INSTANCE_2,
        Name: 'STM32 BOOTLOADER',
        Service: '',
        ErrorCode: 28,
      },
    ]),
  );
  assert.equal(multi.needsSetup, true);
  assert.equal(multi.devices.length, 2);
  assert.equal(multi.devices[0].driverState, 'incompatible');
  assert.match(multi.devices[0].webUsbReason, /STTub30/i);
  assert.equal(multi.devices[1].driverState, 'missing');
  assert.match(multi.devices[1].webUsbReason, /Code 28/);

  const reboot = await checkDfuDriverStatus(async () =>
    JSON.stringify({ Key: '0483:df11', Instance: DFU_INSTANCE, Service: 'winusb', ErrorCode: 14 }),
  );
  assert.equal(reboot.needsSetup, false);
  assert.equal(reboot.devices[0].driverState, 'reboot-required');

  const disabled = await checkDfuDriverStatus(async () =>
    JSON.stringify({ Key: '0483:df11', Instance: DFU_INSTANCE, Service: 'winusb', ErrorCode: 22 }),
  );
  assert.equal(disabled.needsSetup, false);
  assert.equal(disabled.devices[0].driverState, 'problem');
  assert.match(disabled.devices[0].actionableHint, /Enable device/i);

  const failed = await checkDfuDriverStatus(async () => {
    throw Error('Access denied');
  });
  assert.ok(failed.error);
  assert.match(failed.error, /PowerShell/);
});

test('setupDfuDriver refuses non-DFU targets, multiple ambiguous targets, and avoids unnecessary UAC', async () => {
  let elevatedCalls = 0;
  const noopExec = async (cmd) => {
    if (cmd.includes('-Verb RunAs')) elevatedCalls++;
    return '';
  };

  // Non-DFU serial controller refused.
  const refused = await setupDfuDriver({ vidPid: '2dae:1058' }, { execute: noopExec });
  assert.equal(refused.code, 19);
  assert.equal(refused.elevated, false);
  assert.equal(elevatedCalls, 0);

  // Ready device never elevates.
  const readyRes = await setupDfuDriver(
    { vidPid: '0483:df11', instanceId: DFU_INSTANCE },
    {
      execute: async (cmd) => {
        if (cmd.includes('-Verb RunAs')) elevatedCalls++;
        return JSON.stringify({
          Key: '0483:df11',
          Instance: DFU_INSTANCE,
          Service: 'winusb',
          ErrorCode: 0,
        });
      },
      confirm: async () => assert.fail('Should not prompt for already-ready device'),
    },
  );
  assert.equal(readyRes.code, 0);
  assert.equal(readyRes.ok, true);
  assert.equal(elevatedCalls, 0);

  // Multiple DFU devices without explicit instanceId refused.
  const ambiguous = await setupDfuDriver(
    { vidPid: '0483:df11' },
    {
      execute: async (cmd) => {
        if (cmd.includes('-Verb RunAs')) elevatedCalls++;
        return JSON.stringify([
          { Key: '0483:df11', Instance: DFU_INSTANCE, Service: '', ErrorCode: 28 },
          { Key: '0483:df11', Instance: DFU_INSTANCE_2, Service: '', ErrorCode: 28 },
        ]);
      },
    },
  );
  assert.equal(ambiguous.code, 20);
  assert.equal(elevatedCalls, 0);

  // Pre-check returning 11 (no unattended signed WinUSB match) avoids UAC completely.
  const noMatch = await setupDfuDriver(
    { vidPid: '0483:df11', instanceId: DFU_INSTANCE },
    {
      execute: async (cmd) => {
        if (cmd.includes('Search-DfuDriverMatch -Key')) return '11';
        if (cmd.includes('-Verb RunAs')) elevatedCalls++;
        return JSON.stringify({
          Key: '0483:df11',
          Instance: DFU_INSTANCE,
          Name: 'STM Device in DFU Mode',
          Service: 'sttub30',
          ErrorCode: 0,
        });
      },
      confirm: async () => true,
    },
  );
  assert.equal(noMatch.code, 11);
  assert.equal(noMatch.elevated, false);
  assert.equal(elevatedCalls, 0);
  assert.match(noMatch.message, /sttub30/i);
  assert.match(noMatch.message, /Zadig/);

  // User cancel avoids both pre-check and UAC.
  let prechecks = 0;
  const cancelled = await setupDfuDriver(
    { vidPid: '0483:df11', instanceId: DFU_INSTANCE },
    {
      execute: async (cmd) => {
        if (cmd.includes('Search-DfuDriverMatch -Key')) prechecks++;
        if (cmd.includes('-Verb RunAs')) elevatedCalls++;
        return JSON.stringify({ Key: '0483:df11', Instance: DFU_INSTANCE, Service: '', ErrorCode: 28 });
      },
      confirm: async () => false,
    },
  );
  assert.equal(cancelled.code, 16);
  assert.equal(prechecks, 0);
  assert.equal(elevatedCalls, 0);
});

test('setupDfuDriver elevates when update exists and automatically rescans afterward', async () => {
  let installed = false;
  const statuses = [];
  const res = await setupDfuDriver(
    { vidPid: '0483:df11', instanceId: DFU_INSTANCE },
    {
      sleep: async () => {},
      onStatus: (s) => statuses.push(s),
      confirm: async (dev) => dev.instanceId === DFU_INSTANCE,
      execute: async (cmd) => {
        if (cmd.includes('Search-DfuDriverMatch -Key')) return '30';
        if (cmd.includes('-Verb RunAs')) {
          const encoded = cmd.match(/EncodedCommand ([a-zA-Z0-9+/=]+)/)[1];
          const decoded = Buffer.from(encoded, 'base64').toString('utf16le');
          assert.match(decoded, new RegExp(DFU_INSTANCE.replace(/\\/g, '\\\\')));
          installed = true;
          return '0';
        }
        return JSON.stringify({
          Key: '0483:df11',
          Instance: DFU_INSTANCE,
          Name: 'STM32 BOOTLOADER',
          Service: installed ? 'winusb' : '',
          ErrorCode: installed ? 0 : 28,
        });
      },
    },
  );
  assert.equal(res.code, 0);
  assert.equal(res.ok, true);
  assert.equal(res.elevated, true);
  assert.equal(res.status.devices[0].driverState, 'ready');
  assert.equal(res.status.devices[0].webUsbAccessible, true);
  assert.ok(statuses.length >= 2);
  assert.equal(statuses[statuses.length - 1].devices[0].driverState, 'ready');
});

test('monitorDfuDrivers detects arrivals via WM_DEVICECHANGE, skips ready devices, and re-arms on reconnect', async (t) => {
  const win = new EventEmitter();
  let hook;
  win.hookWindowMessage = (id, cb) => {
    assert.equal(id, 0x219);
    hook = cb;
  };
  t.after(() => win.emit('closed'));

  let state = 'ready';
  let prompts = 0;
  let lastStatus;
  const dialog = {
    showMessageBox: async (_w, options) => {
      if (options.buttons) {
        prompts++;
        return { response: 0 };
      }
      return { response: 0 };
    },
  };

  const check = monitorDfuDrivers(
    win,
    dialog,
    async () => {
      if (!state) return '';
      return JSON.stringify({
        Key: '0483:df11',
        Instance: DFU_INSTANCE,
        Service: state === 'ready' ? 'winusb' : 'sttub30',
        ErrorCode: 0,
      });
    },
    { onStatus: (s) => (lastStatus = s), initialDelayMs: 60000, followupDelayMs: 60000 },
  );

  await check();
  assert.equal(prompts, 0);
  assert.equal(lastStatus.devices[0].webUsbAccessible, true);

  hook();
  state = 'incompatible';
  await check();
  await check();
  assert.equal(prompts, 1);

  state = '';
  await check();
  state = 'incompatible';
  await check();
  assert.equal(prompts, 2);

  win.emit('closed');
  await check();
  assert.equal(prompts, 2);
});
