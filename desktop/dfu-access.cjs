const { readdir, readFile, lstat, access } = require('node:fs/promises');
const { constants } = require('node:fs');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);

// Must sort before systemd's /usr/lib/udev/rules.d/73-seat-late.rules so TAG+="uaccess" applies.
const RULE_PATH = '/etc/udev/rules.d/70-aerovhyn-dfu.rules';
const LEGACY_RULE_PATH = '/etc/udev/rules.d/99-aerovhyn-dfu.rules';

const PKEXEC_CANDIDATES = ['/usr/bin/pkexec', '/bin/pkexec'];
const UDEVADM_CANDIDATES = ['/usr/bin/udevadm', '/sbin/udevadm', '/usr/sbin/udevadm', '/bin/udevadm'];
const SETFACL_CANDIDATES = ['/usr/bin/setfacl', '/bin/setfacl'];

// Exact, narrowly scoped VID:PID allowlist for STM32 DFU and supported flight controllers.
// Kept strictly free of vendor-wide wildcards, serial radio bridges (FTDI/CP210x/CH340/CH9102/PL2303),
// generic STMicro VCP (0483:5740), and debug probes (ST-Link 0483:3748).
const DFU_VID_PIDS = new Set(['0483:df11']);
const SUPPORTED_USB_IDS = Object.freeze([
  '0483:df11', // STM32 DFU Bootloader
  '1209:5740', // ArduPilot / pid.codes flight controller
  '1209:5741', // ArduPilot / pid.codes flight controller
  '26ac:0011', // 3DR Pixhawk
  '26ac:0012', // 3DR Pixhawk
  '26ac:0013', // 3DR Pixhawk
  '26ac:0030', // Holybro Pixhawk
  '26ac:0032', // Holybro Pixhawk 4 / FMUv5
  '26ac:0033', // Holybro Pixhawk 5X / FMUv5X
  '26ac:1124', // 3DR ControlZero
  '27ac:0201', // VRBrain
  '27ac:1151', // VRBrain v5.1
  '27ac:1152', // VRBrain v5.2
  '27ac:1154', // VRBrain v5.4
  '27ac:1351', // VRUBrain v5.1
  '27ac:1910', // VRCore v1.0
  '2dae:1011', // CubePilot Cube
  '2dae:1012', // CubePilot Cube
  '2dae:1015', // CubePilot Cube
  '2dae:1016', // CubePilot Cube Orange
  '2dae:1017', // CubePilot Cube Orange+
  '2dae:1058', // CubePilot Cube Orange
  '2dae:1059', // CubePilot Cube Orange+
  '3162:004b', // CUAV V5 / Nora / X7
  '3162:004e', // CUAV
  '3162:0051', // CUAV
  '3162:0053', // CUAV
  '3185:0035', // Holybro Pixhawk 6X / FMUv6X
  '3185:0038', // Holybro Pixhawk 6C / FMUv6C
  '35a7:0001', // thepeach K1
  '35a7:0002', // thepeach R1
  '8836:1717', // RadioLink CrossFlight / CrossRace-Pro
  '8836:1718', // RadioLink CrossRace
]);
const SUPPORTED_USB_ID_SET = new Set(SUPPORTED_USB_IDS);

const UDEV_RULE_CONTENT = [
  '# Installed by Aerovhyn GCS for supported USB DFU and flight controller access.',
  '# Runs before 73-seat-late.rules so TAG+="uaccess" grants access to the active desktop user only.',
  '# Does not modify serial (/dev/ttyACM*, /dev/ttyUSB*) permissions or radio/telemetry adapters.',
  ...SUPPORTED_USB_IDS.map((vidPid) => {
    const [vid, pid] = vidPid.split(':');
    return `ACTION=="add|change", SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ATTR{idVendor}=="${vid}", ATTR{idProduct}=="${pid}", MODE="0660", TAG+="uaccess"`;
  }),
  '',
].join('\n');

const RULE_EOF_MARKER = 'AEROVHYN_DFU_RULE_EOF';
const USB_NODE_PATTERN = /^\/dev\/bus\/usb\/\d{3}\/\d{3}$/;
const SYS_USB_DEVICE_PATTERN = /^\d+-[\d.]+$/;

async function readTrim(path, lower = true) {
  try {
    const value = (await readFile(path, 'utf8')).trim();
    return lower ? value.toLowerCase() : value;
  } catch {
    return '';
  }
}

