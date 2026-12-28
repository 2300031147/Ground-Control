// Derive board IDs from the publisher's default firmware packages. This table
// narrows the picker only. Every installation rechecks the downloaded image.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const release = await fetch('https://api.github.com/repos/PX4/PX4-Autopilot/releases/latest').then((r) =>
  r.json(),
);
const files = release.assets.filter(a => /_default\.px4$/i.test(a.name));
for (const asset of files) {
  if (!/^[a-z0-9_-]{1,96}_default\.px4$/i.test(asset.name) ||
      !/^sha256:[0-9a-f]{64}$/.test(asset.digest) || !(asset.size > 0 && asset.size <= 8388608))
    throw Error('Invalid default firmware metadata for ' + asset.name);
}
const expected = files.length;
console.log(release.tag_name, files.length);
const targets = new Map();
async function next() {
  for (let asset; (asset = files.pop()); ) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(
          'https://github.com/PX4/PX4-Autopilot/releases/download/' + release.tag_name + '/' + asset.name,
          { signal: AbortSignal.timeout(24000) },
        );
        if (!response.ok) throw Error(response.statusText);
        const bytes = Buffer.from(await response.arrayBuffer());
        if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== asset.digest)
          throw Error('digest mismatch');
        const data = JSON.parse(bytes.toString());
        if (!Number.isSafeInteger(data.board_id) || data.board_id <= 0) throw Error('invalid board');
        targets.set(asset.name, data.board_id);
        break;
      } catch (e) {
        if (attempt === 2) console.warn(asset.name, e.message);
      }
    }
  }
}
await Promise.all(Array.from({ length: 5 }, next));
if (!targets.size || targets.size !== expected)
  throw Error('Incomplete PX4 target refresh. Kept the previous catalog.');
console.log('Verified', targets.size);
await writeFile(
  new URL('../GCS-Engine/src/api/px4Targets.json', import.meta.url),
  JSON.stringify({ release: release.tag_name, targets: Object.fromEntries([...targets].sort()) }, null, 2) + '\n',
);
