import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GcsError } from '../models/index.js';
import { download } from './downloads.js';

// Fixed official Betaflight Cloud Build API origin (no user-supplied URLs).
const CLOUD_BUILD_BASE = 'https://build.betaflight.com/api';
const MAX_HEX_BYTES = 6 * 1024 * 1024;

const buildKeySchema = z.string().regex(/^[a-f0-9]{16,64}$/i);
export const submitBuildSchema = z.strictObject({
  release: z.string().regex(/^\d+\.\d+\.\d+(?:-RC\d+)?$/i),
  target: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/i),
  options: z.array(z.string().regex(/^[A-Z0-9_=-]{2,64}$/i)).max(40).optional(),
  coreBuild: z.boolean().optional(),
  expertMode: z.boolean().optional(),
});

export async function submitBetaflightBuild(body: unknown) {
  const input = submitBuildSchema.parse(body);
  const res = await fetch(`${CLOUD_BUILD_BASE}/builds`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'AerovhynGCS/0.1 (Betaflight Cloud Build client)',
    },
    body: JSON.stringify({
      target: input.target.toUpperCase(),
      release: input.release,
      options: input.options ?? [],
      ...(input.coreBuild !== undefined ? { coreBuild: input.coreBuild } : {}),
      ...(input.expertMode !== undefined ? { expertMode: input.expertMode } : {}),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    throw new GcsError('UNSUPPORTED', `Betaflight Cloud Build rejected request (${res.status}).`);
  }
  const data = z.object({
    key: buildKeySchema,
    url: z.string().optional(),
  }).parse(await res.json());
  return {
    buildKey: data.key.toLowerCase(),
    target: input.target.toUpperCase(),
    release: input.release,
    status: 'queued',
  };
}

export async function getBetaflightBuildStatus(body: unknown) {
  const { buildKey } = z.strictObject({ buildKey: buildKeySchema }).parse(body);
  const bytes = await download(`${CLOUD_BUILD_BASE}/builds/${buildKey.toLowerCase()}/json`, 512 * 1024);
  const parsed = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  return {
    buildKey: buildKey.toLowerCase(),
    status: parsed,
  };
}

export async function getBetaflightBuildLog(body: unknown) {
  const { buildKey } = z.strictObject({ buildKey: buildKeySchema }).parse(body);
  const bytes = await download(`${CLOUD_BUILD_BASE}/builds/${buildKey.toLowerCase()}/log`, 2 * 1024 * 1024);
  return {
    buildKey: buildKey.toLowerCase(),
    log: bytes.toString('utf8'),
  };
}

export async function downloadBetaflightBuildHex(body: unknown) {
  const { buildKey } = z.strictObject({ buildKey: buildKeySchema }).parse(body);
  const bytes = await download(`${CLOUD_BUILD_BASE}/builds/${buildKey.toLowerCase()}/hex`, MAX_HEX_BYTES);
  const text = bytes.toString('ascii');
  if (!text.startsWith(':')) {
    throw new GcsError('VALIDATION_ERROR', 'Cloud Build response is not a valid Intel HEX file.');
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    buildKey: buildKey.toLowerCase(),
    bytes: bytes.length,
    sha256,
    base64: bytes.toString('base64'),
    integrity: 'Downloaded over HTTPS from build.betaflight.com (SHA-256 computed locally)',
  };
}
