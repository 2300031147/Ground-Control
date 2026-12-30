import { z } from 'zod';
import { GcsError } from '../models/index.js';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

// Fixed upstreams only. No credentials, redirects or user-specified URLs.
export async function download(url: string, limit: number, form?: URLSearchParams) {
  const result = await fetch(url, {
    ...(form ? { method: 'POST', body: form } : {}),
    headers: { 'User-Agent': 'AerovhynGCS/0.1 (manual route and firmware downloads)' },
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  });
  if (!result.ok || !result.body)
    throw new GcsError('UNSUPPORTED', 'Download unavailable (' + result.status + ')');
  let size = 0;
  const parts: Uint8Array[] = [];
  for await (const chunk of result.body) {
    size += chunk.length;
    if (size > limit) throw new GcsError('VALIDATION_ERROR', 'Download exceeds size limit');
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
export async function terrainTile(body: unknown) {
  const { key } = z.strictObject({ key: z.string().regex(/^[NS][0-8]\d[EW](?:0\d\d|1[0-7]\d|180)$/) }).parse(body);
  const url = 'https://s3.amazonaws.com/elevation-tiles-prod/skadi/' + key.slice(0, 3) + '/' + key + '.hgt.gz';
  const bytes = await download(url, 27000000);
  const size = gunzipSync(bytes, { maxOutputLength: 3601 * 3601 * 2 }).length;
  if (size !== 3601 * 3601 * 2 && size !== 1201 * 1201 * 2)
    throw new GcsError('VALIDATION_ERROR', 'Bad HGT dimensions');
  return { url, base64: bytes.toString('base64') };
}
const images = {
  AntennaTracker: 'antennatracker',
  Helicopter: 'arducopter-heli',
  Copter: 'arducopter',
  Plane: 'arduplane',
  Rover: 'ardurover',
  Sub: 'ardusub',
};
export async function stableImage(body: unknown) {
  const { family, board, boardId, version } = z
    .strictObject({
      version: z
        .string()
        .regex(/^\d+\.\d+\.\d+$/)
        .optional(),
      family: z.enum(['Copter', 'Plane', 'Rover', 'Sub', 'Helicopter', 'AntennaTracker']),
      board: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
      boardId: z.int().positive(),
    })
    .parse(body);
  const url =
    'https://firmware.ardupilot.org/' +
    (family === 'Helicopter' ? 'Copter' : family) +
    '/stable' +
    (version ? '-' + version : '') +
    '/' +
    board +
    (family === 'Helicopter' ? '-heli' : '') +
    '/' +
    images[family] +
    '.apj';
  const bytes = await download(url, 8 * 1024 * 1024);
  const image = z
    .object({
      board_id: z.int(),
      image: z.string().min(1),
      description: z.string().optional(),
      summary: z.string().optional(),
    })
    .parse(JSON.parse(bytes.toString()));
  if (image.board_id !== boardId)
    throw new GcsError('VALIDATION_ERROR', 'Image board ID ' + image.board_id + ' differs from requested board');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  // Resolve the exact firmware version even for "latest stable" requests:
  // prefer the version embedded in the APJ description/summary, then the
  // reviewed catalog entry matching this exact package digest.
  const embedded = [image.description, image.summary]
    .map((s) => s?.match(/(\d+\.\d+\.\d+)/)?.[1])
    .find((v) => v !== undefined);
  let resolvedVersion = version ?? embedded;
  if (!resolvedVersion) {
    const { resolveArdupilotVersionBySha } = await import('./firmwareCatalog.js');
    resolvedVersion = await resolveArdupilotVersionBySha(boardId, sha256);
  }
  if (!resolvedVersion) {
    throw new GcsError(
      'VALIDATION_ERROR',
      'Could not resolve the exact firmware version of the latest stable package; specify a version explicitly.',
    );
  }
  return {
    url,
    boardId,
    version: resolvedVersion,
    family,
    sha256,
    base64: bytes.toString('base64'),
  };
}

const px4Asset = z.string().regex(/^[a-z0-9_-]{1,96}_default\.px4$/i);
const px4Tag = z.string().regex(/^v\d+\.\d+\.\d+$/);
export function px4Catalog(data: unknown, pin?: { file: string; sha256: string }) {
  const release = z
    .object({
      draft: z.literal(false),
      prerelease: z.literal(false),
      tag_name: px4Tag,
      assets: z.array(z.object({ name: z.string(), digest: z.string().nullish(), size: z.int() })),
    })
    .parse(data);
  // Legacy release assets may lack a provider digest. Never override a published digest.
  const images = release.assets
    .map((asset) => {
      if (!pin || asset.name !== pin.file) return asset;
      const digest = 'sha256:' + pin.sha256;
      if (asset.digest != null && asset.digest !== digest)
        throw new GcsError('VALIDATION_ERROR', 'Pinned digest differs from release');
      return { ...asset, digest };
    })
    .flatMap((asset) =>
      px4Asset.safeParse(asset.name).success &&
      asset.size > 0 &&
      asset.size <= 8 * 1024 * 1024 &&
      asset.digest?.match(/^sha256:[a-f0-9]{64}$/)
        ? [{ file: asset.name, sha256: asset.digest.slice(7), bytes: asset.size }]
        : [],
    );
  if (!images.length) throw new GcsError('UNSUPPORTED', 'No default firmware images with published digests');
  return { release: release.tag_name, images };
}
export async function px4Stable(body: unknown) {
  const selection = z
    .union([
      z.strictObject({
        file: px4Asset,
        release: px4Tag,
        sha256: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
        boardId: z.int().positive(),
      }),
      z.strictObject({ release: px4Tag.optional() }),
    ])
    .parse(body);
  const upstream = await download(
    'https://api.github.com/repos/PX4/PX4-Autopilot/releases/' +
      (selection.release ? 'tags/' + selection.release : 'latest'),
    4 * 1024 * 1024,
  );
  const catalog = px4Catalog(
    JSON.parse(upstream.toString()),
    'file' in selection && selection.sha256 ? { file: selection.file, sha256: selection.sha256 } : undefined,
  );
  if (selection.release && selection.release !== catalog.release)
    throw new GcsError('CONFLICT', 'Unexpected release tag');
  if (!('file' in selection)) return catalog;
  const asset = catalog.images.find((i) => i.file === selection.file);
  if (!asset) throw new GcsError('CONFLICT', 'Reload the latest release before downloading');
  return verifiedReleaseAsset(catalog.release, asset, selection.boardId);
}

export async function verifiedReleaseAsset(
  release: string,
  asset: { file: string; sha256: string; bytes: number },
  boardId: number,
) {
  if (
    !/^v[0-9]+\.[0-9]+\.[0-9]+(?:-(?:alpha|beta|rc)[0-9]+)?$/.test(release) ||
    !px4Asset.safeParse(asset.file).success
  )
    throw new GcsError('VALIDATION_ERROR', 'Invalid PX4 release');
  const url = 'https://github.com/PX4/PX4-Autopilot/releases/download/' + release + '/' + asset.file;
  const bytes = await githubFirmwareAsset(url, asset);
  const image = z
    .object({ board_id: z.int().positive(), image: z.string().min(1) })
    .parse(JSON.parse(bytes.toString()));
  if (image.board_id !== boardId)
    throw new GcsError('VALIDATION_ERROR', 'Image board ID ' + image.board_id + ' differs from requested board');
  return { url, boardId: image.board_id, sha256: asset.sha256, base64: bytes.toString('base64') };
}

export async function githubFirmwareAsset(url: string, asset: { bytes: number; sha256: string }) {
  if (!/^https:\/\/github\.com\/(?:PX4\/PX4-Autopilot|iNavFlight\/inav|betaflight\/betaflight)\/releases\/download\/v?[\w.-]+\/[\w.-]+\.(?:hex|px4)$/.test(url) ||
      !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0 || asset.bytes > 8 * 1024 * 1024)
    throw new GcsError('VALIDATION_ERROR', 'Unexpected firmware asset');
  const redirect = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  const to = new URL(redirect.headers.get('location') ?? '/', url);
  if (
    ![302, 303, 307].includes(redirect.status) ||
    to.origin !== 'https://release-assets.githubusercontent.com' ||
    to.username ||
    to.password
  )
    throw new GcsError('UNSUPPORTED', 'Unexpected release asset host');
  const bytes = await download(to.href, asset.bytes);
  if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256)
    throw new GcsError('VALIDATION_ERROR', 'Firmware release checksum mismatch');
  return bytes;
}

// Bound public map queries to a small route area. Never forward arbitrary Overpass syntax.
export async function buildingWays(input: unknown) {
  const lat = z.number().min(-85).max(85),
    lon = z.number().min(-180).max(180);
  const { south, west, north, east } = z
    .strictObject({ south: lat, west: lon, north: lat, east: lon })
    .parse(input);
  if (!(north > south && east > west && north - south <= 0.04 && east - west <= 0.04))
    throw new GcsError('VALIDATION_ERROR', 'Split the route into smaller areas for building retrieval');
  const bbox = [south, west, north, east].map((n) => n.toFixed(7)).join(',');
  const query = '[out:json][timeout:20];way["building"](' + bbox + ');out geom;';
  const raw = await download(
    'https://overpass-api.de/api/interpreter',
    8000000,
    new URLSearchParams({ data: query }),
  );
  const result = z
    .object({
      remark: z.never().optional(),
      elements: z
        .array(
          z.object({
            tags: z.record(z.string(), z.string()),
            geometry: z.array(z.object({ lat, lon })),
          }),
        )
        .max(10000),
    })
    .parse(JSON.parse(raw.toString()));
  return {
    type: 'FeatureCollection',
    features: result.elements.map((w) => ({
      type: 'Feature',
      properties: { height: w.tags.height, 'building:levels': w.tags['building:levels'] },
      geometry: { type: 'Polygon', coordinates: [w.geometry.map((p) => [p.lon, p.lat])] },
    })),
  };
}
