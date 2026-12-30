const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const { constants } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  RULE_PATH,
  LEGACY_RULE_PATH,
  SUPPORTED_USB_IDS,
  UDEV_RULE_CONTENT,
  aclArgs,
  buildInstallScript,
  installUdevRule,
  monitorDfuDevices,
  requestDfuAccess,
  scanDfuDevices,
} = require('./dfu-access.cjs');

async function makeFakeSysfs(t, devices, { interfaces = {} } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'aerovhyn-dfu-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sysRoot = join(root, 'sys');
  const devUsbRoot = join(root, 'dev', 'bus', 'usb');
  const rulesDir = join(root, 'udev');
  await mkdir(sysRoot, { recursive: true });
  await mkdir(devUsbRoot, { recursive: true });
  await mkdir(rulesDir, { recursive: true });

  for (const dev of devices) {
    const dir = join(sysRoot, dev.name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'idVendor'), dev.vendorId + '\n');
    await writeFile(join(dir, 'idProduct'), dev.productId + '\n');
    await writeFile(join(dir, 'busnum'), String(dev.busnum) + '\n');
    await writeFile(join(dir, 'devnum'), String(dev.devnum) + '\n');
    if (dev.product) await writeFile(join(dir, 'product'), dev.product + '\n');
    if (dev.serial) await writeFile(join(dir, 'serial'), dev.serial + '\n');
  }
  for (const [name, iface] of Object.entries(interfaces)) {
    const dir = join(sysRoot, name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'bInterfaceClass'), iface.cls + '\n');
    await writeFile(join(dir, 'bInterfaceSubClass'), iface.sub + '\n');
    await writeFile(join(dir, 'bInterfaceProtocol'), iface.proto + '\n');
  }

  return {
    root,
    sysRoot,
    devUsbRoot,
    rulePath: join(rulesDir, '70-aerovhyn-dfu.rules'),
    legacyRulePath: join(rulesDir, '99-aerovhyn-dfu.rules'),
  };
}

function makeAccessMock(permsByPath = {}, executables = ['/usr/bin/pkexec', '/usr/bin/udevadm', '/usr/bin/setfacl']) {
  const execSet = new Set(executables);
  return async (path, mode = constants.F_OK) => {
    if ((mode & constants.X_OK) && execSet.has(path)) return;
    if (path in permsByPath) {
      const granted = permsByPath[path];
      if ((mode & granted) === mode) return;
      const err = Error('EACCES');
      err.code = 'EACCES';
      throw err;
    }
    const err = Error('ENOENT');
    err.code = 'ENOENT';
    throw err;
  };
}

test('aclArgs restricts grants to a numeric user and USB bus/dev node', () => {
  assert.deepEqual(aclArgs('/dev/bus/usb/001/004', 1000), [
    '/usr/bin/setfacl',
    '-m',
    'u:1000:rw',
    '--',
    '/dev/bus/usb/001/004',
  ]);
  for (const bad of ['/dev/ttyACM0', '/dev/bus/usb/001/004;id', '/etc/passwd', null]) {
    assert.throws(() => aclArgs(bad, 1000));
  }
  assert.throws(() => aclArgs('/dev/bus/usb/001/004', 0));
});

test('udev rule path sorts before 73-seat-late.rules and rules are narrowly scoped', async () => {
  assert.equal(RULE_PATH, '/etc/udev/rules.d/70-aerovhyn-dfu.rules');
  assert.equal(LEGACY_RULE_PATH, '/etc/udev/rules.d/99-aerovhyn-dfu.rules');
  assert.ok(RULE_PATH.split('/').pop() < '73-seat-late.rules');

  const lines = UDEV_RULE_CONTENT.trim().split('\n').filter((l) => l && !l.startsWith('#'));
  assert.equal(lines.length, SUPPORTED_USB_IDS.length);

  for (const line of lines) {
    assert.match(line, /^ACTION=="add\|change", SUBSYSTEM=="usb", ENV\{DEVTYPE\}=="usb_device", /);
    assert.match(line, /ATTR\{idVendor\}=="[0-9a-f]{4}", ATTR\{idProduct\}=="[0-9a-f]{4}"/);
    assert.match(line, /MODE="0660", TAG\+="uaccess"$/);
    assert.doesNotMatch(line, /0666|0777|SUBSYSTEM=="tty"/);
  }

  // Must include 0483:df11 plus all repo-supported flight controller IDs.
  const flightUsbIds = JSON.parse(
    await readFile(join(__dirname, '../GCS-Engine/src/api/flightUsbIds.json'), 'utf8'),
  );
  const ruleIds = new Set(SUPPORTED_USB_IDS);
  for (const id of ['0483:df11', ...flightUsbIds, '2dae:1017', '26ac:0033', '8836:1717', '8836:1718']) {
    assert.ok(ruleIds.has(id), `Missing supported controller USB ID: ${id}`);
  }

  // Must exclude serial radio bridges, generic STMicro VCP, and debug probes.
  for (const excluded of ['0403:6001', '10c4:ea60', '1a86:7523', '1a86:55d4', '067b:2303', '0483:5740', '0483:3748']) {
    assert.ok(!ruleIds.has(excluded), `Excluded USB ID must not be in DFU udev rules: ${excluded}`);
  }
});

