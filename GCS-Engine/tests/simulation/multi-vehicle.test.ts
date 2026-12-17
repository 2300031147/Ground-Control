import { afterEach, describe, expect, it } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';

describe('Multi-Vehicle Simulation, Duplicate IDs, Stale/Reconnect & Telemetry Rate Scheduling', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('isolates two vehicles sharing systemId=1 across separate links and schedules telemetry rates', async () => {
    const simAp = createArduPilotSimulator({ sysId: 1 });
    const simPx = createPx4Simulator({ sysId: 1 }); // Duplicate sysId = 1!

    const portAp = await simAp.startTcpServer(0);
    const portPx = await simPx.startTcpServer(0);

    const gcs = createGcsEngine({
      dbPath: ':memory:',
      logLevel: 'silent',
      telemetryStaleMs: 1000,
      vehicleDisconnectMs: 2500,
    });
    await gcs.engine.start();

    cleanups.push(async () => {
      await gcs.engine.stop();
      await simAp.stop();
      await simPx.stop();
    });

    await gcs.connections.addLink({ id: 'link-a', type: 'tcp', mode: 'client', host: '127.0.0.1', port: portAp });
    await gcs.connections.addLink({ id: 'link-b', type: 'tcp', mode: 'client', host: '127.0.0.1', port: portPx });
    await gcs.connections.connect('link-a');
    await gcs.connections.connect('link-b');

    simAp.emitHeartbeat();
    simPx.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));

    const vehicles = gcs.vehicles.listVehicles();
    expect(vehicles).toHaveLength(2);
    expect(vehicles.map((v) => v.identity.vehicleKey).sort()).toEqual(['link-a:1:1', 'link-b:1:1']);
    expect(gcs.vehicles.getVehicle('link-a:1:1').identity.firmwareFamily).toBe('ardupilot');
    expect(gcs.vehicles.getVehicle('link-b:1:1').identity.firmwareFamily).toBe('px4');

    // Command on link-a must never hit link-b
    await gcs.commands.sendCommand(
      'link-a:1:1',
      { command: 176, params: [1, 5, 0] }, // ArduPilot LOITER
      { authorized: true, actor: 'sim-test' },
    );
    expect(simAp.customMode).toBe(5);
    expect(simPx.receivedCommands).toHaveLength(0);

    // Telemetry rate subscription & observed vs requested reporting
    let delivered = 0;
    const unsub = gcs.telemetry.subscribeTelemetry(
      'link-a:1:1',
      { maxHz: 20, requestedStreams: [{ msgId: 30, hz: 10, priority: 'essential' }] },
      () => {
        delivered++;
      },
    );

    simAp.startTelemetryLoop(50);
    await new Promise((r) => setTimeout(r, 250));
    unsub();

    expect(delivered).toBeGreaterThan(0);
    expect(simAp.messageIntervals.get(30)).toBe(100000); // 10 Hz = 100,000 us
    const rateStatus = gcs.telemetry.getRateStatus('link-a:1:1');
    expect(rateStatus.find((r) => r.msgId === 30)?.requestedHz).toBe(10);
  });
});
