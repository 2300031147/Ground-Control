const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const helper = readFileSync(join(__dirname, 'windows-driver.ps1'), 'utf8');
const messages = {
  0: 'Windows installed the driver. Waiting for a COM port and controller heartbeat.',
  10: 'The device changed or Windows already configured it. Reconnect the controller if necessary.',
  11: 'Windows Update offered no exact unattended match. Check optional driver updates or the controller manufacturer.',
  12: 'Windows could not download the driver. Check the network and reconnect the device.',
  13: 'Windows could not install the driver. Check Device Manager for the device status.',
  14: 'Windows requires a restart to complete driver installation. Restart when ready.',
  15: 'Windows Update could not complete the search. Check network access and Windows Update policy.',
  16: 'Driver setup was cancelled or blocked by Windows.',
  17: 'Windows did not bind WinUSB automatically for STM32 DFU (0483:DF11). Open Zadig (zadig.akeo.ie), choose Options -> List All Devices, select STM32 BOOTLOADER (0483:DF11), and install WinUSB. Then reconnect the controller.',
};
const valid = (key) => typeof key === 'string' && /^[a-f0-9]{4}:[a-f0-9]{4}$/.test(key);
function installCommand(key) {
  if (!valid(key)) throw Error('Invalid hardware ID');
  const script =
    helper + "\ntry { $status = Install-ControllerDriver '" + key + "'; exit $status } catch { exit 15 }";
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return `try {
    $p = Start-Process -FilePath "$PSHOME\\powershell.exe" -Verb RunAs -ArgumentList '-NoProfile -NonInteractive -EncodedCommand ${encoded}' -Wait -PassThru
    Write-Output $p.ExitCode
  } catch { Write-Output 16 }`;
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
async function powershell(command) {
  const exe = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = await promisify(execFile)(exe, ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
  });
  return result.stdout.trim().toLowerCase();
}
function monitorDrivers(win, dialog, ids, execute = powershell) {
  const scan = scanCommand(ids);
  let seen = new Set(),
    timer, followup,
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
function scanDfuCommand(ids = ['0483:df11']) {
  if (!ids.length || !ids.every(valid)) throw Error('Invalid DFU USB catalog');
  return (
    helper +
    "\nGet-MissingDfuDevice @('" +
    ids.join("','") +
    "') | ConvertTo-Json -Compress"
  );
}
function installDfuCommand(key = '0483:df11') {
  if (!valid(key)) throw Error('Invalid DFU hardware ID');
  const script =
    helper + "\ntry { $status = Install-DfuWinUsbDriver '" + key + "'; exit $status } catch { exit 15 }";
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return `try {
    $p = Start-Process -FilePath "$PSHOME\\powershell.exe" -Verb RunAs -ArgumentList '-NoProfile -NonInteractive -EncodedCommand ${encoded}' -Wait -PassThru
    Write-Output $p.ExitCode
  } catch { Write-Output 16 }`;
}
async function checkDfuDriverStatus(execute = powershell) {
  try {
    const raw = await execute(scanDfuCommand(['0483:df11']));
    if (!raw) return { devices: [], needsSetup: false };
    const parsed = JSON.parse(raw);
    const devices = Array.isArray(parsed) ? parsed : [parsed];
    return {
      devices: devices.map((d) => ({
        vidPid: String(d.Key || d.key || '').toLowerCase(),
        service: String(d.Service || d.service || ''),
        errorCode: Number(d.ErrorCode ?? d.errorCode ?? 0),
        needsSetup: true,
      })),
      needsSetup: devices.length > 0,
    };
  } catch {
    return { devices: [], needsSetup: false };
  }
}
module.exports = {
  monitorDrivers,
  installCommand,
  scanCommand,
  scanDfuCommand,
  installDfuCommand,
  checkDfuDriverStatus,
  dfuMessages: messages,
};
