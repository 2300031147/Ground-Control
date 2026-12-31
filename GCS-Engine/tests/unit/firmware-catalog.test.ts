import { expect, it, vi } from 'vitest';
import { deflateSync, gzipSync } from 'node:zlib';
import { parseManifest } from '../../src/api/manifest.js';
import { listFirmware, px4Releases, validatePackage } from '../../src/api/firmwareCatalog.js';

const ap = {
  board_id: 7101,
  platform: 'NewBoard',
  format: 'apj',
  'mav-firmware-version-type': 'OFFICIAL',
  'mav-firmware-version': '4.7.1',
  'git-sha': 'aabbccdd11',
  url: 'https://firmware.ardupilot.org/Copter/stable/NewBoard/arducopter.apj',
};
it('offers official live, beta, previous and development images even for unbundled boards', () => {
  const rows = [
    ap,
    ...[
      ['beta', 'BETA'],
      ['latest', 'DEV'],
      ['stable-4.7.1', 'STABLE-4.7.1'],
    ].map(([path, type]) => ({
      ...ap,
      url: ap.url.replace('/stable/', '/' + path + '/'),
      'mav-firmware-version-type': type,
    })),
    { ...ap, platform: 'NewBoard-bdshot', url: ap.url.replace('NewBoard', 'NewBoard-bdshot') },
    { ...ap, platform: 'NewBoard-SimOnHardware', url: ap.url.replace('NewBoard', 'NewBoard-SimOnHardware') },
    { ...ap, url: ap.url.replace('.org/', '.org.example.com/') },
    { ...ap, url: ap.url.replace('NewBoard', 'Unrelated') },
    { ...ap, url: ap.url.replace('https', 'http') },
    { ...ap, format: 'elf' },
  ];
  const items = parseManifest(gzipSync(JSON.stringify({ firmware: rows })));
  expect(items.map((i) => i.channel)).toEqual(['Stable', 'Beta', 'Development', 'Previous', 'Stable']);
  expect(items.at(-1)?.model).toBe('NewBoard-bdshot');
});
it('checks board, revision, variant, and publisher checksum independently', () => {
  const entry = parseManifest(Buffer.from(JSON.stringify({ firmware: [ap] })))[0]!;
  const bytes = Buffer.from(
    JSON.stringify({
      magic: 'APJFWv1',
      git_identity: 'aabbccdd',
      board_id: 7101,
      image: deflateSync('flight').toString('base64'),
      summary: 'NewBoard',
    }),
  );
  expect(validatePackage(entry, bytes).imageSize).toBe(6);
  expect(() => validatePackage({ ...entry, model: 'NewBoard-bdshot' }, bytes)).toThrow(/variant/);
  expect(() => validatePackage({ ...entry, boardId: 99 }, bytes)).toThrow(/board/);
  expect(() => validatePackage({ ...entry, sha256: '1'.repeat(64) }, bytes)).toThrow(/checksum/);
  expect(() => validatePackage({ ...entry, git: 'ccccdddd' }, bytes)).toThrow(/revision/);
});
it('maps publisher-verified PX4 assets by board ID and drops unverified files', () => {
  const resource = {
    draft: false,
    prerelease: false,
    tag_name: 'v1.17.0',
    assets: [
      { name: 'cuav_nora_default.px4', size: 100, digest: 'sha256:' + 'a'.repeat(64) },
      { name: 'px4_fmu-v6c_default.px4', size: 200 },
    ],
  };
  const items = px4Releases([
    resource,
    { ...resource, tag_name: 'v1.18.0' },
    { ...resource, prerelease: true, tag_name: 'v1.18.1-rc1' },
  ]);
  expect(items.filter((r) => r.channel !== 'Development').map((r) => [r.boardId, r.channel])).toEqual([
    [1009, 'Previous'],
    [1009, 'Stable'],
    [1009, 'Beta'],
  ]);
  expect(items.some((r) => r.channel === 'Development' && r.boardId === 56)).toBe(true);
});

it('preserves publisher filename case when resolving RadioLink PIX6', () => {
  const file = 'radiolink_PIX6_default.px4';
  const release = px4Releases([{ tag_name:'v1.18.0', draft:false, prerelease:false,
    assets:[{name:file, size:1795366, digest:'sha256:'+'1'.repeat(64)}]}]);
  expect(release.find(x=>x.channel==='Stable')).toMatchObject({
    file, boardId:1410, model:'radiolink_PIX6', url:'https://github.com/PX4/PX4-Autopilot/releases/download/v1.18.0/'+file,
  });
});