test('buildInstallScript produces valid POSIX shell that atomically writes and reloads only matching devices', () => {
  const script = buildInstallScript('/usr/bin/udevadm');
  execFileSync('/bin/sh', ['-n'], { input: script });
  assert.match(script, /chmod 0644 "\$tmp"/);
  assert.match(script, /mv -f "\$tmp" '\/etc\/udev\/rules\.d\/70-aerovhyn-dfu\.rules'/);
  assert.match(script, /rm -f '\/etc\/udev\/rules\.d\/99-aerovhyn-dfu\.rules'/);
  assert.match(script, /\/usr\/bin\/udevadm control --reload-rules/);
  assert.match(script, /\/usr\/bin\/udevadm trigger --action=change --sysname-match=/);
  assert.match(script, /\/usr\/bin\/udevadm settle --timeout=5/);
  assert.throws(() => buildInstallScript('/tmp/evil;udevadm'));
});

test('scanDfuDevices distinguishes missing hardware, permission denial, read-only, ready, and ignores unrelated/radio devices', async (t) => {
  const empty = await makeFakeSysfs(t, []);
  const noneStatus = await scanDfuDevices({
    ...empty,
    checkAccess: makeAccessMock({}),
  });
  assert.equal(noneStatus.hardwareState, 'missing');
  assert.equal(noneStatus.ruleState, 'missing');
  assert.equal(noneStatus.ruleInstalled, false);
  assert.equal(noneStatus.needsSetup, false);
  assert.equal(noneStatus.dfuNeedsSetup, false);
  assert.equal(noneStatus.devices.length, 0);
  assert.match(noneStatus.summary, /No STM32 DFU device detected/);

  const populated = await makeFakeSysfs(
    t,
    [
      { name: '1-2', vendorId: '0483', productId: 'df11', busnum: 1, devnum: 4, product: 'STM32  BOOTLOADER', serial: '3756335A3236' },
      { name: '1-3', vendorId: '2dae', productId: '1058', busnum: 1, devnum: 5, product: 'CubeOrange' },
      { name: '1-4', vendorId: '0483', productId: '5740', busnum: 1, devnum: 6, product: 'Generic VCP' },
      { name: '1-5', vendorId: '0403', productId: '6001', busnum: 1, devnum: 7, product: 'FTDI Radio' },
      { name: '1-6', vendorId: '10c4', productId: 'ea60', busnum: 1, devnum: 8, product: 'CP210x Radio' },
      { name: '1-7', vendorId: '1a86', productId: '7523', busnum: 1, devnum: 9, product: 'CH340 Radio' },
      { name: '1-8', vendorId: '2dae', productId: '9999', busnum: 1, devnum: 10, product: 'Unknown CubeProduct' },
      { name: '1-9', vendorId: '046d', productId: 'c52b', busnum: 1, devnum: 11, product: 'USB Keyboard' },
    ],
    {
      '1-2:1.0': { cls: 'fe', sub: '01', proto: '02' },
    },
  );
  const dfuNode = join(populated.devUsbRoot, '001', '004');
  const cubeNode = join(populated.devUsbRoot, '001', '005');

  // Read-only DFU must still be flagged as permission denied.
  const deniedStatus = await scanDfuDevices({
    ...populated,
    checkAccess: makeAccessMock({ [dfuNode]: constants.R_OK }),
  });
  assert.equal(deniedStatus.devices.length, 2);
  assert.equal(deniedStatus.hardwareState, 'permission-denied');
  assert.equal(deniedStatus.dfuNeedsSetup, true);
  assert.equal(deniedStatus.needsSetup, true);
  assert.equal(deniedStatus.devices[0].vidPid, '0483:df11');
  assert.equal(deniedStatus.devices[0].isDfu, true);
  assert.equal(deniedStatus.devices[0].permissionState, 'denied');
  assert.equal(deniedStatus.devices[0].readable, true);
  assert.equal(deniedStatus.devices[0].writable, false);
  assert.equal(deniedStatus.devices[1].vidPid, '2dae:1058');
  assert.equal(deniedStatus.devices[1].isDfu, false);
  assert.match(deniedStatus.summary, /permissions block USB access/);

  // Non-DFU controller alone must not claim dfuNeedsSetup.
  const serialOnly = await makeFakeSysfs(t, [
    { name: '1-3', vendorId: '2dae', productId: '1058', busnum: 1, devnum: 5, product: 'CubeOrange' },
  ]);
  const serialStatus = await scanDfuDevices({
    ...serialOnly,
    checkAccess: makeAccessMock({}),
  });
  assert.equal(serialStatus.dfuNeedsSetup, false);
  assert.equal(serialStatus.devices[0].isDfu, false);
  assert.match(serialStatus.summary, /No STM32 DFU device is currently in DFU mode/);

  // Full R/W + installed rule -> ready.
  await writeFile(populated.rulePath, UDEV_RULE_CONTENT);
  const readyStatus = await scanDfuDevices({
    ...populated,
    checkAccess: makeAccessMock({
      [dfuNode]: constants.R_OK | constants.W_OK,
      [cubeNode]: constants.R_OK | constants.W_OK,
      [populated.rulePath]: constants.R_OK,
    }),
  });
  assert.equal(readyStatus.ruleState, 'installed');
  assert.equal(readyStatus.ruleInstalled, true);
  assert.equal(readyStatus.hardwareState, 'ready');
  assert.equal(readyStatus.needsSetup, false);
  assert.equal(readyStatus.devices[0].permissionState, 'granted');

  // Legacy 99- rule present -> outdated.
  await writeFile(populated.legacyRulePath, '# legacy');
  const outdatedStatus = await scanDfuDevices({
    ...populated,
    checkAccess: makeAccessMock({
      [dfuNode]: constants.R_OK | constants.W_OK,
      [populated.rulePath]: constants.R_OK,
      [populated.legacyRulePath]: constants.R_OK,
    }),
  });
  assert.equal(outdatedStatus.ruleState, 'outdated');
  assert.equal(outdatedStatus.ruleInstalled, false);
});

