import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  downloadBetaflightBuildHex,
  getBetaflightBuildOptions,
  getBetaflightBuildStatus,
  listBetaflightReleases,
  listBetaflightTargetReleases,
  submitBetaflightBuild,
  validateIntelHex,
} from '../../src/api/betaflightCloud.js';

const HEX = ':020000040800F2\n:100000000102030405060708090A0B0C0D0E0F1068\n:00000001FF\n';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function stubFetch(handler: (url: string, init?: RequestInit) => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('Betaflight Cloud Build catalog', () => {
  it('lists only cloud-buildable, non-withdrawn releases', async () => {
    stubFetch(() => jsonResponse([
      { release: '2025.12.5', type: 'Stable', date: '28-Jun-2026', cloudBuild: true, withdrawn: false },
      { release: '4.3.2', type: 'Stable', cloudBuild: false, withdrawn: false },
      { release: '2026.1.0', type: 'Stable', cloudBuild: true, withdrawn: true },
      { release: 'weird-tag', cloudBuild: true },
    ]));
    const { releases } = await listBetaflightReleases();
    expect(releases).toEqual([{ release: '2025.12.5', type: 'Stable', date: '28-Jun-2026' }]);
  });

  it('target releases verify the returned target matches the request', async () => {
    stubFetch(() => jsonResponse({
      target: 'OTHERFC',
      releases: [{ release: '2025.12.5', cloudBuild: true, withdrawn: false }],
    }));
    await expect(listBetaflightTargetReleases({ target: 'MATEKF405TE' })).rejects.toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
  });

  it('normalizes build option groups with defaults', async () => {
    stubFetch(() => jsonResponse({
      radioProtocols: [
        { name: 'CRSF', value: 'USE_SERIALRX_CRSF', default: true, key: 4097, includesTelemetry: true },
        { name: 'SBUS', value: 'USE_SERIALRX_SBUS', default: false },
      ],
      telemetryProtocols: [{ name: '[None]', value: '', default: false }],
      generalOptions: [{ name: 'GPS', value: 'USE_GPS', default: true }],
      motorProtocols: [{ name: 'DSHOT', value: 'USE_DSHOT', default: true }],
    }));
    const catalog = await getBetaflightBuildOptions({ release: '2025.12.5' });
    expect(catalog.radioProtocols[0]).toEqual({
      name: 'CRSF', value: 'USE_SERIALRX_CRSF', default: true, includesTelemetry: true,
    });
    expect(catalog.telemetryProtocols[0]?.value).toBe('');
    expect(catalog.generalOptions.map((o) => o.default)).toEqual([true]);
  });
});

describe('Betaflight Cloud Build submit/status/download', () => {
  it('rejects options the server catalog does not know for the release', async () => {
    stubFetch((url) => {
      if (url.endsWith('/options/2025.12.5')) {
        return jsonResponse({ radioProtocols: [{ name: 'CRSF', value: 'USE_SERIALRX_CRSF', default: true }] });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    await expect(submitBetaflightBuild({
      release: '2025.12.5', target: 'MATEKF405TE', options: ['USE_NOT_A_THING'],
    })).rejects.toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('submits validated options to the fixed official origin', async () => {
    const calls = stubFetch((url) => {
      if (url.endsWith('/options/2025.12.5')) {
        return jsonResponse({ radioProtocols: [{ name: 'CRSF', value: 'USE_SERIALRX_CRSF', default: true }] });
      }
      if (url === 'https://build.betaflight.com/api/builds') {
        return jsonResponse({ key: 'ABCDEF0123456789ABCDEF0123456789' });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    const out = await submitBetaflightBuild({
      release: '2025.12.5', target: 'matekf405te', options: ['USE_SERIALRX_CRSF'],
    });
    expect(out).toMatchObject({ buildKey: 'abcdef0123456789abcdef0123456789', target: 'MATEKF405TE', status: 'queued' });
    const post = calls.find((c) => c.url === 'https://build.betaflight.com/api/builds');
    expect(JSON.parse(String(post?.init?.body))).toEqual({
      target: 'MATEKF405TE', release: '2025.12.5', options: ['USE_SERIALRX_CRSF'],
    });
  });

  it('normalizes build states and reports target/release', async () => {
    stubFetch(() => jsonResponse({
      status: 'success', target: 'MATEKF405TE', release: '2025.12.5', options: ['USE_GPS'],
    }));
    const out = await getBetaflightBuildStatus({ buildKey: 'ABCDEF0123456789' });
    expect(out).toMatchObject({ state: 'success', target: 'MATEKF405TE', release: '2025.12.5', options: ['USE_GPS'] });

    stubFetch(() => jsonResponse({ status: 'running' }));
    expect((await getBetaflightBuildStatus({ buildKey: 'ABCDEF0123456789' })).state).toBe('building');
    stubFetch(() => jsonResponse({ status: 'failure' }));
    expect((await getBetaflightBuildStatus({ buildKey: 'ABCDEF0123456789' })).state).toBe('failure');
  });

  it('downloads HEX, validates records, and computes SHA-256', async () => {
    stubFetch(() => new Response(HEX, { status: 200 }));
    const out = await downloadBetaflightBuildHex({ buildKey: 'ABCDEF0123456789' });
    expect(out.bytes).toBe(Buffer.byteLength(HEX));
    expect(out.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(Buffer.from(out.base64, 'base64').toString('ascii')).toBe(HEX);
  });

  it('rejects non-HEX and truncated HEX payloads', async () => {
    stubFetch(() => new Response('<html>nope</html>', { status: 200 }));
    await expect(downloadBetaflightBuildHex({ buildKey: 'ABCDEF0123456789' })).rejects.toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
    stubFetch(() => new Response(':020000040800F2\n:10000000010203\n', { status: 200 }));
    await expect(downloadBetaflightBuildHex({ buildKey: 'ABCDEF0123456789' })).rejects.toThrow(GcsErrorLike());
  });
});

function GcsErrorLike() {
  return expect.objectContaining({ code: 'VALIDATION_ERROR' });
}

describe('validateIntelHex', () => {
  it('accepts a minimal valid image and rejects a bad record length', () => {
    expect(() => validateIntelHex(HEX)).not.toThrow();
    expect(() => validateIntelHex(':020000040800F2\n:00000001FF\n:00\n')).toThrow();
    expect(() => validateIntelHex('')).toThrow();
  });
});
