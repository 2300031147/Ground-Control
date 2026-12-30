import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Exercise the actual build tools with their resolved dependencies, even on a warm cache.
const desktop = createRequire(new URL('../desktop/package.json', import.meta.url));
const builder = createRequire(desktop.resolve('app-builder-lib'));
const rebuild = createRequire(desktop.resolve('@electron/rebuild'));

test('desktop tool archives support both file and streaming extraction', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'gcs-tools-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const archive = join(root, 'tools.tar.gz');
  await mkdir(join(root, 'tools'));
  await writeFile(join(root, 'tools', 'node.h'), 'test header');
  await builder('tar').create({ cwd: root, file: archive, gzip: true }, ['tools']);

  const { extractArchive } = builder('./util/electronGet');
  await extractArchive(archive, join(root, 'builder'));
  assert.equal(await readFile(join(root, 'builder', 'node.h'), 'utf8'), 'test header');

  // Run node-gyp's download path against a disposable local header distribution.
  const version = '24.0.0';
  const files = new Map([
    [`node-v${version}-headers.tar.gz`, await readFile(archive)],
    [`win-${process.arch}/node.lib`, Buffer.from('test library')],
  ]);
  const sums = Array.from(files, ([file, data]) =>
    createHash('sha256').update(data).digest('hex') + '  ' + file,
  ).join('\n');
  files.set('SHASUMS256.txt', Buffer.from(sums + '\n'));
  const server = createServer((req, res) => {
    const body = files.get(req.url.slice(`/v${version}/`.length));
    res.writeHead(body ? 200 : 404).end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const gyp = rebuild('node-gyp')();
  gyp.devDir = join(root, 'headers');
  gyp.opts = { 'dist-url': 'http://127.0.0.1:' + server.address().port, noproxy: '127.0.0.1' };
  await gyp.commands.install([version]);
  assert.equal(await readFile(join(gyp.devDir, version, 'node.h'), 'utf8'), 'test header');
});

test('frontend, engine and desktop share one version in manifests and lockfiles', async () => {
  const root = new URL('..', import.meta.url);
  const versionOf = async (file) => JSON.parse(await readFile(new URL(file, root), 'utf8')).version;
  const lockVersionOf = async (file) =>
    JSON.parse(await readFile(new URL(file, root), 'utf8')).packages[''].version;
  const versions = [];
  for (const dir of ['frontend', 'GCS-Engine', 'desktop']) {
    versions.push(await versionOf(`${dir}/package.json`));
    versions.push(await lockVersionOf(`${dir}/package-lock.json`));
  }
  assert.equal(new Set(versions).size, 1, `package versions differ: ${versions.join(', ')}`);
});

test('desktop engine filters include runtime files and exclude maps and declarations', () => {
  const { FileMatcher } = builder('./fileMatcher');
  const root = join(tmpdir(), 'stage');
  const filter = new FileMatcher(root, 'engine', (s) => s, [
    '**/*', '!**/*.map', '!**/*.d.ts',
  ]).createFilter();
  const file = { isDirectory: () => false };
  for (const name of ['index.js', 'index.js.map', 'index.d.ts', 'bindings.node']) {
    assert.equal(filter(join(root, 'dist', name), file), /\.(js|node)$/.test(name), name);
  }
});