test('requestDfuAccess rejects invalid target paths before touching the OS', async () => {
  await assert.rejects(
    requestDfuAccess({ path: '/dev/ttyACM0' }, async () => 'temporary'),
    /Invalid USB device node path/,
  );
  await assert.rejects(
    requestDfuAccess('/dev/bus/usb/001/../../sda', async () => 'temporary'),
    /Invalid USB device node path/,
  );
});

test('requestDfuAccess installs udev rule via pkexec and verifies device access automatically', async (t) => {
  const env = await makeFakeSysfs(t, [
    { name: '1-2', vendorId: '0483', productId: 'df11', busnum: 1, devnum: 4, product: 'STM32 BOOTLOADER', serial: 'ABC12345' },
  ]);
  const dfuNode = '/dev/bus/usb/001/004';
  const perms = {};
  const calls = [];
  const checkAccess = async (path, mode = constants.F_OK) => {
    if (path === '/usr/bin/pkexec' || path === '/usr/bin/udevadm' || path === '/usr/bin/setfacl') return;
    const mapped = path === dfuNode ? dfuNode : path;
    const granted = perms[mapped] ?? 0;
    if ((granted & mode) === mode && mode !== constants.F_OK) return;
    if (granted && mode === constants.F_OK) return;
    const err = Error('EACCES');
    err.code = 'EACCES';
    throw err;
  };
  const execute = async (exe, args) => {
    calls.push({ exe, args });
    assert.equal(exe, '/usr/bin/pkexec');
    assert.equal(args[0], '/bin/sh');
    assert.equal(args[1], '-c');
    // Simulate udev rule reload granting active seat ACL on the DFU node.
    perms[dfuNode] = constants.R_OK | constants.W_OK;
  };

  const result = await requestDfuAccess(
    { path: dfuNode },
    async (device, ruleInstalled, ruleState) => {
      assert.equal(device.vidPid, '0483:df11');
      assert.equal(ruleInstalled, false);
      assert.equal(ruleState, 'missing');
      return 'permanent';
    },
    execute,
    {
      sysRoot: env.sysRoot,
      devUsbRoot: '/dev/bus/usb',
      rulePath: env.rulePath,
      legacyRulePath: env.legacyRulePath,
      checkAccess,
      statFn: async () => ({ isCharacterDevice: () => true, ino: 10, rdev: 20 }),
      uid: 1000,
      verifyAttempts: 2,
      verifyDelayMs: 0,
    },
  );
  assert.equal(calls.length, 1);
  assert.match(result, /verified access on \/dev\/bus\/usb\/001\/004/i);
});

