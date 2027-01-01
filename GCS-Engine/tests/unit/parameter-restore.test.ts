import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildRestorePlan,
  classifyRestoreParameter,
  countRestorePlanStatuses,
  hashRestorePlan,
} from '../../src/services/parameters/restore.js';
import { StorageDatabase, StorageRepositories } from '../../src/storage/index.js';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { ParameterService } from '../../src/services/parameters/index.js';
import { RESET_PARAMETERS_COMMAND, resetDefaultsParams, resetParametersToDefaults } from '../../src/services/parameters/reset-defaults.js';
import type { ParameterBackupRecord } from '../../src/storage/repositories/index.js';

describe('classifyRestoreParameter', () => {
  it.each([
    'SYSID_THISMAV', 'SYSID_MYGCS', 'MAV_SYS_ID', 'MAV_COMP_ID', 'SERIAL1_BAUD',
    'SERIAL2_PROTOCOL', 'CAN_P1_NODEID', 'EK3_SRC1_OPTIONS', 'EK2_SRC1_POSXY',
    'FRAME_CLASS', 'FRAME_TYPE', 'SYS_AUTOSTART', 'BRD_SERIAL_NUM',
  ])('classifies %s as hard-excluded identity', (name) => {
    const c = classifyRestoreParameter(name);
    expect(c.category).toBe('identity');
    expect(c.excluded).toBe(true);
    expect(c.hardExcluded).toBe(true);
    expect(c.reason).toMatch(/Identity/);
  });

  it.each([
    'CAL_ACC0_ID', 'CAL_GYRO1_X', 'CAL_MAG0_DISABLED', 'CAL_BARO0_ID',
    'INS_ACCOFFS_X', 'INS_ACCSCALE_Y', 'AP_ACCEL_CAL_TILT', 'MAG_CAL_1',
    'COMPASS_OFS_X', 'COMPASS_DIA_X', 'COMPASS_DEV_ID', 'COMPASS_PRIO2_ID',
    'INS_ACC_ID', 'SENS_ACC0_ID', 'ESC_CALIBRATION',
  ])('classifies %s as hard-excluded calibration', (name) => {
    const c = classifyRestoreParameter(name);
    expect(c.category).toBe('calibration');
    expect(c.excluded).toBe(true);
    expect(c.hardExcluded).toBe(true);
  });

  it.each([
    'MOT_THR_MIN', 'MOT_BAT_VOLT_MIN', 'SERVO1_FUNCTION', 'SERVO5_MIN',
    'ESC_TELE_RATE', 'PWM_MAIN_FUNC1', 'CA_ROTOR_COUNT', 'CA_PWM_COUNT',
    'RCMAP_YAW',
  ])('classifies %s as preset-excluded actuator', (name) => {
    const c = classifyRestoreParameter(name);
    expect(c.category).toBe('actuator');
    expect(c.excluded).toBe(true);
    expect(c.hardExcluded).not.toBe(true);
  });

  it.each([
    'FS_THR_ENABLE', 'FS_GCS_ENABLE', 'FAILSAFE_ACTION', 'NAV_FAILSAFE_TIMEOUT',
    'BATT_FS_LOW_ACT', 'BATT_FS_CRITICAL_ACT', 'ARMING_CHECK', 'ARMING_REQUIRE',
    'COM_ARM_CHK', 'COM_ARM_WO_PREARM', 'GF_ACTION', 'COM_BAT_ACT',
  ])('classifies %s as preset-excluded safety', (name) => {
    const c = classifyRestoreParameter(name);
    expect(c.category).toBe('safety');
    expect(c.excluded).toBe(true);
    expect(c.hardExcluded).not.toBe(true);
  });

  it.each([
    'BATT_CAPACITY', 'BAT1_CAPACITY', 'COMPASS_USE', 'COMPASS_ENABLE',
    'WPNAV_SPEED', 'EK3_ENABLE', 'EKF2_MAG_TYPE', 'MPC_XY_VEL_MAX',
    'INS_GYRO_FILTER', 'LOCAL_POS_DECAY',
  ])('classifies %s as restorable general', (name) => {
    const c = classifyRestoreParameter(name);
    expect(c.category).toBe('general');
    expect(c.excluded).toBe(false);
  });
});

