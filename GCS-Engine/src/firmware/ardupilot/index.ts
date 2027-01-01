import type { CalibrationType } from '../../models/index.js';
import {
  CONDITION_YAW_COMMAND_SPEC,
  decodeSemver,
  ENGINE_COMMAND_SPEC,
  GRIPPER_COMMAND_SPEC,
  MOUNT_CONFIGURE_COMMAND_SPEC,
  PARACHUTE_COMMAND_SPEC,
  RELAY_COMMAND_SPEC,
  SERVO_COMMAND_SPEC,
  WINCH_COMMAND_SPEC,
  type AdapterCommandSpec,
  type BootloaderRebootSpec,
  type BootloaderUpdateSpec,
  type CalibrationStrategyInfo,
  type DecodedFlightMode,
  type EstimatorInterpretation,
  type FirmwareAdapter,
  type FirmwareVersionInfo,
  type ParameterMetadata,
} from '../interfaces/index.js';

const COPTER_MODES: Readonly<Record<number, string>> = {
  0: 'STABILIZE',
  1: 'ACRO',
  2: 'ALT_HOLD',
  3: 'AUTO',
  4: 'GUIDED',
  5: 'LOITER',
  6: 'RTL',
  7: 'CIRCLE',
  9: 'LAND',
  11: 'DRIFT',
  13: 'SPORT',
  14: 'FLIP',
  15: 'AUTOTUNE',
  16: 'POSHOLD',
  17: 'BRAKE',
  18: 'THROW',
  19: 'AVOID_ADSB',
  20: 'GUIDED_NOGPS',
  21: 'SMART_RTL',
  22: 'FLOWHOLD',
  23: 'FOLLOW',
  24: 'ZIGZAG',
  25: 'SYSTEMID',
  26: 'AUTOROTATE',
  27: 'AUTO_RTL',
  28: 'TURTLE',
};

const PLANE_MODES: Readonly<Record<number, string>> = {
  0: 'MANUAL',
  1: 'CIRCLE',
  2: 'STABILIZE',
  3: 'TRAINING',
  4: 'ACRO',
  5: 'FLY_BY_WIRE_A',
  6: 'FLY_BY_WIRE_B',
  7: 'CRUISE',
  8: 'AUTOTUNE',
  10: 'AUTO',
  11: 'RTL',
  12: 'LOITER',
  13: 'TAKEOFF',
  14: 'AVOID_ADSB',
  15: 'GUIDED',
  16: 'INITIALIZING',
  17: 'QSTABILIZE',
  18: 'QHOVER',
  19: 'QLOITER',
  20: 'QLAND',
  21: 'QRTL',
  22: 'QAUTOTUNE',
  23: 'QACRO',
  24: 'THERMAL',
  25: 'LOITER_ALT_QLAND',
  26: 'AUTOLAND',
};

const ROVER_MODES: Readonly<Record<number, string>> = {
  0: 'MANUAL',
  1: 'ACRO',
  3: 'STEERING',
  4: 'HOLD',
  5: 'LOITER',
  6: 'FOLLOW',
  7: 'SIMPLE',
  8: 'DOCK',
  9: 'CIRCLE',
  10: 'AUTO',
  11: 'RTL',
  12: 'SMART_RTL',
  15: 'GUIDED',
  16: 'INITIALIZING',
};

const SUB_MODES: Readonly<Record<number, string>> = {
  0: 'STABILIZE',
  1: 'ACRO',
  2: 'ALT_HOLD',
  3: 'AUTO',
  4: 'GUIDED',
  7: 'CIRCLE',
  9: 'SURFACE',
  16: 'POSHOLD',
  19: 'MANUAL',
  20: 'MOTORDETECT',
  21: 'SURFTRAK',
};

const ARDUPILOT_PARAM_META: Readonly<Record<string, ParameterMetadata>> = {
  SYSID_THISMAV: {
    name: 'SYSID_THISMAV',
    description: 'MAVLink system ID of this vehicle',
    min: 1,
    max: 255,
    defaultValue: 1,
    rebootRequired: true,
    safetyCritical: true,
  },
  ARMING_CHECK: {
    name: 'ARMING_CHECK',
    description: 'Bitmask of pre-arm safety checks',
    min: 0,
    max: 2147483647,
    defaultValue: 1,
    bitmaskFlags: { 0: 'All', 1: 'Barometer', 2: 'Compass', 4: 'GPS', 8: 'INS', 16: 'Params', 32: 'RC' },
    safetyCritical: true,
  },
  BATT_CAPACITY: {
    name: 'BATT_CAPACITY',
    description: 'Battery pack capacity',
    units: 'mAh',
    min: 0,
    max: 1000000,
    defaultValue: 3300,
  },
  FS_THR_ENABLE: {
    name: 'FS_THR_ENABLE',
    description: 'Throttle failsafe action',
    enumValues: { 0: 'Disabled', 1: 'Enabled Always RTL', 2: 'Continue Mission', 3: 'Land', 4: 'SmartRTL or RTL' },
    safetyCritical: true,
  },
  COMPASS_USE: {
    name: 'COMPASS_USE',
    description: 'Enable primary compass for yaw',
    enumValues: { 0: 'Disabled', 1: 'Enabled' },
    safetyCritical: true,
  },
  INS_ACC_ID: {
    name: 'INS_ACC_ID',
    description: 'Detected primary accelerometer device ID',
    readOnly: true,
  },
};

function getModeTable(mavType: number): Readonly<Record<number, string>> {
  if (mavType === 1 || mavType === 16 || mavType === 19 || mavType === 20 || mavType === 21 || mavType === 22 || mavType === 23) {
    return PLANE_MODES;
  }
  if (mavType === 10 || mavType === 11) return ROVER_MODES;
  if (mavType === 12) return SUB_MODES;
  return COPTER_MODES;
}