test('requestDfuAccess detects device swap before temporary setfacl and classifies polkit cancel', async (t) => {
  const env = await makeFakeSysfs(t, [
    { name: '1-2', vendorId: '0483', productId: 'df11', busnum: 1, devnum: 4 },
  ]);
  let statCount = 0;
  await assert.rejects(
    requestDfuAccess(
      '/dev/bus/usb/001/004',
      async () => 'temporary',
      async () => assert.fail('must not invoke pkexec if device changed'),
      {
        sysRoot: env.sysRoot,
        devUsbRoot: '/dev/bus/usb',
        rulePath: env.rulePath,
        legacyRulePath: env.legacyRulePath,
        checkAccess: makeAccessMock({}),
        statFn: async () => ({ isCharacterDevice: () => true, ino: ++statCount, rdev: 20 }),
        uid: 1000,
      },
    ),
    /USB device changed/,
  );

  await assert.rejects(
    installUdevRule(
      async () => {
        const err = Error('Dismissed');
        err.code = 126;
        throw err;
      },
      { checkAccess: makeAccessMock({}) },
    ),
    /cancelled during administrator authorization/i,
  );
});

test('monitorDfuDevices emits on change, prompts once per denied DFU arrival when focused, and re-arms on unplug', async () => {
  const statusEvents = [];
  const prompts = [];
  let focused = false;
  let current = {
    ruleState: 'missing',
    hardwareState: 'permission-denied',
    devices: [
      { path: '/dev/bus/usb/001/005', vidPid: '2dae:1058', isDfu: false, needsSetup: true },
      { path: '/dev/bus/usb/001/004', vidPid: '0483:df11', serialNumber: 'S1', isDfu: true, needsSetup: true },
    ],
  };
  const win = { isDestroyed: () => false, isFocused: () => focused };
  const monitor = monitorDfuDevices(win, {
    scan: async () => current,
    onStatus: (s) => statusEvents.push(s),
    onNeedSetup: async (d) => prompts.push(d.path),
    intervalMs: 60000,
  });
  try {
    // Unfocused: emits status change, does not prompt.
    await monitor.poll();
    assert.equal(statusEvents.length, 1);
    assert.equal(prompts.length, 0);

    // Focused: same status does not re-emit, prompts once for DFU device only.
    focused = true;
    await monitor.poll();
    assert.equal(statusEvents.length, 1);
    assert.deepEqual(prompts, ['/dev/bus/usb/001/004']);

    // Still connected: does not nag again.
    await monitor.poll();
    assert.deepEqual(prompts, ['/dev/bus/usb/001/004']);

    // Unplug then replug: re-arms and prompts again.
    current = { ruleState: 'missing', hardwareState: 'missing', devices: [] };
    await monitor.poll();
    assert.equal(statusEvents.length, 2);

    current = {
      ruleState: 'missing',
      hardwareState: 'permission-denied',
      devices: [{ path: '/dev/bus/usb/001/004', vidPid: '0483:df11', serialNumber: 'S1', isDfu: true, needsSetup: true }],
    };
    await monitor.poll();
    assert.equal(statusEvents.length, 3);
    assert.deepEqual(prompts, ['/dev/bus/usb/001/004', '/dev/bus/usb/001/004']);
  } finally {
    monitor.stop();
  }
});

test('electron-builder packages DFU and serial helpers for AppImage parity', async () => {
  const yml = await readFile(join(__dirname, 'electron-builder.yml'), 'utf8');
  for (const file of ['main.cjs', 'preload.cjs', 'dfu-access.cjs', 'serial-access.cjs']) {
    assert.match(yml, new RegExp(`^\\s+-\\s+${file.replace('.', '\\.')}\\s*$`, 'm'));
  }
});
