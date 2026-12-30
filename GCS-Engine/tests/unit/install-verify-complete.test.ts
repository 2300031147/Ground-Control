import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { LocalApiServer } from '../../src/api/local-server.js';

// Backend-controlled completion: a frontend-asserted status string must never
// complete an install session again. The server gathers its own evidence
// (telemetry / MSP probe / device scan) and reports verified=false instead.

const TOKEN = 'install-verify-complete-token';
const SHA = 'd'.repeat(64);

describe('install-sessions backend verification routes', () => {
  let tmpDir: string;
  let gcs: ReturnType<typeof createGcsEngine>;
  let server: LocalApiServer;
  let base: string;

  const post = async (p: string, body: unknown) => {
    const res = await fetch(base + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
  const begin = async (extra: Record<string, unknown>) => {
    const { __skipPhase, ...rest } = extra as Record<string, unknown> & { __skipPhase?: boolean };
    const { json } = await post('/firmware/install-sessions', { kind: 'serial', firmwareSha256: SHA, ...rest });
    const sessionId = json.sessionId as string;
    // Programming completion is required before startup verification:
    // simulate the completed flash-readback phase unless opted out.
    if (!__skipPhase) {
      await post('/firmware/install-sessions/phase', {
        sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified',
      });
    }
    return sessionId;
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-verify-'));
    gcs = createGcsEngine({
      dbPath: path.join(tmpDir, 'gcs.sqlite'),
      recordingsDir: path.join(tmpDir, 'rec'),
      logLevel: 'silent',
    });
    await gcs.engine.start();
    server = new LocalApiServer(gcs, { authToken: TOKEN, host: '127.0.0.1', port: 0 });
    const bound = await server.start();
    base = `http://127.0.0.1:${bound.port}/api`;
  });

  afterAll(async () => {
    await server.stop().catch(() => undefined);
    await gcs.engine.stop().catch(() => undefined);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('retires direct completion by frontend status string', async () => {
    const sessionId = await begin({ stack: 'ardupilot', controllerSerial: 'SER-1', firmwareVersion: '4.7.0', boardId: '50' });
    const { status, json } = await post('/firmware/install-sessions/complete', {
      sessionId, verificationStatus: 'startup-verified:telemetry',
    });
    expect(status).toBe(400);
    expect(JSON.stringify(json)).toMatch(/verify-complete/);
    expect(gcs.installSessions.listIncomplete().map((s) => s.sessionId)).toContain(sessionId);
  });

  it('ignores forged complete-verified assertions when no live telemetry exists', async () => {
    const sessionId = await begin({ stack: 'ardupilot', controllerSerial: 'SER-1', firmwareVersion: '4.7.0', boardId: '50' });
    await post('/firmware/install-sessions/phase', { sessionId, phase: 'restart-requested', verificationStatus: 'flash-readback-verified' });
    const { status, json } = await post('/firmware/install-sessions/complete-verified', {
      sessionId, controllerSerial: 'SER-1', verificationStatus: 'startup-verified:telemetry',
    });
    expect(status).toBe(200);
    expect(json.verified).toBe(false);
    expect(json.kind).toBe('telemetry');
    expect(gcs.installSessions.listIncomplete().map((s) => s.sessionId)).toContain(sessionId);
  });

  it('verify-complete reports unconfirmed telemetry without a bound live vehicle', async () => {
    const sessionId = await begin({ stack: 'px4', controllerSerial: 'PX4-9', firmwareVersion: '1.16.0' });
    const { json } = await post('/firmware/install-sessions/verify-complete', { sessionId });
    expect(json.verified).toBe(false);
    expect(json.kind).toBe('telemetry');
    expect(json.detail).toMatch(/recorded controller serial/);
  });

  it('startup verification requires a completed programming phase', async () => {
    const sessionId = await begin({
      stack: 'ardupilot', controllerSerial: 'SER-1', firmwareVersion: '4.7.0', boardId: '50', __skipPhase: true,
    });
    const { json } = await post('/firmware/install-sessions/verify-complete', { sessionId });
    expect(json.verified).toBe(false);
    expect(json.detail).toMatch(/No completed flash-verification phase/);
    expect(gcs.installSessions.listIncomplete().map((s) => s.sessionId)).toContain(sessionId);
  });

  it('restart-requested sessions marked interrupted by a GCS restart can still verify; interrupted programming cannot', async () => {
    // Programming finished (restart-requested), then the app restarted and
    // the startup scan marked the session 'interrupted' preserving the
    // reached phase. Verification must judge by the effective phase: the
    // gate passes and only the missing live vehicle blocks confirmation.
    const done = await begin({ stack: 'ardupilot', controllerSerial: 'SER-RESTART', firmwareVersion: '4.7.0', boardId: '50' });
    const midWrite = await begin({
      stack: 'ardupilot', controllerSerial: 'SER-MIDWRITE', firmwareVersion: '4.7.0', boardId: '50', __skipPhase: true,
    });
    await post('/firmware/install-sessions/phase', { sessionId: midWrite, phase: 'programming' });
    gcs.installSessions.detectInterrupted(Date.now(), 0);

    const doneCheck = await post('/firmware/install-sessions/verify-complete', { sessionId: done });
    expect(doneCheck.json.verified).toBe(false);
    expect(doneCheck.json.detail).toMatch(/recorded controller serial/);
    expect(doneCheck.json.detail).not.toMatch(/No completed flash-verification phase/);

    const midCheck = await post('/firmware/install-sessions/verify-complete', { sessionId: midWrite });
    expect(midCheck.json.verified).toBe(false);
    expect(midCheck.json.detail).toMatch(/No completed flash-verification phase.*effective phase: programming/);
  });

  it('verify-complete for MSP stacks requires a port for the backend probe', async () => {
    const sessionId = await begin({
      kind: 'dfu', stack: 'betaflight', controllerSerial: 'BF-1', firmwareVersion: '4.7.3', target: 'MATEKF405TE',
    });
    const { json } = await post('/firmware/install-sessions/verify-complete', { sessionId });
    expect(json.verified).toBe(false);
    expect(json.kind).toBe('msp');
    expect(json.detail).toMatch(/serial port is required/);
  });

  it('MSP sessions with incomplete recorded identity stay unconfirmed', async () => {
    const missingVersion = await begin({
      kind: 'dfu', stack: 'betaflight', controllerSerial: 'BF-2', target: 'MATEKF405TE',
    });
    const r1 = await post('/firmware/install-sessions/verify-complete', { sessionId: missingVersion, port: '/dev/ttyACM9' });
    expect(r1.json.verified).toBe(false);
    expect(JSON.stringify(r1.json)).toMatch(/identity is incomplete/);

    const missingTarget = await begin({
      kind: 'dfu', stack: 'inav', controllerSerial: 'INAV-2', firmwareVersion: '7.0.0',
    });
    const r2 = await post('/firmware/install-sessions/verify-complete', { sessionId: missingTarget, port: '/dev/ttyACM9' });
    expect(r2.json.verified).toBe(false);
    expect(JSON.stringify(r2.json)).toMatch(/identity is incomplete/);

    const missingSerial = await begin({
      kind: 'dfu', stack: 'betaflight', firmwareVersion: '4.7.3', target: 'MATEKF405TE',
    });
    const r3 = await post('/firmware/install-sessions/verify-complete', { sessionId: missingSerial, port: '/dev/ttyACM9' });
    expect(r3.json.verified).toBe(false);
    expect(JSON.stringify(r3.json)).toMatch(/no controller serial/);
  });

  it('application DFU sessions never complete on USB reappearance — telemetry required', async () => {
    const sessionId = await begin({
      kind: 'dfu', stack: 'ardupilot', controllerSerial: 'DFU-APP-1', firmwareVersion: '4.7.0', boardId: '50',
    });
    const { json } = await post('/firmware/install-sessions/verify-complete', { sessionId });
    expect(json.verified).toBe(false);
    expect(json.kind).toBe('telemetry');
  });

  it('verify-complete for bootloader sessions requires the recorded device to be present', async () => {
    const sessionId = await begin({ kind: 'dfu-bootloader', stack: 'px4', controllerSerial: 'DFU-ABSENT-1', boardId: '9' });
    const { json } = await post('/firmware/install-sessions/verify-complete', { sessionId });
    expect(json.verified).toBe(false);
    expect(json.kind).toBe('serial-bootloader');
  });
});
