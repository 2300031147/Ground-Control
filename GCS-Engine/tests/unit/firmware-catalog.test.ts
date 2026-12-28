import { expect, it } from 'vitest';
import { deflateSync, gzipSync } from 'node:zlib';
import { parseManifest } from '../../src/api/manifest.js';
import { px4Releases, validatePackage } from '../../src/api/firmwareCatalog.js';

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
