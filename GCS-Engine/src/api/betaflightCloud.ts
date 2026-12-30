import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GcsError } from '../models/index.js';
import { download } from './downloads.js';

// Betaflight Cloud Build official API (fixed origin, no user-supplied URLs):
//   GET  /api/releases                 -> releases with cloudBuild support
//   GET  /api/targets/{TARGET}         -> per-target supported releases
//   GET  /api/options/{release}        -> selectable build option groups
//   POST /api/builds {target, release, options} -> { key }
//   GET  /api/builds/{key}/json        -> build status document
//   GET  /api/builds/{key}/hex | /log  -> finished firmware / build log
const CLOUD_BUILD_BASE = 'https://build.betaflight.com/api';
const MAX_HEX_BYTES = 6 * 1024 * 1024;
const USER_AGENT = 'AerovhynGCS/0.1 (Betaflight Cloud Build client)';

const buildKeySchema = z.string().regex(/^[a-f0-9]{16,64}$/i);
const releaseNameSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-RC\d+)?$/i);
const targetNameSchema = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/i);
// Build options are server-defined USE_* defines (e.g. USE_SERIALRX_CRSF,
// USE_GPS). Accepted values are validated again against the options list
// fetched for the chosen release before submission in the service below.
const buildOptionSchema = z.string().regex(/^USE_[A-Z0-9_]{2,60}$/);

export const submitBuildSchema = z.strictObject({
  release: releaseNameSchema,
  target: targetNameSchema,
  options: z.array(buildOptionSchema).max(64).optional(),
  coreBuild: z.boolean().optional(),
  expertMode: z.boolean().optional(),
});
export type SubmitBetaflightBuildInput = z.infer<typeof submitBuildSchema>;

export const betaflightCloudTargetSchema = z.strictObject({ target: targetNameSchema });
export const betaflightCloudReleaseSchema = z.strictObject({ release: releaseNameSchema });
export const betaflightCloudBuildKeySchema = z.strictObject({ buildKey: buildKeySchema });

export interface BetaflightReleaseSummary {
  release: string;
  type?: string;
  date?: string;
}

export interface BetaflightBuildOption {
  name: string;
  /** Server define to submit, e.g. USE_SERIALRX_CRSF ('' for the [None] telemetry choice). */
  value: string;
  default: boolean;
  includesTelemetry?: boolean;
}

export interface BetaflightBuildOptions {
  release: string;
  radioProtocols: BetaflightBuildOption[];
  telemetryProtocols: BetaflightBuildOption[];
  generalOptions: BetaflightBuildOption[];
  motorProtocols: BetaflightBuildOption[];
}

const releaseEntrySchema = z.looseObject({
  release: z.string(),
  type: z.string().optional(),
  date: z.string().optional(),
  cloudBuild: z.boolean().optional(),
  withdrawn: z.boolean().optional(),
});

/** Only releases the cloud builder will actually accept submissions for. */
function cloudReleasable(entries: unknown): BetaflightReleaseSummary[] {
  const parsed = z.array(releaseEntrySchema).parse(entries);
  return parsed
    .filter((e) => e.cloudBuild === true && e.withdrawn !== true && releaseNameSchema.safeParse(e.release).success)
    .map((e) => ({
      release: e.release,
      ...(e.type ? { type: e.type } : {}),
      ...(e.date ? { date: e.date } : {}),
    }));
}

export async function listBetaflightReleases(): Promise<{ releases: BetaflightReleaseSummary[] }> {
  const bytes = await download(`${CLOUD_BUILD_BASE}/releases`, 2 * 1024 * 1024);
  return { releases: cloudReleasable(JSON.parse(bytes.toString('utf8'))) };
}

export async function listBetaflightTargetReleases(body: unknown): Promise<{
  target: string;
  manufacturer?: string;
  releases: BetaflightReleaseSummary[];
}> {
  const { target } = betaflightCloudTargetSchema.parse(body);
  const upper = target.toUpperCase();
  const bytes = await download(`${CLOUD_BUILD_BASE}/targets/${encodeURIComponent(upper)}`, 1024 * 1024);
  const doc = z.looseObject({
    target: z.string().optional(),
    manufacturer: z.string().optional(),
    releases: z.array(releaseEntrySchema),
  }).parse(JSON.parse(bytes.toString('utf8')));
  if (doc.target && doc.target.toUpperCase() !== upper) {
    throw new GcsError('CONFLICT', `Cloud Build target list is for ${doc.target}, not ${upper}.`);
  }
  return {
    target: upper,
    ...(doc.manufacturer ? { manufacturer: doc.manufacturer } : {}),
    releases: cloudReleasable(doc.releases),
  };
}

const optionEntrySchema = z.looseObject({
  name: z.string(),
  value: z.string(),
  default: z.boolean().optional(),
  includesTelemetry: z.boolean().optional(),
});

function normalizeOptions(entries: unknown): BetaflightBuildOption[] {
  if (!Array.isArray(entries)) return [];
  const out: BetaflightBuildOption[] = [];
  for (const entry of entries) {
    const parsed = optionEntrySchema.safeParse(entry);
    if (!parsed.success) continue;
    out.push({
      name: parsed.data.name,
      value: parsed.data.value,
      default: parsed.data.default === true,
      ...(parsed.data.includesTelemetry ? { includesTelemetry: true } : {}),
    });
  }
  return out;
}

