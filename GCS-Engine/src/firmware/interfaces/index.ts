import type { CalibrationType, FirmwareFamily } from '../../models/index.js';

export interface DecodedFlightMode {
  code: number;
  name: string;
  canArm: boolean;
  isAuto: boolean;
}

export interface ParameterMetadata {
  name: string;
  description: string;
  units?: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
  enumValues?: Readonly<Record<number, string>>;
  bitmaskFlags?: Readonly<Record<number, string>>;
  readOnly?: boolean;
  rebootRequired?: boolean;
  safetyCritical?: boolean;
}

export interface CalibrationStrategyInfo {
  type: CalibrationType;
  supported: boolean;
  requiresControlledHardwareValidation: boolean;
  reason?: string;
}

export interface FirmwareVersionInfo {
  major: number;
  minor: number;
  patch: number;
  releaseType: string;
  formatted: string;
}

export interface EstimatorInterpretation {
  healthy: boolean;
  flags: number;
  summary: string;
  warnings: string[];
}

export interface BootloaderRebootSpec {
  supported: boolean;
  command: number;
  params: [number, number, number, number, number, number, number];
  methodLabel: string;
  expectedTimeoutMs: number;
  note: string;
}

export interface BootloaderUpdateSpec {
  supported: boolean;
  command: number;
  params: [number, number, number, number, number, number, number];
  methodLabel: string;
  expectedTimeoutMs: number;
  note: string;
}

export interface ParamRange {
  min: number;
  max: number;
  /** Accept non-integer values (default: integer parameters only). */
  fractional?: boolean;
}

export interface AdapterCommandSpec {
  command: number;
  name: string;
  paramRanges: [ParamRange, ParamRange, ParamRange, ParamRange, ParamRange, ParamRange, ParamRange];
  requiresTrustedConnection: boolean;
}

/** MAV_CMD_DO_GRIPPER (211): instance 0-6, action 0-2 (release/grab/hold), zero-padded to seven params. */
export const GRIPPER_COMMAND_SPEC: AdapterCommandSpec = {
  command: 211,
  name: 'DO_GRIPPER',
  paramRanges: [
    { min: 0, max: 6 },
    { min: 0, max: 2 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

/** MAV_CMD_DO_SET_RELAY (181): relay instance 0-5, state 0 off / 1 on / 2 toggle, zero-padded to seven params. */
export const RELAY_COMMAND_SPEC: AdapterCommandSpec = {
  command: 181,
  name: 'DO_SET_RELAY',
  paramRanges: [
    { min: 0, max: 5 },
    { min: 0, max: 2 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

/** MAV_CMD_DO_SET_SERVO (183): servo channel 1-16, PWM 800-2200 us, zero-padded to seven params. */
export const SERVO_COMMAND_SPEC: AdapterCommandSpec = {
  command: 183,
  name: 'DO_SET_SERVO',
  paramRanges: [
    { min: 1, max: 16 },
    { min: 800, max: 2200 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

export const WINCH_MAX_LENGTH_M = 100;
export const WINCH_MAX_RATE_MS = 10;

/** MAV_CMD_DO_WINCH (42600): instance 0, action 0 relax / 1 relative length / 2 rate, length ±100 m, rate ±10 m/s. */
export const WINCH_COMMAND_SPEC: AdapterCommandSpec = {
  command: 42600,
  name: 'DO_WINCH',
  paramRanges: [
    { min: 0, max: 0 },
    { min: 0, max: 2 },
    { min: -WINCH_MAX_LENGTH_M, max: WINCH_MAX_LENGTH_M, fractional: true },
    { min: -WINCH_MAX_RATE_MS, max: WINCH_MAX_RATE_MS, fractional: true },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

/** MAV_CMD_DO_PARACHUTE (208): action 0 disable / 1 enable / 2 release, zero-padded to seven params. */
export const PARACHUTE_COMMAND_SPEC: AdapterCommandSpec = {
  command: 208,
  name: 'DO_PARACHUTE',
  paramRanges: [
    { min: 0, max: 2 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

/** MAV_CMD_CONDITION_YAW (115): angle 0-360°, rate 1-360°/s, direction ±1, relative 0/1. */
export const CONDITION_YAW_COMMAND_SPEC: AdapterCommandSpec = {
  command: 115,
  name: 'CONDITION_YAW',
  paramRanges: [
    { min: 0, max: 360, fractional: true },
    { min: 1, max: 360, fractional: true },
    { min: -1, max: 1 },
    { min: 0, max: 1 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

/** MAV_CMD_DO_ENGINE_CONTROL (223): param1 start/stop, param2 cold start, param3 action altitude, param4 = 1 allows a single start while disarmed. */
export const ENGINE_COMMAND_SPEC: AdapterCommandSpec = {
  command: 223,
  name: 'DO_ENGINE_CONTROL',
  paramRanges: [
    { min: 0, max: 1 },
    { min: 0, max: 1 },
    { min: 0, max: 20000, fractional: true },
    { min: 0, max: 1 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

/** MAV_CMD_DO_MOUNT_CONFIGURE (204): param1 MAV_MOUNT_MODE, param2-4 stabilize roll/pitch/yaw. */
export const MOUNT_CONFIGURE_COMMAND_SPEC: AdapterCommandSpec = {
  command: 204,
  name: 'DO_MOUNT_CONFIGURE',
  paramRanges: [
    { min: 0, max: 7 },
    { min: 0, max: 1 },
    { min: 0, max: 1 },
    { min: 0, max: 1 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
    { min: 0, max: 0 },
  ],
  requiresTrustedConnection: true,
};

export interface FirmwareAdapter {
  readonly family: FirmwareFamily;
  readonly displayName: string;

  decodeMode(mavType: number, baseMode: number, customMode: number): DecodedFlightMode;
  encodeSetModeParams(mavType: number, modeNameOrCode: string | number): {
    baseMode: number;
    customMode: number;
    customSubmode: number;
  } | null;

  encodeParamWireValue(logicalValue: number, mavParamType: number): number | Uint8Array;
  decodeParamWireValue(wireValue: number, mavParamType: number, rawValue?: Uint8Array): number;
  getParameterMetadata(paramName: string): ParameterMetadata | undefined;

  getCalibrationStrategy(type: CalibrationType): CalibrationStrategyInfo;
  getBootloaderRebootSpec(): BootloaderRebootSpec;
  getBootloaderUpdateSpec(): BootloaderUpdateSpec;
  getCommandSpecs(): AdapterCommandSpec[];
  supportsMessageIntervalCommand(): boolean;
  supportsRequestDataStream(): boolean;
  interpretEstimatorStatus(flags: number, ratios: Record<string, number | null>): EstimatorInterpretation;
  decodeFirmwareVersion(flightSwVersion: number): FirmwareVersionInfo;
}

export function decodeBaseModeArmed(baseMode: number): boolean {
  return (baseMode & 128) !== 0; // MAV_MODE_FLAG_SAFETY_ARMED
}

export function decodeSemver(flightSwVersion: number): FirmwareVersionInfo {
  const v = flightSwVersion >>> 0;
  const major = (v >> 24) & 0xff;
  const minor = (v >> 16) & 0xff;
  const patch = (v >> 8) & 0xff;
  const typeByte = v & 0xff;
  const types: Record<number, string> = {
    0: 'dev',
    64: 'alpha',
    128: 'beta',
    192: 'rc',
    255: 'official',
  };
  const releaseType = types[typeByte] ?? `type(${typeByte})`;
  return {
    major,
    minor,
    patch,
    releaseType,
    formatted: `${major}.${minor}.${patch}-${releaseType}`,
  };
}
