// Build a clean source snapshot from project directories, including local changes.
// No reference trees, recordings, environment overrides or dependency directories.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  lstatSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const requireFrontend = createRequire(join(root, 'frontend/package.json'));
const { zipSync, unzipSync } = requireFrontend('fflate');
const artifacts = join(root, 'desktop/artifacts');
const read = (file) => readFileSync(join(root, file));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const version = JSON.parse(read('desktop/package.json')).version;
const prefix = 'Aerovhyn-GCS-';
const builds = ['linux-x64.AppImage', 'source.zip', 'windows-x64.exe'].map((suffix) => ({
  file: suffix === 'source.zip' ? prefix + version + '-' + suffix : prefix + suffix,
  alias: suffix === 'source.zip' ? '../../Aerovhyn-GCS.zip' : prefix + suffix,
}));
const projectFiles = {
  '': '.env.example .gitignore START-HERE.md docker-compose.yml start-docker-windows.cmd start-local.cmd start-local.mjs start-local.sh',
  'GCS-Engine': '.dockerignore .gitignore AGENTS.md Dockerfile README.md tsconfig.json',
  frontend:
    '.dockerignore Dockerfile QGC-GAPS.md index.html nginx.conf tsconfig.json tsconfig.tests.json vite.config.ts',
  desktop:
    '.gitignore README.md afterPack.cjs build.mjs compose.windows.yml dfu-access.cjs dfu-access.test.cjs docker-dev.mjs electron-builder.yml icon.png icon.svg main.cjs preload.cjs serial-access.cjs serial-access.test.cjs windows-driver.cjs windows-driver.ps1 windows-driver.test.cjs windows-driver.test.ps1',
};
const trees = [
  '.github/workflows',
  'scripts',
  'frontend/src',
  'frontend/test',
  'frontend/e2e',
  ...[
    'src',
    'benchmarks',
    'docs',
    'licenses',
    'sbom',
    'scripts',
    'simulations',
    'tests',
    'third-party/mavlink',
  ].map((name) => 'GCS-Engine/' + name),
];

function* walk(dir) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = posix.join(dir, entry.name);
    if (entry.name.startsWith('.') || ['node_modules', 'dist', 'artifacts', 'stage'].includes(entry.name))
      continue;
    if (entry.isDirectory()) yield* walk(path);
    else if (
      entry.isFile() &&
      /(?:\.(?:[cm]?js|mts|ts|tsx|json|css|sh|md|txt|xml|yml|yaml|svg|png)|\/COPYING)$/.test(path)
    )
      yield path;
  }
}
function sources() {
  const keys = Object.entries(projectFiles).flatMap(([dir, names]) =>
    names.split(' ').map((name) => posix.join(dir, name)),
  );
  for (const dir of ['desktop', 'frontend', 'GCS-Engine']) {
    const pkg = dir + '/package.json',
      lock = dir + '/package-lock.json';
    assert.equal(JSON.parse(read(pkg)).version, version, dir + ' version differs');
    assert.equal(JSON.parse(read(lock)).packages[''].version, version, dir + ' lock version differs');
    keys.push(pkg, lock);
  }
  for (const tree of trees) keys.push(...walk(tree));
  return Object.fromEntries(
    keys.sort().map((path) => {
      assert(lstatSync(join(root, path)).isFile(), path);
      return ['Aerovhyn-GCS/' + path, read(path)];
    }),
  );
}

export function snapshot() {
  const entries = Object.entries(sources()).map(([path, bytes]) => [
    path,
    [
      bytes,
      {
        os: 3,
        attrs: (/\.sh$/.test(path) ? 0o100755 : 0o100644) << 16,
      },
    ],
  ]);
  return zipSync(Object.fromEntries(entries), { level: 6 });
}

function checkZip(bytes) {
  const archive = unzipSync(bytes),
    current = sources();
  assert.deepEqual(Object.keys(archive).sort(), Object.keys(current).sort(), 'Source inventory changed');
  for (const [path, source] of Object.entries(current))
    assert(source.equals(archive[path]), 'File changed during build: ' + path);
  console.log('Verified', Object.keys(current).length, 'source files');
}

function replace(path, write) {
  const temp = path + '.' + process.pid + '.tmp';
  try {
    write(temp);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

function manifest(alias) {
  return builds
    .map((b) => {
      const name = alias ? b.alias : b.file;
      return sha(join(artifacts, name)) + '  ' + name + '\n';
    })
    .join('');
}
function verify() {
  checkZip(readFileSync(join(artifacts, builds[1].file)));
  for (const b of builds)
    assert.equal(sha(join(artifacts, b.file)), sha(join(artifacts, b.alias)), b.alias + ' is stale');
  for (const alias of [true, false]) {
    const path = join(artifacts, alias ? 'SHA256SUMS.txt' : 'SHA256SUMS-' + version + '.txt');
    assert.equal(readFileSync(path, 'utf8'), manifest(alias), path + ' is stale');
  }
  console.log('Release', version, 'checksums and aliases verified');
}
export function publish(bytes) {
  checkZip(bytes);
  const renderer = (dir) => sha(join(artifacts, dir, 'resources/app.asar'));
  assert.equal(renderer('linux-unpacked'), renderer('win-unpacked'), 'Renderer archives differ');
  for (const dir of ['linux-unpacked', 'win-unpacked']) {
    const base = join(artifacts, dir, 'resources/engine');
    assert.equal(JSON.parse(readFileSync(join(base, 'package.json'))).version, version);
    for (const f of readdirSync(join(root, 'GCS-Engine/dist'), { recursive: true }).filter((n) =>
      /\.(?:js|json)$/.test(n),
    )) {
      assert.equal(sha(join(base, 'dist', f)), sha(join(root, 'GCS-Engine/dist', f)), f);
    }
  }
  replace(join(artifacts, builds[1].file), (temp) => writeFileSync(temp, bytes));
  const hashes = manifest(false);
  for (const { alias, file } of builds) {
    if (alias === file) continue;
    replace(join(artifacts, alias), (temp) => {
      copyFileSync(join(artifacts, file), temp);
      if (file.endsWith('.AppImage')) chmodSync(temp, 0o755);
    });
  }
  replace(join(artifacts, 'SHA256SUMS-' + version + '.txt'), (temp) => writeFileSync(temp, hashes));
  replace(join(artifacts, 'SHA256SUMS.txt'), (temp) => writeFileSync(temp, manifest(true)));
  verify();
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) verify();