export async function getBetaflightBuildOptions(body: unknown): Promise<BetaflightBuildOptions> {
  const { release } = betaflightCloudReleaseSchema.parse(body);
  const bytes = await download(`${CLOUD_BUILD_BASE}/options/${encodeURIComponent(release)}`, 1024 * 1024);
  const doc = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  return {
    release,
    radioProtocols: normalizeOptions(doc.radioProtocols),
    telemetryProtocols: normalizeOptions(doc.telemetryProtocols),
    generalOptions: normalizeOptions(doc.generalOptions),
    motorProtocols: normalizeOptions(doc.motorProtocols),
  };
}

export async function submitBetaflightBuild(body: unknown) {
  const input = submitBuildSchema.parse(body);
  const target = input.target.toUpperCase();
  // Validate submitted options against the server's own list for this
  // release: unknown defines are rejected locally instead of being sent.
  const known = new Set<string>();
  try {
    const catalog = await getBetaflightBuildOptions({ release: input.release });
    for (const group of [catalog.radioProtocols, catalog.telemetryProtocols, catalog.generalOptions, catalog.motorProtocols]) {
      for (const option of group) if (option.value) known.add(option.value);
    }
  } catch {
    known.clear(); // Catalog unreachable: fall through and let the API judge.
  }
  const options = input.options ?? [];
  const unknown = known.size ? options.filter((o) => !known.has(o)) : [];
  if (unknown.length) {
    throw new GcsError('VALIDATION_ERROR', `Unknown Betaflight build option(s) for ${input.release}: ${unknown.join(', ')}`);
  }
  const res = await fetch(`${CLOUD_BUILD_BASE}/builds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({
      target,
      release: input.release,
      options,
      ...(input.coreBuild !== undefined ? { coreBuild: input.coreBuild } : {}),
      ...(input.expertMode !== undefined ? { expertMode: input.expertMode } : {}),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    throw new GcsError('UNSUPPORTED', `Betaflight Cloud Build rejected request (${res.status}).`);
  }
  const data = z.looseObject({ key: buildKeySchema, url: z.string().optional() }).parse(await res.json());
  return {
    buildKey: data.key.toLowerCase(),
    target,
    release: input.release,
    options,
    status: 'queued',
  };
}

export type BetaflightBuildState = 'queued' | 'building' | 'success' | 'failure' | 'unknown';

export interface BetaflightBuildStatus {
  buildKey: string;
  state: BetaflightBuildState;
  target?: string;
  release?: string;
  options?: string[];
  /** Raw status document from the build server, for display/debugging. */
  status: Record<string, unknown>;
}

function normalizeState(raw: unknown): BetaflightBuildState {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'success' || s === 'succeeded' || s === 'complete' || s === 'completed' || s === 'done') return 'success';
  if (s === 'failure' || s === 'failed' || s === 'error') return 'failure';
  if (s === 'running' || s === 'building' || s === 'in-progress' || s === 'in_progress') return 'building';
  if (s === 'queued' || s === 'pending' || s === 'waiting') return 'queued';
  return 'unknown';
}

export async function getBetaflightBuildStatus(body: unknown): Promise<BetaflightBuildStatus> {
  const { buildKey } = betaflightCloudBuildKeySchema.parse(body);
  const bytes = await download(`${CLOUD_BUILD_BASE}/builds/${buildKey.toLowerCase()}/json`, 512 * 1024);
  const parsed = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  const options = Array.isArray(parsed.options)
    ? parsed.options.filter((o): o is string => typeof o === 'string')
    : undefined;
  return {
    buildKey: buildKey.toLowerCase(),
    state: normalizeState(parsed.status ?? parsed.state),
    ...(typeof parsed.target === 'string' ? { target: parsed.target } : {}),
    ...(typeof parsed.release === 'string' ? { release: parsed.release } : {}),
    ...(options ? { options } : {}),
    status: parsed,
  };
}

export async function getBetaflightBuildLog(body: unknown) {
  const { buildKey } = betaflightCloudBuildKeySchema.parse(body);
  const bytes = await download(`${CLOUD_BUILD_BASE}/builds/${buildKey.toLowerCase()}/log`, 2 * 1024 * 1024);
  return {
    buildKey: buildKey.toLowerCase(),
    log: bytes.toString('utf8'),
  };
}

/** Structural Intel HEX validation: every non-empty line is a record with the right byte count. */
export function validateIntelHex(text: string): void {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) throw new GcsError('VALIDATION_ERROR', 'Cloud Build HEX is empty.');
  for (const line of lines) {
    if (!/^:[0-9A-Fa-f]{10,}$/.test(line) || (line.length - 1) % 2 !== 0) {
      throw new GcsError('VALIDATION_ERROR', 'Cloud Build response is not a valid Intel HEX file.');
    }
    const byteCount = parseInt(line.slice(1, 3), 16);
    if (line.length !== 11 + byteCount * 2) {
      throw new GcsError('VALIDATION_ERROR', 'Cloud Build HEX record has an inconsistent length.');
    }
  }
  if (!lines.some((l) => l.slice(7, 9).toUpperCase() === '01')) {
    throw new GcsError('VALIDATION_ERROR', 'Cloud Build HEX has no end-of-file record.');
  }
}

export async function downloadBetaflightBuildHex(body: unknown) {
  const { buildKey } = betaflightCloudBuildKeySchema.parse(body);
  const bytes = await download(`${CLOUD_BUILD_BASE}/builds/${buildKey.toLowerCase()}/hex`, MAX_HEX_BYTES);
  validateIntelHex(bytes.toString('ascii'));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    buildKey: buildKey.toLowerCase(),
    bytes: bytes.length,
    sha256,
    base64: bytes.toString('base64'),
    integrity: 'Downloaded over HTTPS from build.betaflight.com (SHA-256 computed locally)',
  };
}
