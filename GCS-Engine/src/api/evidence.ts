import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError, type VehicleKey } from '../models/index.js';

const groups = {
  accelerometer: /^(INS_ACC[123]?(OFFS|SCAL)_|CAL_ACC\d_)/,
  gyroscope: /^(INS_GYR[123]?OFFS_|CAL_GYRO\d_)/,
  compass: /^(COMPASS_(OFS|DIA|ODI)[123]?_|CAL_MAG\d_)/,
  level_horizon: /^(AHRS_TRIM_|SENS_BOARD_)/,
  radio: /^RC\d+_(MIN|MAX|TRIM|REV|REVERSED)$/,
  airspeed: /^(ARSPD\d*_OFFSET|SENS_DPRES_OFF)/,
  barometer: /^(BARO\d*_GND_PRESS|CAL_BARO\d_)/,
};
export async function evidence(g: GcsBackendApi, k: VehicleKey, body: unknown) {
  const b = z
    .strictObject({
      group: z.enum(Object.keys(groups) as (keyof typeof groups)[]),
      sessionId: z.string().optional(),
      backupId: z.string().optional(),
    })
    .parse(body);
  const session = b.sessionId ? g.calibration.getCalibrationSession(b.sessionId) : undefined;
  const group =
    session?.type === 'simple_accelerometer'
      ? 'accelerometer'
      : session?.type === 'fixed_yaw_compass'
        ? 'compass'
        : session?.type;
  if (session && (session.vehicleKey !== k || group !== b.group || session.state !== 'Completed'))
    throw new GcsError('PRECONDITION_FAILED', 'Select a completed calibration for this vehicle and group');
  const backup = b.backupId ? g.parameters.listBackups(k).find((r) => r.backupId === b.backupId) : undefined;
  if (b.backupId && !backup) throw new GcsError('VALIDATION_ERROR', 'Unknown vehicle backup');
  const names = g.parameters
    .listParameters(k)
    .filter((p) => groups[b.group].test(p.name))
    .map((p) => p.name);
  if (!names.length)
    throw new GcsError('PRECONDITION_FAILED', 'Sync required or no stored calibration values available');
  const readings = [];
  for (const name of names) {
    const v = g.vehicles.getVehicle(k);
    if (v.connectionStatus !== 'connected' || v.armed !== false || v.heartbeatAgeMs > 5000)
      throw new GcsError('PRECONDITION_FAILED', 'Fresh disarmed heartbeat required');
    const current = await g.parameters.refreshParameter(k, name);
    readings.push({ name, value: current.value });
  }
  const changes = backup
    ? g.parameters
        .compareParameters({ backupId: backup.backupId }, { vehicleKey: k })
        .filter((d) => names.includes(d.name))
    : undefined;
  return { group: b.group, session, readings, changes, physicalAccuracyVerified: false };
}
