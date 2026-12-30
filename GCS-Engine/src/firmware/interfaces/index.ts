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
