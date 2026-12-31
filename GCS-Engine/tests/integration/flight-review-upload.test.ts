import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalApiServer, createGcsEngine } from '../../src/index.js';

describe('POST /api/logs/flight-review-upload (task 097)', () => {
  const cleanups: Array<() => Promise<void>> = [];
  let stubUrl = '';
  let stubBody = '';
  let stubHits = 0;

  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
    delete process.env.AEROVHYN_FLIGHT_REVIEW_UPLOAD_URL;
  });

  beforeEach(async () => {
    stubHits = 0;
    stubBody = '';
    const stub = http.createServer((req, res) => {
      stubHits += 1;
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c as Buffer));
      req.on('end', () => {
        stubBody = Buffer.concat(chunks).toString('latin1');
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html>done https://flightreview.px4.io/?id=abc123</html>');
      });
    });
    await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
    const port = (stub.address() as { port: number }).port;
    stubUrl = `http://127.0.0.1:${port}/upload`;
    cleanups.push(async () => new Promise<void>((resolve) => stub.close(() => resolve())));
    process.env.AEROVHYN_FLIGHT_REVIEW_UPLOAD_URL = stubUrl;
  });

  async function startServer() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-fr-'));
    const gcs = createGcsEngine({
      dbPath: path.join(tmpDir, 'db.sqlite'),
      recordingsDir: path.join(tmpDir, 'rec'),
      logLevel: 'silent',
    });
    await gcs.engine.start();
    const token = crypto.randomBytes(24).toString('hex');
    const server = new LocalApiServer(gcs, { authToken: token, port: 0 });
    const { host, port } = await server.start();
    cleanups.push(async () => {
      await server.stop();
      await gcs.engine.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
    return {
      url: `http://${host}:${port}/api/logs/flight-review-upload`,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    };
  }

  const ulog = Buffer.concat([Buffer.from('ULog', 'ascii'), Buffer.from([0x01, 0x00]), Buffer.alloc(32, 7)]);
  const body = (over: Record<string, unknown> = {}) => ({
    base64: ulog.toString('base64'),
    fileName: 'log.ulg',
    consent: true,
    privacyAcknowledged: true,
    auth: { actor: 'tester', authorized: true },
    ...over,
  });

  it('uploads a consented ULog and returns the Flight Review link', async () => {
    const { url, headers } = await startServer();
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body()) });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { state: string; resultUrl: string | null; httpStatus: number };
    expect(json.state).toBe('processing');
    expect(json.resultUrl).toBe('https://flightreview.px4.io/?id=abc123');
    expect(stubHits).toBe(1);
    expect(stubBody).toContain('log.ulg');
  });

  it('refuses without consent, privacy acknowledgement, authorization, or a ULog payload', async () => {
    const { url, headers } = await startServer();
    for (const payload of [
      body({ consent: false }),
      body({ privacyAcknowledged: false }),
      body({ auth: { actor: 'tester', authorized: false } }),
      body({ base64: Buffer.from('FMT hello').toString('base64') }),
    ]) {
      const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
      expect(res.status).toBeGreaterThanOrEqual(400);
    }
    expect(stubHits).toBe(0);
  });
});
