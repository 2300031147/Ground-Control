import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const windows = process.platform === 'win32';
if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Install Node.js 24 or newer, including npm.');
if (!windows) process.umask(0o077);
const desktop = join(root, 'desktop');
const smoke = process.argv.includes('--smoke-test');
const dockerDev = process.argv.includes('--docker');
delete process.env.ELECTRON_RUN_AS_NODE;
function run(cwd, exe, args) {
  const result = spawnSync(exe, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
if (dockerDev) {
  console.log('Checking Docker Desktop. Start it in Linux container mode before continuing.');
  run(root, 'docker', ['compose', 'version']);
  run(root, 'docker', ['info', '--format', '{{.ServerVersion}}']);
}
for (const sub of dockerDev ? ['GCS-Engine'] : ['GCS-Engine', 'frontend', 'desktop']) {
  const cwd = join(root, sub);
  const stamp = join(cwd, 'node_modules', '.gcs-host');
  const lock = createHash('sha256')
    .update(readFileSync(join(cwd, 'package-lock.json')))
    .digest('hex');
  const host = [process.platform, process.arch, process.versions.modules, lock].join('/');
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== host) {
    console.log('Preparing native dependencies for ' + sub + ' on ' + process.platform);
    const install = ['ci', '--include=dev', '--include=optional', '--ignore-scripts', '--no-audit'];
    if (windows) run(cwd, 'cmd.exe', ['/d', '/c', 'npm.cmd ' + install.join(' ')]);
    else run(cwd, 'npm', install);
    writeFileSync(stamp, host);
  }
}
run(join(root, 'GCS-Engine'), process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json']);
if (dockerDev) {
  const { runDockerDev } = await import('./desktop/docker-dev.mjs');
  await runDockerDev({ smoke });
} else {
  run(join(root, 'frontend'), process.execPath, ['node_modules/vite/bin/vite.js', 'build']);
  const requireDesktop = createRequire(join(desktop, 'package.json'));
  const electron = requireDesktop('electron');
  console.log('Starting Aerovhyn GCS in Electron');
  run(desktop, electron, ['.', ...(smoke ? ['--smoke-test'] : [])]);
}
