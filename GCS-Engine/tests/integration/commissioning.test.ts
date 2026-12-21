import { it, expect } from 'vitest';
import { setTimeout as pause } from 'node:timers/promises';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';
import { radioStep, motorPlan, inferRadio } from '../../src/api/commissioning.js';
const key = 'setup:1:1',
  auth = { actor: 'isolated', authorized: true };
for (const px of [true, false]) {
  it(
    'captures fresh RC frames, reviews motor changes and verifies readback on ' + (px ? 'PX4' : 'ArduPilot'),
    async () => {
      const base = [1500, 1501, 1000, 1499];
      const poses = [
        base,
        ...[1, 0, 3, 2].flatMap((axis) =>
          (axis === 0 ? [1000, 2000] : [2000, 1000]).map((n) => base.map((v, i) => (i === axis ? n : v))),
        ),
      ];
      const { values } = inferRadio(poses, px);
      const outputs: Record<string, number> = px
        ? { PWM_MAIN_FUNC1: 101, PWM_MAIN_FUNC2: 102 }
        : { SERVO1_FUNCTION: 33, SERVO2_FUNCTION: 34 };
      const params = Object.entries({ ...values, ...outputs, CA_ROTOR_COUNT: 2 }).map(([name, value]) => ({
        name,
        value: name.endsWith('_ROLL') ? 1 : name.endsWith('_PITCH') ? 2 : name.endsWith('_MAX') ? 1900 : value,
        type: px ? (name.endsWith('_REV') ? 9 : 6) : 4,
      }));
      const sim = (px ? createPx4Simulator : createArduPilotSimulator)({ sysId: 1, params });
      const port = await sim.startTcpServer(0);
      const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
      let index = 0;
      const stream = setInterval(() => {
        sim.emitHeartbeat();
        sim.sendMessage('RC_CHANNELS', {
          chancount: 4,
          ...Object.fromEntries(poses[index]!.map((x, i) => ['chan' + (i + 1) + '_raw', x])),
        });
      }, 45);
      try {
        await g.engine.start();
        await g.connections.addLink({ id: 'setup', mode: 'client', type: 'tcp', host: '127.0.0.1', port });
        await g.connections.connect('setup');
        await pause(140);
        await expect(radioStep(g, key, { step: 0 })).rejects.toThrow(/trusted/);
        g.vehicles.trustVehicle(key, true);
        await g.parameters.syncParameters(key);
        await expect(radioStep(g, key, { step: 3 })).rejects.toThrow(/order/);
        for (let i = 0; i < 9; i++) {
          index = i;
          expect((await radioStep(g, key, { step: i })).step).toBe(i + 1);
        }
        const { plan } = await radioStep(g, key, { step: 9 });
        expect(plan!.errors).toEqual([]);
        expect(sim.params.find((p) => p.name.endsWith('_ROLL'))?.value).toBe(1);
        expect((await g.parameters.applyFile(key, plan!.text, plan!.revision, auth)).complete).toBe(true);
        expect(sim.params.find((p) => p.name.endsWith('_ROLL'))?.value).toBe(2);
        const motor = motorPlan(g, key, { outputs, observations: [2, 1] });
        expect(motor.changes).toHaveLength(2);
        expect((await g.parameters.applyFile(key, motor.text, motor.revision, auth)).complete).toBe(true);
        expect(g.parameters.getParameter(key, px ? 'PWM_MAIN_FUNC1' : 'SERVO1_FUNCTION')?.value).toBe(
          px ? 102 : 34,
        );
        expect(() => motorPlan(g, key, { outputs, observations: [2, 1] })).toThrow(/changed/);
      } finally {
        clearInterval(stream);
        await g.engine.stop();
        await sim.stop();
      }
    },
    15000,
  );
}
