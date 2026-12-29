import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createGcsEngine, LocalApiServer } from '../GCS-Engine/dist/index.js';

const origin = 'http://127.0.0.1:5174';
const composeFile = fileURLToPath(new URL('./compose.windows.yml', import.meta.url));

// The browser speaks directly to the host API. Docker only serves the UI.
// Keep native serial discovery and the database outside the Linux VM.
export async function startHost({ smoke = false } = {}) {
  const token = randomBytes(32).toString('hex');
  const gcs = createGcsEngine({
    dbPath: smoke ? ':memory:' : fileURLToPath(new URL('../GCS-Engine/data/windows-dev.sqlite', import.meta.url)),
    recordingsDir: fileURLToPath(new URL('../GCS-Engine/recordings/windows-dev', import.meta.url)),
    security: { allowFlightControlCommands: false, allowBenchOutputs: false },
    logLevel: 'warn',
  });
  const server = new LocalApiServer(gcs, { host: '127.0.0.1', port: 0, allowCorsOrigin: origin, authToken: token });
  async function stop() {
    await server.stop();
    await gcs.engine.stop();
  }
  try {
    await gcs.engine.start();
    if (smoke) {
      gcs.connections.listSerialDevices = async () => [];
      gcs.storage.getConnection()
        .prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
        .run('usb.discovery', 'false', Date.now());
    }
    const { port } = await server.start();
    return {
      env: { VITE_GCS_API_URL: 'http://127.0.0.1:' + port, VITE_GCS_API_TOKEN: token },
      stop,
      installing: () => server.updatingFirmware,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

function compose(env, args) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['compose', '-f', composeFile, ...args], {
      env: { ...process.env, ...env }, stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(Error('Docker Compose failed. Check Docker Desktop and port 5174.')));
  });
}

export async function runDockerDev({ smoke }) {
  const host = await startHost({ smoke });
  const exit = Promise.withResolvers();
  const signal = () => {
    if (host.installing()) console.warn('Firmware update in progress. Keep the terminal open.');
    else exit.resolve();
  };
  process.on('SIGINT', signal);
  process.on('SIGTERM', signal);
  try {
    await compose(host.env, ['up', '--build', '--detach', '--wait']);
    if (smoke) {
      const ui = await fetch(origin, { signal: AbortSignal.timeout(5000) });
      const api = await fetch(host.env.VITE_GCS_API_URL + '/api/usb', {
        headers: { Authorization: 'Bearer ' + host.env.VITE_GCS_API_TOKEN },
      });
      if (!ui.ok || !api.ok || (await api.json()).enabled) throw Error('Development startup check failed');
      console.log('PASS Docker frontend and host USB API ready');
    } else {
      console.log('Open ' + origin + ' on this computer. USB scanning runs on the host. Press Ctrl+C to stop.');
      if (process.platform === 'win32') {
        const browser = spawn('explorer.exe', [origin], { stdio: 'ignore', windowsHide: true });
        browser.on('error', () => console.warn('Open the development address in your browser.'));
        browser.unref();
      }
      await exit.promise;
    }
  } finally {
    process.off('SIGINT', signal);
    process.off('SIGTERM', signal);
    await host.stop();
    await compose(host.env, ['down']);
  }
}
