// Rebuild the offline hardware index from official stable APJ metadata only.
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
const source = 'https://firmware.ardupilot.org/manifest.json.gz';
const bytes = process.argv[2]
  ? await readFile(process.argv[2])
  : Buffer.from(await (await fetch(source, { signal: AbortSignal.timeout(45000) })).arrayBuffer());
const { firmware } = JSON.parse(gunzipSync(bytes, { maxOutputLength: 160 * 1024 * 1024 }));
const targets = new Map();
const files = {
  arducopter: 'Copter',
  arduplane: 'Plane',
  ardurover: 'Rover',
  ardusub: 'Sub',
  antennatracker: 'AntennaTracker',
  'arducopter-heli': 'Helicopter',
};
for (const row of firmware) {
  const { platform: name, board_id: id, url } = row;
  if (
    row.format !== 'apj' ||
    row['mav-firmware-version-type'] !== 'OFFICIAL' ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !/^[a-z0-9_-]+$/i.test(name) ||
    /simonhardware/i.test(name)
  )
    continue;
  const match = url.match(/^https:\/\/firmware\.ardupilot\.org\/(\w+)\/stable\/([\w-]+)\/([\w-]+)\.apj$/);
  if (!match) continue;
  const family = files[match[3]];
  if (
    !family ||
    match[1] !== (family === 'Helicopter' ? 'Copter' : family) ||
    match[2] !== name + (family === 'Helicopter' ? '-heli' : '')
  )
    continue;
  const key = id + ':' + name;
  const board = targets.get(key) ?? { id, name, usb: [], families: [] };
  board.families.push(family);
  for (const pair of row.USBID ?? []) {
    const usb = pair.toLowerCase().replaceAll('0x', '').replace('/', ':');
    if (/^[a-f0-9]{4}:[a-f0-9]{4}$/.test(usb) && !board.usb.includes(usb)) board.usb.push(usb);
  }
  targets.set(key, board);
}
const boards = [...targets.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
if (boards.length < 100) throw Error('Incomplete manifest');
const pairs = [...new Set(boards.flatMap((b) => b.usb))].sort();
await writeFile(
  new URL('../frontend/src/planning/firmwareBoards.json', import.meta.url),
  JSON.stringify({ source, boards }) + '\n',
);
await writeFile(new URL('../GCS-Engine/src/api/flightUsbIds.json', import.meta.url), JSON.stringify(pairs) + '\n');
console.log(boards.length, 'targets,', pairs.length, 'USB IDs');
