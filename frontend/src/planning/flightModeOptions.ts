/**
 * Firmware-aware flight mode lists (Task 056).
 *
 * Mode names mirror the backend adapters' encode/decode tables
 * (GCS-Engine/src/firmware/ardupilot/index.ts and px4/index.ts) so the
 * dropdown can only offer modes the backend will accept for the
 * connected firmware family and aircraft type. Unknown families/types
 * yield an empty list — the UI then shows the mode as unavailable
 * instead of guessing.
 */
export type ModeFirmwareFamily = 'ardupilot' | 'px4';

export interface FlightModeOption {
  name: string;
  /** ArduPilot custom-mode code, or PX4 main/sub encoding label. */
  code: number | string;
  available: boolean;
  unavailableReason?: string;
}

const COPTER_MODES: Record<number, string> = {
  0: 'STABILIZE', 1: 'ACRO', 2: 'ALT_HOLD', 3: 'AUTO', 4: 'GUIDED', 5: 'LOITER',
  6: 'RTL', 7: 'CIRCLE', 9: 'LAND', 11: 'DRIFT', 13: 'SPORT', 14: 'FLIP',
  15: 'AUTOTUNE', 16: 'POSHOLD', 17: 'BRAKE', 18: 'THROW', 19: 'AVOID_ADSB',
  20: 'GUIDED_NOGPS', 21: 'SMART_RTL', 22: 'FLOWHOLD', 23: 'FOLLOW', 24: 'ZIGZAG',
  25: 'SYSTEMID', 26: 'AUTOROTATE', 27: 'AUTO_RTL', 28: 'TURTLE',
};

const PLANE_MODES: Record<number, string> = {
  0: 'MANUAL', 1: 'CIRCLE', 2: 'STABILIZE', 3: 'TRAINING', 4: 'ACRO',
  5: 'FLY_BY_WIRE_A', 6: 'FLY_BY_WIRE_B', 7: 'CRUISE', 8: 'AUTOTUNE', 10: 'AUTO',
  11: 'RTL', 12: 'LOITER', 13: 'TAKEOFF', 14: 'AVOID_ADSB', 15: 'GUIDED',
  17: 'QSTABILIZE', 18: 'QHOVER', 19: 'QLOITER', 20: 'QLAND', 21: 'QRTL',
  22: 'QAUTOTUNE', 23: 'QACRO', 24: 'THERMAL', 25: 'LOITER_ALT_QLAND', 26: 'AUTOLAND',
};

const ROVER_MODES: Record<number, string> = {
  0: 'MANUAL', 1: 'ACRO', 3: 'STEERING', 4: 'HOLD', 5: 'LOITER', 6: 'FOLLOW',
  7: 'SIMPLE', 8: 'DOCK', 9: 'CIRCLE', 10: 'AUTO', 11: 'RTL', 12: 'SMART_RTL',
  15: 'GUIDED',
};

const SUB_MODES: Record<number, string> = {
  0: 'STABILIZE', 1: 'ACRO', 2: 'ALT_HOLD', 3: 'AUTO', 4: 'GUIDED', 7: 'CIRCLE',
  9: 'SURFACE', 16: 'POSHOLD', 19: 'MANUAL', 20: 'MOTORDETECT', 21: 'SURFTRAK',
};

const PX4_MAIN_MODES: Record<number, string> = {
  1: 'MANUAL', 2: 'ALTCTL', 3: 'POSCTL', 4: 'AUTO', 5: 'ACRO', 6: 'OFFBOARD',
  7: 'STABILIZED', 8: 'RATTITUDE',
};

const PX4_AUTO_SUB_MODES: Record<number, string> = {
  1: 'AUTO.READY', 2: 'AUTO.TAKEOFF', 3: 'AUTO.LOITER', 4: 'AUTO.MISSION',
  5: 'AUTO.RTL', 6: 'AUTO.LAND', 7: 'AUTO.RTGS', 8: 'AUTO.FOLLOW_TARGET', 9: 'AUTO.PRECLAND',
};

export type ArduPilotModeClass = 'copter' | 'plane' | 'rover' | 'sub';

export function ardupilotModeClass(mavType: number | undefined): ArduPilotModeClass | null {
  if (mavType === undefined) return null;
  if ([1, 16, 19, 20, 21, 22, 23].includes(mavType)) return 'plane';
  if (mavType === 10 || mavType === 11) return 'rover';
  if (mavType === 12) return 'sub';
  if (mavType === 2 || mavType === 13 || mavType === 14) return 'copter';
  return null;
}

function ardupilotTable(mavType: number | undefined): Record<number, string> | null {
  switch (ardupilotModeClass(mavType)) {
    case 'plane':
      return PLANE_MODES;
    case 'rover':
      return ROVER_MODES;
    case 'sub':
      return SUB_MODES;
    case 'copter':
      return COPTER_MODES;
    default:
      return null;
  }
}

/**
 * Supported modes for the connected controller. `currentMode` (from live
 * telemetry decode, when available) is always shown first and marked
 * available even if the static table lacks it — the controller is
 * reporting it, so hiding it would be wrong; selection still goes
 * through the backend encoder which is authoritative.
 */
export function flightModeOptions(input: {
  firmwareFamily: string | undefined;
  mavType: number | undefined;
  currentMode?: string | null;
}): FlightModeOption[] {
  const { firmwareFamily, mavType, currentMode } = input;
  let options: FlightModeOption[] = [];
  if (firmwareFamily === 'ardupilot') {
    const table = ardupilotTable(mavType);
    if (table)
      options = Object.entries(table)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([code, name]) => ({ name, code: Number(code), available: true }));
  } else if (firmwareFamily === 'px4') {
    const mains = Object.entries(PX4_MAIN_MODES)
      .sort(([a], [b]) => Number(a) - Number(b))
      .filter(([, name]) => name !== 'AUTO')
      .map(([code, name]) => ({ name, code: Number(code), available: true }));
    const autos = Object.entries(PX4_AUTO_SUB_MODES)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([sub, name]) => ({ name, code: `4.${sub}`, available: true }));
    options = [...mains, ...autos];
  }
  if (currentMode && !options.some((o) => o.name === currentMode))
    options = [{ name: currentMode, code: currentMode, available: true }, ...options];
  return options;
}

export function flightModeAvailabilityReason(input: {
  firmwareFamily: string | undefined;
  mavType: number | undefined;
}): string | null {
  if (input.firmwareFamily === 'ardupilot' && ardupilotTable(input.mavType) === null)
    return 'ArduPilot aircraft type is unknown; supported modes cannot be listed.';
  if (input.firmwareFamily !== 'ardupilot' && input.firmwareFamily !== 'px4')
    return 'Firmware family is unknown; flight modes are unavailable.';
  return null;
}
