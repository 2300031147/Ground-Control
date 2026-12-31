import type { GcsBackendApi } from './index.js';
import type { VehicleKey } from '../models/index.js';
import type { EnrichedParameter } from '../services/index.js';

// Discover capabilities from the connected component instead of fabricating absent settings.
const sections = {
  frame: /^(FRAME_|SYS_AUTOSTART|CA_|AHRS_ORIENTATION|SENS_BOARD_)/,
  sensors: /^(CAL_|INS|COMPASS|BARO|EK[23]|EKF2|SENS_|AHRS|GPS|ARSPD|RNGFND|FLOW|PRX)/,
  modes: /^(FLTMODE|SIMPLE|SUPER_SIMPLE|INITIAL_MODE|COM_FLTMODE|RC_MAP_FLTMODE)/,
  receiver: /^(RC|RSSI)/,
  actuators: /^(SERVO|MOT_|ESC_|PWM_|CA_|UAVCAN_|DSHOT_)/,
  safety: /^(ARMING|DISARM|FS_|FENCE|RTL|SRTL|COM_|NAV_|GF_|AVOID|CHUTE|BATT\d*_FS_)/,
  power: /^(BATT|BAT\d*_|BRD_POWER)/,
  tuning: /^(ATC|PSC|TUNE|AUTOTUNE|ACRO|LOIT|PILOT|MC_|MPC_|FW_|FFT|FILT|THR_)/,
  payload: /^(CAM|MNT|GMB|TRIG|VTX|RELAY|GRIP|SPRAY)/,
  links: /^(SERIAL|SR\d|MAV|CAN|NET_|GCS|ADSB|NMEA|FRSKY|MSP|OSD|RID_|DID_)/,
  logging: /^(LOG|SDLOG|STAT_)/,
  scripting: /^SCR_/,
  navigation: /^(MIS|WP|RALLY|LAND|TERRAIN|PLND|GUID|AUTO_|TKOFF|CIRCLE)/,
};

export function setupInventory(params: EnrichedParameter[]) {
  const values = new Map(params.map(p => [p.name, p.value]));
  const groups = Object.entries(sections).map(([id, pattern]) => ({
    id, names: params.filter(p => pattern.test(p.name)).map(p => p.name),
  }));
  const classified = new Set(groups.flatMap(g => g.names));
  groups.push({ id: 'other', names: params.filter(p => !classified.has(p.name)).map(p => p.name) });
  const detected = new Set(params.filter(p => /^COMPASS_DEV_ID\d*$/.test(p.name) && p.value > 0).map(p => p.value));
  const compassPriority = params.filter(p => /^COMPASS_PRIO\d+_ID$/.test(p.name)).map(p => ({
    name: p.name, deviceId: p.value, state: !p.value ? 'unused' : detected.has(p.value) ? 'listed' : 'missing',
  }));
  const outputs = params.filter(p => /^(SERVO\d+_FUNCTION|PWM_\w+_FUNC\d+)$/.test(p.name)).map(p => {
    const base = p.name.replace(/_FUNCTION$/, '');
    return { name: p.name, functionId: p.value, min: values.get(base + '_MIN'), max: values.get(base + '_MAX'),
      trim: values.get(base + '_TRIM'), reversed: values.get(base + '_REVERSED') };
  });
  const axes = params.filter(p => /^(RCMAP_|RC_MAP_)(ROLL|PITCH|YAW|THROTTLE)$/.test(p.name))
    .map(p => ({ name: p.name, channel: p.value }));
  const modes = params.filter(p => /^(FLTMODE|COM_FLTMODE)\d+$/.test(p.name))
    .map(p => ({ name: p.name, mode: p.value, label: p.metadata?.enumValues?.[p.value] ?? null }));
  const indexed = params.length > 0 && params.every((p, i) => p.count === params.length && p.index === i);
  return { indexed, total: params.length, groups, compassPriority, outputs, axes, modes };
}

export function setupOverview(gcs: GcsBackendApi, key: VehicleKey) {
  const vehicle = gcs.vehicles.getVehicle(key);
  const telemetry = gcs.telemetry.getSnapshot(key);
  const params = gcs.parameters.listParameters(key);
  const inventory = setupInventory(params);
  // Active warnings only: fresh controller messages. History remains in the
  // telemetry snapshot; stale entries must not show as current faults.
  const warnings = telemetry.recentStatusTexts.filter(
    s => Date.now() - s.receivedAtMs <= 15_000 && (s.severity <= 4 || /prearm/i.test(s.text)),
  );
  return {
    vehicle, ...inventory, warnings, rc: telemetry.rcChannels,
    diagnostics: gcs.diagnostics.evaluateNow(key),
    calibrations: gcs.calibration.getSupportedCalibrations(key),
    sessions: gcs.calibration.listSessions(key),
    parameters: Object.fromEntries(params.map(p => [p.name,p])),
  };
}
