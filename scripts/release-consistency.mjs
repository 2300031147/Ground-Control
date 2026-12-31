#!/usr/bin/env node
/**
 * Source ZIP / release consistency tooling (Task 120).
 *
 * Generates a release manifest (version, source revision, included
 * modules, per-file SHA-256 integrity) from the current git tree, and
 * checks an existing source archive (default: Aerovhyn-GCS.zip) against
 * the tracked source set: excluded content (node_modules, credentials,
 * reference repositories, previous builds, generated output) must not
 * be present, and key source roots must be included.
 *
 * This tool never builds, commits, pushes or publishes anything.
 *
 * Usage:
 *   node scripts/release-consistency.mjs manifest [--out release-manifest.json]
 *   node scripts/release-consistency.mjs check [--zip Aerovhyn-GCS.zip]
 *   node scripts/release-consistency.mjs sync [--zip Aerovhyn-GCS.zip]
 * Exit code: 0 = consistent, 1 = problems found (check mode).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] ?? 'check';
const opt = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const EXCLUDED_PREFIXES = [
  'node_modules/',
  '.git/',
  'mavlink-master/',
  'MissionPlanner-master/',
  'qgroundcontrol-master/',
  'frontend/dist/',
  'GCS-Engine/dist/',
  'desktop/artifacts/',
  'desktop/stage/',
  'desktop/node_modules/',
];
const EXCLUDED_FILES = new Set(['.env', '.env.local', 'Aerovhyn-GCS.zip']);
const EXCLUDED_SUFFIXES = ['.zip', '.sqlite', '.key', '.pem'];

function isExcluded(path) {
  if (EXCLUDED_FILES.has(path)) return true;
  if (EXCLUDED_PREFIXES.some((p) => path.startsWith(p) || path.includes('/' + p))) return true;
  if (EXCLUDED_SUFFIXES.some((s) => path.endsWith(s))) return true;
  return /(^|\/)(\.env[^/]*)$/.test(path) && !path.endsWith('.example');
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function trackedFiles() {
  return git(['ls-files']).split('\n').filter(Boolean).filter((f) => !isExcluded(f));
}

function sha256File(rel) {
  return createHash('sha256').update(readFileSync(join(root, rel))).digest('hex');
}

function buildManifest() {
  const pkg = JSON.parse(readFileSync(join(root, 'frontend/package.json'), 'utf8'));
  const revision = git(['rev-parse', 'HEAD']);
  const dirty = git(['status', '--porcelain']).length > 0;
  const files = trackedFiles().map((rel) => ({ path: rel, sha256: sha256File(rel) }));
  const modules = [...new Set(files.map((f) => f.path.split('/')[0]))].sort();
  return {
    application: 'Aerovhyn GCS',
    version: pkg.version,
    sourceRevision: revision,
    workingTreeDirty: dirty,
    generatedAt: new Date().toISOString(),
    platformIndependence: 'source manifest; Windows EXE / Linux AppImage builds must be generated from this revision by the desktop pipeline',
    includedModules: modules,
    excluded: { prefixes: EXCLUDED_PREFIXES, files: [...EXCLUDED_FILES], suffixes: EXCLUDED_SUFFIXES },
    fileCount: files.length,
    files,
  };
}

function zipHashes(zipPath) {
  const script = `
import hashlib, json, sys, zipfile
out = {}
with zipfile.ZipFile(sys.argv[1]) as zf:
  for info in zf.infolist():
    if info.is_dir():
      continue
    out[info.filename] = hashlib.sha256(zf.read(info.filename)).hexdigest()
print(json.dumps(out))
`;
  const raw = execFileSync('python3', ['-c', script, zipPath], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(raw);
}

function check({ fromSync = false } = {}) {
  const problems = [];
  const zipPath = opt('zip', 'Aerovhyn-GCS.zip');
  const revision = git(['rev-parse', 'HEAD']);
  const dirtyFiles = git(['status', '--porcelain']).split('\n').filter(Boolean);
  if (dirtyFiles.length && !fromSync)
    problems.push(
      `Working tree is dirty (${dirtyFiles.length} entries); an archive built now would differ from HEAD ${revision.slice(0, 8)}. Commit or stash before packaging.`,
    );
  if (!existsSync(join(root, zipPath))) {
    problems.push(`Archive ${zipPath} not found; nothing to check.`);
  } else {
    const archiveMap = zipHashes(join(root, zipPath));
    const entries = Object.keys(archiveMap);
    const bad = entries.filter(isExcluded);
    // Reference repos / previous zips often appear under a top-level folder.
    const nestedBad = entries.filter((e) => /(^|\/)(node_modules|mavlink-master|MissionPlanner-master|qgroundcontrol-master)\//.test(e));
    for (const e of [...new Set([...bad, ...nestedBad])].slice(0, 10))
      problems.push(`Archive contains excluded content: ${e}`);
    const requiredRoots = ['frontend/src/', 'GCS-Engine/src/', 'desktop/main.cjs'];
    for (const r of requiredRoots)
      if (!entries.some((e) => e.includes(r)))
        problems.push(`Archive is missing required source root: ${r}`);
    const normalized = new Map();
    for (const [entry, hash] of Object.entries(archiveMap)) {
      normalized.set(entry, hash);
      const stripped = entry.replace(/^[^/]+\//, '');
      if (!normalized.has(stripped)) normalized.set(stripped, hash);
    }
    const tracked = trackedFiles();
    const missing = [];
    const mismatched = [];
    for (const rel of tracked) {
      const zipHash = normalized.get(rel);
      if (!zipHash) {
        missing.push(rel);
      } else if (existsSync(join(root, rel)) && zipHash !== sha256File(rel)) {
        mismatched.push(rel);
      }
    }
    if (missing.length > 0)
      problems.push(`Archive is missing ${missing.length} tracked file(s) (first: ${missing.slice(0, 5).join(', ')}).`);
    if (mismatched.length > 0)
      problems.push(`Archive has ${mismatched.length} file(s) whose SHA-256 differs from the working tree (first: ${mismatched.slice(0, 5).join(', ')}).`);
    console.log(`Archive ${zipPath}: ${entries.length} entries, ${tracked.length} tracked source files, ${missing.length} missing, ${mismatched.length} mismatched, HEAD ${revision.slice(0, 12)}`);
  }
  if (problems.length) {
    console.log('RELEASE CONSISTENCY PROBLEMS:');
    for (const p of problems) console.log(' - ' + p);
    process.exit(1);
  }
  if (dirtyFiles.length && fromSync)
    console.log(
      `Note: archive was synced from a dirty working tree (${dirtyFiles.length} entries) at HEAD ${revision.slice(0, 8)}; rebuild from a clean commit for a release.`,
    );
  console.log('Release consistency check passed.');
}

function syncArchive() {
  const zipPath = opt('zip', 'Aerovhyn-GCS.zip');
  const tracked = trackedFiles();
  const script = `
import json, os, sys, zipfile
root, rels, out = sys.argv[1], json.loads(sys.argv[2]), sys.argv[3]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zf:
  for rel in rels:
    info = zipfile.ZipInfo('Aerovhyn-GCS/' + rel)
    info.external_attr = (0o100755 if rel.endswith('.sh') else 0o100644) << 16
    with open(os.path.join(root, rel), 'rb') as f:
      zf.writestr(info, f.read())
`;
  execFileSync('python3', ['-c', script, root, JSON.stringify(tracked), join(root, zipPath)], { cwd: root });
  console.log(`Synced ${zipPath}: ${tracked.length} tracked source files at HEAD ${git(['rev-parse', 'HEAD']).slice(0, 12)}.`);
  check({ fromSync: true });
}

if (mode === 'manifest') {
  const out = opt('out', 'release-manifest.json');
  const manifest = buildManifest();
  writeFileSync(isAbsolute(out) ? out : join(root, out), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${out}: version ${manifest.version}, revision ${manifest.sourceRevision.slice(0, 12)}, ${manifest.fileCount} files, dirty=${manifest.workingTreeDirty}`);
} else if (mode === 'check') {
  check();
} else if (mode === 'sync') {
  syncArchive();
} else {
  console.error(`Unknown mode: ${mode} (expected manifest|check|sync)`);
  process.exit(2);
}
