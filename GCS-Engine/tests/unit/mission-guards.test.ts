import { expect, it, vi } from 'vitest';
import { MissionDataService } from '../../src/services/missions/index.js';
import { planItem } from '../../src/services/missions/plan-file.js';
import { SecurityManager } from '../../src/security/index.js';
import type { VehicleRegistry } from '../../src/vehicle/index.js';
import type { MissionMicroservice } from '../../src/microservices/index.js';

const key = 'bench:1:1';
const auth = { authorized: true, actor: 'unit' };

it.each([
  ['armed', true, 0, 'connected'],
  ['unknown', null, 0, 'connected'],
  ['expired', false, 12000, 'connected'],
  ['disconnected', false, 0, 'disconnected'],
  ['invalid timestamp', false, Number.NaN, 'connected'],
  ['future timestamp', false, -12000, 'connected'],
] as const)(
  'blocks mission changes before transport when %s',
  async (_label, armed, age, connectionStatus) => {
    const security = new SecurityManager({ requireExplicitTrustForStateChanges: true });
    security.setVehicleTrust(key, true);
    const session = {
      identity: { trusted: true },
      state: { armed },
      connectionStatus,
      lastHeartbeatAtMs: Date.now() - age,
    };
    const registry = { getSession: () => session } as unknown as VehicleRegistry;
    const transport = { upload: vi.fn(), clear: vi.fn() };
    const missions = new MissionDataService(registry, transport as unknown as MissionMicroservice, security);
    for (const type of ['mission', 'fence', 'rally'] as const) {
      await expect(missions.clearMission(key, type, auth)).rejects.toThrow(/fresh trusted disarmed/);
      await expect(
        missions.uploadMission(key, { type, items: [planItem(0, 16, 20, 70, 30)] }, auth),
      ).rejects.toThrow(/fresh trusted disarmed/);
    }
    expect(transport.clear).not.toHaveBeenCalled();
    expect(transport.upload).not.toHaveBeenCalled();
  },
);
