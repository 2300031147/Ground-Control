import { describe, expect, it } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { previewRadio, previewSettings } from '../../src/api/settings.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';

const key = 'bench:1:1';
const auth = { actor: 'test', authorized: true };
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function run(sim: ReturnType<typeof createPx4Simulator>, test: (gcs: ReturnType<typeof createGcsEngine>) => Promise<void>) {
  const port = await sim.startTcpServer(0);
  const gcs = createGcsEngine({ logLevel: 'silent' });
  try {
    await gcs.engine.start();
    await gcs.connections.addLink({ id: 'bench', mode: 'client', type: 'tcp', host: '127.0.0.1', port });
    await gcs.connections.connect('bench');
    sim.emitHeartbeat();
    await pause(60);
    expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);
    await test(gcs);
  } finally {
    await gcs.engine.stop();
    await sim.stop();
  }
}

describe('Vehicle configuration', () => {
  it('preserves bytewise PX4 integer payloads, including NaN bit patterns', async () => {
    const sim = createPx4Simulator({ sysId: 1, params: [{ name: 'TEST_INT', type: 6, value: -1 }] });
    await run(sim, async ({ parameters }) => {
      expect(parameters.getParameter(key, 'TEST_INT')?.value).toBe(-1);
      for (const value of [16777217, 2147483647, -2147483648, -1]) {
        await parameters.setParameter(key, 'TEST_INT', value, auth);
        expect(sim.params[0]?.value).toBe(value);
        expect((await parameters.refreshParameter(key, 'TEST_INT')).value).toBe(value);
      }
    });
  });

  it('blocks invalid imports and detects external changes before writing', async () => {
    const sim = createArduPilotSimulator({ sysId: 1 });
    await run(sim, async gcs => {
      const p = gcs.parameters;
      for (const text of ['1 2 BATT_CAPACITY 5300 9','1 1 BATT_CAPACITY NaN 9','1 1 INS_ACC_ID 2 9',
        '1 1 BATT_CAPACITY 5400 9\n1 1 BATT_CAPACITY 5500 9','1 1 UNKNOWN 1 9']) {
        expect(p.previewFile(key, text).errors.length).toBeGreaterThan(0);
      }
      const plan = previewSettings(gcs, key, { BATT_CAPACITY: 'default' });
      expect(plan.changes[0]?.value).toBe(3300);
      sim.params[1]!.value = 5050;
      const result = await p.applyFile(key, plan.text, plan.revision, auth);
      expect(result).toMatchObject({ complete: false, applied: [], failed: 'BATT_CAPACITY' });
      expect(sim.params[1]?.value).toBe(5050);
    });
  });

  it('requires explicit approval between radio capture and channel writes', async () => {
    const sim = createArduPilotSimulator({ sysId: 1, params: [
      { name: 'RC1_MIN', value: 1100, type: 4 }, { name: 'RC1_MAX', value: 1900, type: 4 },
      { name: 'RC1_TRIM', value: 1500, type: 4 },
    ] });
    await run(sim, async gcs => {
      const sample = (v: number) => sim.sendMessage('RC_CHANNELS', { chancount: 1, chan1_raw: v });
      sample(1500);
      await pause(60);
      const { sessionId } = await gcs.calibration.startCalibration(key, 'radio', auth);
      sample(1000);
      sample(2000);
      await pause(70);
      await gcs.calibration.confirmOperatorAction(sessionId);
      expect(() => previewRadio(gcs, key, sessionId, [{ channel: 1, trim: 2100 }])).toThrow();
      const plan = previewRadio(gcs, key, sessionId, [{ channel: 1, trim: 1505 }]);
      expect(sim.params.map(p => p.value)).toEqual([1100, 1900, 1500]);
      expect((await gcs.parameters.applyFile(key, plan.text, plan.revision, auth)).complete).toBe(true);
      expect(sim.params.map(p => p.value)).toEqual([1000, 2000, 1505]);
    });
  });

  it('requires matching PX4 completion text after command acceptance', async () => {
    const sim = createPx4Simulator({ sysId: 1 });
    await run(sim, async ({ calibration }) => {
      const { sessionId } = await calibration.startCalibration(key, 'gyroscope', auth);
      sim.sendMessage('STATUSTEXT', { text: '[cal] calibration done: mag' });
      await pause(80);
      expect(calibration.getCalibrationSession(sessionId).state).not.toBe('Completed');
      sim.sendMessage('STATUSTEXT', { text: '[cal] calibration done: gyro' });
      await pause(60);
      expect(calibration.getCalibrationSession(sessionId).state).toBe('Completed');
    });
  });
});