export class ArduPilotAdapter implements FirmwareAdapter {
  public readonly family = 'ardupilot' as const;
  public readonly displayName = 'ArduPilot';

  decodeMode(mavType: number, _baseMode: number, customMode: number): DecodedFlightMode {
    const table = getModeTable(mavType);
    const name = table[customMode] ?? `MODE_${customMode}`;
    const isAuto = ['AUTO', 'RTL', 'SMART_RTL', 'LAND', 'QRTL', 'QLAND', 'TAKEOFF', 'AUTO_RTL'].includes(name);
    return {
      code: customMode,
      name,
      canArm: name !== 'INITIALIZING',
      isAuto,
    };
  }

  encodeSetModeParams(mavType: number, modeNameOrCode: string | number) {
    const table = getModeTable(mavType);
    if (typeof modeNameOrCode === 'number') {
      return { baseMode: 1, customMode: modeNameOrCode, customSubmode: 0 };
    }
    const upper = modeNameOrCode.trim().toUpperCase();
    for (const [codeStr, name] of Object.entries(table)) {
      if (name === upper) {
        return { baseMode: 1, customMode: Number(codeStr), customSubmode: 0 };
      }
    }
    return null;
  }

  // ArduPilot encodes all scalar parameters as IEEE-754 float numeric values in PARAM_VALUE/PARAM_SET
  encodeParamWireValue(logicalValue: number): number {
    return logicalValue;
  }

  decodeParamWireValue(wireValue: number): number {
    return wireValue;
  }

  getParameterMetadata(paramName: string): ParameterMetadata | undefined {
    return ARDUPILOT_PARAM_META[paramName];
  }

  getCalibrationStrategy(type: CalibrationType): CalibrationStrategyInfo {
    switch (type) {
      case 'esc':
        return { type, supported: false, requiresControlledHardwareValidation: true, reason: 'Use ESC startup configuration if available' };
      case 'fixed_yaw_compass':
      case 'simple_accelerometer':
      case 'accelerometer':
      case 'compass':
      case 'compassmot':
      case 'airspeed':
        return { type, supported: true, requiresControlledHardwareValidation: true };
      case 'gyroscope':
      case 'level_horizon':
      case 'barometer':
      case 'radio':
        return { type, supported: true, requiresControlledHardwareValidation: false };
    }
  }

  getBootloaderRebootSpec(): BootloaderRebootSpec {
    return {
      supported: true,
      command: 246, // MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN
      params: [3, 0, 0, 0, 0, 0, 0], // REBOOT_SHUTDOWN_ACTION_REBOOT_TO_BOOTLOADER
      methodLabel: 'ArduPilot MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN (param1=3)',
      expectedTimeoutMs: 12000,
      note: 'Reboots ChibiOS autopilot into bootloader mode. USB may re-enumerate on a different COM/tty port.',
    };
  }

  getBootloaderUpdateSpec(): BootloaderUpdateSpec {
    return {
      supported: true,
      command: 42650, // MAV_CMD_FLASH_BOOTLOADER (ardupilotmega.xml)
      params: [0, 0, 0, 0, 290876, 0, 0], // param5 is the required magic number
      methodLabel: 'ArduPilot MAV_CMD_FLASH_BOOTLOADER (param5=290876)',
      expectedTimeoutMs: 20000,
      note: 'Asks ArduPilot to update its own bootloader and restart. Keep the vehicle powered and disarmed, and leave USB connected until the controller reconnects.',
    };
  }

  getCommandSpecs(): AdapterCommandSpec[] {
    return [
      GRIPPER_COMMAND_SPEC,
      RELAY_COMMAND_SPEC,
      SERVO_COMMAND_SPEC,
      WINCH_COMMAND_SPEC,
      PARACHUTE_COMMAND_SPEC,
      CONDITION_YAW_COMMAND_SPEC,
      ENGINE_COMMAND_SPEC,
      MOUNT_CONFIGURE_COMMAND_SPEC,
    ];
  }

  supportsMessageIntervalCommand(): boolean {
    return true;
  }

  supportsRequestDataStream(): boolean {
    return true;
  }

  interpretEstimatorStatus(flags: number, ratios: Record<string, number | null>): EstimatorInterpretation {
    const warnings: string[] = [];
    // EKF_STATUS_FLAGS bits: 1=attitude, 2=vel_horiz, 4=vel_vert, 8=pos_horiz_rel, 16=pos_horiz_abs, 32=pos_vert_abs, 128=const_pos_mode
    const attitudeOk = (flags & 1) !== 0;
    const horizPosOk = (flags & (8 | 16)) !== 0;
    const constPos = (flags & 128) !== 0;
    if (!attitudeOk) warnings.push('EKF attitude estimate invalid');
    if (constPos) warnings.push('EKF in constant position mode (no GPS/optical flow)');
    if (!horizPosOk) warnings.push('EKF horizontal position uninitialized');
    for (const [k, v] of Object.entries(ratios)) {
      if (v !== null && v > 1.0) {
        warnings.push(`EKF ${k} exceeds 1.0 (${v.toFixed(2)})`);
      }
    }
    return {
      healthy: attitudeOk && warnings.length === 0,
      flags,
      summary: warnings.length === 0 ? 'ArduPilot EKF healthy' : warnings.join('; '),
      warnings,
    };
  }

  decodeFirmwareVersion(flightSwVersion: number): FirmwareVersionInfo {
    return decodeSemver(flightSwVersion);
  }
}