describe('buildRestorePlan', () => {
  const current = new Map<string, number>([
    ['BATT_CAPACITY', 6000],
    ['COMPASS_USE', 0],
    ['SYSID_THISMAV', 7],
    ['FS_THR_ENABLE', 0],
    ['SERVO1_MIN', 900],
    ['WPNAV_SPEED', 500],
  ]);
  const backup = new Map<string, number>([
    ['BATT_CAPACITY', 5200],
    ['COMPASS_USE', 1],
    ['SYSID_THISMAV', 1],
    ['FS_THR_ENABLE', 1],
    ['SERVO1_MIN', 1100],
    ['WPNAV_SPEED', 500],
    ['OLD_FIRMWARE_ONLY', 42],
  ]);

  it('assigns restorable/unchanged/excluded/missing statuses', () => {
    const plan = buildRestorePlan(current, backup);
    const byName = new Map(plan.map((e) => [e.name, e]));
    expect(byName.get('BATT_CAPACITY')?.status).toBe('restorable');
    expect(byName.get('WPNAV_SPEED')?.status).toBe('unchanged');
    expect(byName.get('SYSID_THISMAV')).toMatchObject({ status: 'excluded', category: 'identity' });
    expect(byName.get('FS_THR_ENABLE')).toMatchObject({ status: 'excluded', category: 'safety' });
    // Actuator OUTPUTS are preset-excluded by default.
    expect(byName.get('SERVO1_MIN')).toMatchObject({ status: 'excluded', category: 'actuator' });
    expect(byName.get('OLD_FIRMWARE_ONLY')?.status).toBe('missing-in-current');
    expect(countRestorePlanStatuses(plan)).toMatchObject({
      total: 7, restorable: 2, unchanged: 1, excluded: 3, 'missing-in-current': 1, 'not-selected': 0,
    });
  });

  it('opts actuator/safety in via includeCategories but never identity', () => {
    const plan = buildRestorePlan(current, backup, { includeCategories: ['general', 'actuator', 'safety', 'identity'] });
    const byName = new Map(plan.map((e) => [e.name, e]));
    expect(byName.get('SERVO1_MIN')?.status).toBe('restorable');
    expect(byName.get('FS_THR_ENABLE')?.status).toBe('restorable');
    expect(byName.get('SYSID_THISMAV')?.status).toBe('excluded');
  });

  it('honors selectedNames with not-selected status', () => {
    const plan = buildRestorePlan(current, backup, { selectedNames: ['BATT_CAPACITY'] });
    const byName = new Map(plan.map((e) => [e.name, e]));
    expect(byName.get('BATT_CAPACITY')?.status).toBe('restorable');
    expect(byName.get('COMPASS_USE')?.status).toBe('not-selected');
  });

  it('hashes plans canonically: order-independent, value-sensitive', () => {
    const a = buildRestorePlan(current, backup);
    const shuffledBackup = new Map([...backup].reverse());
    const shuffledCurrent = new Map([...current].reverse());
    expect(hashRestorePlan(buildRestorePlan(shuffledCurrent, shuffledBackup))).toBe(hashRestorePlan(a));
    const changed = new Map(current);
    changed.set('BATT_CAPACITY', 6100);
    expect(hashRestorePlan(buildRestorePlan(changed, backup))).not.toBe(hashRestorePlan(a));
    expect(hashRestorePlan(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('parameter backup firmware metadata (migration v2)', () => {
  it('persists firmware version/family and reads pre-v2 rows as null', () => {
    const storage = new StorageDatabase(':memory:');
    storage.start();
    try {
      const repos = new StorageRepositories(storage);
      repos.saveParameterBackup({
        backupId: 'with-meta',
        vehicleKey: 'bench:1:1',
        label: 'baseline',
        createdAtMs: 1,
        paramCount: 1,
        params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
        firmwareVersion: '4.5.1-stable',
        firmwareFamily: 'ardupilot',
        px4BoardId: 50,
      });
      expect(repos.getParameterBackup('with-meta')).toMatchObject({
        firmwareVersion: '4.5.1-stable',
        firmwareFamily: 'ardupilot',
        px4BoardId: 50,
      });
      expect(repos.listParameterBackups('bench:1:1')[0]).toMatchObject({
        backupId: 'with-meta',
        firmwareVersion: '4.5.1-stable',
        firmwareFamily: 'ardupilot',
      });

      // A row written before migration v2 (new columns NULL).
      const db = storage.getConnection();
      db.prepare(
        'INSERT INTO parameter_backups (backup_id, vehicle_key, label, created_at_ms, param_count, payload_json) VALUES (?, ?, ?, ?, ?, ?)',
      ).run('legacy', 'bench:1:1', 'old', 2, 0, '{}');
      expect(repos.getParameterBackup('legacy')).toMatchObject({
        firmwareVersion: null,
        firmwareFamily: null,
        // Pre-v13 rows read as no PX4 identity — never invented.
        px4BoardId: null,
      });

      const versions = (db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>)
        .map((r) => r.version);
      expect(versions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    } finally {
      storage.stop();
    }
  });
});

describe('parameter backup hardware revision & model (migration v15 / Task 016)', () => {
  it('persists hardwareRevision and boardModel across repository reads and reads pre-v15 rows as null', () => {
    const storage = new StorageDatabase(':memory:');
    storage.start();
    try {
      const repos = new StorageRepositories(storage);
      repos.saveParameterBackup({
        backupId: 'with-hw',
        vehicleKey: 'bench:1:1',
        label: 'hw-snapshot',
        createdAtMs: 10,
        paramCount: 1,
        params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
        firmwareVersion: '1.14.0',
        firmwareFamily: 'px4',
        deviceSerial: 'SER-HW-1',
        px4BoardId: 50,
        hardwareRevision: 'rev2',
        boardModel: 'Pixhawk4',
      });
      expect(repos.getParameterBackup('with-hw')).toMatchObject({
        hardwareRevision: 'rev2',
        boardModel: 'Pixhawk4',
      });
      expect(repos.listParameterBackups('bench:1:1')[0]).toMatchObject({
        backupId: 'with-hw',
        hardwareRevision: 'rev2',
        boardModel: 'Pixhawk4',
      });
      expect(repos.listParameterBackupsByDevice('SER-HW-1')[0]).toMatchObject({
        backupId: 'with-hw',
        hardwareRevision: 'rev2',
        boardModel: 'Pixhawk4',
      });

      // Row written before migration v15 (new columns NULL — never invented).
      const db = storage.getConnection();
      db.prepare(
        'INSERT INTO parameter_backups (backup_id, vehicle_key, label, created_at_ms, param_count, payload_json, device_serial) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run('pre-v15', 'bench:1:1', 'legacy-hw', 5, 0, '{}', 'SER-HW-1');
      expect(repos.getParameterBackup('pre-v15')).toMatchObject({
        hardwareRevision: null,
        boardModel: null,
      });
      expect(repos.listParameterBackups('bench:1:1').find((b) => b.backupId === 'pre-v15')).toMatchObject({
        hardwareRevision: null,
        boardModel: null,
      });
      expect(repos.listParameterBackupsByDevice('SER-HW-1').find((b) => b.backupId === 'pre-v15')).toMatchObject({
        hardwareRevision: null,
        boardModel: null,
      });
    } finally {
      storage.stop();
    }
  });

  const vehicleKey = 'bench:1:1';
  const baseBackup: ParameterBackupRecord = {
    backupId: 'hw-backup',
    vehicleKey,
    label: 'hw',
    createdAtMs: Date.now(),
    paramCount: 1,
    params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
    firmwareVersion: '1.14.0',
    firmwareFamily: 'px4',
    deviceSerial: null,
    px4BoardId: 50,
    hardwareRevision: 'rev2',
    boardModel: 'Pixhawk4',
  };

  function hwService(
    liveHardware: Record<string, unknown> | undefined,
    backup: ParameterBackupRecord,
    saved?: { rec?: ParameterBackupRecord },
  ) {
    const session = {
      identity: {
        vehicleKey,
        firmwareFamily: 'px4',
        linkId: 'sim',
        systemId: 1,
        componentId: 1,
        firmwareVersion: { formatted: '1.14.0' },
        hardware: liveHardware,
      },
      adapter: { family: 'px4', getParameterMetadata: () => undefined },
      parameterCache: new Map([
        ['BATT_CAPACITY', { name: 'BATT_CAPACITY', value: 6000, wireType: 9, index: 0, count: 1 }],
      ]),
      parameterCountExpected: 1,
    };
    const repos = {
      getParameterBackup: () => backup,
      saveParameterBackup: (rec: ParameterBackupRecord) => { if (saved) saved.rec = rec; },
      getFirmwareInstallSession: () => null,
    };
    return new ParameterService(
      { getSession: () => session } as never,
      {} as never,
      { assertAuthorized: () => undefined } as never,
      repos as never,
      undefined,
      (async () => null) as never,
    );
  }

  it('createBackup records hardwareRevision and boardModel only when genuinely reported', () => {
    const savedWith: { rec?: ParameterBackupRecord } = {};
    const svcWith = hwService(
      { boardVersion: 0, vendorId: 0x26ac, productId: 0x0032, px4BoardId: 50, hardwareRevision: 'rev2', boardModel: 'Pixhawk4' },
      baseBackup,
      savedWith,
    );
    const recWith = svcWith.createBackup(vehicleKey as never, 'with-hw');
    expect(recWith.hardwareRevision).toBe('rev2');
    expect(recWith.boardModel).toBe('Pixhawk4');
    expect(savedWith.rec?.hardwareRevision).toBe('rev2');
    expect(savedWith.rec?.boardModel).toBe('Pixhawk4');

    const savedWithout: { rec?: ParameterBackupRecord } = {};
    const svcWithout = hwService(
      { boardVersion: 0, vendorId: 0x26ac, productId: 0x0032, px4BoardId: 50 },
      baseBackup,
      savedWithout,
    );
    const recWithout = svcWithout.createBackup(vehicleKey as never, 'without-hw');
    expect(recWithout.hardwareRevision).toBeNull();
    expect(recWithout.boardModel).toBeNull();
    expect(savedWithout.rec?.hardwareRevision).toBeNull();
    expect(savedWithout.rec?.boardModel).toBeNull();
  });

  it('blocks restore with CONFLICT when hardwareRevision or boardModel mismatches', async () => {
    const revMismatch = hwService(
      { px4BoardId: 50, hardwareRevision: 'rev3', boardModel: 'Pixhawk4' },
      baseBackup,
    );
    const revPreview = await revMismatch.previewRestore(vehicleKey as never, 'hw-backup');
    expect(revPreview.compatible).toBe(false);
    expect(revPreview.boardIdentityStatus).toBe('mismatch');
    expect(revPreview.note).toMatch(/hardware revision 'rev3' does not match the backup hardware revision 'rev2'/);
    await expect(revMismatch.restoreBackup(vehicleKey as never, 'hw-backup', auth as never))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(revMismatch.applyRestore(vehicleKey as never, 'hw-backup', ['BATT_CAPACITY'], revPreview.revision, auth as never))
      .rejects.toMatchObject({ code: 'CONFLICT' });

    const modelMismatch = hwService(
      { px4BoardId: 50, hardwareRevision: 'rev2', boardModel: 'Pixhawk4Mini' },
      baseBackup,
    );
    const modelPreview = await modelMismatch.previewRestore(vehicleKey as never, 'hw-backup');
    expect(modelPreview.compatible).toBe(false);
    expect(modelPreview.boardIdentityStatus).toBe('mismatch');
    expect(modelPreview.note).toMatch(/hardware model 'Pixhawk4Mini' does not match the backup hardware model 'Pixhawk4'/);
    await expect(modelMismatch.restoreBackup(vehicleKey as never, 'hw-backup', auth as never))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(modelMismatch.applyRestore(vehicleKey as never, 'hw-backup', ['BATT_CAPACITY'], modelPreview.revision, auth as never))
      .rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('does not let a missing earlier board ID mask a revision or model mismatch', async () => {
    const svc = hwService(
      { hardwareRevision: 'rev3', boardModel: 'Pixhawk4' },
      baseBackup,
    );
    const preview = await svc.previewRestore(vehicleKey as never, 'hw-backup');
    expect(preview.compatible).toBe(false);
    expect(preview.boardIdentityStatus).toBe('mismatch');
    expect(preview.note).toMatch(/hardware revision 'rev3' does not match/);
    await expect(svc.restoreBackup(vehicleKey as never, 'hw-backup', auth as never))
      .rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('surfaces unverified status and warnings when live revision/model evidence is missing', async () => {
    const svc = hwService({ px4BoardId: 50 }, baseBackup);
    const preview = await svc.previewRestore(vehicleKey as never, 'hw-backup');
    expect(preview.compatible).toBe(true);
    expect(preview.boardIdentityStatus).toBe('unverified');
    expect(preview.boardIdentityWarnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Live hardware revision unavailable/),
        expect.stringMatching(/Live hardware model unavailable/),
      ]),
    );
    expect(preview.note).toMatch(/WARNING: Live hardware revision unavailable/);
  });

  it('matches normalized live hardwareRevision and boardModel', async () => {
    const svc = hwService(
      { px4BoardId: 50, hardwareRevision: 'Rev 2', boardModel: 'pixhawk 4' },
      baseBackup,
    );
    const preview = await svc.previewRestore(vehicleKey as never, 'hw-backup');
    expect(preview.compatible).toBe(true);
    expect(preview.boardIdentityStatus).toBe('matched');
    expect(preview.boardIdentityWarnings).toEqual([]);
  });
});

const auth = { actor: 'test', authorized: true };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function runHarness(test: (h: {
  gcs: ReturnType<typeof createGcsEngine>;
  sim: ReturnType<typeof createArduPilotSimulator>;
  key: string;
}) => Promise<void>, syncFirst = true) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-restore-'));
  const sim = createArduPilotSimulator({
    sysId: 1,
    params: [
      { name: 'SYSID_THISMAV', value: 1, type: 9 },
      { name: 'BATT_CAPACITY', value: 5200, type: 9 },
      { name: 'COMPASS_USE', value: 1, type: 9 },
      { name: 'FS_THR_ENABLE', value: 1, type: 9 },
      { name: 'ARMING_CHECK', value: 1, type: 9 },
      { name: 'INS_ACC_ID', value: 1310988, type: 9, readOnly: true },
    ],
  });
  const port = await sim.startTcpServer(0);
  const gcs = createGcsEngine({
    dbPath: path.join(tmpDir, 'gcs.sqlite'),
    recordingsDir: path.join(tmpDir, 'rec'),
    logLevel: 'silent',
  });
  try {
    await gcs.engine.start();
    await gcs.connections.addLink({ id: 'bench', mode: 'client', type: 'tcp', host: '127.0.0.1', port });
    await gcs.connections.connect('bench');
    sim.emitHeartbeat();
    await pause(60);
    const key = gcs.vehicles.listVehicles()[0]!.identity.vehicleKey;
    if (syncFirst) {
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);
    }
    await test({ gcs, sim, key });
  } finally {
    await gcs.engine.stop();
    await sim.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function simSet(sim: ReturnType<typeof createArduPilotSimulator>, name: string, value: number) {
  sim.params.find((p) => p.name === name)!.value = value;
}
function simGet(sim: ReturnType<typeof createArduPilotSimulator>, name: string): number {
  return sim.params.find((p) => p.name === name)!.value;
}

describe('ParametersService guided restore (simulator harness)', () => {
  it('previews, rejects stale revisions, and applies only selected restorable entries', async () => {
    await runHarness(async ({ gcs, sim, key }) => {
      const backup = gcs.parameters.createBackup(key, 'baseline');
      expect(backup.firmwareFamily).toBe('ardupilot');

      // Simulate a reflash/fresh setup changing values on the vehicle.
      simSet(sim, 'BATT_CAPACITY', 6000);
      simSet(sim, 'COMPASS_USE', 0);
      simSet(sim, 'FS_THR_ENABLE', 0);
      simSet(sim, 'SYSID_THISMAV', 7);
      simSet(sim, 'ARMING_CHECK', 0);
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);

      const preview = await gcs.parameters.previewRestore(key, backup.backupId);
      const byName = new Map(preview.entries.map((e) => [e.name, e]));
      expect(byName.get('BATT_CAPACITY')).toMatchObject({ status: 'restorable', category: 'general' });
      expect(byName.get('COMPASS_USE')?.status).toBe('restorable');
      expect(byName.get('SYSID_THISMAV')).toMatchObject({ status: 'excluded', category: 'identity' });
      expect(byName.get('FS_THR_ENABLE')).toMatchObject({ status: 'excluded', category: 'safety' });
      expect(byName.get('ARMING_CHECK')).toMatchObject({ status: 'excluded', category: 'safety' });
      expect(byName.get('INS_ACC_ID')?.status).toBe('excluded');
      expect(preview.counts).toMatchObject({ restorable: 2, excluded: 4, total: 6 });
      expect(preview.excluded.map((e) => e.name)).toContain('SYSID_THISMAV');
      expect(preview.compatible).toBe(true);
      expect(preview.backupFamily).toBe('ardupilot');
      expect(preview.currentFamily).toBe('ardupilot');
      // Revision is bound to the underlying plan, not the UI selection.
      expect((await gcs.parameters.previewRestore(key, backup.backupId, { selectedNames: ['BATT_CAPACITY'] })).revision)
        .toBe(preview.revision);

      // Bogus revision: rejected before any write and before a safety backup.
      const backupsBefore = gcs.parameters.listBackups(key).length;
      await expect(
        gcs.parameters.applyRestore(key, backup.backupId, ['BATT_CAPACITY'], 'bogus-revision', auth),
      ).rejects.toThrow(/Review the current parameter changes/);
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(6000);
      expect(gcs.parameters.listBackups(key)).toHaveLength(backupsBefore);

      // Stale revision after an external change: rejected, vehicle untouched.
      simSet(sim, 'BATT_CAPACITY', 6100);
      await gcs.parameters.refreshParameter(key, 'BATT_CAPACITY');
      const freshPreview = await gcs.parameters.previewRestore(key, backup.backupId);
      expect(freshPreview.revision).not.toBe(preview.revision);
      await expect(
        gcs.parameters.applyRestore(key, backup.backupId, ['BATT_CAPACITY'], preview.revision, auth),
      ).rejects.toThrow(/Review the current parameter changes/);
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(6100);

      // Correct revision: excluded identity/safety are never written even when selected.
      const report = await gcs.parameters.applyRestore(
        key, backup.backupId,
        ['BATT_CAPACITY', 'SYSID_THISMAV', 'FS_THR_ENABLE'],
        freshPreview.revision, auth,
      );
      expect(report.complete).toBe(true);
      expect(report.safetyBackupId).toBeTruthy();
      expect(gcs.parameters.listBackups(key).some((b) => b.backupId === report.safetyBackupId)).toBe(true);
      const reportByName = new Map(report.entries.map((e) => [e.name, e]));
      expect(reportByName.get('BATT_CAPACITY')).toMatchObject({
        status: 'restored', verified: true, verifiedValue: 5200, requestedValue: 5200, previousValue: 6100,
      });
      expect(reportByName.get('SYSID_THISMAV')?.status).toBe('skipped-excluded');
      expect(reportByName.get('FS_THR_ENABLE')?.status).toBe('skipped-excluded');
      expect(reportByName.get('COMPASS_USE')?.status).toBe('skipped-not-selected');
      expect(report.counts).toMatchObject({ restored: 1, failed: 0, skippedExcluded: 4, skippedNotSelected: 1 });
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(5200);
      expect(simGet(sim, 'SYSID_THISMAV')).toBe(7);
      expect(simGet(sim, 'FS_THR_ENABLE')).toBe(0);
      expect(simGet(sim, 'COMPASS_USE')).toBe(0);
    });
  }, 20000);

  it('stamps device serial identity and restores across a reconnected vehicle key', async () => {
    await runHarness(async ({ gcs, sim, key }) => {
      const backup = gcs.parameters.createBackup(key, 'before-update', { deviceSerial: 'USB-SER-42' });
      expect(backup.deviceSerial).toBe('USB-SER-42');
      expect(backup.firmwareFamily).toBe('ardupilot');
      expect(backup.createdAtMs).toBeGreaterThan(Date.now() - 60000);

      simSet(sim, 'BATT_CAPACITY', 6000);
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);

      // Same physical controller under a new vehicle key (post-install reconnect):
      // the identity check passes only with the matching stamped USB serial (session
      // lookup for the fake key then fails downstream, proving identity was accepted).
      const reconnectedKey = 'reconnected:1:1' as typeof key;
      const preview = await gcs.parameters.previewRestore(key, backup.backupId, { deviceSerial: 'usb-ser-42' });
      expect(preview.backupDeviceSerial).toBe('USB-SER-42');
      expect(preview.backupId).toBe(backup.backupId);
      await expect(gcs.parameters.previewRestore(reconnectedKey, backup.backupId, { deviceSerial: 'OTHER-SER' }))
        .rejects.toThrow(/Backup belongs to another vehicle/);
      let crossKeyError = '';
      try {
        await gcs.parameters.previewRestore(reconnectedKey, backup.backupId, { deviceSerial: 'USB-SER-42' });
      } catch (err) {
        crossKeyError = err instanceof Error ? err.message : String(err);
      }
      expect(crossKeyError).not.toMatch(/Backup belongs to another vehicle/);

      // Lookup by physical identity finds the automatic pre-update backup; unknown
      // controllers (blank boards) have no previous configuration.
      expect(gcs.parameters.listBackupsForDevice('USB-SER-42').map((b) => b.backupId)).toContain(backup.backupId);
      expect(gcs.parameters.listBackupsForDevice('BLANK-NEVER-SEEN')).toEqual([]);
      expect(gcs.parameters.listBackups(key).find((b) => b.backupId === backup.backupId)?.deviceSerial).toBe('USB-SER-42');
    });
  }, 20000);

  it('refuses backups of a different vehicle and requires a complete sync', async () => {
    await runHarness(async ({ gcs, key }) => {
      const backup = gcs.parameters.createBackup(key, 'baseline');
      await expect(gcs.parameters.previewRestore('bench:99:1', backup.backupId))
        .rejects.toThrow(/Backup belongs to another vehicle/);
      await expect(gcs.parameters.previewRestore(key, 'no-such-backup'))
        .rejects.toThrow(/not found/);
    });
    await runHarness(async ({ gcs, key }) => {
      // No sync ran: creating a backup must be rejected outright, never
      // persisted as a (partial) successful backup.
      expect(() => gcs.parameters.createBackup(key, 'unsynced'))
        .toThrow(/Complete a parameter sync before creating a backup \(expected unknown parameter\(s\), received 0/);
    }, false);
  }, 20000);

  it('applyRestore blocks a backup from a different firmware family', async () => {
    await runHarness(async ({ gcs, key }) => {
      const repos = new StorageRepositories(gcs.storage);
      repos.saveParameterBackup({
        backupId: 'foreign-family',
        vehicleKey: key,
        label: 'foreign',
        createdAtMs: Date.now(),
        paramCount: 1,
        params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
        firmwareVersion: '1.16.0',
        firmwareFamily: 'px4',
      });
      const preview = await gcs.parameters.previewRestore(key, 'foreign-family');
      expect(preview.compatible).toBe(false);
      expect(preview.note).toMatch(/differs from current/);
      await expect(
        gcs.parameters.applyRestore(key, 'foreign-family', ['BATT_CAPACITY'], preview.revision, auth),
      ).rejects.toThrow(/Firmware compatibility cannot be established/);
    });
  }, 20000);

  it('post-firmware restoration requires a backend-verified install session bound to the controller', async () => {
    await runHarness(async ({ gcs, sim, key }) => {
      const repos = new StorageRepositories(gcs.storage);
      // Backup taken under a different firmware version than the simulator runs.
      repos.saveParameterBackup({
        backupId: 'cross-version',
        vehicleKey: key,
        label: 'pre-update',
        createdAtMs: Date.now(),
        paramCount: 1,
        params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
        firmwareVersion: '0.0.1',
        firmwareFamily: 'ardupilot',
      });
      simSet(sim, 'BATT_CAPACITY', 6100);
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);
      const preview = await gcs.parameters.previewRestore(key, 'cross-version');

      const seedSession = (sessionId: string, phase: string, verificationStatus: string | null) => {
        repos.saveFirmwareInstallSession({
          sessionId,
          kind: 'serial',
          stack: 'ardupilot',
          target: null,
          boardId: null,
          controllerSerial: null,
          firmwareSha256: 'a'.repeat(64),
          firmwareVersion: null,
          vehicleType: null,
          manufacturer: null,
          hardwareRevision: null,
          applicationSerial: null,
          flashVerifiedAtMs: null,
          interruptedFromPhase: null,
          phase,
          verificationStatus,
          lastError: null,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        });
      };

      // No session presented: blocked even though the preview is compatible.
      await expect(
        gcs.parameters.applyRestore(key, 'cross-version', ['BATT_CAPACITY'], preview.revision, auth),
      ).rejects.toThrow(/Post-firmware restoration blocked/);

      // Unverified session: blocked.
      seedSession('session-unverified', 'restart-requested', 'flash-readback-verified');
      await expect(
        gcs.parameters.applyRestore(key, 'cross-version', ['BATT_CAPACITY'], preview.revision, auth, {
          installSessionId: 'session-unverified',
        }),
      ).rejects.toThrow(/not backend-verified/);

      // Backend-verified session for this install: restoration proceeds.
      seedSession('session-verified', 'completed-verified', 'startup-verified:telemetry-backend');
      const report = await gcs.parameters.applyRestore(key, 'cross-version', ['BATT_CAPACITY'], preview.revision, auth, {
        installSessionId: 'session-verified',
      });
      expect(report.complete).toBe(true);
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(5200);

      // Legacy endpoint enforces the same binding.
      simSet(sim, 'BATT_CAPACITY', 6100);
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);
      await expect(
        gcs.parameters.restoreBackup(key, 'cross-version', auth),
      ).rejects.toThrow(/Post-firmware restoration blocked/);

      // Same-version reinstall: presenting a session makes it a
      // post-installation restore that must be backend-verified.
      const baseline = gcs.parameters.createBackup(key, 'same-version-baseline');
      const baselinePreview = await gcs.parameters.previewRestore(key, baseline.backupId);
      await expect(
        gcs.parameters.applyRestore(key, baseline.backupId, undefined, baselinePreview.revision, auth, {
          installSessionId: 'session-unverified',
        }),
      ).rejects.toThrow(/not backend-verified/);

      // Missing recorded firmware version + recorded serial: also requires binding.
      repos.saveParameterBackup({
        backupId: 'legacy-no-version',
        vehicleKey: key,
        label: 'legacy',
        createdAtMs: Date.now(),
        paramCount: 1,
        params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
        firmwareVersion: null,
        firmwareFamily: 'ardupilot',
        deviceSerial: 'USB-SER-42',
      });
      const legacyPreview = await gcs.parameters.previewRestore(key, 'legacy-no-version', { deviceSerial: 'USB-SER-42' });
      await expect(
        gcs.parameters.applyRestore(key, 'legacy-no-version', ['BATT_CAPACITY'], legacyPreview.revision, auth, {
          deviceSerial: 'USB-SER-42',
        }),
      ).rejects.toThrow(/version is not recorded/);
    });
  }, 20000);

  it('backup recorded as belonging to an installation requires that verified session, even same-version and unpresented', async () => {
    await runHarness(async ({ gcs, sim, key }) => {
      const repos = new StorageRepositories(gcs.storage);
      const seedSession = (sessionId: string, phase: string, verificationStatus: string | null) => {
        repos.saveFirmwareInstallSession({
          sessionId,
          kind: 'serial',
          stack: 'ardupilot',
          target: null,
          boardId: null,
          controllerSerial: null,
          firmwareSha256: 'a'.repeat(64),
          firmwareVersion: null,
          vehicleType: null,
          manufacturer: null,
          hardwareRevision: null,
          applicationSerial: null,
          flashVerifiedAtMs: null,
          interruptedFromPhase: null,
          phase,
          verificationStatus,
          lastError: null,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        });
      };
      seedSession('attached-unverified', 'restart-requested', 'flash-readback-verified');
      seedSession('attached-verified', 'completed-verified', 'startup-verified:telemetry-backend');

      const backup = gcs.parameters.createBackup(key, 'before-update');
      // Binding to a non-existent install session (e.g. a recovery-session
      // ID from another namespace) is rejected at attach time.
      expect(() => gcs.parameters.attachBackupInstallSession(auth, key, backup.backupId, 'no-such-session'))
        .toThrow(/not found/);
      simSet(sim, 'BATT_CAPACITY', 6100);
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);
      const preview = await gcs.parameters.previewRestore(key, backup.backupId);

      // Ordinary same-version restore with no installation association: allowed.
      const ordinary = await gcs.parameters.applyRestore(key, backup.backupId, ['BATT_CAPACITY'], preview.revision, auth);
      expect(ordinary.complete).toBe(true);

      // Once the backup is recorded as belonging to an installation, binding
      // is required even for a same-version reinstall and even when the
      // caller does not present any session ID.
      gcs.parameters.attachBackupInstallSession(auth, key, backup.backupId, 'attached-unverified');
      simSet(sim, 'BATT_CAPACITY', 6100);
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);
      const preview2 = await gcs.parameters.previewRestore(key, backup.backupId);
      await expect(
        gcs.parameters.applyRestore(key, backup.backupId, ['BATT_CAPACITY'], preview2.revision, auth),
      ).rejects.toThrow(/not backend-verified/);
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(6100);

      // Presenting a different session than the recorded one: blocked.
      await expect(
        gcs.parameters.applyRestore(key, backup.backupId, ['BATT_CAPACITY'], preview2.revision, auth, {
          installSessionId: 'attached-verified',
        }),
      ).rejects.toThrow(/does not match the session recorded on this backup/);

      // With the recorded session backend-verified, restoration proceeds
      // without the caller presenting a session (effective session comes
      // from the backup record).
      gcs.parameters.attachBackupInstallSession(auth, key, backup.backupId, 'attached-verified');
      const bound = await gcs.parameters.applyRestore(key, backup.backupId, ['BATT_CAPACITY'], preview2.revision, auth);
      expect(bound.complete).toBe(true);
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(5200);
    });
  }, 20000);

  it('legacy restoreBackup applies the same gates: general-only writes, family block', async () => {
    await runHarness(async ({ gcs, sim, key }) => {
      const backup = gcs.parameters.createBackup(key, 'baseline');
      simSet(sim, 'BATT_CAPACITY', 6100);
      simSet(sim, 'SYSID_THISMAV', 7);
      simSet(sim, 'FS_THR_ENABLE', 0);
      expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);

      const backupsBefore = gcs.parameters.listBackups(key).length;
      const result = await gcs.parameters.restoreBackup(key, backup.backupId, auth);
      expect(result.restored).toContain('BATT_CAPACITY');
      expect(result.skippedExcluded).toEqual(expect.arrayContaining(['SYSID_THISMAV', 'FS_THR_ENABLE']));
      expect(result.restored).not.toContain('SYSID_THISMAV');
      expect(result.restored).not.toContain('FS_THR_ENABLE');
      expect(gcs.parameters.listBackups(key).length).toBeGreaterThan(backupsBefore);
      // General value restored to the backup; identity/safety untouched.
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(5200);

      const repos = new StorageRepositories(gcs.storage);
      repos.saveParameterBackup({
        backupId: 'foreign-family-legacy',
        vehicleKey: key,
        label: 'foreign',
        createdAtMs: Date.now(),
        paramCount: 1,
        params: { BATT_CAPACITY: { value: 7777, wireType: 9 } },
        firmwareVersion: '1.16.0',
        firmwareFamily: 'px4',
      });
      await expect(
        gcs.parameters.restoreBackup(key, 'foreign-family-legacy', auth),
      ).rejects.toThrow(/Firmware compatibility cannot be established/);
      expect(simGet(sim, 'BATT_CAPACITY')).toBe(5200);
    });
  }, 20000);
});

describe('ParameterService live-identity gate (stubbed resolver)', () => {
  const vehicleKey = 'bench:1:1';
  const backupRecord: ParameterBackupRecord = {
    backupId: 'serial-backup',
    vehicleKey,
    label: 'serial',
    createdAtMs: Date.now(),
    paramCount: 1,
    params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
    firmwareVersion: '4.6.0',
    firmwareFamily: 'ardupilot',
    deviceSerial: 'USB-SER-42',
  };

  function serviceWithResolver(
    resolver: (k: string) => Promise<string | null | undefined>,
    opts?: { session?: unknown; backup?: ParameterBackupRecord },
  ) {
    const session = {
      identity: { vehicleKey, firmwareFamily: 'ardupilot', linkId: 'bench', systemId: 1, componentId: 1 },
      adapter: { family: 'ardupilot', getParameterMetadata: () => undefined },
      parameterCache: new Map([
        ['BATT_CAPACITY', { name: 'BATT_CAPACITY', value: 6000, wireType: 9, index: 0, count: 1 }],
      ]),
      parameterCountExpected: 1,
    };
    const vehicles = { getSession: () => session };
    const repos = {
      getParameterBackup: () => opts?.backup ?? backupRecord,
      saveParameterBackup: () => undefined,
      getFirmwareInstallSession: () => opts?.session ?? null,
    };
    const security = { assertAuthorized: () => undefined };
    return new ParameterService(
      vehicles as never,
      {} as never,
      security as never,
      repos as never,
      undefined,
      resolver as never,
    );
  }

  it('blocks restoration when the backend-resolved live serial differs', async () => {
    const svc = serviceWithResolver(async () => 'OTHER-SER');
    await expect(svc.restoreBackup(vehicleKey as never, 'serial-backup', auth as never))
      .rejects.toThrow(/Live controller serial 'OTHER-SER' does not match/);
  });

  it('blocks restoration when a serial link serial cannot be resolved', async () => {
    const svc = serviceWithResolver(async () => undefined);
    await expect(svc.restoreBackup(vehicleKey as never, 'serial-backup', auth as never))
      .rejects.toThrow(/Live controller identity cannot be established/);
  });

  const aliasSession = (phase: string, verificationStatus: string | null) => ({
    sessionId: 'sess-alias',
    kind: 'serial',
    stack: 'ardupilot',
    target: null,
    boardId: null,
    controllerSerial: 'BL-SER',
    applicationSerial: 'APP-NEW',
    serialAliases: ['USB-SER-42'],
    firmwareSha256: 'a'.repeat(64),
    firmwareVersion: null,
    vehicleType: null,
    manufacturer: null,
    hardwareRevision: null,
    flashVerifiedAtMs: null,
    interruptedFromPhase: null,
    phase,
    verificationStatus,
    lastError: null,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  });

  it('recognizes a changed live serial preserved as a verified session alias', async () => {
    const svc = serviceWithResolver(async () => 'APP-NEW', {
      session: aliasSession('completed-verified', 'startup-verified:telemetry-backend:exact'),
    });
    try {
      await svc.restoreBackup(vehicleKey as never, 'serial-backup', auth as never, undefined, 'sess-alias');
    } catch (err) {
      // Identity gate passed; only later stub limitations may surface.
      expect(err instanceof Error ? err.message : String(err))
        .not.toMatch(/does not match the backup device serial|Post-firmware restoration blocked/);
    }
  });

  it('still blocks an unrelated live serial even with a verified session', async () => {
    const svc = serviceWithResolver(async () => 'OTHER-SER', {
      session: aliasSession('completed-verified', 'startup-verified:telemetry-backend:exact'),
    });
    await expect(svc.restoreBackup(vehicleKey as never, 'serial-backup', auth as never, undefined, 'sess-alias'))
      .rejects.toThrow(/Live controller serial 'OTHER-SER' does not match the backup device serial/);
  });

  it('an unverified session confers no serial alias', async () => {
    const svc = serviceWithResolver(async () => 'APP-NEW', {
      session: aliasSession('restart-requested', 'flash-readback-verified'),
    });
    await expect(svc.restoreBackup(vehicleKey as never, 'serial-backup', auth as never, undefined, 'sess-alias'))
      .rejects.toThrow(/does not match the backup device serial/);
  });

  // Prompt 4: preview identity across a serial change. The backup was
  // taken under the old vehicle key + application serial; after reinstall
  // the vehicle key is new and the USB serial is a session-bound alias.
  const aliasBackup: ParameterBackupRecord = {
    ...backupRecord,
    vehicleKey: 'old-link:1:1',
    installSessionId: 'sess-alias',
  };

  it('preview accepts a presented serial bound as a verified session alias', async () => {
    const svc = serviceWithResolver(async () => undefined, {
      session: aliasSession('completed-verified', 'startup-verified:telemetry-backend:exact'),
      backup: aliasBackup,
    });
    const preview = await svc.previewRestore(vehicleKey as never, 'serial-backup', { deviceSerial: 'APP-NEW' });
    expect(preview.backupId).toBe('serial-backup');
  });

  it('preview falls back to the backend-resolved live serial alias', async () => {
    const svc = serviceWithResolver(async () => 'APP-NEW', {
      session: aliasSession('completed-verified', 'startup-verified:telemetry-backend:exact'),
      backup: aliasBackup,
    });
    const preview = await svc.previewRestore(vehicleKey as never, 'serial-backup');
    expect(preview.backupId).toBe('serial-backup');
  });

  it('preview rejects unrelated serials and unverified-session aliases', async () => {
    const verified = serviceWithResolver(async () => undefined, {
      session: aliasSession('completed-verified', 'startup-verified:telemetry-backend:exact'),
      backup: aliasBackup,
    });
    await expect(verified.previewRestore(vehicleKey as never, 'serial-backup', { deviceSerial: 'OTHER-SER' }))
      .rejects.toThrow(/Backup belongs to another vehicle/);
    const unverified = serviceWithResolver(async () => undefined, {
      session: aliasSession('restart-requested', 'flash-readback-verified'),
      backup: aliasBackup,
    });
    await expect(unverified.previewRestore(vehicleKey as never, 'serial-backup', { deviceSerial: 'APP-NEW' }))
      .rejects.toThrow(/Backup belongs to another vehicle/);
  });

  it('does not block on identity for non-serial links (null)', async () => {
    const svc = serviceWithResolver(async () => null);
    // Identity gate passes; the stub then fails later in the write path
    // (or per-entry failures are collected). Either outcome proves the
    // identity gate did not block: only an identity error would fail here.
    try {
      await svc.restoreBackup(vehicleKey as never, 'serial-backup', auth as never);
    } catch (err) {
      expect(err instanceof Error ? err.message : String(err))
        .not.toMatch(/identity cannot be established|does not match the backup device serial/);
    }
  });
});

describe('validated PX4 board identity in backups (Prompt 16, stubbed service)', () => {
  const vehicleKey = 'bench:1:1';
  const px4Backup: ParameterBackupRecord = {
    backupId: 'px4-backup',
    vehicleKey,
    label: 'px4',
    createdAtMs: Date.now(),
    paramCount: 1,
    params: { BATT_CAPACITY: { value: 5200, wireType: 9 } },
    firmwareVersion: '1.14.0',
    firmwareFamily: 'px4',
    deviceSerial: null,
    px4BoardId: 50,
  };

  function px4Service(livePx4BoardId: number | undefined, backup: ParameterBackupRecord, saved?: { rec?: ParameterBackupRecord }) {
    const session = {
      identity: {
        vehicleKey, firmwareFamily: 'px4', linkId: 'sim', systemId: 1, componentId: 1,
        firmwareVersion: { formatted: '1.14.0' },
        hardware: { boardVersion: 0, vendorId: '0x26ac', productId: '0x0032', ...(livePx4BoardId !== undefined ? { px4BoardId: livePx4BoardId } : {}) },
      },
      adapter: { family: 'px4', getParameterMetadata: () => undefined },
      parameterCache: new Map([
        ['BATT_CAPACITY', { name: 'BATT_CAPACITY', value: 6000, wireType: 9, index: 0, count: 1 }],
      ]),
      parameterCountExpected: 1,
    };
    const repos = {
      getParameterBackup: () => backup,
      saveParameterBackup: (rec: ParameterBackupRecord) => { if (saved) saved.rec = rec; },
      getFirmwareInstallSession: () => null,
    };
    return new ParameterService(
      { getSession: () => session } as never,
      {} as never,
      { assertAuthorized: () => undefined } as never,
      repos as never,
      undefined,
      (async () => null) as never,
    );
  }

  it('createBackup captures the validated px4BoardId from live telemetry', () => {
    const saved: { rec?: ParameterBackupRecord } = {};
    const svc = px4Service(50, px4Backup, saved);
    const rec = svc.createBackup(vehicleKey as never, 'capture-test');
    expect(rec.px4BoardId).toBe(50);
    expect(saved.rec?.px4BoardId).toBe(50);
  });

  it('preview reports incompatibility and restore blocks on live PX4 board mismatch', async () => {
    const svc = px4Service(51, px4Backup);
    const preview = await svc.previewRestore(vehicleKey as never, 'px4-backup');
    expect(preview.compatible).toBe(false);
    expect(preview.note).toMatch(/PX4 board ID '51' does not match the backup PX4 board ID '50'/);
    await expect(svc.restoreBackup(vehicleKey as never, 'px4-backup', auth as never))
      .rejects.toThrow(/PX4 board ID '51' does not match the backup PX4 board ID '50'/);
  });

  it('matching live PX4 board previews compatible', async () => {
    const svc = px4Service(50, px4Backup);
    const preview = await svc.previewRestore(vehicleKey as never, 'px4-backup');
    expect(preview.compatible).toBe(true);
    expect(preview.boardIdentityStatus).toBe('matched');
    expect(preview.boardIdentityWarnings).toEqual([]);
  });

  it('missing live PX4 board evidence reports unverified warning instead of silent match (Task 050)', async () => {
    const svc = px4Service(undefined, px4Backup);
    const preview = await svc.previewRestore(vehicleKey as never, 'px4-backup');
    expect(preview.compatible).toBe(true);
    expect(preview.boardIdentityStatus).toBe('unverified');
    expect(preview.boardIdentityWarnings.length).toBeGreaterThan(0);
    expect(preview.note).toMatch(/WARNING: Live PX4 board ID unavailable/);
  });

  it('legacy backups without px4BoardId keep pre-v13 behaviour (no PX4 gate)', async () => {
    const svc = px4Service(99, { ...px4Backup, px4BoardId: null });
    const preview = await svc.previewRestore(vehicleKey as never, 'px4-backup');
    expect(preview.compatible).toBe(true);
    expect(preview.boardIdentityStatus).toBe('not-recorded');
  });

  it('retrieveMetadata integrates ParameterMetadataRetriever and refuses mismatched versions (Task 046)', async () => {
    const svc = px4Service(50, px4Backup);
    const matched = await svc.retrieveMetadata(vehicleKey as never, async (detected) => ({
      id: 'px4-1.14.0',
      family: detected.family,
      vehicle: detected.vehicle,
      version: '1.14.0',
      source: 'bundled',
      loadedAtMs: Date.now(),
      parameterCount: 800,
    }));
    expect(matched.outcome).toBe('matched');
    const mismatch = await svc.retrieveMetadata(vehicleKey as never, async (detected) => ({
      id: 'px4-1.15.0',
      family: detected.family,
      vehicle: detected.vehicle,
      version: '1.15.0',
      source: 'bundled',
      loadedAtMs: Date.now(),
      parameterCount: 800,
    }));
    expect(mismatch.outcome).toBe('mismatch');
  });
});

describe('parameter reset to firmware defaults', () => {
  const vehicle = (over: Record<string, unknown> = {}) => ({
    identity: { trusted: true, firmwareFamily: 'ardupilot' },
    connectionStatus: 'connected',
    armed: false,
    ...over,
  });
  const fakeGcs = (v: ReturnType<typeof vehicle>, accepted = true, sent: unknown[] = []) => ({
    vehicles: { getVehicle: () => v },
    commands: {
      sendCommand: async (_key: string, req: unknown) => {
        sent.push(req);
        return { accepted, resultName: accepted ? 'MAV_RESULT_ACCEPTED' : 'MAV_RESULT_DENIED' };
      },
    },
  });
  const auth = { authorized: true, actor: 'operator' };

  it('sends MAV_CMD_PREFLIGHT_STORAGE factory reset only for ArduPilot and PX4', async () => {
    expect(resetDefaultsParams('ardupilot')).toEqual([2, 0, 0, 0, 0, 0, 0]);
    expect(resetDefaultsParams('px4')).toEqual([2, 0, 0, 0, 0, 0, 0]);
    expect(resetDefaultsParams('generic')).toBeNull();
    const sent: unknown[] = [];
    const result = await resetParametersToDefaults(
      fakeGcs(vehicle(), true, sent) as never,
      'v1' as never,
      'RESET',
      auth as never,
    );
    expect(result.accepted).toBe(true);
    expect(result.rebootRequired).toBe(true);
    expect(sent[0]).toMatchObject({ command: RESET_PARAMETERS_COMMAND, params: [2, 0, 0, 0, 0, 0, 0] });
  });

  it('requires the RESET confirmation, a trusted disarmed vehicle and an accepted command', async () => {
    await expect(
      resetParametersToDefaults(fakeGcs(vehicle()) as never, 'v1' as never, 'reset', auth as never),
    ).rejects.toThrow(/RESET/);
    await expect(
      resetParametersToDefaults(fakeGcs(vehicle({ armed: true })) as never, 'v1' as never, 'RESET', auth as never),
    ).rejects.toThrow(/disarmed/);
    await expect(
      resetParametersToDefaults(
        fakeGcs(vehicle({ identity: { trusted: false, firmwareFamily: 'ardupilot' } })) as never,
        'v1' as never,
        'RESET',
        auth as never,
      ),
    ).rejects.toThrow(/trusted/);
    await expect(
      resetParametersToDefaults(
        fakeGcs(vehicle({ identity: { trusted: true, firmwareFamily: 'generic' } })) as never,
        'v1' as never,
        'RESET',
        auth as never,
      ),
    ).rejects.toThrow(/ArduPilot and PX4/);
    await expect(
      resetParametersToDefaults(fakeGcs(vehicle(), false) as never, 'v1' as never, 'RESET', auth as never),
    ).rejects.toThrow(/refused/);
  });
});
