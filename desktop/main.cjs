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
    const { scanDfuDevices, requestDfuAccess } = require('./dfu-access.cjs');
    const isMainOrigin = (event) =>
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame.url.startsWith(origin + '/');
    ipcMain.handle('dfu-status', (event) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      return scanDfuDevices();
    });
    ipcMain.handle('dfu-access', async (event, targetPath) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      const pathArg = typeof targetPath === 'string' ? targetPath : undefined;
      const result = await requestDfuAccess(pathArg, async (device, ruleInstalled) => {
        const buttons = device ? ['Cancel', 'Until unplugged'] : ['Cancel'];
        if (!ruleInstalled) buttons.push('Install udev rule');
        const detail = device
          ? 'Device: ' + device.product + ' (' + device.vidPid.toUpperCase() + ') at ' + device.path +
            '.\n\nUntil unplugged grants temporary read/write access to this USB device node only.' +
            (!ruleInstalled ? '\n\nInstall udev rule adds /etc/udev/rules.d/99-aerovhyn-dfu.rules so DFU and bootloader devices open automatically without prompts.' : '')
          : 'Install /etc/udev/rules.d/99-aerovhyn-dfu.rules to allow automatic user access to STM32 DFU (0483:DF11) and supported flight controller bootloaders.';
        const answer = await dialog.showMessageBox(win, {
          type: 'question',
          buttons,
          defaultId: 0,
          cancelId: 0,
          message: device ? 'Allow USB DFU access?' : 'Set up Linux DFU permissions?',
          detail,
        });
        if (answer.response === 0) return null;
        if (device && answer.response === 1) return 'temporary';
        return 'permanent';
      });
      await dialog.showMessageBox(win, { type: 'info', message: result });
      return result;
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
      if (!allowed() || devices.length !== 1 || !devices[0].serialNumber) return select();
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
  if (process.platform === 'win32') {
    const {
      monitorDrivers,
      scanCommand,
      checkDfuDriverStatus,
      installDfuCommand,
      dfuMessages,
    } = require('./windows-driver.cjs');
    const { execFile } = require('node:child_process');
    const { promisify } = require('node:util');
    const runPs = async (command) => {
      const exe = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const result = await promisify(execFile)(exe, ['-NoProfile', '-NonInteractive', '-Command', command], {
        windowsHide: true,
      });
      return result.stdout.trim();
    };
    const isMainOrigin = (event) =>
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame.url.startsWith(origin + '/');
    ipcMain.handle('dfu-status', (event) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      return checkDfuDriverStatus(runPs);
    });
    ipcMain.handle('dfu-access', async (event) => {
      if (!isMainOrigin(event)) throw Error('Request unavailable.');
      const status = await checkDfuDriverStatus(runPs);
      if (!status.needsSetup) return 'STM32 DFU (0483:DF11) WinUSB driver is ready or no DFU device is connected.';
      const answer = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Cancel', 'Install WinUSB driver'],
        defaultId: 0,
        cancelId: 0,
        message: 'Set up Windows WinUSB driver for STM32 DFU (0483:DF11)?',
        detail:
          'WebUSB DFU requires the WinUSB driver on 0483:DF11. Windows will request administrator approval to check Windows Update and rescan PnP devices. If no unattended match is found, guided Zadig instructions will be shown.',
      });
      if (answer.response !== 1) return 'DFU driver setup cancelled.';
      const code = await runPs(installDfuCommand('0483:df11')).catch(() => '15');
      const message = dfuMessages[code] || dfuMessages[15];
      await dialog.showMessageBox(win, { type: code === '0' ? 'info' : 'warning', message });
      return message;
    });
    const ids = [
      ...JSON.parse(fs.readFileSync(join(engineRoot, 'dist/api/flightUsbIds.json'), 'utf8')),
      '2dae:1017',
      '8836:1717', '8836:1718', // RadioLink CrossFlight and CrossRace
    ];
    if (smoke) {
      scanCommand(ids);
      report('PASS driver catalog loaded');
    } else monitorDrivers(win, dialog, ids);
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
