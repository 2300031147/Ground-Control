import { gunzipSync } from 'node:zlib';
import { parentPort, workerData } from 'node:worker_threads';

export interface Release {
  boardId: number;
  stack: 'ardupilot' | 'px4';
  model: string;
  family: string;
  channel: 'Stable' | 'Previous' | 'Beta' | 'Development';
  version: string;
  url: string;
  sha256?: string;
  git?: string;
  size?: number;
  bytes?: number;
  file?: string;
  /** Publication timestamp when the upstream catalog provides one (never synthesized). */
  publishedAtMs?: number;
}
const families: Record<string, string> = {
  arducopter: 'Copter',
  arduplane: 'Plane',
  ardurover: 'Rover',
  ardusub: 'Sub',
  'arducopter-heli': 'Helicopter',
  antennatracker: 'AntennaTracker',
  blimp: 'Blimp',
};
export function parseManifest(buffer: Uint8Array): Release[] {
  const bytes =
    buffer[0] === 31 ? gunzipSync(buffer, { maxOutputLength: 160 * 1024 * 1024 }) : Buffer.from(buffer);
  const data = JSON.parse(bytes.toString());
  if (!Array.isArray(data.firmware)) throw Error('Invalid ArduPilot catalog');
  const results: Release[] = [];
  for (const entry of data.firmware) {
    if (entry?.format !== 'apj' || !Number.isSafeInteger(entry.board_id) || entry.board_id <= 0) continue;
    const model = entry.platform;
    if (typeof model !== 'string' || !/^[\w-]+$/.test(model) || /simonhardware|sitl/i.test(model)) continue;
    const match =
      /^https:\/\/firmware\.ardupilot\.org\/(Copter|Plane|Rover|Sub|AntennaTracker|Blimp)\/(stable(?:-\d+\.\d+\.\d+)?|beta|latest)\/([\w-]+)\/([\w-]+)\.apj$/.exec(
        entry.url,
      );
    if (!match) continue;
    const [, dir, track, folder, basename] = match;
    const family = families[basename!];
    if (
      !family ||
      (family === 'Helicopter'
        ? dir !== 'Copter' || folder !== model + '-heli'
        : dir !== family || folder !== model)
    )
      continue;
    const version = entry['mav-firmware-version-str'] || entry['mav-firmware-version'];
    if (typeof version !== 'string' || !/^v?\d+\.\d+\.\d+[\w.\-]*$/i.test(version)) continue;
    const channel =
      track === 'stable' ? 'Stable' : track === 'latest' ? 'Development' : track === 'beta' ? 'Beta' : 'Previous';
    const expected =
      channel === 'Stable'
        ? 'OFFICIAL'
        : channel === 'Development'
          ? 'DEV'
          : channel === 'Beta'
            ? 'BETA'
            : track!.toUpperCase();
    if (entry['mav-firmware-version-type'] !== expected) continue;
    if (entry.sha256 != null && !/^[a-f0-9]{64}$/i.test(entry.sha256)) continue;
    results.push({
      stack: 'ardupilot',
      boardId: entry.board_id,
      model,
      family,
      version: version.replace(/^v/i, ''),
      channel,
      url: entry.url,
      git: typeof entry['git-sha'] === 'string' ? entry['git-sha'] : undefined,
      size: typeof entry.image_size === 'number' ? entry.image_size : undefined,
      sha256: entry.sha256?.toLowerCase(),
    });
  }
  if (!results.length) throw Error('No usable firmware in ArduPilot catalog');
  return results;
}
// Parse the large upstream index away from the telemetry event loop.
if (parentPort && workerData?.kind === 'ap-manifest') parentPort.postMessage(parseManifest(workerData.bytes));
