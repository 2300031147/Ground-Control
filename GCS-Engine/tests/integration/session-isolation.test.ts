import { it, expect } from 'vitest';
import { setTimeout as wait } from 'node:timers/promises';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator as ap } from '../../simulations/ardupilot/index.js';
import { createPx4Simulator as px } from '../../simulations/px4/index.js';
import { planItem } from '../../src/services/missions/plan-file.js';

const key = 'manual:1:1';
const auth = { authorized: true, actor: 'integration' };
for (const replacement of [ap, px]) {
  it('isolates a reused TCP name and IDs, replacement ' + replacement.name, async () => {
    const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    const a = ap({ params: [{ name: 'TEST_A', type: 9, value: 10 }] });
    const b = replacement({ params: [{ name: 'TEST_B', type: 9, value: 20 }] });
    async function connect(sim: typeof a) {
      const port = await sim.startTcpServer(0);
      await g.connections.addLink({ id: 'manual', mode: 'client', type: 'tcp', host: '127.0.0.1', port });
      await g.connections.connect('manual');
      sim.emitHeartbeat();
      await wait(100);
    }
    try {
      await g.engine.start();
      await connect(a);
      const start = g.vehicles.getVehicle(key).firstSeenAtMs;
      g.vehicles.trustVehicle(key, true);
      await g.parameters.syncParameters(key);
      await g.missions.uploadMission(key, { type: 'mission', items: [planItem(0, 16, 20, 70, 30)] }, auth);
      expect(g.missions.getCachedMission(key)?.items).toHaveLength(1);
      a.armed = true;
      a.emitHeartbeat();
      await wait(60);
      for (const type of ['mission', 'fence', 'rally'] as const)
        await expect(g.missions.clearMission(key, type, auth)).rejects.toThrow(/disarmed/);
      await g.connections.removeLink('manual');
      expect(g.missions.getCachedMission(key)).toBeNull();
      await connect(b);
      expect(g.vehicles.getVehicle(key).firstSeenAtMs).toBeGreaterThan(start);
      expect(g.vehicles.getVehicle(key).identity.trusted).toBe(false);
      expect(g.parameters.listParameters(key)).toEqual([]);
      await g.parameters.syncParameters(key);
      expect(g.parameters.listParameters(key).map((p) => p.name)).toEqual(['TEST_B']);
      expect(g.missions.getCachedMission(key)).toBeNull();
    } finally {
      await g.engine.stop();
      await a.stop();
      await b.stop();
    }
  });
}

it('requires an explicit decision for a WPL global waypoint and remaps jumps only when removing home', async () => {
  const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
  try {
    await g.engine.start();
    const text = [
      'QGC WPL 110',
      '0 1 0 16 0 0 0 0 -35 149 584 1',
      '1 0 3 22 0 0 0 NaN -35 149 30 1',
      '2 0 3 177 1 2 0 0 0 0 0 1',
    ].join('\n');
    expect(() => g.missions.importWpl(text)).toThrow(/home/);
    expect(g.missions.importWpl(text, 'mission', 'action').items).toHaveLength(3);
    expect(
      g.missions.importWpl(text, 'mission', 'home').items.map((i) => [i.seq, i.command, i.param1]),
    ).toEqual([
      [0, 22, 0],
      [1, 177, 0],
    ]);
    const converted = g.missions.importWpl(text, 'mission', 'home');
    expect(converted.plannedHomePosition).toEqual([-35, 149, 584]);
    expect(g.missions.importWpl(g.missions.exportWpl(converted), 'mission', 'home')).toEqual(converted);
    expect(() => g.missions.importWpl(text.replace('177 1', '177 0'), 'mission', 'home')).toThrow(/Jump/);
  } finally {
    await g.engine.stop();
  }
});
