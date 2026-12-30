import { z } from 'zod';
import { createHash } from 'node:crypto';
import { GcsError } from '../models/index.js';
import { download, githubFirmwareAsset } from './downloads.js';
import {
  blockedRecoveryBoards,
  hardwareDbSummary,
  inavTargetIdentity,
  recoveryImage,
  recoveryImages,
  recoverySelection,
} from '../services/firmware-flash/dfu-recovery.js';

const repos = { betaflight: 'betaflight/betaflight', inav: 'iNavFlight/inav' } as const;
const selection = z.strictObject({
  stack: z.enum(['betaflight', 'inav']),
  target: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/),
});
const assetRequest = selection.extend({ sha256: z.string().regex(/^[a-f0-9]{64}$/) });
const index = z.array(z.object({
  tag_name: z.string(), draft: z.boolean(), prerelease: z.boolean(),
  assets: z.array(z.object({ name: z.string(), size: z.int(), digest: z.string().nullish() })),
}));
type Stack = keyof typeof repos;
interface Release {
  version: string;
  target: string;
  mcu?: string;
  file: string;
  sha256: string;
  bytes: number;
  /** INAV MSP board identifier from the reviewed hardware catalog, when recorded. */
  boardIdentifier?: string;
  /** Manufacturer display name from the reviewed hardware catalog. */
  manufacturer?: string;
}

// Only stable, target-specific artifacts. A processor-only image does not identify a board.
function parseReleases(stack: Stack, data: unknown) {
  const items: Release[] = [];
  for (const row of index.parse(data)) {
    const version = row.tag_name;
    if (row.draft || row.prerelease || !/^\d+\.\d+\.\d+$/.test(version)) continue;
    const prefix = stack + '_' + version + '_';
    for (const { name, size, digest } of row.assets) {
      if (!name.startsWith(prefix) || !name.endsWith('.hex') || size <= 0 || size > 6 * 1024 * 1024 ||
          !digest?.match(/^sha256:[\da-f]{64}$/)) continue;
      const board = name.slice(prefix.length, -4);
      const bf = /^(STM32F[47]\d\d)_([A-Z0-9][A-Z0-9_-]{2,63})$/.exec(board);
      const target = stack === 'betaflight' ? bf?.[2] : board.toUpperCase();
      if (!target || !/^[A-Za-z0-9_-]+$/.test(board) || !/^[A-Z0-9][A-Z0-9_-]{2,63}$/.test(target)) continue;
      // INAV identity (board identifier + manufacturer) from the reviewed hardware
      // catalog, threaded through selection → install → post-reboot MSP verification.
      const inavIdentity = stack === 'inav' ? inavTargetIdentity(target) : {};
      items.push({
        version, target, file: name, bytes: size, sha256: digest.slice(7), mcu: bf?.[1],
        ...inavIdentity,
      });
    }
  }
  return items;
}

const cache = new Map<Stack, { expires: number; entries: Promise<Release[]> }>();
async function catalog(stack: Stack) {
  const hit = cache.get(stack);
  if (hit && hit.expires > Date.now()) return hit.entries;
  const url = 'https://api.github.com/repos/' + repos[stack] + '/releases?per_page=8';
  const entries = download(url, 16 * 1024 * 1024).then(bytes => parseReleases(stack, JSON.parse(bytes.toString())));
  cache.set(stack, { expires: Date.now() + 900000, entries });
  try {
    return await entries;
  } catch (err) {
    if (cache.get(stack)?.entries === entries) cache.delete(stack);
    throw err;
  }
}

export async function fpvFirmware(body: unknown, fetchPackage: boolean) {
  // Independent of the live release window. The catalog and local-file checks work offline.
  if (body && typeof body === 'object' && 'recovery' in body) {
    if (!fetchPackage) {
      z.strictObject({ recovery: z.literal(true) }).parse(body);
      return {
        profiles: recoveryImages,
        blockedBoards: blockedRecoveryBoards,
        summary: hardwareDbSummary,
      };
    }
    const { recovery } = z.strictObject({ recovery: recoverySelection }).parse(body);
    const image = recoveryImage(recovery);
    if (image.stack === 'ardupilot') {
      const url = 'https://firmware.ardupilot.org/' + image.family + '/stable-' +
        image.version + '/' + image.target + '/' + image.file;
      const bytes = await download(url, image.bytes);
      if (bytes.length !== image.bytes || createHash('sha256').update(bytes).digest('hex') !== image.sha256)
        throw new GcsError('CONFLICT', 'ArduPilot recovery package differs from the reviewed release.');
      return { ...image, base64: bytes.toString('base64') };
    }
    return fetchImage(image.stack, image);
  }
  const request = fetchPackage ? assetRequest.parse(body) : selection.parse(body);
  const { stack, target } = request;
  const releases = (await catalog(stack)).filter(r => r.target === target);
  if (!('sha256' in request)) return { releases };
  const release = releases.find(r => r.sha256 === request.sha256);
  if (!release) throw new GcsError('CONFLICT', 'Refresh releases and choose a matching target.');
  return fetchImage(stack, release);
}

async function fetchImage(stack: Stack, release: Release) {
  const url = 'https://github.com/' + repos[stack] + '/releases/download/' + release.version + '/' + release.file;
  const bytes = await githubFirmwareAsset(url, release);
  return { ...release, base64: bytes.toString('base64') };
}