async function findExecutable(candidates, checkAccess = access) {
  for (const candidate of candidates) {
    if (await checkAccess(candidate, constants.X_OK).then(() => true, () => false)) {
      return candidate;
    }
  }
  return null;
}

async function hasDfuInterface(sysRoot, devName) {
  let entries;
  try {
    entries = await readdir(sysRoot);
  } catch {
    return false;
  }
  const prefix = devName + ':';
  for (const entry of entries) {
    if (!entry.startsWith(prefix)) continue;
    const dir = join(sysRoot, entry);
    const cls = await readTrim(join(dir, 'bInterfaceClass'));
    const sub = await readTrim(join(dir, 'bInterfaceSubClass'));
    const proto = await readTrim(join(dir, 'bInterfaceProtocol'));
    if (cls === 'fe' && sub === '01' && proto === '02') return true;
  }
  return false;
}

async function inspectRuleState(options = {}) {
  const rulePath = options.rulePath || RULE_PATH;
  const legacyRulePath = options.legacyRulePath || LEGACY_RULE_PATH;
  const checkAccess = options.checkAccess || access;
  const readFileFn = options.readFileFn || readFile;

  const hasCurrent = await checkAccess(rulePath, constants.R_OK).then(() => true, () => false);
  const hasLegacy = await checkAccess(legacyRulePath, constants.R_OK).then(() => true, () => false);

  if (hasCurrent) {
    try {
      const content = await readFileFn(rulePath, 'utf8');
      if (content === UDEV_RULE_CONTENT && !hasLegacy) {
        return { ruleState: 'installed', ruleInstalled: true, hasLegacy: false };
      }
    } catch {
      return { ruleState: 'outdated', ruleInstalled: false, hasLegacy };
    }
    return { ruleState: 'outdated', ruleInstalled: false, hasLegacy };
  }
  if (hasLegacy) {
    return { ruleState: 'outdated', ruleInstalled: false, hasLegacy: true };
  }
  return { ruleState: 'missing', ruleInstalled: false, hasLegacy: false };
}

function summarizeStatus(devices, ruleState) {
  const deniedDfu = devices.filter((d) => d.isDfu && d.needsSetup);
  const readyDfu = devices.filter((d) => d.isDfu && !d.needsSetup);
  const deniedOther = devices.filter((d) => !d.isDfu && d.needsSetup);

  if (deniedDfu.length) {
    const ids = deniedDfu.map((d) => d.vidPid.toUpperCase()).join(', ');
    return {
      hardwareState: 'permission-denied',
      summary: `DFU device detected (${ids}), but Linux permissions block USB access. Click Set up DFU permissions.`,
    };
  }
  if (readyDfu.length) {
    return {
      hardwareState: 'ready',
      summary:
        readyDfu.length === 1
          ? `STM32 DFU device (${readyDfu[0].vidPid.toUpperCase()}) detected and accessible.`
          : `${readyDfu.length} DFU devices detected and accessible.`,
    };
  }
  if (deniedOther.length) {
    const ids = deniedOther.map((d) => d.vidPid.toUpperCase()).join(', ');
    return {
      hardwareState: 'permission-denied',
      summary: `Supported controller detected (${ids}) without USB read/write permission. No STM32 DFU device is currently in DFU mode.`,
    };
  }
  if (devices.length) {
    return {
      hardwareState: 'ready',
      summary: `${devices.length} supported controller${devices.length > 1 ? 's' : ''} detected and accessible. Put the board in DFU mode to flash.`,
    };
  }
  if (ruleState === 'outdated') {
    return {
      hardwareState: 'missing',
      summary: 'No STM32 DFU device detected. Update Linux DFU udev rules to the narrowly scoped 70-aerovhyn-dfu.rules file.',
    };
  }
  return {
    hardwareState: 'missing',
    summary:
      ruleState === 'installed'
        ? 'No STM32 DFU device detected. Linux DFU udev rules are installed — connect a controller in DFU mode.'
        : 'No STM32 DFU device detected. Set up Linux DFU permissions once, then connect a controller in DFU mode.',
  };
}

