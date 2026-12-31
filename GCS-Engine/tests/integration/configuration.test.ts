import { describe, expect, it } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { setupOverview } from '../../src/api/setup.js';
import { previewRadio, previewSettings } from '../../src/api/settings.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';

const key = 'bench:1:1';
const auth = { actor: 'test', authorized: true };
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function run(sim: ReturnType<typeof createPx4Simulator>, test: (gcs: ReturnType<typeof createGcsEngine>) => Promise<void>, bench = false, deps?: Parameters<typeof createGcsEngine>[1]) {
  const port = await sim.startTcpServer(0);
  const gcs = createGcsEngine({ logLevel: 'silent', security: { allowBenchOutputs: bench, allowFlightControlCommands: bench } }, deps);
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

  it('gates CompassMot behind motor authorization, records COMPASSMOT_STATUS and requires samples to complete', async () => {
    const sim = createArduPilotSimulator({ sysId: 1, params: [{ name: 'COMPASSMOT_ENABLE', value: 1, type: 2 }] });
    await run(sim, async gcs => {
      gcs.vehicles.trustVehicle(key, true);
      await expect(gcs.calibration.startCalibration(key, 'compassmot', auth)).rejects.toThrow(/motor authorization/);
      await expect(gcs.calibration.startCalibration(key, 'compassmot', auth, { motorsAuthorized: true })).rejects.toThrow(/motor authorization/);
      const session = await gcs.calibration.startCalibration(key, 'compassmot', auth,
        { motorsAuthorized: true, propellersRemoved: true });
      expect(session.state).toBe('WaitingForOperatorConfirmation');
      expect(session.pendingOperatorAction).toBe('confirm_compassmot_running');
      expect(sim.receivedCommands).toHaveLength(0);
      await gcs.calibration.confirmOperatorAction(session.sessionId, 'confirm_compassmot_running');
      expect(gcs.calibration.getCalibrationSession(session.sessionId).pendingOperatorAction)
        .toBe('confirm_compassmot_complete');
      await expect(gcs.calibration.confirmOperatorAction(session.sessionId, 'confirm_compassmot_complete'))
        .rejects.toThrow(/COMPASSMOT_STATUS/);
      sim.sendMessage('COMPASSMOT_STATUS', {
        current: 3.5, CompensationX: 10, CompensationY: -4, CompensationZ: 2, throttle: 400, interference: 12,
      });
      await pause(70);
      // Task 027: a single sample is insufficient to confirm completion.
      await expect(gcs.calibration.confirmOperatorAction(session.sessionId, 'confirm_compassmot_complete'))
        .rejects.toThrow(/1\/5 minimum/);
      for (let i = 1; i <= 4; i++) {
        sim.sendMessage('COMPASSMOT_STATUS', {
          current: 3.5, CompensationX: 10 + i, CompensationY: -4, CompensationZ: 2,
          throttle: 400 + i * 100, interference: 12 + i * 3,
        });
      }
      await pause(120);
      const view = gcs.calibration.getCalibrationSession(session.sessionId);
      expect(view.compassMotSamples).toBe(5);
      expect(view.compassMotLatest).toMatchObject({ current: 3.5, throttle: 800, interference: 24 });
      const done = await gcs.calibration.confirmOperatorAction(session.sessionId, 'confirm_compassmot_complete');
      expect(done.state).toBe('Completed');
    }, true);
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

describe('Bench-only setup', () => {
  const request = { motor: 1, percent: 5, durationMs: 500, propellersRemoved: true } as const;
  it('limits desktop approval to one motor pulse and keeps arming blocked', async () => {
    const sim = createArduPilotSimulator({sysId: 1});
    let allow = false;
    await run(sim, async gcs => {
      gcs.vehicles.trustVehicle(key,true);
      await expect(gcs.flightControl.testMotor(key,request,auth)).rejects.toThrow(/cancelled/);
      allow = true;
      await expect(gcs.flightControl.testMotor(key,{...request,durationMs:10001},auth)).rejects.toThrow();
      expect((await gcs.flightControl.testMotor(key,{...request,durationMs:10000},auth)).accepted).toBe(true);
      expect(sim.receivedCommands.find(c=>c.command===209)?.params[3]).toBe(10);
      await expect(gcs.flightControl.armDisarm(key,true,auth)).rejects.toThrow(/policy/);
      expect(sim.receivedCommands.filter(c=>c.command===209)).toHaveLength(1);
      expect((await gcs.flightControl.stopMotorTest(key,auth)).accepted).toBe(true);
      expect(sim.receivedCommands.filter(c=>c.command===209).at(-1)?.params.slice(0,4)).toEqual([1,0,0,0]);
      await expect(gcs.flightControl.stopMotorTest(key,auth)).rejects.toThrow(/No active/);
    }, false, {approveMotor:async()=>allow});
  });
  it('keeps motor output and ESC startup disabled by default', async () => {
    const sim = createArduPilotSimulator({ sysId: 1, params: [{ name: 'ESC_CALIBRATION', value: 0, type: 2 }] });
    await run(sim, async gcs => {
      gcs.vehicles.trustVehicle(key, true);
      await expect(gcs.flightControl.testMotor(key, request, auth)).rejects.toThrow(/policy/);
      await expect(gcs.parameters.setParameter(key, 'ESC_CALIBRATION', 3, auth)).rejects.toThrow(/approval/);
      await expect(gcs.commands.sendCommand(key, { command: 241, params: [0,0,0,0,0,0,1] }, auth)).rejects.toThrow();
      expect(sim.params[0]?.value).toBe(0);
      expect(sim.receivedCommands.some(c => [209,241,310].includes(c.command))).toBe(false);
    });
  });

  it('requires trust, validates the range and prevents overlapping tests or arming', async () => {
    const sim = createArduPilotSimulator({ sysId: 1 });
    await run(sim, async gcs => {
      await expect(gcs.flightControl.testMotor(key, request, auth)).rejects.toThrow(/trusted/);
      gcs.vehicles.trustVehicle(key, true);
      await expect(gcs.flightControl.testMotor(key, { ...request, percent: 90 }, auth)).rejects.toThrow();
      const result = await gcs.flightControl.testMotor(key, request, auth);
      expect(result.accepted).toBe(true);
      expect(sim.receivedCommands.find(c => c.command === 209)?.params.slice(0,5)).toEqual([1,0,5,0.5,1]);
      await expect(gcs.flightControl.testMotor(key, request, auth)).rejects.toThrow(/active/);
      await expect(gcs.flightControl.armDisarm(key, true, auth)).rejects.toThrow(/active/);
      await expect(gcs.commands.sendCommand(key, { command: 400, params: [1] }, auth)).rejects.toThrow(/active/);
      expect(sim.armed).toBe(false);
    }, true);
  });

  it('separates ESC scheduling from ordinary edits and never reboots automatically', async () => {
    const sim = createArduPilotSimulator({ sysId: 1, params: [{ name: 'ESC_CALIBRATION', value: 0, type: 2 }] });
    await run(sim, async gcs => {
      gcs.vehicles.trustVehicle(key, true);
      expect(previewSettings(gcs, key, { ESC_CALIBRATION: 3 }).errors).toHaveLength(1);
      await expect(gcs.parameters.setParameter(key, 'ESC_CALIBRATION', 3, auth)).rejects.toThrow();
      await gcs.parameters.scheduleEscCalibration(key, 3, auth, { propellersRemoved: true, confirmNextBoot: true });
      expect(sim.params[0]?.value).toBe(3);
      expect(sim.receivedCommands.some(c => c.command === 246)).toBe(false);
    }, true);
  });

  it('reports missing compass priorities, channel mapping and uncategorized parameters', async () => {
    const sim = createArduPilotSimulator({ sysId: 1, params: [
      { name: 'COMPASS_DEV_ID', value: 1234, type: 6 }, { name: 'COMPASS_PRIO2_ID', value: 4567, type: 6 },
      { name: 'RCMAP_YAW', value: 4, type: 2 }, { name: 'SERVO1_FUNCTION', value: 33, type: 4 },
      { name: 'EXAMPLE', value: 1, type: 9 },
    ] });
    await run(sim, async gcs => {
      const setup = setupOverview(gcs, key);
      expect(setup.compassPriority[0]?.state).toBe('missing');
      expect(setup.axes[0]?.channel).toBe(4);
      expect(setup.outputs[0]?.functionId).toBe(33);
      expect(setup.groups.find(g => g.id === 'other')?.names).toEqual(['EXAMPLE']);
    });
  });

  it('enforces PX4 ESC confirmations and sends bounded actuator commands', async () => {
    const sim = createPx4Simulator({ sysId: 1 });
    await run(sim, async gcs => {
      gcs.vehicles.trustVehicle(key, true);
      await expect(gcs.calibration.startCalibration(key, 'esc', auth)).rejects.toThrow(/confirmations/);
      const esc = await gcs.calibration.startCalibration(key, 'esc', auth, { propellersRemoved: true, batteryDisconnected: true });
      await pause(70);
      expect(sim.receivedCommands.some(c => c.command === 241 && c.params[6] === 1)).toBe(true);
      sim.sendMessage('STATUSTEXT', { text: '[cal] calibration done: esc' });
      await pause(70);
      expect(gcs.calibration.getCalibrationSession(esc.sessionId).state).toBe('Completed');
      await gcs.flightControl.testMotor(key, request, auth);
      const command = sim.receivedCommands.find(c => c.command === 310);
      expect(command?.params[0]).toBeCloseTo(0.05);
      expect(command?.params[4]).toBe(1);
    }, true);
  });

  it('rejects missing headings and propagates a known heading and compass selection', async () => {
    const sim = createArduPilotSimulator({ sysId: 1 });
    await run(sim, async gcs => {
      await expect(gcs.calibration.startCalibration(key, 'fixed_yaw_compass', auth)).rejects.toThrow(/heading/);
      const session = await gcs.calibration.startCalibration(key, 'fixed_yaw_compass', auth,
        { headingDeg: 90, compassMask: 2, latitude: 41, longitude: -70 });
      expect(session.state).toBe('Completed');
      expect(sim.receivedCommands.find(c => c.command === 42006)?.params.slice(0,4)).toEqual([90,2,41,-70]);
    });
  });
});

describe('motor test session and sampling', () => {
  const request = { motor: 1, percent: 5, durationMs: 10000, propellersRemoved: true } as const;
  it('exposes pending tests and stops the original pulse when its ACK was lost', async () => {
    const sim = createArduPilotSimulator({sysId: 1});
    await run(sim, async gcs => {
      gcs.vehicles.trustVehicle(key,true);
      const send = sim.sendMessage.bind(sim);
      sim.sendMessage = (name, fields, component) => {
        if (name === 'COMMAND_ACK' && fields.command === 209 && sim.receivedCommands.filter(c=>c.command === 209).length === 1) return;
        send(name, fields, component);
      };
      const start = gcs.flightControl.testMotor(key, request, auth).catch(e => e);
      await pause(100);
      const status = gcs.flightControl.controlStatus();
      expect(status.flightCommands).toBe(false);
      const pending = status.motorTests[0]!;
      expect(pending).toMatchObject({phase:'pending', motor:1, vehicleKey:key});
      await expect(gcs.flightControl.stopMotorTest(key, auth, 'old')).rejects.toThrow(/session/);
      const stop = await gcs.flightControl.stopMotorTest(key, auth, pending.id);
      expect(stop.accepted).toBe(false);
      expect(stop.message).toMatch(/unconfirmed/);
      expect((await start).code).toBe('CANCELLED');
      expect(sim.receivedCommands.filter(c=>c.command===209).map(c=>c.params[2])).toEqual([5,0]);
      expect(gcs.flightControl.controlStatus().motorTests[0]?.phase).toBe('uncertain');
    }, false, {approveMotor:async()=>true});
  });

  it('acquires samples after lengthy approval and during a delayed motor ACK', async () => {
    const { identificationPlan, identifyMotor } = await import('../../src/api/motor-identification.js');
    const params = Object.entries({FRAME_CLASS:1, FRAME_TYPE:1, SERVO1_FUNCTION:33, SERVO2_FUNCTION:34,
      SERVO3_FUNCTION:35, SERVO4_FUNCTION:36}).map(([name,value])=>({name,value,type:9}));
    const sim = createArduPilotSimulator({sysId:1, mavType:2, params});
    await run(sim, async gcs => {
      gcs.vehicles.trustVehicle(key,true);
      const plan = identificationPlan(gcs,key);
      const send = sim.sendMessage.bind(sim);
      let pulseStart = 0;
      sim.sendMessage = (name, fields, component) => {
        if (name === 'COMMAND_ACK' && fields.command === 209) {
          pulseStart = Date.now();
          setTimeout(()=>send(name, fields, component),1150);
        } else send(name, fields, component);
      };
      const heartbeat = setInterval(()=>sim.emitHeartbeat(),400);
      const stream = setInterval(()=>send('SERVO_OUTPUT_RAW',{
        port:0, time_usec:Date.now()%100000, servo1_raw:Date.now()-pulseStart<1000 ? 1060 : 1000,
        servo2_raw:1000, servo3_raw:1000, servo4_raw:1000,
      }),45);
      try {
        const result = await identifyMotor(gcs,key,{revision:plan.revision, motor:1, propellersRemoved:true, secured:true, auth});
        expect(result).toMatchObject({match:true, channel:1, peakUs:1060});
        expect(sim.receivedCommands.filter(c=>c.command===209)).toHaveLength(1);
      } finally {
        clearInterval(stream);
        clearInterval(heartbeat);
      }
    },false,{approveMotor:async()=>{await pause(2400); return true;}});
  },12000);
});
