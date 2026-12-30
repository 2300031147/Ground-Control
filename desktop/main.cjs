const { app, BrowserWindow, dialog, ipcMain, protocol, net } = require('electron');
const { join, resolve, sep } = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const smoke = process.argv.includes('--smoke-test');
const origin = 'gcs://app';
const engineRoot = app.isPackaged ? join(process.resourcesPath, 'engine') : resolve(__dirname, '../GCS-Engine');
const ui = app.isPackaged ? join(__dirname, 'ui') : resolve(__dirname, '../frontend/dist');
if (smoke) app.setPath('userData', fs.mkdtempSync(join(app.getPath('temp'), 'aerovhyn-smoke-')));
protocol.registerSchemesAsPrivileged([
  { scheme: 'gcs', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
let server,
  engine,
  win,
  stopping = false;
function report(value) {
  if (smoke) console.log(value);
  if (smoke) fs.appendFileSync(join(app.getPath('temp'), 'aerovhyn-test.log'), value + '\n');
}
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  try {
    await server?.stop();
    await engine?.stop();
  } finally {
    app.exit(code);
  }
}
function fail(err) {
  report(String(err.stack || err));
  if (!smoke) dialog.showErrorBox('Aerovhyn GCS', String(err.message || err));
  void shutdown(1);
}
async function start() {
  report('starting');
  if (smoke) require(join(engineRoot, 'node_modules/serialport'));
  const base = app.getPath('userData');
  const { createGcsEngine, LocalApiServer } = await import(pathToFileURL(join(engineRoot, 'dist/index.js')).href);
  const token = randomBytes(32).toString('hex');
  const gcs = createGcsEngine(
    {
      dbPath: join(base, 'gcs.sqlite'),
      recordingsDir: join(base, 'recordings'),
      security: {
        allowFlightControlCommands: !smoke && process.env.GCS_ALLOW_FLIGHT_CONTROL === 'true',
        allowBenchOutputs: !smoke && process.env.GCS_ALLOW_BENCH_OUTPUTS === 'true',
      },
    },
    smoke
      ? {}
      : {
          approveMotor: async (key, motor, percent, duration) => {
            if (!win?.isFocused() || stopping || gcs.vehicles.getActiveVehicle()?.identity.vehicleKey !== key)
              return false;
            const answer = await dialog.showMessageBox(win, {
              type: 'warning',
              buttons: ['Cancel', 'Run one pulse'],
              defaultId: 0,
              cancelId: 0,
              message: 'Test motor position ' + motor + ' at ' + percent + '% for ' + duration / 1000 + ' s?',
              detail: key + '\nConfirm all propellers are removed, the frame is secured and everyone is clear.',
            });
            return (
              answer.response === 1 &&
              !stopping &&
              gcs.vehicles.getActiveVehicle()?.identity.vehicleKey === key &&
              !gcs.calibration.listSessions(key).some((s) => s.endedAtMs === null)
            );
          },
        },
  );
  engine = gcs.engine;
  await engine.start();
  if (smoke)
    gcs.storage
      .getConnection()
      .prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
      .run('usb.discovery', 'false', Date.now());
  server = new LocalApiServer(gcs, { host: '127.0.0.1', port: 0, authToken: token, allowCorsOrigin: origin });
  const { port } = await server.start();
  report('backend ready');
  protocol.handle('gcs', (req) => {
    const url = new URL(req.url);
    const file = resolve(ui, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (url.host !== 'app' || !file.startsWith(ui + sep)) return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).href);
  });
  ipcMain.on('engine-config', (e) => {
    if (
      e.sender === win.webContents &&
      e.senderFrame === win.webContents.mainFrame &&
      e.senderFrame.url.startsWith(origin + '/')
    )
      e.returnValue = { token, version: app.getVersion(), baseUrl: 'http://127.0.0.1:' + port };
    else e.returnValue = null;
  });
  let linuxDfuAccess = null;
  if (process.platform === 'linux' && !smoke) {
    const { requestAccess } = require('./serial-access.cjs');
    let requesting = false;
    const prompted = new Set();
    async function setup(path) {
      if (requesting || stopping || !win || win.isDestroyed()) return;
      requesting = true;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/api/usb', {
          headers: { Authorization: 'Bearer ' + token },
          signal: AbortSignal.timeout(3500),
        });
        if (!response.ok) throw Error('Unable to verify the local port.');
        const { ports, enabled } = await response.json();
        if (!enabled) return;
        if (!path) {
          path = ports.find(
            (p) =>
              p.accessDenied &&
              p.state === 'retry' &&
              !prompted.has(p.path) &&
              /^\/dev\/tty(?:ACM|USB)\d+$/.test(p.path),
          )?.path;
          if (!path) return;
        }
        prompted.add(path);
        const result = await requestAccess(path, ports, async (device, group, user) => {
          const buttons = ['Cancel', 'Until unplugged'];
          if (group) buttons.push('Set up once');
          const answer = await dialog.showMessageBox(win, {
            type: 'question',
            buttons,
            defaultId: 0,
            cancelId: 0,
            message: 'Allow USB access on ' + device + '?',
            detail:
              'Confirm this is your controller or telemetry adapter. Linux will request administrator approval. Until unplugged grants your account access to this port only.' +
              (group
                ? '\n\nSet up once adds ' +
                  user +
                  ' to ' +
                  group +
                  ' permanently. All apps running as this user can access devices in that group. Sign out and back in once to activate.'
                : '\n\nOne-time group setup is unavailable or already configured on this PC.'),
          });
          return [null, 'temporary', 'permanent'][answer.response];
        }).catch((err) => err.message);
        if (result !== 'Access request cancelled.')
          await dialog.showMessageBox(win, { type: 'info', message: result });
        return result;
      } finally {
        requesting = false;
      }
    }
    ipcMain.handle('serial-access', (event, path) => {
      if (
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        !event.senderFrame.url.startsWith(origin + '/') ||
        typeof path !== 'string'
      )
        throw Error('Request unavailable.');
      return setup(path);
    });
    const { RULE_PATH, scanDfuDevices, requestDfuAccess, monitorDfuDevices } = require('./dfu-access.cjs');
    const isMainOrigin = (event) =>
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame.url.startsWith(origin + '/');
    const publishDfuStatus = async () => {
      const status = await scanDfuDevices();
      if (!stopping && win && !win.isDestroyed()) {
        win.webContents.send('dfu-status-changed', status);
      }
      return status;
    };
    let dfuRequesting = false;
    async function runDfuAccess(targetArg, { throwOnError = true } = {}) {
      if (dfuRequesting || stopping || !win || win.isDestroyed()) {
        return 'DFU permission setup is already in progress.';
      }
      dfuRequesting = true;
      try {
        const result = await requestDfuAccess(targetArg, async (device, ruleInstalled, ruleState) => {
          const ruleLabel = ruleState === 'outdated' ? 'Update udev rule' : 'Install udev rule';
          const buttons = device ? ['Cancel', 'Until unplugged'] : ['Cancel'];
          if (!ruleInstalled) buttons.push(ruleLabel);
          const ruleDetail =
            ruleState === 'outdated'
              ? `\n\n${ruleLabel} replaces the legacy rule with narrowly scoped ${RULE_PATH} rules (exact supported USB IDs only, loaded before 73-seat-late.rules), reloads udev, and rescans automatically.`
              : !ruleInstalled
                ? `\n\n${ruleLabel} installs narrowly scoped ${RULE_PATH} rules for STM32 DFU (0483:DF11) and supported controllers only, reloads udev, and rescans automatically.`
                : '';
          const detail = device
            ? 'Device: ' + device.product + ' (' + device.vidPid.toUpperCase() + ') at ' + device.path +
              '.\n\nLinux detected this device, but lacks read/write permission. Administrator approval will be requested via your desktop prompt.' +
              '\n\nUntil unplugged grants temporary read/write access to this USB device node only.' +
              ruleDetail +
              '\n\nExisting serial port permissions and telemetry radio detection are not changed.'
            : (ruleState === 'outdated' ? 'Update ' : 'Install ') +
              RULE_PATH +
              ' to allow automatic desktop-user access to STM32 DFU (0483:DF11) and exact supported flight controller USB IDs. Administrator approval will be requested via your desktop prompt, rules will reload, and Aerovhyn will rescan automatically.\n\nUnrelated USB devices, serial port permissions, and telemetry radios are not modified.';
          const answer = await dialog.showMessageBox(win, {
            type: 'question',
            buttons,
            defaultId: 0,
            cancelId: 0,
            message: device
              ? 'Allow USB DFU access?'
              : ruleState === 'outdated'
                ? 'Update Linux DFU udev rules?'
                : 'Set up Linux DFU permissions?',
            detail,
          });
          if (answer.response === 0) return null;
          if (device && answer.response === 1) return 'temporary';
          return 'permanent';
        });
        await publishDfuStatus();
        if (result !== 'DFU access request cancelled.' && result !== 'DFU setup cancelled.') {
          await dialog.showMessageBox(win, { type: 'info', message: result });
        }
        return result;
      } catch (err) {
        await publishDfuStatus().catch(() => {});
        const message = err instanceof Error ? err.message : String(err);
        if (!stopping && win && !win.isDestroyed()) {
          await dialog.showMessageBox(win, { type: 'warning', message }).catch(() => {});
        }
        if (throwOnError) throw err;
        return message;
      } finally {
        dfuRequesting = false;
      }
    }
    linuxDfuAccess = {
      scanDfuDevices,
      publishDfuStatus,
      runDfuAccess,
      monitorDfuDevices,
      isBusy: () => dfuRequesting,
    };
    ipcMain.handle('dfu-status', (event) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      return scanDfuDevices();
    });
    ipcMain.handle('dfu-rescan', (event) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      return publishDfuStatus();
    });
    ipcMain.handle('dfu-access', (event, target) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      const targetArg =
        typeof target === 'string'
          ? target
          : target && typeof target === 'object'
            ? { path: typeof target.path === 'string' ? target.path : typeof target.instanceId === 'string' ? target.instanceId : undefined }
            : undefined;
      return runDfuAccess(targetArg);
    });
    const timer = setInterval(() => {
      if (!win?.isFocused()) return;
      void setup().catch((err) => {
        if (!stopping && prompted.size && !String(err.message).includes('fetch'))
          console.warn('USB setup:', err.message);
      });
    }, 4000);
    app.once('before-quit', () => clearInterval(timer));
  }
  win = new BrowserWindow({
    width: 1450,
    height: 900,
    backgroundColor: '#101114',
    autoHideMenuBar: true,
    show: !smoke,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.on('close', (event) => {
    if (!server?.updatingFirmware) return;
    event.preventDefault();
    dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: 'Firmware maintenance is in progress. Keep this window open until it finishes.',
    });
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (!smoke) {
    win.webContents.session.on('select-usb-device', async (event, details, select) => {
      event.preventDefault();
      const { frame, deviceList } = details;
      const allowed = () => !stopping && win && !win.isDestroyed() && frame &&
        frame === win.webContents.mainFrame && frame.url.startsWith(origin + '/');
      const devices = deviceList.filter(d => d.vendorId === 0x0483 && d.productId === 0xdf11);
      if (!allowed()) return select();
      if (devices.length === 0) {
        if (process.platform === 'linux' && linuxDfuAccess) {
          const status = await linuxDfuAccess.publishDfuStatus().catch(() => null);
          const denied = status?.devices?.find((d) => d.isDfu && d.needsSetup);
          if (denied) {
            const answer = await dialog.showMessageBox(win, {
              type: 'warning',
              buttons: ['Cancel', 'Set up DFU permissions'],
              defaultId: 1,
              cancelId: 0,
              message: `STM32 DFU device (${denied.vidPid.toUpperCase()}) is connected, but Linux permissions block access.`,
              detail: `Detected at ${denied.path}, but your account lacks read/write access. Click Set up DFU permissions to install narrowly scoped udev rules or grant temporary access for this device, reload rules, and rescan automatically.`,
            }).catch(() => null);
            if (answer?.response === 1 && allowed()) {
              await linuxDfuAccess.runDfuAccess({ path: denied.path }, { throwOnError: false });
            }
            return select();
          }
          await dialog.showMessageBox(win, {
            type: 'warning',
            message: 'No STM32 DFU device (0483:DF11) detected on USB.',
            detail: status?.ruleState === 'installed'
              ? 'Linux DFU udev rules are installed. Put the controller into DFU mode (hold BOOT while connecting USB), release BOOT, and retry.'
              : 'No matching DFU hardware was found on USB. Put the controller into DFU mode (hold BOOT while connecting USB). You can also click Set up DFU permissions ahead of time.',
          }).catch(() => null);
          return select();
        }
        await dialog.showMessageBox(win, {
          type: 'warning',
          message: 'No STM32 DFU device (0483:DF11) is visible to WebUSB.',
          detail: process.platform === 'win32'
            ? 'Ensure the controller is in DFU mode and bound to WinUSB (not STTub30 or missing driver Code 28). Use Set up DFU driver to inspect and repair.'
            : 'Ensure the controller is in DFU mode and udev/ACL permissions allow access to /dev/bus/usb.',
        }).catch(() => null);
        return select();
      }
      if (devices.length > 1) {
        await dialog.showMessageBox(win, {
          type: 'warning',
          message: 'Multiple STM32 DFU devices detected.',
          detail: 'Disconnect extra controllers so only one STM32 DFU (0483:DF11) device is connected before authorizing WebUSB access.',
        }).catch(() => null);
        return select();
      }
      if (process.platform === 'linux' && linuxDfuAccess) {
        const status = await linuxDfuAccess.publishDfuStatus().catch(() => null);
        const denied = status?.devices?.find(
          (d) => d.isDfu && d.needsSetup && (!devices[0].serialNumber || !d.serialNumber || d.serialNumber === devices[0].serialNumber),
        );
        if (denied) {
          const answer = await dialog.showMessageBox(win, {
            type: 'warning',
            buttons: ['Cancel', 'Set up DFU permissions'],
            defaultId: 1,
            cancelId: 0,
            message: `STM32 DFU device (${denied.vidPid.toUpperCase()}) requires Linux USB permissions.`,
            detail: `Detected at ${denied.path}, but read/write access is denied. Set up DFU permissions now to install narrowly scoped udev rules or grant temporary access for this session.`,
          }).catch(() => null);
          if (answer?.response === 1 && allowed()) {
            await linuxDfuAccess.runDfuAccess({ path: denied.path }, { throwOnError: false });
          }
          return select();
        }
      }
      if (!devices[0].serialNumber) {
        await dialog.showMessageBox(win, {
          type: 'warning',
          message: 'STM32 DFU device did not report a USB serial number.',
          detail: process.platform === 'win32'
            ? 'Check the USB cable, enter DFU mode again, and verify the device driver is WinUSB.'
            : 'Check the USB cable, enter DFU mode again, and verify Linux USB read/write permissions.',
        }).catch(() => null);
        return select();
      }
      const device = devices[0];
      const answer = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Cancel', 'Allow USB access'], defaultId: 0, cancelId: 0,
        message: 'Open this controller in DFU mode?',
        detail: 'USB serial ' + device.serialNumber + '. Access starts with reading the installed firmware. Writing requires a separate confirmation.',
      }).catch(() => null);
      select(answer?.response === 1 && allowed() ? device.deviceId : undefined);
    });
  }
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin + '/')) e.preventDefault();
  });
  if (smoke)
    win.webContents.on('console-message', (details) => {
      if (details.level === 'error') report(details.message);
    });
  await win.loadURL(origin + '/');
  if (linuxDfuAccess) {
    const dfuMonitor = linuxDfuAccess.monitorDfuDevices(win, {
      scan: linuxDfuAccess.scanDfuDevices,
      onStatus: (status) => {
        if (!stopping && win && !win.isDestroyed()) {
          win.webContents.send('dfu-status-changed', status);
        }
      },
      onNeedSetup: (device) => linuxDfuAccess.runDfuAccess({ path: device.path }, { throwOnError: false }),
      isBlocked: () => stopping || linuxDfuAccess.isBusy() || !!server?.updatingFirmware,
    });
    void dfuMonitor.poll().catch(() => {});
    app.once('before-quit', () => dfuMonitor.stop());
  }
  if (process.platform === 'win32') {
    const {
      monitorDrivers,
      monitorDfuDrivers,
      scanCommand,
      scanDfuCommand,
      checkDfuDriverStatus,
      setupDfuDriver,
      powershellRaw,
    } = require('./windows-driver.cjs');
    const isMainOrigin = (event) =>
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame.url.startsWith(origin + '/');
    const emitDfuStatus = (status) => {
      if (!stopping && win && !win.isDestroyed()) {
        win.webContents.send('dfu-status-changed', status);
      }
    };
    ipcMain.handle('dfu-status', (event) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      return checkDfuDriverStatus(powershellRaw);
    });
    ipcMain.handle('dfu-rescan', async (event) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      const status = await checkDfuDriverStatus(powershellRaw);
      emitDfuStatus(status);
      return status;
    });
    ipcMain.handle('dfu-access', async (event, target) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      const targetArg =
        target && typeof target === 'object'
          ? {
              vidPid: typeof target.vidPid === 'string' ? target.vidPid : undefined,
              instanceId: typeof target.instanceId === 'string' ? target.instanceId : undefined,
            }
          : {};
      const result = await setupDfuDriver(targetArg, {
        execute: powershellRaw,
        onStatus: emitDfuStatus,
        confirm: async (dev) => {
          const reason =
            dev.driverState === 'incompatible'
              ? `currently bound to incompatible driver "${dev.service || 'non-WinUSB'}"`
              : dev.driverState === 'missing'
                ? 'missing a Windows USB driver (Code 28)'
                : `reporting a driver signature error (Code ${dev.errorCode})`;
          const answer = await dialog.showMessageBox(win, {
            type: 'question',
            buttons: ['Cancel', 'Set up WinUSB driver'],
            defaultId: 0,
            cancelId: 0,
            message: `Set up WinUSB driver for ${dev.name} (${dev.vidPid.toUpperCase()})?`,
            detail:
              `Device instance: ${dev.instanceId}\n\n` +
              `WebUSB cannot access this device because it is ${reason}. ` +
              'Aerovhyn will check Windows Update for a trusted signed WinUSB driver for this exact device only, and ask for administrator approval only if installation is necessary. Existing serial and telemetry drivers will be preserved.',
          });
          return answer.response === 1;
        },
      });
      if (result.code !== 16) {
        await dialog.showMessageBox(win, { type: result.ok ? 'info' : 'warning', message: result.message });
      }
      return result.message;
    });
    const ids = [
      ...JSON.parse(fs.readFileSync(join(engineRoot, 'dist/api/flightUsbIds.json'), 'utf8')),
      '2dae:1017',
      '8836:1717', '8836:1718', // RadioLink CrossFlight and CrossRace
    ];
    if (smoke) {
      scanCommand(ids);
      scanDfuCommand();
      report('PASS driver catalog loaded');
    } else {
      monitorDrivers(win, dialog, ids);
      monitorDfuDrivers(win, dialog, powershellRaw, { onStatus: emitDfuStatus });
    }
  }
  if (smoke) {
    for (let i = 0; i < 40; i++) {
      if (await win.webContents.executeJavaScript(`!!document.querySelector('[title*="GCS-Engine Connected"]')`)) {
        report('PASS UI connected');
        return shutdown();
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw Error('UI connection timeout');
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) {
      win.restore();
      win.focus();
    }
  });
  app.on('before-quit', (e) => {
    if (!stopping) {
      e.preventDefault();
      if (server?.updatingFirmware) return;
      void shutdown();
    }
  });
  app.whenReady().then(start).catch(fail);
}
