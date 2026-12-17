import fs from 'node:fs';
import path from 'node:path';

interface PkgMeta {
  name: string;
  version: string;
  license: string;
  path: string;
  devOnly: boolean;
}

const ALLOWED_RUNTIME_LICENSES = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'Unlicense',
  'CC0-1.0',
  '0BSD',
]);

const PROHIBITED_SUBSTRINGS = ['GPL', 'AGPL', 'LGPL'];

function readJson(filePath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

function main(): void {
  const root = process.cwd();
  const lockPath = path.join(root, 'package-lock.json');
  const pkgPath = path.join(root, 'package.json');
  if (!fs.existsSync(lockPath) || !fs.existsSync(pkgPath)) {
    throw new Error('Missing package.json or package-lock.json');
  }

  const rootPkg = readJson(pkgPath);
  const lock = readJson(lockPath);
  const packages = (lock.packages ?? {}) as Record<string, Record<string, unknown>>;

  const entries: PkgMeta[] = [];
  const violations: string[] = [];

  for (const [pkgKey, meta] of Object.entries(packages)) {
    if (pkgKey === '') continue;
    const name = (meta.name as string | undefined) ?? pkgKey.replace(/^node_modules\//, '');
    const version = (meta.version as string | undefined) ?? '0.0.0';
    const license = (meta.license as string | undefined) ?? 'UNKNOWN';
    const devOnly = Boolean(meta.dev);

    entries.push({ name, version, license, path: pkgKey, devOnly });

    const upper = license.toUpperCase();
    if (!devOnly) {
      if (PROHIBITED_SUBSTRINGS.some((bad) => upper.includes(bad))) {
        violations.push(`Prohibited runtime license for ${name}@${version}: ${license}`);
      } else if (!ALLOWED_RUNTIME_LICENSES.has(license)) {
        violations.push(`Unapproved runtime license for ${name}@${version}: ${license}`);
      }
    }
  }

  const sbom = {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      component: {
        type: 'application',
        name: String(rootPkg.name ?? 'gcs-engine'),
        version: String(rootPkg.version ?? '0.1.0'),
        licenses: [{ license: { name: String(rootPkg.license ?? 'PROPRIETARY') } }],
      },
    },
    components: entries.map((e) => ({
      type: 'library',
      name: e.name,
      version: e.version,
      scope: e.devOnly ? 'excluded' : 'required',
      licenses: [{ license: { id: e.license } }],
    })),
  };

  fs.mkdirSync(path.join(root, 'sbom'), { recursive: true });
  fs.writeFileSync(path.join(root, 'sbom', 'sbom.cdx.json'), JSON.stringify(sbom, null, 2) + '\n');

  const runtimeEntries = entries.filter((e) => !e.devOnly).sort((a, b) => a.name.localeCompare(b.name));
  const noticeLines = [
    'GCS-Engine Third-Party Software Notices',
    '=======================================',
    '',
    'This product includes the following third-party permissive runtime dependencies:',
    ...runtimeEntries.map((e) => `- ${e.name}@${e.version} (${e.license})`),
    '',
    'MAVLink protocol XML definitions & component metadata schemas:',
    '- mavlink/mavlink commit ef5e12c9bdff60818a8852897ec794ef698ea630 (see licenses/MAVLINK-COPYING.txt)',
    '',
  ];
  fs.mkdirSync(path.join(root, 'licenses'), { recursive: true });
  fs.writeFileSync(path.join(root, 'licenses', 'NOTICE.txt'), noticeLines.join('\n'));

  const runtimeCount = entries.filter((e) => !e.devOnly).length;
  const devCount = entries.filter((e) => e.devOnly).length;
  console.log(`Audited ${entries.length} packages (${runtimeCount} runtime, ${devCount} dev).`);
  console.log(`SBOM written to sbom/sbom.cdx.json`);

  if (violations.length > 0) {
    console.error('License violations found:');
    for (const v of violations) console.error('  -', v);
    process.exitCode = 1;
  } else {
    console.log('License audit PASSED: zero prohibited or unapproved runtime dependencies.');
  }
}

main();
