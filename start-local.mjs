import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const windows = process.platform === 'win32';
if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Install Node.js 24 or newer, including npm.');
if (!windows) process.umask(0o077);
const env = process.env;
const base = windows
  ? env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  : env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
const state = join(base, 'aerovhyn-gcs');
mkdirSync(state, { recursive: true });
function run(cwd, exe, args) {
  const result = spawnSync(exe, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
for (const sub of ['GCS-Engine', 'frontend']) {
  const cwd = join(root, sub);
  const stamp = join(cwd, 'node_modules', '.gcs-host');
  const lock = createHash('sha256')
    .update(readFileSync(join(cwd, 'package-lock.json')))
    .digest('hex');
  const host = [process.platform, process.arch, process.versions.modules, lock].join('/');
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== host) {
    console.log('Preparing native dependencies for ' + sub + ' on ' + process.platform);
    if (windows) run(cwd, 'cmd.exe', ['/d', '/c', 'npm.cmd ci --include=dev --include=optional']);
    else run(cwd, 'npm', ['ci', '--include=dev', '--include=optional']);
    writeFileSync(stamp, host);
  }
}
run(join(root, 'GCS-Engine'), process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json']);
const token = env.GCS_API_TOKEN || randomBytes(32).toString('hex');
const origin = 'http://127.0.0.1:5173';
const backend = spawn(process.execPath, ['GCS-Engine/dist/api/server-main.js'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...env,
    GCS_API_TOKEN: token,
    GCS_HOST: '127.0.0.1',
    GCS_PORT: '48080',
    GCS_CORS_ORIGIN: origin,
    GCS_DB_PATH: env.GCS_DB_PATH || join(state, 'gcs.sqlite'),
    GCS_RECORDINGS_DIR: env.GCS_RECORDINGS_DIR || join(state, 'recordings'),
  },
});
const ui = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173', '--strictPort', '--open'],
  {
    cwd: join(root, 'frontend'),
    stdio: 'inherit',
    env: { ...env, VITE_GCS_API_TOKEN: token, VITE_GCS_API_URL: 'http://127.0.0.1:48080' },
  },
);
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of [backend, ui]) if (child.exitCode === null) child.kill();
}
for (const child of [backend, ui]) {
  child.once('exit', (code) => stop(code ?? 1));
  child.once('error', (error) => {
    console.error(error.message);
    stop(1);
  });
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => stop(0));
