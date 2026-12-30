const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const helperSource = readFileSync(join(__dirname, 'windows-driver.ps1'), 'utf8');

// Keep PowerShell source compact when base64-encoding for Windows CreateProcess 32 KiB limit.
function compactPs(source) {
  return source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .join('\n');
}
const helper = compactPs(helperSource);

// Strictly DFU bootloader USB VID:PIDs supported by Aerovhyn GCS.
// Serial/CDC flight controller IDs and telemetry radios are intentionally excluded.
const SUPPORTED_DFU_IDS = ['0483:df11'];
const SUPPORTED_DFU_SET = new Set(SUPPORTED_DFU_IDS);

const messages = {
  0: 'Windows verified the WinUSB driver for STM32 DFU. WebUSB DFU access is ready.',
  10: 'The selected DFU device disconnected or changed before setup completed. Reconnect it in DFU mode and rescan.',
  11: 'Windows Update offered no unattended signed WinUSB driver for this exact DFU device. Existing serial and telemetry drivers were left unchanged. To enable WebUSB DFU, install a signed WinUSB driver for this exact 0483:DF11 device using Zadig (https://zadig.akeo.ie -> Options -> List All Devices -> select STM32 BOOTLOADER (0483:DF11) -> WinUSB) or STM32CubeProgrammer, then rescan.',
  12: 'Windows could not download the signed driver update. Check network access, reconnect the controller in DFU mode, and retry.',
  13: 'Windows could not install the driver update. Check Device Manager for the device status and try again.',
  14: 'Windows requires a restart to finish installing the DFU driver. Restart Windows when ready, then reopen Aerovhyn GCS.',
  15: 'Windows Update could not complete the driver search. Check network access, Windows Update service, or organization policy.',
  16: 'Administrator approval was cancelled or blocked by Windows. No driver changes were made.',
  17: 'Windows did not bind WinUSB automatically for this STM32 DFU device (0483:DF11). Existing serial and telemetry drivers were preserved. Open Zadig (https://zadig.akeo.ie), choose Options -> List All Devices, select the exact STM32 BOOTLOADER (0483:DF11) entry, install WinUSB, and rescan.',
  18: 'Windows still reports a non-WinUSB or incompatible driver bound to this DFU device. WebUSB requires WinUSB. Use Zadig (https://zadig.akeo.ie) to replace ONLY the STM32 BOOTLOADER (0483:DF11) driver with WinUSB (do not select any COM or telemetry device), then rescan.',
  19: 'Driver setup was refused because the target is not a supported DFU device. Serial and telemetry drivers are protected.',
  20: 'Multiple STM32 DFU devices are connected. Disconnect extra controllers or select a single target device before installing drivers.',
  21: 'Windows reports a hardware or Device Manager error that driver installation cannot fix. Check Device Manager, USB cable, and direct motherboard USB port.',
  30: 'A signed compatible driver update is available on Windows Update.',
};

