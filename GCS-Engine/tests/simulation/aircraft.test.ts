import { it, expect } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { previewSettings } from '../../src/api/settings.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
const auth = { actor: 'bench', authorized: true },
  key = 'bench:1:1' as const;
const wait = () => new Promise((r) => setTimeout(r, 70));
for (const px of [true, false])
  it(
    (px ? 'PX4' : 'ArduPlane') + ' landing, tuning and terminal isolation',
    async () => {
      const gain = px ? 'FW_RR_P' : 'RLL_RATE_P';
      const params = Object.entries({
        [gain]: 0.1,
        ...(px ? { FW_AIRSPD_TRIM: 14, FW_R_LIM: 45, FW_LND_ANG: 6 } : { AIRSPEED_CRUISE: 15, TECS_SINK_MAX: 3 }),
      }).map(([name, value]) => ({ name, value, type: 9 }));
      const sim = (px ? createPx4Simulator : createArduPilotSimulator)({ params, mavType: 1 });
      const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
      await g.engine.start();
      const port = await sim.startTcpServer(0);
      const pulse = setInterval(() => sim.emitHeartbeat(), 400);
      try {
        await g.connections.addLink({ id: 'bench', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
        await g.connections.connect('bench');
        sim.emitHeartbeat();
        await wait();
        const open = { auth, action: 'open', confirmed: true };
        await expect(g.inputs.terminal(key, open)).rejects.toThrow();
        g.vehicles.trustVehicle(key, true);
        await g.parameters.syncParameters(key);
        const plan = {
          type: 'mission' as const,
          items: [189, px ? 31 : 16, 21].map((command, seq) => ({
            command,
            seq,
            current: false,
            autocontinue: true,
            frame: 3,
            param1: 0,
            param2: command === 31 ? 60 : 0,
            param3: 0,
            param4: command === 31 ? 1 : null,
            latDeg: seq === 2 ? 0.005 : 0,
            lonDeg: 0,
            altM: seq === 2 ? 0 : 30,
          })),
        };
        const wrong = structuredClone(plan);
        wrong.items[1]!.command = px ? 16 : 31;
        expect(() => g.missions.checkLanding(key, wrong)).toThrow(/Expected/);
        const bad = structuredClone(plan);
        bad.items[1]!.altM = 250;
        await expect(g.missions.uploadMission(key, bad, auth)).rejects.toThrow(/exceeds/);
        expect(sim.missionItems).toHaveLength(0);
        if (px) {
          bad.items[1]!.param2 = 1;
          expect(() => g.missions.checkLanding(key, bad)).toThrow(/bank/);
        }
        expect(g.missions.checkLanding(key, plan)).toContain('approach');
        await g.missions.uploadMission(key, plan, auth);
        expect((await g.missions.downloadMission(key)).items.map((p) => p.command)).toEqual([
          ...plan.items.map((p) => p.command),
        ]);
        const review = previewSettings(g, key, { [gain]: 0.12 });
        const applied = await g.parameters.applyFile(key, review.text, review.revision, auth);
        expect(applied.applied).toContain(gain);
        expect(g.parameters.getParameter(key, gain)?.value).toBeCloseTo(0.12);
        await g.parameters.restoreBackup(key, applied.backupId, auth);
        expect(g.parameters.getParameter(key, gain)?.value).toBeCloseTo(0.1);
        sim.sendMessage('ATTITUDE_TARGET', {
          time_boot_ms: 100,
          type_mask: 0,
          q: [1, 0, 0, 0],
          body_roll_rate: 0.12,
          body_pitch_rate: 0,
          body_yaw_rate: 0,
          thrust: 0.3,
        });
        sim.emitTelemetryTick(1);
        sim.emitTelemetryTick(5);
        await wait();
        const rows = g.inspector.tuning(key);
        expect(rows[0]?.target?.body_roll_rate).toBeCloseTo(0.12);
        expect(rows[1]?.target).toBeUndefined();
        if (!px) {
          // ArduPilot implements the same SERIAL_CONTROL device-10 shell; the
          // simulated prompt differs but open/exchange/close behave the same.
          const ardu = await g.inputs.terminal(key, open);
          expect(ardu.token).toBeTruthy();
          const arduSend = (input: string) =>
            g.inputs.terminal(key, { auth, token: ardu.token, action: 'exchange', input });
          await arduSend('help\n');
          await wait();
          expect((await arduSend('')).output).toContain('simulated help');
          await g.inputs.terminal(key, { auth, token: ardu.token, action: 'close' });
          await expect(g.inputs.terminal(key, { auth, token: ardu.token, action: 'exchange', input: '' })).rejects.toThrow();
          return;
        }
        const { token } = await g.inputs.terminal(key, open);
        await expect(g.inputs.terminal(key, open)).rejects.toThrow();
        await expect(g.inputs.terminal(key, { auth, action: 'exchange' })).rejects.toThrow();
        const send = (input: string) => g.inputs.terminal(key, { auth, token, action: 'exchange', input });
        const command = 'help ' + 'x'.repeat(100);
        await send(command + '\n');
        await wait();
        expect((await send('')).output).toContain('simulated ' + command);
        await send('\x03');
        await wait();
        expect((await send('')).output).toContain('^C');
        g.vehicles.trustVehicle(key, false);
        await expect(send('help\n')).rejects.toThrow();
        await wait();
        expect(sim.shellFlags).toBe(0);
        g.vehicles.trustVehicle(key, true);
        const renewed = await g.inputs.terminal(key, open);
        await wait();
        expect(sim.shellFlags).toBe(6);
        sim.armed = true;
        sim.emitHeartbeat();
        await new Promise((r) => setTimeout(r, 650));
        expect(sim.shellFlags).toBe(0);
        await expect(g.inputs.terminal(key, { auth, action: 'exchange', token: renewed.token })).rejects.toThrow(
          /expired/,
        );
        await expect(g.missions.uploadMission(key, plan, auth)).rejects.toThrow(/disarmed/);
      } finally {
        clearInterval(pulse);
        await g.engine.stop();
        await sim.stop();
      }
    },
    15000,
  );
