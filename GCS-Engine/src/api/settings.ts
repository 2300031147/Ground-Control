import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError, type VehicleKey } from '../models/index.js';

const port = z.number().int().min(1).max(65535);
const host = z.string().trim().min(1).max(253);
const rate = z.number().int().positive().max(4000000);
const toggle = z.boolean();
const preferences = z.strictObject({
  general: z.strictObject({ language: host, theme: z.enum(['system','light','dark']), units: z.enum(['metric','imperial']), audio: toggle }),
  fly: z.strictObject({ showCompass: toggle, showTelemetry: toggle, trailSeconds: z.number().int().nonnegative() }),
  view3d: z.strictObject({ buildings: toggle, terrain: toggle }),
  plan: z.strictObject({ altitudeM: z.number().positive(), speedMps: z.number().positive(), terrainFollowing: toggle }),
  adsb: z.strictObject({ host, port }),
  links: z.strictObject({ serialPath: host, baudRate: rate, udpPort: port, tcpHost: host, tcpPort: port }),
  maps: z.strictObject({ provider: host, style: host, offline: toggle }),
  gnss: z.strictObject({ serialPath: host, baudRate: rate }),
  rtk: z.strictObject({ host, port, mountpoint: host, surveySeconds: rate, accuracyM: z.number().positive() }),
  px4Logs: z.strictObject({ autoDownload: toggle, retainLocal: toggle }),
  remoteId: z.strictObject({ region: z.enum(['us','eu','uk','other']), operatorLocationSource: z.enum(['gnss','fixed']) }),
  telemetry: z.strictObject({ record: toggle, displayHz: z.number().positive().max(100), showLinkStats: toggle }),
  video: z.strictObject({ source: z.enum(['udp','rtsp','disabled']), port, lowLatency: toggle, format: z.enum(['mp4','mkv','mov']) }),
  joystick: z.strictObject({ device: host, deadband: z.number().min(0).max(1) }),
}).partial();

export function appSettings(gcs: GcsBackendApi, patch?: unknown) {
  const db = gcs.storage.getConnection();
  const key = 'preferences.v1';
  const row = db.prepare('SELECT value_json FROM app_settings WHERE key=?').get(key);
  const values = preferences.parse(row ? JSON.parse(String(row.value_json)) : {});
  if (patch !== undefined) {
    const result = preferences.safeParse(patch);
    if (!result.success) throw new GcsError('VALIDATION_ERROR', result.error.message);
    Object.assign(values, result.data);
    db.prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
      .run(key, JSON.stringify(values), Date.now());
  }
  return { values, schema: z.toJSONSchema(preferences), appliedToRuntime: false };
}

const categories: Record<string, RegExp> = {
  airframe: /^(FRAME|SYS_AUTOSTART|CA_|BRD_)/,
  modes: /^(FLTMODE|INITIAL_MODE|COM_FLTMODE|SIMPLE|SUPER_SIMPLE)/,
  safety: /^(FS_|ARMING|DISARM|RTL|SRTL|FENCE|AVOID|AVD_|COM_|NAV_|GF_|CHUTE|OA_)/,
  power: /^(BATT|BAT[0-9]*_|ESC_)/,
  radio: /^(RC|RSSI)/,
  outputs: /^(SERVO|MOT_|PWM_|RELAY)/,
  sensors: /^(INS|COMPASS|AHRS|EK[23]|BARO|GPS|CAL_|SENS_|RNGFND|FLOW|PRX|ARSPD|TCAL|GND_|EKF2)/,
  tuning: /^(ATC|PSC|TUNE|AUTOTUNE|ACRO|LOIT|PILOT|MC_|MPC_|FW_|FFT|FILT|THR_)/,
  camera: /^(CAM|MNT|GMB|TRIG|VTX)/,
  mission: /^(MIS|WP|RALLY|LAND|TERRAIN|PLND|GUID|AUTO_|TKOFF|CIRCLE)/,
  telemetry: /^(SERIAL|SR\d|MAV|CAN|NET_|GCS|ADSB|NMEA|FRSKY|MSP|OSD)/,
  logging: /^(LOG|SDLOG|STAT_)/,
  scripting: /^SCR_/,
};

export function vehicleSettings(gcs: GcsBackendApi, key: VehicleKey, query: string) {
  const all = gcs.parameters.listParameters(key);
  const search = query.trim().toUpperCase();
  const selected = all.filter(p => p.name.includes(search) || p.metadata?.description.toUpperCase().includes(search));
  const groups = Object.groupBy(selected, p =>
    Object.entries(categories).find(([, pattern]) => pattern.test(p.name))?.[0] ?? 'other');
  const vehicle = gcs.vehicles.getVehicle(key);
  const defaultChanges = all.filter(p => p.metadata?.defaultValue !== undefined &&
    p.value !== Math.fround(p.metadata.defaultValue)).map(p => p.name);
  const indexed = all.length > 0 && all.every((p,i) => p.index === i && p.count === all.length);
  return {
    total: all.length, matched: selected.length, groups, indexed, defaultChanges,
    metadataCount: all.filter(p => p.metadata).length,
    identity: vehicle.identity, connectionStatus: vehicle.connectionStatus,
    armed: vehicle.armed, heartbeatAgeMs: vehicle.heartbeatAgeMs,
    calibrations: gcs.calibration.getSupportedCalibrations(key),
  };
}

// Every editor, including radio setup, uses the same preview and approval path.
export function previewSettings(gcs: GcsBackendApi, key: VehicleKey, values: Record<string, number | 'default'>) {
  const id = gcs.vehicles.getVehicle(key).identity;
  const lines = Object.entries(values).map(([name, input]) => {
    const param = gcs.parameters.getParameter(key, name);
    const value = input === 'default' ? param?.metadata?.defaultValue : input;
    if (!param || value === undefined) throw new GcsError('VALIDATION_ERROR', 'Unknown parameter or default for ' + name);
    return [id.systemId, id.componentId, name, value, param.wireType].join('\t');
  });
  const text = lines.join('\n');
  return { text, ...gcs.parameters.previewFile(key, text) };
}

export function previewRadio(gcs: GcsBackendApi, key: VehicleKey, sessionId: string,
  channels: Array<{ channel: number; trim?: number }>) {
  const session = gcs.calibration.getCalibrationSession(sessionId);
  if (session.vehicleKey !== key || session.type !== 'radio' || session.state !== 'Completed') {
    throw new GcsError('PRECONDITION_FAILED', 'Select a completed radio capture for this vehicle');
  }
  const values: Record<string, number> = {};
  for (const { channel, trim } of channels) {
    const range = session.radioEndpoints[channel];
    const prefix = 'RC' + channel + '_';
    if (!range || range.samples < 2 || range.min >= range.max || prefix + 'MIN' in values ||
        (trim !== undefined && (trim < range.min || trim > range.max))) {
      throw new GcsError('VALIDATION_ERROR', 'Invalid capture, trim or duplicate RC channel ' + channel);
    }
    values[prefix + 'MIN'] = range.min;
    values[prefix + 'MAX'] = range.max;
    if (trim !== undefined) values[prefix + 'TRIM'] = trim;
  }
  return previewSettings(gcs, key, values);
}