const valid = (key) => typeof key === 'string' && /^[a-f0-9]{4}:[a-f0-9]{4}$/.test(key);
const validDfuKey = (key) => typeof key === 'string' && SUPPORTED_DFU_SET.has(key.toLowerCase());
const INSTANCE_RE =
  /^USB\\VID_([A-Fa-f0-9]{4})&PID_([A-Fa-f0-9]{4})(?:&REV_[A-Fa-f0-9]{4})?(?:&MI_00)?\\[A-Za-z0-9_&#.-]{1,128}$/;

function validInstanceId(instanceId, expectedKey) {
  if (typeof instanceId !== 'string' || instanceId.length === 0 || instanceId.length > 180) return false;
  const match = instanceId.match(INSTANCE_RE);
  if (!match) return false;
  if (expectedKey) {
    const key = (match[1] + ':' + match[2]).toLowerCase();
    if (key !== expectedKey.toLowerCase()) return false;
  }
  return true;
}

const KNOWN_INCOMPATIBLE_SERVICES = {
  sttub30: 'STMicroelectronics DfuSe (STTub30)',
  libusb0: 'libusb-win32 (libusb0)',
  libusbk: 'libusbK',
  usbser: 'Windows USB Serial (usbser)',
  hidusb: 'USB HID (hidusb)',
};

function describeProblemCode(code, service, vidPid) {
  const label = (vidPid || '0483:df11').toUpperCase();
  if (code === 10) return `Device failed to start (Code 10). Try a direct USB port and different cable, then re-enter DFU mode.`;
  if (code === 14) return `Windows requires a restart to finish configuring ${label} (Code 14).`;
  if (code === 22) return `Device ${label} is disabled in Device Manager (Code 22). Enable it in Device Manager and rescan.`;
  if (code === 28) return `No driver is installed for ${label} (Code 28). WebUSB requires WinUSB.`;
  if (code === 43) return `Windows reported a USB descriptor error for ${label} (Code 43). Check the USB cable, power, and BOOT pin timing.`;
  if (code === 52) return `Windows cannot verify the digital signature of the current driver for ${label} (Code 52). Install a trusted signed WinUSB driver.`;
  const svc = service ? KNOWN_INCOMPATIBLE_SERVICES[service] || service : 'unknown driver';
  if (code !== 0) return `Device Manager reported Code ${code} with driver ${svc}. Check Device Manager and rescan.`;
  return `Bound to incompatible driver ${svc}; Chromium WebUSB on Windows requires WinUSB.`;
}

function actionableHintFor(driverState, errorCode, service, vidPid) {
  const label = (vidPid || '0483:df11').toUpperCase();
  if (driverState === 'ready') return 'WinUSB is active. Click Identify to grant WebUSB access.';
  if (driverState === 'reboot-required') return 'Restart Windows to finish DFU driver setup, then rescan.';
  if (driverState === 'problem' && errorCode !== 52) {
    if (errorCode === 22) return `Open Device Manager, right-click the ${label} device, choose Enable device, then click Rescan.`;
    if (errorCode === 43) return 'Reconnect directly to a motherboard USB port (avoid hubs) while holding BOOT, then release BOOT and rescan.';
    if (errorCode === 10) return 'Unplug and reconnect the controller in DFU mode using a known-good data cable, then rescan.';
    return `Inspect ${label} in Device Manager (Code ${errorCode}) before retrying.`;
  }
  const svcLabel = service ? KNOWN_INCOMPATIBLE_SERVICES[service] || service : '';
  if (driverState === 'incompatible') {
    return `Replace only ${label} (currently ${svcLabel}) with WinUSB via Windows Update or Zadig (https://zadig.akeo.ie). Do not modify COM or telemetry devices.`;
  }
  return `Click Set up DFU driver to check Windows Update for a signed WinUSB match for ${label}, or install WinUSB for ${label} only via Zadig (https://zadig.akeo.ie).`;
}

function normalizeDfuDevice(d) {
  const vidPid = String(d.Key || d.key || '').toLowerCase();
  const service = String(d.Service || d.service || '').toLowerCase();
  const errorCode = Number(d.ErrorCode ?? d.errorCode ?? 0);
  const instanceId = String(d.Instance || d.instanceId || d.instance || '');
  const name = String(d.Name || d.name || 'STM32 DFU Bootloader');
  const serialNumber = String(d.SerialNumber || d.serialNumber || '');
  const driverProvider = String(d.DriverProvider || d.driverProvider || '');
  const driverVersion = String(d.DriverVersion || d.driverVersion || '');
  const driverInf = String(d.DriverInf || d.driverInf || '');
  const isSigned = d.IsSigned === true || d.IsSigned === false ? d.IsSigned : undefined;

  let driverState = String(d.DriverState || d.driverState || '');
  if (!driverState) {
    if (errorCode === 0 && service === 'winusb') driverState = 'ready';
    else if (errorCode === 28) driverState = 'missing';
    else if (errorCode === 14) driverState = 'reboot-required';
    else if (errorCode !== 0) driverState = 'problem';
    else driverState = 'incompatible';
  }
  const needsSetup =
    typeof d.NeedsSetup === 'boolean'
      ? d.NeedsSetup
      : typeof d.needsSetup === 'boolean'
        ? d.needsSetup
        : driverState === 'missing' || driverState === 'incompatible' || (driverState === 'problem' && errorCode === 52);
  const webUsbAccessible =
    typeof d.WebUsbAccessible === 'boolean'
      ? d.WebUsbAccessible
      : typeof d.webUsbAccessible === 'boolean'
        ? d.webUsbAccessible
        : driverState === 'ready';
  const webUsbReason = webUsbAccessible
    ? 'WinUSB driver bound and healthy.'
    : describeProblemCode(errorCode, service, vidPid);

  return {
    vidPid,
    instanceId,
    name,
    serialNumber: serialNumber || undefined,
    service,
    driverProvider: driverProvider || undefined,
    driverVersion: driverVersion || undefined,
    driverInf: driverInf || undefined,
    isSigned,
    errorCode,
    driverState,
    needsSetup,
    isDfu: SUPPORTED_DFU_SET.has(vidPid),
    webUsbAccessible,
    webUsbReason,
    actionableHint: actionableHintFor(driverState, errorCode, service, vidPid),
  };
}

function summarizeDfuStatus(devices, error) {
  if (error) return `DFU driver check failed: ${error}`;
  if (!devices.length) return 'No supported flight controller detected in STM32 DFU mode (0483:DF11).';
  const ready = devices.filter((d) => d.driverState === 'ready');
  const needs = devices.filter((d) => d.needsSetup);
  const reboot = devices.filter((d) => d.driverState === 'reboot-required');
  const blocked = devices.filter((d) => d.driverState === 'problem' && !d.needsSetup);
  if (needs.length) {
    const first = needs[0];
    const kind =
      first.driverState === 'missing'
        ? 'missing driver (Code 28)'
        : first.driverState === 'incompatible'
          ? `incompatible driver (${first.service || 'non-WinUSB'})`
          : `driver signature error (Code ${first.errorCode})`;
    return `${needs.length} DFU device${needs.length > 1 ? 's' : ''} need setup: ${first.vidPid.toUpperCase()} has ${kind}.`;
  }
  if (reboot.length) return 'Windows restart required to finish DFU driver installation.';
  if (blocked.length) return blocked[0].webUsbReason;
  return `${ready.length} STM32 DFU device${ready.length > 1 ? 's' : ''} ready with WinUSB for WebUSB access.`;
}

function encodeRunAs(innerScript) {
  const encoded = Buffer.from(innerScript, 'utf16le').toString('base64');
  return `try {
$p = Start-Process -FilePath "$PSHOME\\powershell.exe" -Verb RunAs -ArgumentList '-NoProfile -NonInteractive -EncodedCommand ${encoded}' -Wait -PassThru
Write-Output $p.ExitCode
} catch { Write-Output 16 }`;
}

function installCommand(key) {
  if (!valid(key)) throw Error('Invalid hardware ID');
  return encodeRunAs(helper + "\ntry { $status = Install-ControllerDriver '" + key + "'; exit $status } catch { exit 15 }");
}

function scanCommand(ids) {
  if (!ids.length || !ids.every(valid)) throw Error('Invalid USB catalog');
  return (
    helper +
    "\nGet-MissingController @('" +
    ids.join("','") +
    "') | Select-Object -ExpandProperty Key -Unique"
  );
}

function scanDfuCommand(ids = SUPPORTED_DFU_IDS) {
  if (!ids.length || !ids.every(validDfuKey)) throw Error('Invalid DFU USB catalog');
  return (
    helper +
    "\nGet-DfuDevices @('" +
    ids.map((id) => id.toLowerCase()).join("','") +
    "') | ConvertTo-Json -Compress -Depth 4"
  );
}

function precheckDfuCommand(key = '0483:df11', instanceId = '') {
  if (!validDfuKey(key)) throw Error('Invalid DFU hardware ID');
  if (instanceId && !validInstanceId(instanceId, key)) throw Error('Invalid DFU device instance ID');
  const normKey = key.toLowerCase();
  const instArg = instanceId ? " -InstanceId '" + instanceId + "'" : '';
  return (
    helper +
    "\ntry { $status = Search-DfuDriverMatch -Key '" +
    normKey +
    "'" +
    instArg +
    '; Write-Output $status } catch { Write-Output 15 }'
  );
}

function installDfuCommand(key = '0483:df11', instanceId = '') {
  if (!validDfuKey(key)) throw Error('Invalid DFU hardware ID');
  if (instanceId && !validInstanceId(instanceId, key)) throw Error('Invalid DFU device instance ID');
  const normKey = key.toLowerCase();
  const instArg = instanceId ? " -InstanceId '" + instanceId + "'" : '';
  return encodeRunAs(
    helper +
      "\ntry { $status = Install-DfuWinUsbDriver -Key '" +
      normKey +
      "'" +
      instArg +
      '; exit $status } catch { exit 15 }',
  );
}

async function powershellRaw(command, timeout = 30000) {
  const exe = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = await promisify(execFile)(exe, ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
    timeout,
  });
  return result.stdout.trim();
}

