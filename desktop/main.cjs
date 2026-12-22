const { app, BrowserWindow, dialog, ipcMain, protocol, net } = require('electron');
const { join, resolve, sep } = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const smoke = process.argv.includes('--smoke-test');
const origin = 'gcs://app';
if (smoke) app.setPath('userData', fs.mkdtempSync(join(app.getPath('temp'), 'aerovhyn-smoke-')));
protocol.registerSchemesAsPrivileged([
  { scheme: 'gcs', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
let server,
  engine,
  win,
  stopping = false;
function report(value) {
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
  if (smoke) require(join(process.resourcesPath, 'engine/node_modules/serialport'));
  const base = app.getPath('userData');
  const { createGcsEngine, LocalApiServer } = await import(
    pathToFileURL(join(process.resourcesPath, 'engine/dist/index.js')).href
  );
  const token = randomBytes(32).toString('hex');
  const gcs = createGcsEngine({
    dbPath: join(base, 'gcs.sqlite'),
    recordingsDir: join(base, 'recordings'),
    security: {
      allowFlightControlCommands: !smoke && process.env.GCS_ALLOW_FLIGHT_CONTROL === 'true',
      allowBenchOutputs: !smoke && process.env.GCS_ALLOW_BENCH_OUTPUTS === 'true',
    },
  });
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
  const ui = join(__dirname, 'ui');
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
      e.returnValue = { token, baseUrl: 'http://127.0.0.1:' + port };
    else e.returnValue = null;
  });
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
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin + '/')) e.preventDefault();
  });
  if (smoke)
    win.webContents.on('console-message', (details) => {
      if (details.level === 'error') report(details.message);
    });
  await win.loadURL(origin + '/');
  if (smoke) {
    for (let i = 0; i < 40; i++) {
      if (
        await win.webContents.executeJavaScript(`!!document.querySelector('[title*="GCS-Engine Connected"]')`)
      ) {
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
      void shutdown();
    }
  });
  app.whenReady().then(start).catch(fail);
}
