import { snapshot, publish } from '../scripts/release.mjs';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
function npm(cwd, ...args) {
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, stdio: 'inherit' });
}
const archive = snapshot();
for (const project of ['../frontend', '../GCS-Engine']) npm(project, 'run', 'build');
rmSync('stage', { recursive: true, force: true });
mkdirSync('stage');
for (const file of ['package.json', 'package-lock.json', 'dist']) {
  cpSync('../GCS-Engine/' + file, 'stage/' + file, { recursive: true });
}
npm('stage', 'ci', '--omit=dev', '--ignore-scripts', '--no-audit');
npm('.', 'exec', '--', 'electron-builder', '--linux', 'AppImage', '--win', 'portable', '--x64');
publish(archive);