async function powershell(command) {
  return (await powershellRaw(command)).toLowerCase();
}

async function checkDfuDriverStatus(execute = powershellRaw) {
  const checkedAt = Date.now();
  try {
    const raw = await execute(scanDfuCommand(SUPPORTED_DFU_IDS));
    if (!raw) {
      return {
        platform: 'win32',
        checkedAt,
        devices: [],
        needsSetup: false,
        summary: summarizeDfuStatus([]),
      };
    }
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const devices = list
      .map(normalizeDfuDevice)
      .filter((d) => SUPPORTED_DFU_SET.has(d.vidPid));
    const needsSetup = devices.some((d) => d.needsSetup);
    return {
      platform: 'win32',
      checkedAt,
      devices,
      needsSetup,
      summary: summarizeDfuStatus(devices),
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const error = `Unable to query Windows PnP devices via PowerShell (${detail}). Ensure Windows PowerShell and CIM are available, or check Device Manager for STM32 DFU (0483:DF11).`;
    return {
      platform: 'win32',
      checkedAt,
      devices: [],
      needsSetup: false,
      error,
      summary: summarizeDfuStatus([], error),
    };
  }
}

async function setupDfuDriver(target = {}, options = {}) {
  const { execute = powershellRaw, confirm, onStatus, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = options;
  const requestedKey = typeof target === 'string' ? undefined : target?.vidPid?.toLowerCase();
  const requestedInstance = typeof target === 'string' ? undefined : target?.instanceId;

  if (requestedKey && !validDfuKey(requestedKey)) {
    return { code: 19, ok: false, elevated: false, message: messages[19], status: await checkDfuDriverStatus(execute) };
  }
  if (requestedInstance && !validInstanceId(requestedInstance, requestedKey)) {
    return { code: 19, ok: false, elevated: false, message: messages[19], status: await checkDfuDriverStatus(execute) };
  }

  const initial = await checkDfuDriverStatus(execute);
  onStatus?.(initial);
  if (initial.error) {
    return { code: 15, ok: false, elevated: false, message: initial.error, status: initial };
  }

  let matches = initial.devices;
  if (requestedKey) matches = matches.filter((d) => d.vidPid === requestedKey);
  if (requestedInstance) matches = matches.filter((d) => d.instanceId.toLowerCase() === requestedInstance.toLowerCase());

  if (!matches.length) {
    const message = requestedInstance
      ? messages[10]
      : 'No supported STM32 DFU device (0483:DF11) is currently connected. Put the controller into DFU mode and rescan.';
    return { code: 10, ok: false, elevated: false, message, status: initial };
  }
  if (matches.length > 1) {
    return { code: 20, ok: false, elevated: false, message: messages[20], status: initial };
  }

  const device = matches[0];
  if (device.driverState === 'ready') {
    return { code: 0, ok: true, elevated: false, message: messages[0], status: initial };
  }
  if (device.driverState === 'reboot-required') {
    return { code: 14, ok: false, elevated: false, message: messages[14], status: initial };
  }
  if (device.driverState === 'problem' && !device.needsSetup) {
    return {
      code: 21,
      ok: false,
      elevated: false,
      message: `${device.webUsbReason} ${device.actionableHint}`,
      status: initial,
    };
  }

  if (confirm) {
    const approved = await confirm(device);
    if (!approved) {
      return { code: 16, ok: false, elevated: false, message: messages[16], status: initial };
    }
  }

  // Run an un-elevated read-only Windows Update check first to avoid requesting UAC
  // when no unattended signed WinUSB driver update exists.
  let precheckCode = '15';
  try {
    precheckCode = String(await execute(precheckDfuCommand(device.vidPid, device.instanceId))).trim();
  } catch {
    precheckCode = '15';
  }
  if (precheckCode === '0') {
    const status = await checkDfuDriverStatus(execute);
    onStatus?.(status);
    return { code: 0, ok: true, elevated: false, message: messages[0], status };
  }
  if (precheckCode === '11') {
    const specific =
      device.driverState === 'incompatible'
        ? messages[18] + ` Current driver: ${device.service || 'non-WinUSB'} (${device.name}, ${device.instanceId}).`
        : messages[11] + ` Device: ${device.name} (${device.instanceId}).`;
    return { code: 11, ok: false, elevated: false, message: specific, status: initial };
  }
  if (precheckCode === '10' || precheckCode === '14' || precheckCode === '20' || precheckCode === '21') {
    const num = Number(precheckCode);
    const status = await checkDfuDriverStatus(execute);
    onStatus?.(status);
    return { code: num, ok: false, elevated: false, message: messages[num] || messages[15], status };
  }

  // Pre-check found a signed compatible update ('30') or un-elevated WU search was blocked ('15'):
  // request administrator approval only now for this exact compatible DFU device.
  let codeStr = '15';
  try {
    codeStr = String(await execute(installDfuCommand(device.vidPid, device.instanceId))).trim();
  } catch {
    codeStr = '15';
  }
  const code = Number.isInteger(Number(codeStr)) ? Number(codeStr) : 15;

  // Automatically rescan after installation attempt so UI and WebUSB checks stay current.
  if (code === 0) await sleep(500);
  const after = await checkDfuDriverStatus(execute);
  onStatus?.(after);

  let message = messages[code] || messages[15];
  if (code === 0) {
    const updated = after.devices.find(
      (d) => d.instanceId.toLowerCase() === device.instanceId.toLowerCase(),
    );
    if (updated && !updated.webUsbAccessible) {
      message = `${updated.webUsbReason} ${updated.actionableHint}`;
    }
  } else if (code === 18 && device.service) {
    message = `${messages[18]} Current driver: ${device.service} (${device.instanceId}).`;
  } else if (code === 17) {
    message = `${messages[17]} Device: ${device.name} (${device.instanceId}).`;
  }

  return { code, ok: code === 0, elevated: true, message, status: after };
}

function monitorDrivers(win, dialog, ids, execute = powershell) {
  const scan = scanCommand(ids);
  let seen = new Set(),
    timer,
    followup,
    busy = false,
    queued = false,
    closed = false;
  const schedule = () => {
    clearTimeout(timer);
    clearTimeout(followup);
    if (!closed) {
      timer = setTimeout(check, 4500);
      followup = setTimeout(check, 30000);
    }
  };
  async function check() {
    if (closed) return;
    if (busy) {
      queued = true;
      return;
    }
    busy = true;
    try {
      const keys = new Set((await execute(scan)).split(/\s+/).filter((key) => ids.includes(key)));
      const added = [...keys].filter((key) => !seen.has(key));
      seen = keys;
      for (const key of added) {
        if (closed) return;
        const choice = await dialog.showMessageBox(win, {
          type: 'question',
          buttons: ['Cancel', 'Find and install driver'],
          defaultId: 0,
          cancelId: 0,
          message: 'Windows reports a missing USB driver (' + key.toUpperCase() + ').',
          detail:
            'Confirm your flight controller is connected. Windows will ask for administrator approval to search Windows Update and install a matching driver. Keep the device plugged in.',
        });
        if (closed || choice.response !== 1) continue;
        const status = await execute(installCommand(key)).catch(() => '15');
        if (!closed)
          await dialog.showMessageBox(win, {
            type: status === '0' ? 'info' : 'warning',
            message: messages[status] || messages[15],
          });
      }
    } catch (error) {
      console.warn('Windows driver check failed:', error.message);
    } finally {
      busy = false;
      if (queued) {
        queued = false;
        schedule();
      }
    }
  }
  win.hookWindowMessage(0x0219, schedule); // WM_DEVICECHANGE
  win.once('closed', () => {
    closed = true;
    clearTimeout(followup);
    clearTimeout(timer);
  });
  schedule();
  return check;
}

function monitorDfuDrivers(win, dialog, execute = powershellRaw, options = {}) {
  const { onStatus, autoPrompt = true, initialDelayMs = 2000, settleDelayMs = 1500, followupDelayMs = 12000 } = options;
  let seenInstances = new Set(),
    timer,
    followup,
    busy = false,
    queued = false,
    closed = false;

  const schedule = (delay = settleDelayMs) => {
    clearTimeout(timer);
    clearTimeout(followup);
    if (!closed) {
      timer = setTimeout(check, delay);
      followup = setTimeout(check, followupDelayMs);
    }
  };

  async function check() {
    if (closed) return;
    if (busy) {
      queued = true;
      return;
    }
    busy = true;
    try {
      const status = await checkDfuDriverStatus(execute);
      if (closed) return;
      onStatus?.(status);

      const currentNeedingSetup = new Set(
        status.devices.filter((d) => d.needsSetup).map((d) => d.instanceId.toLowerCase()),
      );
      const newlyArrived = status.devices.filter(
        (d) => d.needsSetup && !seenInstances.has(d.instanceId.toLowerCase()),
      );
      seenInstances = currentNeedingSetup;

      if (!autoPrompt) return;
      for (const device of newlyArrived) {
        if (closed) return;
        const result = await setupDfuDriver(
          { vidPid: device.vidPid, instanceId: device.instanceId },
          {
            execute,
            onStatus: (next) => {
              if (!closed) onStatus?.(next);
            },
            confirm: async (dev) => {
              if (closed) return false;
              const reason =
                dev.driverState === 'incompatible'
                  ? `currently bound to incompatible driver "${dev.service || 'unknown'}"`
                  : dev.driverState === 'missing'
                    ? 'missing a Windows USB driver (Code 28)'
                    : `reporting a driver signature error (Code ${dev.errorCode})`;
              const answer = await dialog.showMessageBox(win, {
                type: 'question',
                buttons: ['Cancel', 'Set up WinUSB driver'],
                defaultId: 0,
                cancelId: 0,
                message: `Flight controller in DFU mode needs driver setup (${dev.vidPid.toUpperCase()}).`,
                detail:
                  `Device: ${dev.name}\nInstance: ${dev.instanceId}\n\n` +
                  `WebUSB cannot access this device because it is ${reason}. ` +
                  `Aerovhyn will check Windows Update for a trusted signed WinUSB driver for this exact device only, and request administrator approval only if a driver installation is needed. Existing serial and telemetry drivers will not be changed.`,
              });
              return answer.response === 1;
            },
          },
        );
        if (closed) return;
        if (result.code !== 16) {
          await dialog.showMessageBox(win, {
            type: result.ok ? 'info' : 'warning',
            message: result.message,
          });
        }
        if (result.ok) {
          // Rescan again after PnP settles to ensure WebUSB status stays accurate.
          schedule(2000);
        }
      }
    } catch (error) {
      console.warn('Windows DFU driver check failed:', error.message);
    } finally {
      busy = false;
      if (queued) {
        queued = false;
        schedule(settleDelayMs);
      }
    }
  }

  win.hookWindowMessage(0x0219, () => schedule(settleDelayMs)); // WM_DEVICECHANGE
  win.once('closed', () => {
    closed = true;
    clearTimeout(followup);
    clearTimeout(timer);
  });
  schedule(initialDelayMs);
  return check;
}

module.exports = {
  SUPPORTED_DFU_IDS,
  monitorDrivers,
  monitorDfuDrivers,
  installCommand,
  scanCommand,
  scanDfuCommand,
  precheckDfuCommand,
  installDfuCommand,
  checkDfuDriverStatus,
  setupDfuDriver,
  powershellRaw,
  validInstanceId,
  dfuMessages: messages,
};
