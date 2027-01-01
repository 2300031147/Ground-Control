import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';

describe('Security Controls & Regression Protections', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('blocks unauthorized state changes, untrusted vehicles, arbitrary commands, and flight control commands', async () => {
    const sim = createArduPilotSimulator({ sysId: 1 });
    const tcpPort = await sim.startTcpServer(0);

    const gcs = createGcsEngine({
      dbPath: ':memory:',
      logLevel: 'silent',
      security: {
        requireExplicitTrustForStateChanges: true,
        allowFlightControlCommands: false,
      },
    });
    await gcs.engine.start();

    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'sec-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port: tcpPort });
    await gcs.connections.connect('sec-tcp');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 30));

    const vKey = 'sec-tcp:1:1';
    expect(gcs.vehicles.getVehicle(vKey).identity.trusted).toBe(false);

    // Unauthorized parameter write rejected
    await expect(
      gcs.parameters.setParameter(vKey, 'BATT_CAPACITY', 4000, { authorized: false, actor: 'anon' }),
    ).rejects.toThrow(/authorization/i);

    // Authorized but untrusted vehicle rejected when strict trust is enabled
    await expect(
      gcs.parameters.setParameter(vKey, 'BATT_CAPACITY', 4000, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/trusted/i);

    // Mark trusted, then verify arbitrary unknown command & flight-control ARM command are still blocked
    gcs.vehicles.trustVehicle(vKey, true);

    await expect(
      gcs.commands.sendCommand(vKey, { command: 31000 }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/permitted command policy/i);

    // Bootloader update without the ArduPilot magic number in param5 is refused
    await expect(
      gcs.commands.sendCommand(vKey, { command: 42650, params: [0, 0, 0, 0, 0, 0, 0] }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/adapter-declared parameter block/i);

    // Adapter-declared commands reject parameter blocks outside the declared ranges before reaching the wire
    await expect(
      gcs.commands.sendCommand(vKey, { command: 211, params: [7, 1, 0, 0, 0, 0, 0] }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/DO_GRIPPER parameter block/i);
    await expect(
      gcs.commands.sendCommand(vKey, { command: 211, params: [1, 3, 0, 0, 0, 0, 0] }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/DO_GRIPPER parameter block/i);
    await expect(
      gcs.commands.sendCommand(vKey, { command: 211, params: [1, 1, 0, 0, 0, 0, 1] }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/DO_GRIPPER parameter block/i);
    await expect(
      gcs.commands.sendCommand(vKey, { command: 211, params: [1, 1] }, { authorized: false, actor: 'anon' }),
    ).rejects.toThrow(/authorization/i);
    await expect(
      gcs.commands.sendCommand(vKey, { command: 183, params: [1, 2500, 0, 0, 0, 0, 0] }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/DO_SET_SERVO parameter block/i);
    await expect(
      gcs.commands.sendCommand(vKey, { command: 181, params: [7, 1, 0, 0, 0, 0, 0] }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/DO_SET_RELAY parameter block/i);

    await expect(
      gcs.commands.sendCommand(vKey, { command: 400, params: [1] }, { authorized: true, actor: 'ops' }),
    ).rejects.toThrow(/safety policy/i);

    // Invalid link config rejected via Zod
    await expect(
      gcs.connections.addLink({ id: 'bad link!', type: 'tcp', mode: 'client', host: '127.0.0.1', port: 99999 }),
    ).rejects.toThrow(/Invalid link config/i);

    // Signing key must be 32 bytes
    expect(() => gcs.connections.setSigningKey('sec-tcp', crypto.randomBytes(16))).toThrow(/32 bytes/i);
    expect(gcs.engine.getSecurityEvents().length).toBeGreaterThan(0);
  });
});
