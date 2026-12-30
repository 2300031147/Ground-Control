const { readdir, readFile, lstat, access } = require('node:fs/promises');
const { constants } = require('node:fs');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);
const RULE_PATH = '/etc/udev/rules.d/99-aerovhyn-dfu.rules';

// Fixed, reviewed USB DFU and flight controller bootloader vendor rules.
const DFU_VID_PIDS = new Set(['0483:df11']);
const FC_BOOTLOADER_VIDS = new Set(['0483', '2dae', '26ac', '3162', '3185', '27ac', '8836', '1209']);

const UDEV_RULE_CONTENT = [
  '# Installed by Aerovhyn GCS for USB DFU and flight controller bootloader access',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="0483", ATTR{idProduct}=="df11", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="2dae", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="26ac", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="3162", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="3185", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="27ac", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="8836", ATTR{idProduct}=="1717", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="8836", ATTR{idProduct}=="1718", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="1209", ATTR{idProduct}=="5740", MODE="0660", TAG+="uaccess"',
  'SUBSYSTEM=="usb", ATTR{idVendor}=="1209", ATTR{idProduct}=="5741", MODE="0660", TAG+="uaccess"',
  '',
].join('\n');

async function readTrim(path) {
  try {
    return (await readFile(path, 'utf8')).trim().toLowerCase();
  } catch {
    return '';
  }
}

async function scanDfuDevices() {
  const sysRoot = '/sys/bus/usb/devices';
  let entries;
  try {
    entries = await readdir(sysRoot);
  } catch {
    return { devices: [], ruleInstalled: false };
  }
  const devices = [];
  for (const name of entries) {
    if (!/^\d+-[\d.]+$/.test(name)) continue;
    const dir = join(sysRoot, name);
    const vendorId = await readTrim(join(dir, 'idVendor'));
    const productId = await readTrim(join(dir, 'idProduct'));
    if (!vendorId || !productId) continue;
    const vidPid = vendorId + ':' + productId;
    if (!DFU_VID_PIDS.has(vidPid) && !FC_BOOTLOADER_VIDS.has(vendorId)) continue;
    if (vendorId === '1209' && productId !== '5740' && productId !== '5741') continue;
    if (vendorId === '0483' && productId !== 'df11') continue;
    if (vendorId === '8836' && productId !== '1717' && productId !== '1718') continue;

    const busnum = await readTrim(join(dir, 'busnum'));
    const devnum = await readTrim(join(dir, 'devnum'));
    if (!/^\d+$/.test(busnum) || !/^\d+$/.test(devnum)) continue;
    const bus = String(Number(busnum)).padStart(3, '0');
    const dev = String(Number(devnum)).padStart(3, '0');
    const path = '/dev/bus/usb/' + bus + '/' + dev;
    const product = await readTrim(join(dir, 'product'));
    const readable = await access(path, constants.R_OK).then(() => true, () => false);
    const writable = await access(path, constants.W_OK).then(() => true, () => false);
    devices.push({
      bus,
      dev,
      path,
      vendorId,
      productId,
      vidPid,
      isDfu: DFU_VID_PIDS.has(vidPid),
      product: product || (DFU_VID_PIDS.has(vidPid) ? 'STM32 DFU Bootloader' : 'Flight Controller Bootloader'),
      readable,
      writable,
      needsSetup: !(readable && writable),
    });
  }
  const ruleInstalled = await access(RULE_PATH, constants.R_OK).then(() => true, () => false);
  return { devices, ruleInstalled };
}

function aclArgs(path, uid) {
  if (
    typeof path !== 'string' ||
    !/^\/dev\/bus\/usb\/\d{3}\/\d{3}$/.test(path) ||
    !Number.isSafeInteger(uid) ||
    uid <= 0
  ) {
    throw Error('Invalid USB device node or user.');
  }
  return ['/usr/bin/setfacl', '-m', 'u:' + uid + ':rw', '--', path];
}

async function requestDfuAccess(targetPath, confirm, execute = run) {
  const { devices, ruleInstalled } = await scanDfuDevices();
  const device = targetPath
    ? devices.find((d) => d.path === targetPath)
    : devices.find((d) => d.isDfu && d.needsSetup) || devices.find((d) => d.needsSetup);

  if (!device && !ruleInstalled) {
    const choice = await confirm(null, false);
    if (choice !== 'permanent') return 'DFU setup cancelled.';
    return installUdevRule(execute);
  }
  if (!device) {
    return ruleInstalled
      ? 'DFU udev rules are already installed. Reconnect the controller in DFU mode if needed.'
      : 'No USB DFU device detected requiring permission changes.';
  }
  if (!device.needsSetup) {
    return 'Linux already permits read/write access to ' + device.path + ' (' + device.vidPid.toUpperCase() + ').';
  }
  const choice = await confirm(device, ruleInstalled);
  if (!choice) return 'DFU access request cancelled.';
  if (choice === 'permanent') {
    return installUdevRule(execute);
  }
  if (choice !== 'temporary') throw Error('Invalid permission choice.');
  const info = await lstat(device.path);
  if (!info.isCharacterDevice()) throw Error('USB device node unavailable.');
  const args = aclArgs(device.path, process.getuid());
  try {
    await execute('/usr/bin/pkexec', args, { timeout: 90000 });
    await access(device.path, constants.R_OK | constants.W_OK);
  } catch {
    throw Error('Could not grant temporary DFU access. Check administrator approval, pkexec and setfacl.');
  }
  return 'Temporary DFU access granted on ' + device.path + '. You can now click Identify and save backup.';
}

async function installUdevRule(execute = run) {
  const encoded = Buffer.from(UDEV_RULE_CONTENT, 'utf8').toString('base64');
  // Fixed, verified command only; no user input interpolated.
  const script = `set -eu; echo '${encoded}' | base64 -d > '${RULE_PATH}'; chmod 0644 '${RULE_PATH}'; udevadm control --reload-rules; udevadm trigger --subsystem-match=usb`;
  try {
    await execute('/usr/bin/pkexec', ['/bin/sh', '-c', script], { timeout: 90000 });
  } catch {
    throw Error('udev rule setup was cancelled or blocked. Ensure pkexec and udevadm are available.');
  }
  return 'Installed ' + RULE_PATH + ' and reloaded udev rules. Replug the controller if it does not open immediately.';
}

module.exports = {
  RULE_PATH,
  UDEV_RULE_CONTENT,
  scanDfuDevices,
  requestDfuAccess,
  installUdevRule,
  aclArgs,
};
