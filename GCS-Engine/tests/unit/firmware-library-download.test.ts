import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { LocalApiServer } from '../../src/api/local-server.js';

// Route-level regression tests for POST /api/firmware/library/download:
// the dispatcher field `stack` must not leak into the strict ArduPilot/PX4
// provider schemas (downloads.ts), while every provider check (board ID,
// pinned digest, size/digest verification) must still fire.

const TOKEN = 'library-download-test-token';
const realFetch = globalThis.fetch;

const APJ = Buffer.from(JSON.stringify({ board_id: 50, image: 'dGVzdA==' }));
const PX4_APJ = Buffer.from(JSON.stringify({ board_id: 9, image: 'dGVzdA==' }));
const PX4_SHA256 = createHash('sha256').update(PX4_APJ).digest('hex');

function stubUpstreams() {
  vi.stubGlobal('fetch', async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return realFetch(u, init);
    if (u.startsWith('https://firmware.ardupilot.org/')) {
      return new Response(JSON.stringify({ board_id: 50, image: 'dGVzdA==' }), { status: 200 });
    }
    if (u.startsWith('https://api.github.com/repos/PX4/PX4-Autopilot/releases/')) {
      return new Response(JSON.stringify({
        draft: false,
        prerelease: false,
        tag_name: 'v1.16.0',
        assets: [{ name: 'px4_fmu-v6_default.px4', digest: `sha256:${PX4_SHA256}`, size: PX4_APJ.length }],
      }), { status: 200 });
    }
    if (u.startsWith('https://github.com/PX4/PX4-Autopilot/releases/download/')) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://release-assets.githubusercontent.com/asset/px4-test' },
      });
    }
    if (u.startsWith('https://release-assets.githubusercontent.com/')) {
      return new Response(PX4_APJ, { status: 200 });
    }
    throw new Error(`Unexpected upstream fetch in test: ${u}`);
  });
}

describe('firmware library download route (ArduPilot/PX4 dispatcher stripping)', () => {
  let tmpDir: string;
  let gcs: ReturnType<typeof createGcsEngine>;
  let server: LocalApiServer;
  let base: string;

  const post = async (p: string, body: unknown) => {
    const res = await realFetch(base + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
  const listPackages = async () => {
    const res = await realFetch(`${base}/firmware/library`, { headers: { authorization: `Bearer ${TOKEN}` } });
    const json = await res.json() as { packages?: unknown[] };
    return json.packages ?? [];
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-libdl-'));
    gcs = createGcsEngine({
      dbPath: path.join(tmpDir, 'gcs.sqlite'),
      recordingsDir: path.join(tmpDir, 'rec'),
      logLevel: 'silent',
    });
    await gcs.engine.start();
    server = new LocalApiServer(gcs, { authToken: TOKEN, host: '127.0.0.1', port: 0 });
    const bound = await server.start();
    base = `http://127.0.0.1:${bound.port}/api`;
    stubUpstreams();
  });

  afterAll(async () => {
    await server.stop().catch(() => undefined);
    await gcs.engine.stop().catch(() => undefined);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  afterEach(() => stubUpstreams());

  it('stores an ArduPilot package when the body carries the dispatcher stack field', async () => {
    const before = (await listPackages()).length;
    const { status, json } = await post('/firmware/library/download', {
      stack: 'ardupilot', family: 'Copter', board: 'CubeOrange', boardId: 50, version: '4.7.0',
    });
    expect(status).toBe(201);
    expect(json).toMatchObject({
      stack: 'ardupilot', target: 'CubeOrange', version: '4.7.0', boardId: 50, vehicleType: 'Copter',
    });
    expect(json.sha256).toBe(createHash('sha256').update(APJ).digest('hex'));
    expect(json.sourceUrl).toMatch(/firmware\.ardupilot\.org/);
    expect((await listPackages()).length).toBe(before + 1);

    // Hardware metadata survives in SQLite: compatible lookup by board ID
    // finds it, and a different recorded board ID excludes it.
    const compat = await realFetch(
      `${base}/firmware/library/compatible?stack=ardupilot&target=CubeOrange&boardId=50&vehicleType=Copter`,
      { headers: { authorization: `Bearer ${TOKEN}` } },
    );
    const compatJson = await compat.json() as { packages: { packageId: string }[] };
    expect(compatJson.packages.map((p) => p.packageId)).toContain(json.packageId);
    const mismatch = await realFetch(
      `${base}/firmware/library/compatible?stack=ardupilot&target=CubeOrange&boardId=51`,
      { headers: { authorization: `Bearer ${TOKEN}` } },
    );
    const mismatchJson = await mismatch.json() as { packages: { packageId: string }[] };
    expect(mismatchJson.packages.map((p) => p.packageId)).not.toContain(json.packageId);
  });

  it('still rejects an ArduPilot board-ID mismatch and stores nothing', async () => {
    const before = (await listPackages()).length;
    const { status } = await post('/firmware/library/download', {
      stack: 'ardupilot', family: 'Copter', board: 'CubeOrange', boardId: 51, version: '4.7.0',
    });
    expect(status).not.toBe(201);
    expect((await listPackages()).length).toBe(before);
  });

  it('still applies strict provider validation (missing family rejected)', async () => {
    const { status } = await post('/firmware/library/download', {
      stack: 'ardupilot', board: 'CubeOrange', boardId: 50, version: '4.7.0',
    });
    expect(status).not.toBe(201);
  });

  it('stores a PX4 package when the body carries the dispatcher stack field', async () => {
    const { status, json } = await post('/firmware/library/download', {
      stack: 'px4', file: 'px4_fmu-v6_default.px4', release: 'v1.16.0', boardId: 9,
    });
    expect(status).toBe(201);
    expect(json).toMatchObject({ stack: 'px4', target: 'px4_fmu-v6', version: '1.16.0', boardId: 9 });
    expect(json.sha256).toBe(PX4_SHA256);
  });

  it('still rejects a PX4 download with a wrong pinned SHA-256', async () => {
    const before = (await listPackages()).length;
    const { status } = await post('/firmware/library/download', {
      stack: 'px4', file: 'px4_fmu-v6_default.px4', release: 'v1.16.0', boardId: 9, sha256: '0'.repeat(64),
    });
    expect(status).not.toBe(201);
    expect((await listPackages()).length).toBe(before);
  });

  it('requires file and release for PX4 library downloads', async () => {
    const { status, json } = await post('/firmware/library/download', { stack: 'px4', boardId: 9 });
    expect(status).not.toBe(201);
    expect(JSON.stringify(json)).toMatch(/requires file and release/);
  });

  it('normal online ArduPilot install endpoint still works without a stack field', async () => {
    const { status, json } = await post('/firmware/stable', {
      family: 'Copter', board: 'CubeOrange', boardId: 50, version: '4.7.0',
    });
    expect(status).toBe(200);
    expect(json.boardId).toBe(50);
    expect(json.sha256).toBe(createHash('sha256').update(APJ).digest('hex'));
  });

  it('normal online PX4 install endpoint still works without a stack field', async () => {
    const { status, json } = await post('/firmware/px4', {
      file: 'px4_fmu-v6_default.px4', release: 'v1.16.0', boardId: 9,
    });
    expect(status).toBe(200);
    expect(json.boardId).toBe(9);
    expect(json.sha256).toBe(PX4_SHA256);
  });
});
