import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';

describe('End-to-End Backend Services Integration', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('runs parameters (gap recovery, backups, diff, restore), commands, missions, timesync, files, logs, recording & isolated playback', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-int-'));
    const dbPath = path.join(tmpDir, 'gcs.sqlite');

    const sim = createArduPilotSimulator({
      sysId: 1,
      broadcastUnindexedParam: true,
      dropParamIndexOnce: 2, // force gap recovery via PARAM_REQUEST_READ
    });
    const tcpPort = await sim.startTcpServer(0);

    const gcs = createGcsEngine({
      dbPath,
      recordingsDir: path.join(tmpDir, 'rec'),
      logLevel: 'silent',
    });
    await gcs.engine.start();

    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    await gcs.connections.addLink({
      id: 'tcp-ap',
      type: 'tcp',
      mode: 'client',
      host: '127.0.0.1',
      port: tcpPort,
    });
    await gcs.connections.connect('tcp-ap');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));

    const v = gcs.vehicles.listVehicles()[0]!;
    expect(v.identity.firmwareFamily).toBe('ardupilot');
    const vKey = v.identity.vehicleKey;

    // 1. Recording start
    const rec = gcs.recording.startRecording({ vehicleKey: vKey });
    sim.emitTelemetryTick(1);
    sim.emitTelemetryTick(2);
    await new Promise((r) => setTimeout(r, 40));

    // 2. Commands (read-only AUTOPILOT_VERSION + timesync)
    const verCmd = await gcs.commands.sendCommand(vKey, { command: 512, params: [148] });
    expect(verCmd.accepted).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    expect(gcs.vehicles.getVehicle(vKey).identity.firmwareVersion?.formatted).toContain('4.5.1');

    const ts = await gcs.vehicles.syncTime(vKey);
    expect(ts.rttMs).toBeGreaterThanOrEqual(0);

    // 3. Parameters: sync with missing-index gap recovery
    const sync = await gcs.parameters.syncParameters(vKey);
    expect(sync.complete).toBe(true);
    expect(sync.receivedCount).toBe(6);

    const backup1 = gcs.parameters.createBackup(vKey, 'baseline');
    const auth = { authorized: true, actor: 'test-engineer' };

    // Read-only param rejected
    await expect(gcs.parameters.setParameter(vKey, 'INS_ACC_ID', 999, auth)).rejects.toThrow(/read-only/i);

    // Valid param write + diff + restore
    const updated = await gcs.parameters.setParameter(vKey, 'BATT_CAPACITY', 6000, auth);
    expect(updated.value).toBe(6000);
    const diffs = gcs.parameters.compareParameters({ backupId: backup1.backupId }, { vehicleKey: vKey });
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({ name: 'BATT_CAPACITY', valueA: 5200, valueB: 6000, status: 'changed' });

    const restoreRes = await gcs.parameters.restoreBackup(vKey, backup1.backupId, auth);
    expect(restoreRes.restored).toContain('BATT_CAPACITY');
    expect(restoreRes.skippedReadOnly).toContain('INS_ACC_ID');
    expect(gcs.parameters.getParameter(vKey, 'BATT_CAPACITY')?.value).toBe(5200);

    // 3b. Extended Parameters (PARAM_EXT_*)
    const extSync = await gcs.parameters.syncExtendedParameters(vKey);
    expect(extSync.complete).toBe(true);
    expect(extSync.params.find((p) => p.name === 'CAM_MODE')?.value).toBe('photo');
    const extAck = await gcs.parameters.setExtendedParameter(vKey, 'CAM_MODE', 'video', auth);
    expect(extAck.accepted).toBe(true);
    expect(extAck.value).toBe('video');

    // 4. Missions upload/download/WPL/JSON
    const plan = {
      type: 'mission' as const,
      items: [
        { seq: 0, frame: 3, command: 16, current: true, autocontinue: true, param1: 0, param2: 0, param3: 0, param4: 0, latDeg: 37.422, lonDeg: -122.084, altM: 30 },
        { seq: 1, frame: 3, command: 20, current: false, autocontinue: true, param1: 0, param2: 0, param3: 0, param4: 0, latDeg: 37.423, lonDeg: -122.085, altM: 30 },
      ],
    };
    const wpl = gcs.missions.exportWpl(plan);
    const reimported = gcs.missions.importWpl(wpl);
    gcs.vehicles.trustVehicle(vKey, true);
    await gcs.missions.uploadMission(vKey, reimported, auth);
    const downloaded = await gcs.missions.downloadMission(vKey, 'mission');
    expect(downloaded.items).toHaveLength(2);
    expect(downloaded.items[0]!.latDeg).toBeCloseTo(37.422, 4);

    // 5. MAVFTP & Autopilot Logs
    const fileBytes = await gcs.vehicles.downloadFile(vKey, '/etc/version.txt');
    expect(new TextDecoder().decode(fileBytes)).toContain('ardupilot-mock');

    const apLogs = await gcs.vehicles.listAutopilotLogs(vKey);
    expect(apLogs).toHaveLength(1);
    const logData = await gcs.vehicles.downloadAutopilotLog(vKey, apLogs[0]!.id, apLogs[0]!.sizeBytes);
    expect(new TextDecoder().decode(logData)).toContain('FMT');

    // 6. Stop recording & verify isolated playback (must NOT transmit to live link!)
    const stoppedRec = gcs.recording.stopRecording(rec.recordingId);
    expect(stoppedRec.packetCount).toBeGreaterThan(5);

    const txBeforePlayback = gcs.connections.getLinkStats('tcp-ap').packetsSent;
    gcs.playback.openRecording(rec.recordingId);
    const pbSnap = gcs.playback.stepAll();
    expect(pbSnap?.flight.attitude.value).not.toBeNull();
    const csvPath = path.join(tmpDir, 'export.csv');
    const jsonPath = path.join(tmpDir, 'export.json');
    expect(gcs.playback.exportCsv(rec.recordingId, csvPath).count).toBeGreaterThan(5);
    expect(gcs.playback.exportJson(rec.recordingId, jsonPath).count).toBeGreaterThan(5);
    expect(gcs.connections.getLinkStats('tcp-ap').packetsSent).toBe(txBeforePlayback);
  });

  it('orchestrates ArduPilot 6-axis accel & compass calibration and PX4 failure/cancel flows', async () => {
    const simAp = createArduPilotSimulator({ sysId: 1 });
    const portAp = await simAp.startTcpServer(0);

    const simPxFail = createPx4Simulator({ sysId: 2, calibrationMode: 'fail_ack' });
    const portPx = await simPxFail.startTcpServer(0);

    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();

    cleanups.push(async () => {
      await gcs.engine.stop();
      await simAp.stop();
      await simPxFail.stop();
    });

    await gcs.connections.addLink({ id: 'ap', type: 'tcp', mode: 'client', host: '127.0.0.1', port: portAp });
    await gcs.connections.addLink({ id: 'px', type: 'tcp', mode: 'client', host: '127.0.0.1', port: portPx });
    await gcs.connections.connect('ap');
    await gcs.connections.connect('px');
    simAp.emitHeartbeat();
    simPxFail.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));

    const auth = { authorized: true, actor: 'cal-operator' };

    // ArduPilot 6-axis accelerometer calibration
    const accelSession = await gcs.calibration.startCalibration('ap:1:1', 'accelerometer', auth, { timeoutMs: 3000 });
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const cur = gcs.calibration.getCalibrationSession(accelSession.sessionId);
      if (cur.state === 'Completed' || cur.state === 'Failed') break;
      if (cur.state === 'WaitingForOperatorConfirmation') {
        await gcs.calibration.confirmOperatorAction(accelSession.sessionId);
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(gcs.calibration.getCalibrationSession(accelSession.sessionId).state).toBe('Completed');

    // ArduPilot compass calibration
    const magSession = await gcs.calibration.startCalibration('ap:1:1', 'compass', auth, { timeoutMs: 3000 });
    await new Promise((r) => setTimeout(r, 60));
    expect(gcs.calibration.getCalibrationSession(magSession.sessionId).state).toBe('Completed');

    const simple = await gcs.calibration.startCalibration('ap:1:1', 'simple_accelerometer', auth);
    await new Promise(r => setTimeout(r, 65));
    expect(gcs.calibration.getCalibrationSession(simple.sessionId).state).toBe('Completed');
    expect(simAp.receivedCommands.some(c => c.command === 241 && c.params[4] === 4)).toBe(true);
    const review = await gcs.calibration.startCalibration('ap:1:1', 'compass', auth, { compassMask: 3, reviewCompass: true });
    await new Promise(r => setTimeout(r, 60));
    expect(gcs.calibration.getCalibrationSession(review.sessionId).state).toBe('InProgress');
    simAp.sendMessage('MAG_CAL_PROGRESS', { compass_id: 1, cal_mask: 3, completion_pct: 52 });
    await new Promise(r => setTimeout(r, 40));
    expect(gcs.calibration.getCalibrationSession(review.sessionId).compassProgress).toMatchObject({ 0: 100, 1: 52 });
    simAp.sendMessage('MAG_CAL_REPORT', { compass_id: 1, cal_mask: 3, cal_status: 4, fitness: 3, autosaved: 0 });
    await new Promise(r => setTimeout(r, 40));
    expect(gcs.calibration.getCalibrationSession(review.sessionId).pendingOperatorAction).toBe('accept_compass');
    await expect(gcs.calibration.confirmOperatorAction(review.sessionId)).rejects.toThrow(/acceptance/);
    expect((await gcs.calibration.confirmOperatorAction(review.sessionId, 'accept_compass')).state).toBe('Completed');
    const rcFrame = (v: number) => simAp.sendMessage('RC_CHANNELS', { chancount: 2, chan1_raw: v, chan2_raw: 65535 });
    rcFrame(1500);
    await new Promise(r => setTimeout(r, 40));
    const rc = await gcs.calibration.startCalibration('ap:1:1', 'radio', auth);
    await expect(gcs.calibration.confirmOperatorAction(rc.sessionId)).rejects.toThrow(/movement/);
    rcFrame(1010);
    rcFrame(1990);
    rcFrame(1505);
    await new Promise(r => setTimeout(r, 70));
    const capture = await gcs.calibration.confirmOperatorAction(rc.sessionId);
    expect(capture.radioEndpoints).toEqual({ 1: { min: 1010, max: 1990, latest: 1505, samples: 3 } });
    expect(capture.verificationResult?.captureOnly).toBe(true);

    // Armed precondition blocked
    simAp.armed = true;
    simAp.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 25));
    const armedFail = await gcs.calibration.startCalibration('ap:1:1', 'gyroscope', auth);
    expect(armedFail.state).toBe('Failed');
    expect(armedFail.failureReason).toMatch(/disarmed/i);

    // PX4 negative ACK calibration failure
    const pxFail = await gcs.calibration.startCalibration('px:2:1', 'gyroscope', auth, { timeoutMs: 2000 });
    await new Promise((r) => setTimeout(r, 40));
    expect(gcs.calibration.getCalibrationSession(pxFail.sessionId).state).toBe('Failed');

    // Operator cancellation
    simAp.armed = false;
    simAp.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 25));
    const cancelSess = await gcs.calibration.startCalibration('ap:1:1', 'accelerometer', auth, { timeoutMs: 5000 });
    await new Promise((r) => setTimeout(r, 20));
    const cancelled = await gcs.calibration.cancelCalibration(cancelSess.sessionId);
    expect(cancelled.state).toBe('Cancelled');
  });
});
