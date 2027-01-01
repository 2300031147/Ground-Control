import type { CalibrationType } from '../../models/index.js';
import {
  decodeSemver,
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

export class GenericMavlinkAdapter implements FirmwareAdapter {
  public readonly family = 'generic' as const;
  public readonly displayName = 'Generic MAVLink';

  decodeMode(_mavType: number, baseMode: number, customMode: number): DecodedFlightMode {
    const auto = (baseMode & 4) !== 0;
    const guided = (baseMode & 8) !== 0;
    const stabilize = (baseMode & 16) !== 0;
    const manual = (baseMode & 64) !== 0;
    const name = auto ? 'AUTO' : guided ? 'GUIDED' : stabilize ? 'STABILIZE' : manual ? 'MANUAL' : `CUSTOM_${customMode}`;
    return {
      code: customMode,
      name,
      canArm: true,
      isAuto: auto,
    };
  }

  encodeSetModeParams(_mavType: number, modeNameOrCode: string | number) {
    if (typeof modeNameOrCode === 'number') {
      return { baseMode: 1, customMode: modeNameOrCode, customSubmode: 0 };
    }
    return null;
  }

  encodeParamWireValue(logicalValue: number): number {
    return logicalValue;
  }

  decodeParamWireValue(wireValue: number): number {
    return wireValue;
  }

  getParameterMetadata(): ParameterMetadata | undefined {
    return undefined;
  }

  getCalibrationStrategy(type: CalibrationType): CalibrationStrategyInfo {
    return {
      type,
      supported: false,
      requiresControlledHardwareValidation: false,
      reason: `Calibration '${type}' is not supported for Generic MAVLink firmware`,
    };
  }

  getBootloaderRebootSpec(): BootloaderRebootSpec {
    return {
      supported: false,
      command: 246,
      params: [0, 0, 0, 0, 0, 0, 0],
      methodLabel: 'Manual bootloader entry',
      expectedTimeoutMs: 12000,
      note: 'This firmware family does not advertise verified automatic bootloader entry. Unplug and reconnect manually.',
    };
  }

  getBootloaderUpdateSpec(): BootloaderUpdateSpec {
    return {
      supported: false,
      command: 42650,
      params: [0, 0, 0, 0, 0, 0, 0],
      methodLabel: 'Manual bootloader recovery',
      expectedTimeoutMs: 12000,
      note: 'This firmware family does not handle MAV_CMD_FLASH_BOOTLOADER. Use its controller-specific bootloader recovery flow.',
    };
  }

  getCommandSpecs(): AdapterCommandSpec[] {
    return [];
  }

  supportsMessageIntervalCommand(): boolean {
    return true;
  }

  supportsRequestDataStream(): boolean {
    return false;
  }

  interpretEstimatorStatus(flags: number): EstimatorInterpretation {
    return {
      healthy: (flags & 1) !== 0,
      flags,
      summary: 'Generic estimator status',
      warnings: (flags & 1) !== 0 ? [] : ['Attitude flag unset'],
    };
  }

  decodeFirmwareVersion(flightSwVersion: number): FirmwareVersionInfo {
    return decodeSemver(flightSwVersion);
  }
}
