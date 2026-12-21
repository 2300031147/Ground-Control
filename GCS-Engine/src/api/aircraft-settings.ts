import { z } from 'zod';
import { GcsError, type VehicleKey } from '../models/index.js';
import type { GcsBackendApi } from './index.js';
import { previewSettings } from './settings.js';

// Resolve installed parameter names before converting units. Never write a fallback
// when both the current and legacy fields are present.
export function aircraftSettings(family: string, type: number, p: Record<string, number>) {
  const px = family === 'px4';
  if (!px && family !== 'ardupilot') throw new GcsError('UNSUPPORTED', 'Unknown aircraft firmware');
  const vtol = px
    ? [19, 20, 21, 22, 23, 24].includes(type)
    : [1, 19, 20, 21, 22, 23, 24].includes(type) && p.Q_ENABLE === 1;
  const wing = type === 1 || vtol;
  const rotor = [2, 3, 4, 13, 14, 15, 29, 35].includes(type);
  const fields: Record<string, { parameter: string; value: number; scale: number }> = {};
  function add(field: string, current: string, legacy?: string) {
    const parameter = p[current] !== undefined ? current : legacy;
    if (!parameter || !Number.isFinite(p[parameter])) return;
    const scale = parameter === current ? 1 : 100;
    fields[field] = { parameter, value: p[parameter]! / scale, scale };
  }
  if (wing) {
    add('trimAirspeedMps', px ? 'FW_AIRSPD_TRIM' : 'AIRSPEED_CRUISE', px ? undefined : 'TRIM_ARSPD_CM');
    add('bankLimitDeg', px ? 'FW_R_LIM' : 'ROLL_LIMIT_DEG', px ? undefined : 'LIM_ROLL_CD');
    add('sinkLimitMps', px ? 'FW_T_SINK_MAX' : 'TECS_SINK_MAX');
    add('acceptanceRadiusM', px ? 'NAV_ACC_RAD' : 'WP_RADIUS');
    if (!vtol) {
      add('flareHeightM', px ? 'FW_LND_FLALT' : 'LAND_FLARE_ALT');
      add('flareTimeS', px ? 'FW_LND_FL_TIME' : 'LAND_FLARE_SEC');
      if (px) add('approachAngleDeg', 'FW_LND_ANG');
    }
  }
  if (vtol) {
    add('transitionDecelMps2', px ? 'VT_B_DEC_MSS' : 'Q_TRANS_DECEL');
    add('hoverCruiseMps', px ? 'MPC_XY_CRUISE' : 'Q_WP_SPD', px ? undefined : 'Q_WP_SPEED');
    if (px) add('transitionTimeS', 'VT_B_TRANS_DUR');
  }
  if (rotor || vtol) {
    if (px) add('touchdownSpeedMps', 'MPC_LAND_SPEED');
    else if (!vtol) add('touchdownSpeedMps', 'LAND_SPD_MS', 'LAND_SPEED');
  }
  return { family, aircraft: vtol ? 'vtol' : wing ? 'fixed-wing' : rotor ? 'rotorcraft' : 'other', fields };
}
export function aircraftProfile(g: GcsBackendApi, key: VehicleKey, body?: unknown) {
  const v = g.vehicles.getVehicle(key);
  const params = g.parameters.listParameters(key);
  const profile = aircraftSettings(
    v.identity.firmwareFamily,
    v.identity.mavType,
    Object.fromEntries(params.map((p) => [p.name, p.value])),
  );
  if (body === undefined)
    return { ...profile, version: v.identity.firmwareVersion?.formatted, firstSeenAtMs: v.firstSeenAtMs };
  const request = z
    .strictObject({ firstSeenAtMs: z.int().positive(), values: z.record(z.string(), z.number().positive()) })
    .parse(body);
  if (
    v.firstSeenAtMs !== request.firstSeenAtMs ||
    v.armed !== false ||
    !v.identity.trusted ||
    v.connectionStatus !== 'connected' ||
    v.heartbeatAgeMs > 2000 ||
    !params.length ||
    !params.every((p, i) => p.count === params.length && p.index === i)
  )
    throw new GcsError('PRECONDITION_FAILED', 'Sync the same trusted disarmed controller');
  const values: Record<string, number> = {};
  for (const [field, value] of Object.entries(request.values)) {
    const f = Object.hasOwn(profile.fields, field) ? profile.fields[field] : undefined;
    if (!f || !Number.isFinite(value * f.scale) || (field.endsWith('Deg') && value >= 90))
      throw new GcsError('VALIDATION_ERROR', 'Unsupported field or range ' + field);
    const raw = value * f.scale;
    if (f.scale === 100 && Math.abs(Math.round(raw) - raw) > 1e-7)
      throw new GcsError('VALIDATION_ERROR', 'Legacy parameter needs hundredths');
    values[f.parameter] = f.scale === 100 ? Math.round(raw) : raw;
  }
  if (!Object.keys(values).length) throw new GcsError('VALIDATION_ERROR', 'No values selected');
  return previewSettings(g, key, values);
}