it('carries upstream publication dates for PX4 releases and omits invalid or non-positive ones', () => {
  const items = px4Releases([
    {
      tag_name: 'v1.18.0', draft: false, prerelease: false, published_at: '2026-05-01T12:00:00Z',
      assets: [{ name: 'px4_fmu-v6x_default.px4', size: 1000, digest: 'sha256:' + 'a'.repeat(64) }],
    },
    {
      tag_name: 'v1.17.0', draft: false, prerelease: false, published_at: 'not-a-date',
      assets: [{ name: 'px4_fmu-v6x_default.px4', size: 1000, digest: 'sha256:' + 'b'.repeat(64) }],
    },
    {
      tag_name: 'v1.16.0', draft: false, prerelease: false, published_at: '1970-01-01T00:00:00Z',
      assets: [{ name: 'px4_fmu-v6x_default.px4', size: 1000, digest: 'sha256:' + 'c'.repeat(64) }],
    },
    {
      tag_name: 'v1.15.0', draft: false, prerelease: false, published_at: '1969-12-31T23:59:59Z',
      assets: [{ name: 'px4_fmu-v6x_default.px4', size: 1000, digest: 'sha256:' + 'd'.repeat(64) }],
    },
    {
      tag_name: 'v1.18.1-rc1', draft: false, prerelease: true,
      assets: [{ name: 'px4_fmu-v6x_default.px4', size: 1000, digest: 'sha256:' + 'e'.repeat(64) }],
    },
  ]);
  const byVersion = (v: string) => items.find((r) => r.version === v && r.boardId === 53);
  expect(byVersion('v1.18.0')?.publishedAtMs).toBe(Date.parse('2026-05-01T12:00:00Z'));
  expect(byVersion('v1.18.0')?.isDowngrade).toBe(false);
  expect(byVersion('v1.18.0')?.downgradeWarning).toBeNull();

  for (const v of ['v1.17.0', 'v1.16.0', 'v1.15.0']) {
    const entry = byVersion(v)!;
    expect(entry.publishedAtMs).toBeUndefined();
    expect('publishedAtMs' in entry).toBe(false);
    expect(entry.isDowngrade).toBe(true);
    expect(entry.downgradeWarning).toMatch(/older than the reviewed px4 release/i);
  }

  const beta = byVersion('v1.18.1-rc1')!;
  expect('publishedAtMs' in beta).toBe(false);
  expect(beta.isDowngrade).toBe(false);
  expect(beta.downgradeWarning).toMatch(/Beta firmware/i);

  const dev = byVersion('main')!;
  expect('publishedAtMs' in dev).toBe(false);
  expect(dev.isDowngrade).toBe(false);
  expect(dev.downgradeWarning).toMatch(/Development firmware/i);
});

it('uniformly normalizes historical metadata across listFirmware for ArduPilot, PX4, and RadioLink legacy', async () => {
  const rl = await listFirmware({ stack: 'radiolink', boardId: 3, model: 'CrossFlight' });
  const currentRl = rl.releases.find((r) => r.version === '4.7.3')!;
  const legacyRl = rl.releases.find((r) => r.legacy === true)!;
  expect('publishedAtMs' in currentRl).toBe(false);
  expect(currentRl.isDowngrade).toBe(false);
  expect(currentRl.downgradeWarning).toBeNull();
  expect('publishedAtMs' in legacyRl).toBe(false);
  expect(legacyRl.isDowngrade).toBe(true);
  expect(legacyRl.downgradeWarning).toMatch(/legacy ardupilot release/i);

  const gz = gzipSync(
    JSON.stringify({
      firmware: [
        { ...ap, board_id: 7201, 'mav-firmware-version': '4.7.3' },
        {
          ...ap,
          board_id: 7201,
          url: ap.url.replace('/stable/', '/stable-4.5.0/'),
          'mav-firmware-version-type': 'STABLE-4.5.0',
          'mav-firmware-version': '4.5.0',
        },
      ],
    }),
  );
  const px4Body = JSON.stringify([
    {
      tag_name: 'v1.18.0',
      draft: false,
      prerelease: false,
      published_at: '2026-06-01T00:00:00Z',
      assets: [{ name: 'px4_fmu-v6x_default.px4', size: 1000, digest: 'sha256:' + '1'.repeat(64) }],
    },
    {
      tag_name: 'v1.17.0',
      draft: false,
      prerelease: false,
      published_at: '1970-01-01T00:00:00Z',
      assets: [{ name: 'px4_fmu-v6x_default.px4', size: 1000, digest: 'sha256:' + '2'.repeat(64) }],
    },
  ]);

  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('ardupilot.org')) {
      return new Response(gz, { status: 200, headers: { 'content-type': 'application/gzip' } });
    }
    return new Response(px4Body, { status: 200, headers: { 'content-type': 'application/json' } });
  });
  try {
    const apList = await listFirmware({ stack: 'ardupilot', boardId: 7201, refresh: true });
    const apStable = apList.releases.find((r) => r.version === '4.7.3')!;
    const apOld = apList.releases.find((r) => r.version === '4.5.0')!;
    expect('publishedAtMs' in apStable).toBe(false);
    expect(apStable.isDowngrade).toBe(false);
    expect(apStable.downgradeWarning).toBeNull();
    expect('publishedAtMs' in apOld).toBe(false);
    expect(apOld.isDowngrade).toBe(true);
    expect(apOld.downgradeWarning).toMatch(/older than the reviewed ardupilot release/i);

    const px4List = await listFirmware({ stack: 'px4', boardId: 53, refresh: true });
    const px4Stable = px4List.releases.find((r) => r.version === 'v1.18.0')!;
    const px4Old = px4List.releases.find((r) => r.version === 'v1.17.0')!;
    expect(px4Stable.publishedAtMs).toBe(Date.parse('2026-06-01T00:00:00Z'));
    expect(px4Stable.isDowngrade).toBe(false);
    expect(px4Stable.downgradeWarning).toBeNull();
    expect('publishedAtMs' in px4Old).toBe(false);
    expect(px4Old.isDowngrade).toBe(true);
    expect(px4Old.downgradeWarning).toMatch(/older than the reviewed px4 release/i);
  } finally {
    fetchSpy.mockRestore();
  }
});