async function scanDfuDevices(options = {}) {
  const checkedAt = Date.now();
  const sysRoot = options.sysRoot || '/sys/bus/usb/devices';
  const devUsbRoot = options.devUsbRoot || '/dev/bus/usb';
  const checkAccess = options.checkAccess || access;
  const { ruleState, ruleInstalled } = await inspectRuleState(options);

  let entries;
  try {
    entries = await readdir(sysRoot);
  } catch {
    return {
      platform: 'linux',
      checkedAt,
      devices: [],
      rulePath: RULE_PATH,
      ruleState,
      ruleInstalled,
      hardwareState: 'missing',
      dfuNeedsSetup: false,
      needsSetup: false,
      summary: 'Linux USB sysfs is unavailable on this host.',
    };
  }

  const devices = [];
  for (const name of entries) {
    if (!SYS_USB_DEVICE_PATTERN.test(name)) continue;
    const dir = join(sysRoot, name);
    const vendorId = await readTrim(join(dir, 'idVendor'));
    const productId = await readTrim(join(dir, 'idProduct'));
    if (!vendorId || !productId) continue;
    const vidPid = vendorId + ':' + productId;
    if (!SUPPORTED_USB_ID_SET.has(vidPid)) continue;

    const busnum = await readTrim(join(dir, 'busnum'));
    const devnum = await readTrim(join(dir, 'devnum'));
    if (!/^\d+$/.test(busnum) || !/^\d+$/.test(devnum)) continue;
    const bus = String(Number(busnum)).padStart(3, '0');
    const dev = String(Number(devnum)).padStart(3, '0');
    const path = join(devUsbRoot, bus, dev);
    const product = await readTrim(join(dir, 'product'), false);
    const serialNumber = await readTrim(join(dir, 'serial'), false);
    const readable = await checkAccess(path, constants.R_OK).then(() => true, () => false);
    const writable = await checkAccess(path, constants.W_OK).then(() => true, () => false);
    const isDfu = DFU_VID_PIDS.has(vidPid) || (await hasDfuInterface(sysRoot, name));
    const needsSetup = !(readable && writable);
    const displayName = product || (isDfu ? 'STM32 DFU Bootloader' : 'Flight Controller');
    devices.push({
      bus,
      dev,
      path,
      instanceId: path,
      vendorId,
      productId,
      vidPid,
      isDfu,
      product: displayName,
      name: displayName,
      serialNumber: serialNumber || undefined,
      readable,
      writable,
      permissionState: needsSetup ? 'denied' : 'granted',
      needsSetup,
      driverState: needsSetup ? 'missing' : 'ready',
      webUsbAccessible: !needsSetup,
      webUsbReason: needsSetup
        ? `Linux lacks read/write permission on ${path} (${vidPid.toUpperCase()}). This is a permission error, not missing hardware.`
        : `Read/write permission is available on ${path}.`,
      actionableHint: needsSetup
        ? 'Click Set up DFU permissions to install narrowly scoped udev rules (recommended) or grant temporary access to this USB device.'
        : isDfu
          ? 'Device is accessible. Click Identify to open WebUSB.'
          : 'USB node is accessible. Serial permissions remain managed separately.',
    });
  }

  devices.sort((a, b) => Number(b.isDfu) - Number(a.isDfu) || a.path.localeCompare(b.path));
  const dfuNeedsSetup = devices.some((d) => d.isDfu && d.needsSetup);
  const needsSetup = devices.some((d) => d.needsSetup);
  const { hardwareState, summary } = summarizeStatus(devices, ruleState);

  return {
    platform: 'linux',
    checkedAt,
    devices,
    rulePath: RULE_PATH,
    ruleState,
    ruleInstalled,
    hardwareState,
    dfuNeedsSetup,
    needsSetup,
    summary,
  };
}

function aclArgs(path, uid, setfaclPath = '/usr/bin/setfacl') {
  if (
    typeof path !== 'string' ||
    !USB_NODE_PATTERN.test(path) ||
    !Number.isSafeInteger(uid) ||
    uid <= 0
  ) {
    throw Error('Invalid USB device node or user.');
  }
  return [setfaclPath, '-m', 'u:' + uid + ':rw', '--', path];
}

