import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalApiServer, createGcsEngine } from '../../src/index.js';
import { DialectRegistry, MavlinkEncoder } from '../../src/protocol/index.js';

describe('POST /api/logs/parse-local (task 099)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  async function startServer() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-parse-'));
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
      url: `http://${host}:${port}/api/logs/parse-local`,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    };
  }

  it('parses a timestamped .tlog file without any controller', async () => {
    const { url, headers } = await startServer();
    const encoder = new MavlinkEncoder(new DialectRegistry());
    const frame = encoder.encode('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 4, mavlink_version: 3 }, { sysId: 1, compId: 1, seq: 0 });
    const ts = Buffer.alloc(8);
    ts.writeBigUInt64BE(1_700_000_000_000_000n);
    const tlog = Buffer.concat([ts, Buffer.from(frame)]);
    const res = await fetch(url, {
      method: 'POST', headers,
      body: JSON.stringify({ base64: tlog.toString('base64'), limit: 10 }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { format: string; summary: { samples: unknown[]; packetCount: number } };
    expect(body.format).toBe('tlog');
    expect(body.summary.packetCount).toBe(1);
    expect(body.summary.samples).toHaveLength(1);
  });

  it('rejects unrecognized bytes and invalid base64', async () => {
    const { url, headers } = await startServer();
    const garbage = await fetch(url, {
      method: 'POST', headers,
      body: JSON.stringify({ base64: Buffer.from('not a log file at all').toString('base64') }),
    });
    expect(garbage.status).toBeGreaterThanOrEqual(400);
    const badB64 = await fetch(url, {
      method: 'POST', headers,
      body: JSON.stringify({ base64: '!!!not-base64!!!' }),
    });
    expect(badB64.status).toBeGreaterThanOrEqual(400);
  });
});
