import { listRadioLink, fetchRadioLink } from './radiolinkFirmware.js';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { z } from 'zod';
import { GcsError } from '../models/index.js';
import { parseFirmwareImage } from '../services/firmware-flash/index.js';
import {
  normalizeHistoricalReleaseMetadata,
  type NormalizedHistoricalRelease,
} from '../services/firmware-flash/catalog-history.js';
import { download, verifiedReleaseAsset } from './downloads.js';
import type { Release } from './manifest.js';
import px4 from './px4Targets.json' with { type: 'json' };

const maxImage = 8 * 1024 * 1024;
const request = z.strictObject({ stack: z.enum(['ardupilot', 'px4']), boardId: z.int().positive() });
const packageRequest = request.extend({ id: z.string().regex(/^[a-f0-9]{64}$/) });
const releaseKey = (r: Release) =>
  createHash('sha256')
    .update(JSON.stringify([r.boardId, r.url, r.version, r.git, r.sha256]))
    .digest('hex');
const cache = new Map<string, { expires: number; data: Promise<Release[]> }>();

async function ardupilot(): Promise<Array<Release & NormalizedHistoricalRelease>> {
  const bytes = await download('https://firmware.ardupilot.org/manifest.json.gz', 16 * 1024 * 1024);
  const worker = new Worker(
    new URL(import.meta.url.endsWith('.ts') ? './manifest.ts' : './manifest.js', import.meta.url),
    { workerData: { kind: 'ap-manifest', bytes } },
  );
  const entries = await new Promise<Release[]>((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(Error('Catalog worker stopped (' + code + ')')));
  });
  return entries.map((entry) => normalizeHistoricalReleaseMetadata(entry));
}
export function px4Releases(data: unknown): Array<Release & NormalizedHistoricalRelease> {
  const rows = z
    .array(
      z.object({
        tag_name: z.string(),
        draft: z.boolean(),
        prerelease: z.boolean(),
        published_at: z.string().nullish(),
        assets: z.array(z.object({ name: z.string(), size: z.number(), digest: z.string().nullish() })),
      }),
    )
    .parse(data);
  const stable = rows
    .filter((r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
    .sort((a, b) => b.tag_name.localeCompare(a.tag_name, 'en', { numeric: true }))[0];
  const results: Array<Release & NormalizedHistoricalRelease> = [];
  const mapping: Record<string, number> = px4.targets;
  for (const row of rows) {
    if (row.draft || !(row.prerelease ? /^v\d+\.\d+\.\d+-(beta|rc)\d+$/ : /^v\d+\.\d+\.\d+$/).test(row.tag_name))
      continue;
    for (const asset of row.assets) {
      const file = asset.name,
        boardId = mapping[file];
      if (
        !Number.isSafeInteger(boardId) ||
        !boardId ||
        !asset.digest?.match(/^sha256:[a-f0-9]{64}$/) ||
        asset.size <= 0 ||
        asset.size > maxImage
      )
        continue;
      const model = file.replace(/_default\.px4$/, '');
      const publishedMs = row.published_at ? Date.parse(row.published_at) : NaN;
      results.push(
        normalizeHistoricalReleaseMetadata({
          stack: 'px4',
          boardId,
          model,
          family: 'PX4',
          file,
          version: row.tag_name,
          ...(Number.isFinite(publishedMs) ? { publishedAtMs: publishedMs } : {}),
          channel: row.prerelease ? 'Beta' : row === stable ? 'Stable' : 'Previous',
          sha256: asset.digest.slice(7),
          bytes: asset.size,
          url: 'https://github.com/PX4/PX4-Autopilot/releases/download/' + row.tag_name + '/' + file,
        }),
      );
    }
  }
  for (const [file, boardId] of Object.entries(mapping)) {
    results.push(
      normalizeHistoricalReleaseMetadata({
        stack: 'px4',
        boardId,
        model: file.replace(/_default\.px4$/, ''),
        family: 'PX4',
        file,
        version: 'main',
        channel: 'Development',
        url: 'https://px4-travis.s3.amazonaws.com/Firmware/master/' + file,
      }),
    );
  }
  return results;
}
async function px4Index() {
  const bytes = await download(
    'https://api.github.com/repos/PX4/PX4-Autopilot/releases?per_page=15',
    20 * 1024 * 1024,
  );
  return px4Releases(JSON.parse(bytes.toString()));
}
export async function listUnverifiedPx4OlderTags(): Promise<Array<{ tag: string; assetCount: number; reason: string }>> {
  const bytes = await download(
    'https://api.github.com/repos/PX4/PX4-Autopilot/releases?per_page=15',
    20 * 1024 * 1024,
  );
  const rows = z
    .array(
      z.object({
        tag_name: z.string(),
        draft: z.boolean(),
        prerelease: z.boolean(),
        assets: z.array(z.object({ name: z.string(), digest: z.string().nullish() })),
      }),
    )
    .parse(JSON.parse(bytes.toString()));
  return rows
    .filter((r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
    .flatMap((r) => {
      const px4Assets = r.assets.filter((a) => a.name.endsWith('_default.px4'));
      const missingDigest = px4Assets.some((a) => !a.digest?.match(/^sha256:[a-f0-9]{64}$/));
      return missingDigest
        ? [{
            tag: r.tag_name,
            assetCount: px4Assets.length,
            reason: 'GitHub release does not publish SHA-256 digests for these legacy assets; use local verified .px4 inspection.',
          }]
        : [];
    });
}
async function catalog(stack: Release['stack']) {
  const current = cache.get(stack);
  if (current && current.expires > Date.now()) return current.data;
  const data = stack === 'ardupilot' ? ardupilot() : px4Index();
  cache.set(stack, { expires: Date.now() + 15 * 60_000, data });
  try {
    return await data;
  } catch (e) {
    if (cache.get(stack)?.data === data) cache.delete(stack);
    throw new GcsError(
      'UNSUPPORTED',
      'Firmware catalog unavailable. Check your connection or use a local file. ' +
        (e instanceof Error ? e.message : ''),
    );
  }
}
export async function listFirmware(body: unknown) {
  if (body && typeof body === 'object' && 'stack' in body && body.stack === 'radiolink') {
    return {
      releases: listRadioLink(body).releases.map((entry) => {
        const { stack: _stack, ...normalized } = normalizeHistoricalReleaseMetadata({
          ...entry,
          stack: 'ardupilot',
        });
        return normalized;
      }),
    };
  }
  const { stack, boardId, refresh } = request.extend({ refresh: z.boolean().optional() }).parse(body);
  const existing = cache.get(stack);
  if (refresh && existing && existing.expires - Date.now() < 14 * 60000) cache.delete(stack);
  const entries = (await catalog(stack)).filter((r) => r.boardId === boardId);
  return {
    releases: entries.map((entry) => {
      const normalized = normalizeHistoricalReleaseMetadata(entry);
      const { model, family, channel, version, size, publishedAtMs, isDowngrade, downgradeWarning } = normalized;
      return {
        model,
        family,
        channel,
        version,
        size,
        id: releaseKey(entry),
        ...(publishedAtMs !== undefined ? { publishedAtMs } : {}),
        isDowngrade,
        downgradeWarning,
      };
    }),
  };
}

/** Resolve the exact catalog firmware version for one downloaded package digest. */
export async function resolveArdupilotVersionBySha(boardId: number, sha256: string): Promise<string | undefined> {
  const entries = (await catalog('ardupilot')).filter((r) => r.boardId === boardId);
  return entries.find((r) => r.sha256?.toLowerCase() === sha256.toLowerCase())?.version;
}

export function validatePackage(entry: Release, bytes: Buffer) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (entry.sha256 && sha256 !== entry.sha256)
    throw new GcsError('VALIDATION_ERROR', 'Publisher checksum mismatch');
  const image = parseFirmwareImage(bytes);
  const metadata = JSON.parse(bytes.toString());
  if (
    image.boardId !== entry.boardId ||
    image.format !== (entry.stack === 'px4' ? 'px4' : 'apj') ||
    (entry.size && entry.size !== image.imageSize)
  )
    throw new GcsError(
      'VALIDATION_ERROR',
      'Firmware does not match the board or catalog. Refresh before continuing.',
    );
  if (entry.stack === 'ardupilot') {
    if (metadata.summary && metadata.summary !== entry.model && metadata.summary !== entry.model + '-heli')
      throw new GcsError('VALIDATION_ERROR', 'Board variant differs from the selected package');
    if (
      entry.git &&
      (!/^[0-9a-f]{7,40}$/i.test(metadata.git_identity) || !entry.git.startsWith(metadata.git_identity))
    )
      throw new GcsError('VALIDATION_ERROR', 'Firmware revision changed. Refresh the catalog before continuing.');
  }
  return {
    sha256,
    integrity: entry.sha256
      ? 'Publisher SHA-256 verified'
      : entry.git
        ? 'Official HTTPS · build revision checked'
        : 'Official HTTPS · package checked',
    base64: bytes.toString('base64'),
    boardId: image.boardId,
    imageSize: image.imageSize,
    version: entry.version,
    model: entry.model,
    stack: entry.stack,
    channel: entry.channel,
    family: entry.family,
  };
}
export async function fetchFirmware(body: unknown) {
  if (body && typeof body === 'object' && 'stack' in body && body.stack === 'radiolink') return fetchRadioLink(body);
  const { stack, boardId, id } = packageRequest.parse(body);
  const item = (await catalog(stack)).find((r) => r.boardId === boardId && releaseKey(r) === id);
  if (!item) throw new GcsError('CONFLICT', 'Release unavailable for this board. Reload the catalog.');
  const bytes =
    item.stack === 'px4' && item.sha256
      ? Buffer.from(
          (
            await verifiedReleaseAsset(
              item.version,
              { file: item.file!, bytes: item.bytes!, sha256: item.sha256 },
              boardId,
            )
          ).base64,
          'base64',
        )
      : await download(item.url, maxImage);
  try {
    return validatePackage(item, bytes);
  } catch (e) {
    cache.delete(stack);
    throw e;
  }
}