function buildInstallScript(udevadmPath = '/usr/bin/udevadm') {
  if (typeof udevadmPath !== 'string' || !/^\/(?:usr\/)?(?:s?bin)\/udevadm$/.test(udevadmPath)) {
    throw Error('Invalid udevadm path.');
  }
  const casePattern = SUPPORTED_USB_IDS.join('|');
  for (const id of SUPPORTED_USB_IDS) {
    if (!/^[0-9a-f]{4}:[0-9a-f]{4}$/.test(id)) throw Error('Invalid USB ID in rule table.');
  }
  // Fixed, auditable command with zero user input interpolated.
  return [
    'set -eu',
    `tmp="/etc/udev/rules.d/.70-aerovhyn-dfu.rules.tmp.$$"`,
    `trap 'rm -f "$tmp"' EXIT`,
    `cat <<'${RULE_EOF_MARKER}' > "$tmp"`,
    UDEV_RULE_CONTENT.trimEnd(),
    RULE_EOF_MARKER,
    `chmod 0644 "$tmp"`,
    `mv -f "$tmp" '${RULE_PATH}'`,
    `rm -f '${LEGACY_RULE_PATH}'`,
    `${udevadmPath} control --reload-rules`,
    'for dev in /sys/bus/usb/devices/*; do',
    '  [ -f "$dev/busnum" ] && [ -f "$dev/idVendor" ] && [ -f "$dev/idProduct" ] || continue',
    '  id="$(cat "$dev/idVendor" 2>/dev/null):$(cat "$dev/idProduct" 2>/dev/null)"',
    '  case "$id" in',
    `    ${casePattern})`,
    `      ${udevadmPath} trigger --action=change --sysname-match="$(basename "$dev")" || true`,
    '      ;;',
    '  esac',
    'done',
    `${udevadmPath} settle --timeout=5 || true`,
  ].join('\n');
}

function classifyElevationError(err, actionLabel) {
  if (err?.code === 'ENOENT') {
    return `${actionLabel} requires pkexec (PolicyKit). Install polkit or run on a standard Linux desktop.`;
  }
  if (err?.code === 126) {
    return `${actionLabel} was cancelled during administrator authorization.`;
  }
  if (err?.code === 127) {
    return `${actionLabel} could not obtain administrator authorization. Ensure a desktop PolicyKit authentication agent is running.`;
  }
  return `${actionLabel} failed. Ensure pkexec and udevadm/setfacl are available and administrator authorization is approved.`;
}

