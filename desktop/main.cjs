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
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin + '/')) e.preventDefault();
  });
  if (smoke)
    win.webContents.on('console-message', (details) => {
      if (details.level === 'error') report(details.message);
    });
  await win.loadURL(origin + '/');
  if (process.platform === 'win32') {
    const { monitorDrivers, scanCommand } = require('./windows-driver.cjs');
    const ids = [
      ...JSON.parse(fs.readFileSync(join(engineRoot, 'dist/api/flightUsbIds.json'), 'utf8')),
      '2dae:1017',
      '8836:1717', // RadioLink CrossFlight family, outside the ArduPilot manifest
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
