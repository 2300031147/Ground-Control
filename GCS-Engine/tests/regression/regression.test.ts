import { afterEach, describe, expect, it } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';

describe('Regression Edge Cases', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('recovers vehicle from stale/disconnected heartbeat upon reconnect and prevents duplicate in-flight commands', async () => {
    const sim = createPx4Simulator({ sysId: 7, calibrationMode: 'fail_timeout' });
    const port = await sim.startTcpServer(0);

    const gcs = createGcsEngine({
      dbPath: ':memory:',
      logLevel: 'silent',
      telemetryStaleMs: 500,
      vehicleDisconnectMs: 1000,
    });
    await gcs.engine.start();

    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'reg-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await gcs.connections.connect('reg-tcp');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));

    const vKey = 'reg-tcp:7:1';
    expect(gcs.vehicles.getVehicle(vKey).connectionStatus).toBe('connected');

    // Wait for stale + disconnect timeout (monitor interval 500ms)
    await new Promise((r) => setTimeout(r, 1550));
    expect(gcs.vehicles.getVehicle(vKey).connectionStatus).toBe('disconnected');

    // Recover via new heartbeat
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));
    expect(gcs.vehicles.getVehicle(vKey).connectionStatus).toBe('connected');

    // Duplicate in-flight command prevention (mock drops ACK for PREFLIGHT_CALIBRATION)
    const auth = { authorized: true, actor: 'reg-tester' };
    const p1 = gcs.commands.sendCommand(vKey, { command: 241, params: [1], timeoutMs: 250 }, auth);
    await expect(
      gcs.commands.sendCommand(vKey, { command: 241, params: [1], timeoutMs: 250 }, auth),
    ).rejects.toThrow(/already in flight/i);
    await expect(p1).rejects.toThrow(/timed out/i);
  });

  it('aborts pending command via AbortSignal cleanly', async () => {
    const sim = createArduPilotSimulator({ sysId: 9, calibrationMode: 'fail_timeout' });
    const port = await sim.startTcpServer(0);

    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();

    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'abort-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await gcs.connections.connect('abort-tcp');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 30));

    const ac = new AbortController();
    const p = gcs.commands.sendCommand(
      'abort-tcp:9:1',
      { command: 241, params: [1], timeoutMs: 3000, signal: ac.signal },
      { authorized: true, actor: 'reg-tester' },
    );
    setTimeout(() => ac.abort(), 30);
    await expect(p).rejects.toThrow(/cancelled/i);
  });
});