async function waitForAccess(devicePath, options = {}) {
  const checkAccess = options.checkAccess || access;
  const maxAttempts = options.verifyAttempts ?? 5;
  const delayMs = options.verifyDelayMs ?? 150;
  for (let i = 0; i < maxAttempts; i++) {
    const ok = await checkAccess(devicePath, constants.R_OK | constants.W_OK).then(() => true, () => false);
    if (ok) return true;
    if (i < maxAttempts - 1 && delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return false;
}

async function installUdevRule(execute = run, options = {}) {
  const checkAccess = options.checkAccess || access;
  const pkexecPath = options.pkexecPath || (await findExecutable(PKEXEC_CANDIDATES, checkAccess));
  if (!pkexecPath) {
    throw Error('Administrator prompt tool (pkexec) is unavailable on this Linux system.');
  }
  const udevadmPath = options.udevadmPath || (await findExecutable(UDEVADM_CANDIDATES, checkAccess));
  if (!udevadmPath) {
    throw Error('udevadm is unavailable on this Linux system. Cannot reload USB access rules.');
  }
  const script = buildInstallScript(udevadmPath);
  try {
    await execute(pkexecPath, ['/bin/sh', '-c', script], { timeout: 90000 });
  } catch (err) {
    throw Error(classifyElevationError(err, 'Linux DFU rule setup'));
  }
  return 'Installed ' + RULE_PATH + ' and reloaded udev rules for supported controllers.';
}

async function requestDfuAccess(target, confirm, execute = run, options = {}) {
  const targetPath = typeof target === 'string' ? target : target?.path || target?.instanceId;
  if (targetPath !== undefined && (typeof targetPath !== 'string' || !USB_NODE_PATTERN.test(targetPath))) {
    throw Error('Invalid USB device node path.');
  }
  const checkAccess = options.checkAccess || access;
  const statFn = options.statFn || lstat;
  const uid = options.uid ?? process.getuid();

  const { devices, ruleInstalled, ruleState } = await scanDfuDevices(options);
  const device = targetPath
    ? devices.find((d) => d.path === targetPath)
    : devices.find((d) => d.isDfu && d.needsSetup) || devices.find((d) => d.needsSetup);

  if (!device && ruleState !== 'installed') {
    const choice = await confirm(null, ruleInstalled, ruleState);
    if (choice !== 'permanent') return 'DFU setup cancelled.';
    return installUdevRule(execute, options);
  }
  if (!device) {
    return targetPath
      ? 'Selected USB DFU device is no longer connected. Reconnect it in DFU mode and rescan.'
      : ruleInstalled
        ? 'Linux DFU udev rules are already installed. Reconnect the controller in DFU mode if needed.'
        : 'No supported USB DFU device detected requiring permission changes.';
  }
  if (!device.needsSetup) {
    return 'Linux already permits read/write access to ' + device.path + ' (' + device.vidPid.toUpperCase() + ').';
  }

  const before = await statFn(device.path);
  if (!before.isCharacterDevice()) throw Error('USB device node unavailable.');

  const choice = await confirm(device, ruleInstalled, ruleState);
  if (!choice) return 'DFU access request cancelled.';

  if (choice === 'permanent') {
    await installUdevRule(execute, options);
    const accessible = await waitForAccess(device.path, options);
    if (accessible) {
      return `Installed ${RULE_PATH}, reloaded udev rules, and verified access on ${device.path} (${device.vidPid.toUpperCase()}).`;
    }
    return `Installed ${RULE_PATH} and reloaded udev rules. Access on ${device.path} is not active yet — unplug and reconnect the controller, or choose Until unplugged for this session.`;
  }

  if (choice !== 'temporary') throw Error('Invalid permission choice.');

  const current = await statFn(device.path);
  if (
    !current.isCharacterDevice() ||
    current.ino !== before.ino ||
    current.rdev !== before.rdev
  ) {
    throw Error('USB device changed before access was granted. Rescan and try again.');
  }

  const pkexecPath = options.pkexecPath || (await findExecutable(PKEXEC_CANDIDATES, checkAccess));
  if (!pkexecPath) {
    throw Error('Administrator prompt tool (pkexec) is unavailable on this Linux system.');
  }
  const setfaclPath = options.setfaclPath || (await findExecutable(SETFACL_CANDIDATES, checkAccess));
  if (!setfaclPath) {
    throw Error('setfacl is unavailable on this Linux system. Use Install udev rule instead.');
  }

  const args = aclArgs(device.path, uid, setfaclPath);
  try {
    await execute(pkexecPath, args, { timeout: 90000 });
  } catch (err) {
    throw Error(classifyElevationError(err, 'Temporary DFU access'));
  }

  const accessible = await checkAccess(device.path, constants.R_OK | constants.W_OK).then(() => true, () => false);
  if (!accessible) {
    throw Error(`Could not confirm read/write access on ${device.path}. Check setfacl output or install the udev rule.`);
  }
  return 'Temporary DFU access granted on ' + device.path + '. You can now click Identify and save backup.';
}

function statusFingerprint(status) {
  return JSON.stringify({
    ruleState: status.ruleState,
    hardwareState: status.hardwareState,
    devices: status.devices.map((d) => [d.path, d.vidPid, d.serialNumber || '', d.isDfu, d.needsSetup]),
  });
}

function monitorDfuDevices(win, { scan = scanDfuDevices, onStatus, onNeedSetup, isBlocked = () => false, intervalMs = 2500 } = {}) {
  let stopped = false;
  let polling = false;
  let lastFingerprint = '';
  const promptedKeys = new Set();

  const keyFor = (d) => `${d.path}|${d.vidPid}|${d.serialNumber || ''}`;

  async function poll() {
    if (stopped || polling || !win || win.isDestroyed?.()) return;
    polling = true;
    try {
      const status = await scan();
      if (stopped || win.isDestroyed?.()) return;

      const activeKeys = new Set(status.devices.filter((d) => d.isDfu).map(keyFor));
      for (const key of promptedKeys) {
        if (!activeKeys.has(key)) promptedKeys.delete(key);
      }

      const fp = statusFingerprint(status);
      if (fp !== lastFingerprint) {
        lastFingerprint = fp;
        onStatus?.(status);
      }

      if (onNeedSetup && win.isFocused?.() && !isBlocked()) {
        const target = status.devices.find((d) => d.isDfu && d.needsSetup && !promptedKeys.has(keyFor(d)));
        if (target) {
          promptedKeys.add(keyFor(target));
          await onNeedSetup(target, status);
        }
      }
    } finally {
      polling = false;
    }
  }

  const timer = setInterval(() => {
    void poll().catch(() => {});
  }, intervalMs);

  return {
    poll,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

module.exports = {
  RULE_PATH,
  LEGACY_RULE_PATH,
  SUPPORTED_USB_IDS,
  DFU_VID_PIDS,
  UDEV_RULE_CONTENT,
  scanDfuDevices,
  requestDfuAccess,
  installUdevRule,
  buildInstallScript,
  aclArgs,
  inspectRuleState,
  monitorDfuDevices,
};
