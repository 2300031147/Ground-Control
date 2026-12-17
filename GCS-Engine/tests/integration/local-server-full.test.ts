import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalApiServer, createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';

describe('Full LocalApiServer REST Endpoints for Frontend Handoff', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('exercises links, vehicles, params, calibration, missions, recording/playback, CORS, and gated flight control over HTTP', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-srv-'));
    const sim = createArduPilotSimulator({ sysId: 1 });
    const tcpPort = await sim.startTcpServer(0);

    const gcs = createGcsEngine({
      dbPath: path.join(tmpDir, 'db.sqlite'),
      recordingsDir: path.join(tmpDir, 'rec'),
      logLevel: 'silent',
    });
    await gcs.engine.start();

    const token = crypto.randomBytes(24).toString('hex');
    const server = new LocalApiServer(gcs, {
      authToken: token,
      port: 0,
      allowCorsOrigin: 'http://localhost:5173',
    });
    const { host, port } = await server.start();
    const base = `http://${host}:${port}`;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    const auth = { authorized: true, actor: 'frontend-dev' };

    cleanups.push(async () => {
      await server.stop();
      await gcs.engine.stop();
      await sim.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // CORS preflight
    const optRes = await fetch(`${base}/api/vehicles`, { method: 'OPTIONS' });
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');

    // Add & connect link
    const addLink = await fetch(`${base}/api/links`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: 'srv-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port: tcpPort, autoConnect: true }),
    });
    expect(addLink.status).toBe(201);
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));

    const encKey = encodeURIComponent('srv-tcp:1:1');

    // Vehicle select, trust, sync-time, logs
    expect((await fetch(`${base}/api/vehicles/${encKey}/select`, { method: 'POST', headers })).status).toBe(200);
    expect((await fetch(`${base}/api/vehicles/${encKey}/trust`, { method: 'POST', headers, body: JSON.stringify({ trusted: true }) })).status).toBe(200);
    expect((await fetch(`${base}/api/vehicles/${encKey}/sync-time`, { method: 'POST', headers })).status).toBe(200);
    expect((await fetch(`${base}/api/vehicles/${encKey}/logs`, { headers })).status).toBe(200);

    // Recording & playback
    const recStart = await (await fetch(`${base}/api/recordings/start`, { method: 'POST', headers, body: JSON.stringify({ vehicleKey: 'srv-tcp:1:1' }) })).json() as { recordingId: string };
    sim.emitTelemetryTick(1);
    await new Promise((r) => setTimeout(r, 30));
    expect((await fetch(`${base}/api/recordings/stop`, { method: 'POST', headers, body: JSON.stringify({ recordingId: recStart.recordingId }) })).status).toBe(200);
    expect((await fetch(`${base}/api/playback/open`, { method: 'POST', headers, body: JSON.stringify({ recordingId: recStart.recordingId }) })).status).toBe(200);
    expect((await fetch(`${base}/api/playback/status`, { headers })).status).toBe(200);

    // Parameters sync, backup, set, restore, history
    expect((await fetch(`${base}/api/vehicles/${encKey}/parameters/sync`, { method: 'POST', headers })).status).toBe(200);
    const bkp = await (await fetch(`${base}/api/vehicles/${encKey}/parameters/backup`, { method: 'POST', headers, body: JSON.stringify({ label: 'pre' }) })).json() as { backupId: string };
    expect((await fetch(`${base}/api/vehicles/${encKey}/parameters/BATT_CAPACITY`, { method: 'POST', headers, body: JSON.stringify({ value: 7777, authorized: true, actor: 'frontend-dev' }) })).status).toBe(200);
    expect((await fetch(`${base}/api/vehicles/${encKey}/parameters/restore`, { method: 'POST', headers, body: JSON.stringify({ backupId: bkp.backupId, auth }) })).status).toBe(200);
    expect((await fetch(`${base}/api/vehicles/${encKey}/parameters/history`, { headers })).status).toBe(200);

    // Calibration supported & start + cancel
    expect((await fetch(`${base}/api/vehicles/${encKey}/calibration/supported`, { headers })).status).toBe(200);
    const cal = await (await fetch(`${base}/api/vehicles/${encKey}/calibration/start`, { method: 'POST', headers, body: JSON.stringify({ type: 'accelerometer', auth }) })).json() as { sessionId: string };
    expect((await fetch(`${base}/api/calibration/${cal.sessionId}/cancel`, { method: 'POST', headers })).status).toBe(200);

    // Missions upload, download, clear
    const plan = {
      type: 'mission',
      items: [{ seq: 0, frame: 3, command: 16, current: true, autocontinue: true, param1: 0, param2: 0, param3: 0, param4: 0, latDeg: 37.42, lonDeg: -122.08, altM: 25 }],
    };
    expect((await fetch(`${base}/api/vehicles/${encKey}/missions/upload`, { method: 'POST', headers, body: JSON.stringify({ plan, auth }) })).status).toBe(200);
    expect((await fetch(`${base}/api/vehicles/${encKey}/missions/download`, { method: 'POST', headers, body: JSON.stringify({ type: 'mission' }) })).status).toBe(200);
    expect((await fetch(`${base}/api/vehicles/${encKey}/missions/clear`, { method: 'POST', headers, body: JSON.stringify({ type: 'mission', auth }) })).status).toBe(200);

    // Gated flight control returns 403 by default
    const armRes = await fetch(`${base}/api/vehicles/${encKey}/flight/arm`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ arm: true, auth }),
    });
    expect(armRes.status).toBe(403);
  });
});
