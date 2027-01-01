import { afterEach, describe, expect, it } from 'vitest';
import { setTimeout as wait } from 'node:timers/promises';
import { createGcsEngine } from '../../src/index.js';
import { planItem } from '../../src/services/missions/plan-file.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';

describe('Flight Control & Mission Execution Service (Safety-Gated)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('blocks all flight control and mission execution calls under default safe policy', async () => {
    const sim = createArduPilotSimulator({ sysId: 1 });
    const port = await sim.startTcpServer(0);

    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();
    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'fc-def', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await gcs.connections.connect('fc-def');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 35));

    const vKey = 'fc-def:1:1';
    const auth = { authorized: true, actor: 'operator-1' };

    await expect(gcs.flightControl.armDisarm(vKey, true, auth)).rejects.toThrow(/safety policy/i);
    await expect(gcs.flightControl.takeoff(vKey, 10, auth)).rejects.toThrow(/safety policy/i);
    await expect(gcs.flightControl.startMission(vKey, auth)).rejects.toThrow(/safety policy/i);
    expect(sim.armed).toBe(false);
    expect(gcs.commands.getCommandAuditLog(vKey).some((a) => a.outcome === 'blocked_by_safety_policy')).toBe(true);
  });

  it('waits for a later matching PX4 status and cancels selection across mission replacement', async () => {
    const sim = createPx4Simulator({ sysId: 2 });
    const port = await sim.startTcpServer(0);
    const gcs = createGcsEngine({
      dbPath: ':memory:', logLevel: 'silent', security: { allowFlightControlCommands: true },
    });
    await gcs.engine.start();
    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });
    const key = 'px:2:1';
    const auth = { authorized: true, actor: 'test' };
    await gcs.connections.addLink({ id: 'px', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await gcs.connections.connect('px');
    sim.emitHeartbeat();
    await wait(75);
    gcs.vehicles.trustVehicle(key, true);
    const upload = (alt: number) => gcs.missions.uploadMission(key, {
      type: 'mission', items: [planItem(0, 22, 20, 70, 30), planItem(1, 16, 20.01, 70, alt)],
    }, auth);
    const report = (total: number) => sim.sendMessage('MISSION_CURRENT', { seq: 0, total });
    await upload(40);
    const selection = gcs.flightControl.setCurrentMissionItem(key, 1, auth);
    report(2);
    await wait(325);
    report(1);
    await wait(75);
    expect(sim.currentMissionSeq).toBe(0);
    report(2);
    await selection;
    expect(sim.currentMissionSeq).toBe(1);

    await upload(50);
    const pending = gcs.flightControl.setCurrentMissionItem(key, 0, auth);
    await upload(60);
    report(2);
    await expect(pending).rejects.toThrow(/mission changed/i);
    expect(sim.currentMissionSeq).toBe(1);
  });

  it('executes arm/disarm, mode changes, takeoff, land, RTL, goto, and mission start when explicitly enabled in isolated simulation', async () => {
    const simAp = createArduPilotSimulator({ sysId: 1 });
    const apPort = await simAp.startTcpServer(0);

    const simPx = createPx4Simulator({ sysId: 2 });
    const pxPort = await simPx.startTcpServer(0);

    const gcs = createGcsEngine({
      dbPath: ':memory:',
      logLevel: 'silent',
      security: {
        allowFlightControlCommands: true,
        requireExplicitTrustForStateChanges: true,
      },
    });
    await gcs.engine.start();
    cleanups.push(async () => {
      await gcs.engine.stop();
      await simAp.stop();
      await simPx.stop();
    });

    await gcs.connections.addLink({ id: 'ap-fc', type: 'tcp', mode: 'client', host: '127.0.0.1', port: apPort });
    await gcs.connections.addLink({ id: 'px-fc', type: 'tcp', mode: 'client', host: '127.0.0.1', port: pxPort });
    await gcs.connections.connect('ap-fc');
    await gcs.connections.connect('px-fc');
    simAp.emitHeartbeat();
    simPx.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 35));

    const apKey = 'ap-fc:1:1';
    const pxKey = 'px-fc:2:1';
    const auth = { authorized: true, actor: 'sim-pilot' };

    // Untrusted vehicle still rejected even when allowFlightControlCommands=true
    await expect(gcs.flightControl.armDisarm(apKey, true, auth)).rejects.toThrow(/trusted/i);
    await expect(gcs.flightControl.setRoiLocation(apKey, 37.422, -122.084, 20, auth)).rejects.toThrow(/trusted/i);
    await expect(gcs.flightControl.changeSpeed(apKey, 5, auth)).rejects.toThrow(/trusted/i);
    await expect(gcs.flightControl.setHeading(apKey, 90, 45, 1, false, auth)).rejects.toThrow(/trusted/i);
    await expect(gcs.flightControl.setHome(apKey, true, undefined, undefined, undefined, auth)).rejects.toThrow(/trusted/i);
    await expect(gcs.flightControl.setFenceEnabled(apKey, true, false, auth)).rejects.toThrow(/trusted/i);
    await expect(gcs.flightControl.setGimbal(apKey, 0, 0, 0, auth)).rejects.toThrow(/trusted/i);
    await expect(gcs.flightControl.setVtolTransition(apKey, 'mc', auth)).rejects.toThrow(/trusted/i);

    gcs.vehicles.trustVehicle(apKey, true);
    gcs.vehicles.trustVehicle(pxKey, true);

    // ArduPilot flight sequence
    const modeRes = await gcs.flightControl.setFlightMode(apKey, 'GUIDED', auth);
    expect(modeRes.accepted).toBe(true);
    expect(simAp.customMode).toBe(4); // COPTER_MODE_GUIDED

    const armRes = await gcs.flightControl.armDisarm(apKey, true, auth);
    expect(armRes.accepted).toBe(true);
    expect(simAp.armed).toBe(true);

    expect((await gcs.flightControl.takeoff(apKey, 15, auth)).accepted).toBe(true);
    expect((await gcs.flightControl.gotoLocation(apKey, 37.422, -122.084, 20, auth)).accepted).toBe(true);
    expect((await gcs.flightControl.setRoiLocation(apKey, 37.422, -122.084, 20, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({
      command: 195,
      msgName: 'COMMAND_INT',
      params: [0, 0, 0, 0, 374220000, -1220840000, 20],
    });
    await expect(gcs.flightControl.setRoiLocation(apKey, 999, -122.084, 20, auth)).rejects.toThrow(/Invalid ROI coordinates/);
    expect((await gcs.flightControl.clearRoi(apKey, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 197, params: [0, 0, 0, 0, 0, 0, 0] });
    await expect(gcs.flightControl.changeSpeed(apKey, 0, auth)).rejects.toThrow(/Invalid speed/);
    expect((await gcs.flightControl.changeSpeed(apKey, 7.5, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 178, params: [1, 7.5, -1, 0, 0, 0, 0] });
    await expect(gcs.flightControl.setHeading(apKey, 400, 45, 1, false, auth)).rejects.toThrow(/Invalid heading/);
    await expect(gcs.flightControl.setHeading(apKey, 90, 0, 1, false, auth)).rejects.toThrow(/Invalid heading/);
    expect((await gcs.flightControl.setHeading(apKey, 90, 45, 1, false, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 115, params: [90, 45, 1, 0, 0, 0, 0] });
    expect((await gcs.flightControl.setHeading(apKey, 45.5, 30, -1, true, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 115, params: [45.5, 30, -1, 1, 0, 0, 0] });
    expect((await gcs.flightControl.setHome(apKey, true, undefined, undefined, undefined, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 179, params: [1, 0, 0, 0, 0, 0, 0] });
    await expect(gcs.flightControl.setHome(apKey, false, 91, 45, 0, auth)).rejects.toThrow(/Invalid home coordinates/);
    await expect(gcs.flightControl.setHome(apKey, false, undefined, undefined, 0, auth)).rejects.toThrow(/required/);
    expect((await gcs.flightControl.setHome(apKey, false, 90, 45, 100, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 179, params: [0, 0, 0, 0, 900000000, 450000000, 100] });
    expect((await gcs.flightControl.setFenceEnabled(apKey, true, true, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 207, params: [1, 1, 0, 0, 0, 0, 0] });
    expect((await gcs.flightControl.setFenceEnabled(apKey, false, false, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 207, params: [0, 0, 0, 0, 0, 0, 0] });
    await expect(gcs.flightControl.setGimbal(apKey, 200, 0, 0, auth)).rejects.toThrow(/Invalid gimbal/);
    expect((await gcs.flightControl.setGimbal(apKey, -45, 0, 90, auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 205, params: [-45, 0, 90, 0, 0, 0, 2] });
    await expect(gcs.flightControl.setVtolTransition(apKey, 'hover' as 'mc', auth)).rejects.toThrow(/VTOL state/);
    expect((await gcs.flightControl.setVtolTransition(apKey, 'fw', auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 3000, params: [4, 0, 0, 0, 0, 0, 0] });
    expect((await gcs.flightControl.setVtolTransition(apKey, 'mc', auth)).accepted).toBe(true);
    expect(simAp.receivedCommands.at(-1)).toMatchObject({ command: 3000, params: [3, 0, 0, 0, 0, 0, 0] });
    await gcs.flightControl.setCurrentMissionItem(apKey, 1, auth);
    for (let i = 0; i < 30 && simAp.currentMissionSeq !== 1; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(simAp.currentMissionSeq).toBe(1);
    expect((await gcs.flightControl.startMission(apKey, auth, 0, 2)).accepted).toBe(true);
    expect((await gcs.flightControl.pauseOrContinue(apKey, false, auth)).accepted).toBe(true);
    expect((await gcs.flightControl.returnToLaunch(apKey, auth)).accepted).toBe(true);
    expect((await gcs.flightControl.land(apKey, auth)).accepted).toBe(true);
    expect((await gcs.flightControl.armDisarm(apKey, false, auth)).accepted).toBe(true);
    expect(simAp.armed).toBe(false);

    // PX4 mode & arm
    const pxModeRes = await gcs.flightControl.setFlightMode(pxKey, 'AUTO.MISSION', auth);
    expect(pxModeRes.accepted).toBe(true);
    await new Promise((r) => setTimeout(r, 25));
    expect(gcs.vehicles.getVehicle(pxKey).modeName).toBe('AUTO.MISSION');
    expect((await gcs.flightControl.setRoiLocation(pxKey, 47.1, 8.5, 30, auth)).accepted).toBe(true);
    expect(simPx.receivedCommands.at(-1)).toMatchObject({
      command: 195,
      msgName: 'COMMAND_INT',
      params: [0, 0, 0, 0, 471000000, 85000000, 30],
    });
    expect((await gcs.flightControl.clearRoi(pxKey, auth)).accepted).toBe(true);
    expect(simPx.receivedCommands.at(-1)).toMatchObject({ command: 197 });
    expect((await gcs.flightControl.changeSpeed(pxKey, 6, auth)).accepted).toBe(true);
    expect(simPx.receivedCommands.at(-1)).toMatchObject({ command: 178, params: [1, 6, -1, 0, 0, 0, 0] });
    await expect(gcs.flightControl.setHeading(pxKey, 90, 45, 1, false, auth)).rejects.toThrow(/not supported/);
    expect((await gcs.flightControl.setHome(pxKey, true, undefined, undefined, undefined, auth)).accepted).toBe(true);
    expect(simPx.receivedCommands.at(-1)).toMatchObject({ command: 179, params: [1, 0, 0, 0, 0, 0, 0] });
    expect((await gcs.flightControl.setFenceEnabled(pxKey, true, false, auth)).accepted).toBe(true);
    expect(simPx.receivedCommands.at(-1)).toMatchObject({ command: 207, params: [1, 0, 0, 0, 0, 0, 0] });
    expect((await gcs.flightControl.setGimbal(pxKey, -30, 0, 45, auth)).accepted).toBe(true);
    expect(simPx.receivedCommands.at(-1)).toMatchObject({ command: 205, params: [-30, 0, 45, 0, 0, 0, 2] });
    expect((await gcs.flightControl.setVtolTransition(pxKey, 'fw', auth)).accepted).toBe(true);
    expect(simPx.receivedCommands.at(-1)).toMatchObject({ command: 3000, params: [4, 0, 0, 0, 0, 0, 0] });
  });

  it('streams FOLLOW_TARGET for PX4 and ArduPilot with fresh fixes only, rejecting stale and far fixes', async () => {
    const sim = createPx4Simulator({ sysId: 7 });
    const port = await sim.startTcpServer(0);
    const simAp = createArduPilotSimulator({ sysId: 8 });
    const apPort = await simAp.startTcpServer(0);
    const gcs = createGcsEngine({
      dbPath: ':memory:', logLevel: 'silent', security: { allowFlightControlCommands: true },
    });
    await gcs.engine.start();
    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
      await simAp.stop();
    });
    const key = 'pxf:7:1';
    const auth = { authorized: true, actor: 'test' };
    await gcs.connections.addLink({ id: 'pxf', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await gcs.connections.connect('pxf');
    await gcs.connections.addLink({ id: 'apf', type: 'tcp', mode: 'client', host: '127.0.0.1', port: apPort });
    await gcs.connections.connect('apf');
    sim.emitHeartbeat();
    simAp.emitHeartbeat();
    await wait(75);

    await expect(gcs.flightControl.followTarget(key, 47.1, 8.5, 500, Date.now(), auth)).resolves.toEqual({ sent: true });
    await expect(gcs.flightControl.followTarget(key, 47.1, 8.5, 500, Date.now() - 30_000, auth))
      .rejects.toThrow(/fresh operator fix/i);
    await expect(gcs.flightControl.followTarget(key, 47.1, 8.5, 500, Date.now() + 60_000, auth))
      .rejects.toThrow(/fresh operator fix/i);
    await expect(gcs.flightControl.followTarget(key, 999, 8.5, 500, Date.now(), auth))
      .rejects.toThrow(/Invalid follow-target/i);

    const apKey = 'apf:8:1';
    await expect(gcs.flightControl.followTarget(apKey, 47.1, 8.5, 500, Date.now(), auth)).resolves.toEqual({ sent: true });
    await wait(25);
    const ft = simAp.receivedMessages.filter((m) => m.msgName === 'FOLLOW_TARGET').at(-1);
    expect(ft).toBeTruthy();
    expect(ft!.fields.lat).toBe(471000000);
    expect(ft!.fields.lon).toBe(85000000);
    expect(ft!.fields.alt).toBe(500);
    expect(ft!.fields.est_capabilities).toBe(1);
  });
});
