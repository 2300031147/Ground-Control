import boardIdsJson from './board-ids.json' with { type: 'json' };
import type { CalibrationType } from '../../models/index.js';
import {
  decodeSemver,
  GRIPPER_COMMAND_SPEC,
  MOUNT_CONFIGURE_COMMAND_SPEC,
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

// PX4 main_mode (byte 2: bits 16..23) and sub_mode (byte 3: bits 24..31)
const PX4_MAIN_MODES: Readonly<Record<number, string>> = {
  1: 'MANUAL',
  2: 'ALTCTL',
  3: 'POSCTL',
  4: 'AUTO',
  5: 'ACRO',
  6: 'OFFBOARD',
  7: 'STABILIZED',
  8: 'RATTITUDE',
};

const PX4_AUTO_SUB_MODES: Readonly<Record<number, string>> = {
  1: 'AUTO.READY',
  2: 'AUTO.TAKEOFF',
  3: 'AUTO.LOITER',
  4: 'AUTO.MISSION',
  5: 'AUTO.RTL',
  6: 'AUTO.LAND',
  7: 'AUTO.RTGS',
  8: 'AUTO.FOLLOW_TARGET',
  9: 'AUTO.PRECLAND',
};

const PX4_PARAM_META: Readonly<Record<string, ParameterMetadata>> = {
  MAV_SYS_ID: {
    name: 'MAV_SYS_ID',
    description: 'MAVLink system ID',
    min: 1,
    max: 250,
    defaultValue: 1,
    rebootRequired: true,
    safetyCritical: true,
  },
  COM_ARM_CHK: {
    name: 'COM_ARM_CHK',
    description: 'Arming check mask',
    defaultValue: 1,
    safetyCritical: true,
  },
  BAT1_CAPACITY: {
    name: 'BAT1_CAPACITY',
    description: 'Battery 1 capacity',
    units: 'mAh',
    min: -1,
    max: 100000,
    defaultValue: -1,
  },
  CAL_ACC0_ID: {
    name: 'CAL_ACC0_ID',
    description: 'Accelerometer 0 ID',
    readOnly: true,
  },
};

interface Px4BoardIdEntry {
  vendorId: number;
  productId: number;
  boardId: number;
  target: string;
}

const PX4_BOARD_ID_ENTRIES = (boardIdsJson as { entries: Px4BoardIdEntry[] }).entries;
const PX4_BOARD_BY_USB_ID = new Map<string, Set<number>>();
const PX4_BOARD_BY_PRODUCT_ID = new Map<number, Set<number>>();
for (const entry of PX4_BOARD_ID_ENTRIES) {
  const key = `${entry.vendorId}:${entry.productId}`;
  if (!PX4_BOARD_BY_USB_ID.has(key)) PX4_BOARD_BY_USB_ID.set(key, new Set());
  PX4_BOARD_BY_USB_ID.get(key)!.add(entry.boardId);
  if (!PX4_BOARD_BY_PRODUCT_ID.has(entry.productId)) PX4_BOARD_BY_PRODUCT_ID.set(entry.productId, new Set());
  PX4_BOARD_BY_PRODUCT_ID.get(entry.productId)!.add(entry.boardId);
}

/**
 * Decode a genuine PX4 AUTOPILOT_VERSION board identity.
 *
 * Upstream PX4 sets `board_version = px4_board_version()`, which returns
 * CONFIG_CDCACM_PRODUCTID — the USB product ID as a plain 16-bit value,
 * NOT the bootloader board type and NOT board_id<<16 (that encoding is
 * ArduPilot's). The USB product ID equals the board ID only for some
 * PX4-reference boards; vendor boards (e.g. Holybro) use their own PID
 * numbering. The reviewed mapping in board-ids.json (official PX4
 * defconfig VID/PID per target, board IDs from px4Targets.json) resolves
 * (vendorId, productId) to a board ID.
 *
 * Returns undefined (identity unconfirmed) when:
 * - board_version is zero or carries contradictory encodings (both the
 *   plain PID form and the <<16 form present but disagreeing);
 * - a nonzero AUTOPILOT_VERSION product_id contradicts the decoded PID
 *   (genuine PX4 reports the same CONFIG_CDCACM_PRODUCTID in both);
 * - the (VID,PID) pair is unreviewed, or reviewed but maps to multiple
 *   board IDs (ambiguous USB identity — e.g. generic H743 PIDs).
 * A zero vendor_id falls back to product-id-only lookup, accepted only
 * when that PID is globally unambiguous in the reviewed mapping.
 */
export function decodePx4BoardVersion(
  boardVersion: number,
  vendorId?: number,
  productId?: number,
): number | undefined {
  const v = boardVersion >>> 0;
  const low = v & 0xffff;
  const high = v >>> 16;
  let pid: number | undefined;
  if (low !== 0 && high === 0) pid = low;
  else if (high !== 0 && low === 0) pid = high;
  else if (low !== 0 && high !== 0 && low === high) pid = low;
  else return undefined;
  if (productId && (productId & 0xffff) !== pid) return undefined;
  const candidates = vendorId
    ? PX4_BOARD_BY_USB_ID.get(`${vendorId & 0xffff}:${pid}`)
    : PX4_BOARD_BY_PRODUCT_ID.get(pid);
  if (!candidates || candidates.size !== 1) return undefined;
  return [...candidates][0];
}

export class PX4Adapter implements FirmwareAdapter {
  public readonly family = 'px4' as const;
  public readonly displayName = 'PX4 Autopilot';

  decodeMode(_mavType: number, _baseMode: number, customMode: number): DecodedFlightMode {
    const mainMode = (customMode >> 16) & 0xff;
    const subMode = (customMode >> 24) & 0xff;
    let name = PX4_MAIN_MODES[mainMode] ?? `MAIN_${mainMode}`;
    if (mainMode === 4 && subMode !== 0) {
      name = PX4_AUTO_SUB_MODES[subMode] ?? `AUTO.SUB_${subMode}`;
    }
    return {
      code: customMode,
      name,
      canArm: true,
      isAuto: mainMode === 4 || mainMode === 6,
    };
  }

  encodeSetModeParams(_mavType: number, modeNameOrCode: string | number) {
    if (typeof modeNameOrCode === 'number') {
      return {
        baseMode: 1,
        customMode: (modeNameOrCode >> 16) & 0xff,
        customSubmode: (modeNameOrCode >> 24) & 0xff,
      };
    }
    const upper = modeNameOrCode.trim().toUpperCase();
    for (const [subStr, name] of Object.entries(PX4_AUTO_SUB_MODES)) {
      if (name === upper) {
        return { baseMode: 1, customMode: 4, customSubmode: Number(subStr) };
      }
    }
    for (const [mainStr, name] of Object.entries(PX4_MAIN_MODES)) {
      if (name === upper) {
        return { baseMode: 1, customMode: Number(mainStr), customSubmode: 0 };
      }
    }
    return null;
  }

  // PX4 supports integer types via IEEE-754 float bits or numeric value depending on PARAM_UNION capability;
  // in standard MAVLink JS/numeric representation we keep numeric value for REAL32 and int32 bit-preserving when INT32.
  encodeParamWireValue(value: number, type: number): number | Uint8Array {
    if (type < 1 || type > 6) return value;
    const slot = Buffer.alloc(4);
    if (type % 2) slot.writeUIntLE(value, 0, 1 << ((type - 1) >> 1));
    else slot.writeIntLE(value, 0, 1 << ((type - 1) >> 1));
    return slot;
  }

  decodeParamWireValue(value: number, type: number, raw?: Uint8Array): number {
    if (type < 1 || type > 6) return value;
    const slot = Buffer.alloc(4);
    if (raw) slot.set(raw);
    else slot.writeFloatLE(value);
    const bytes = 1 << ((type - 1) >> 1);
    return type % 2 ? slot.readUIntLE(0, bytes) : slot.readIntLE(0, bytes);
  }

  getParameterMetadata(paramName: string): ParameterMetadata | undefined {
    return PX4_PARAM_META[paramName];
  }

  getCalibrationStrategy(type: CalibrationType): CalibrationStrategyInfo {
    switch (type) {
      case 'simple_accelerometer':
        return { type, supported: false, requiresControlledHardwareValidation: true, reason: 'Use full accelerometer calibration on PX4' };
      case 'compassmot':
        return { type, supported: false, requiresControlledHardwareValidation: true, reason: 'CompassMot motor-interference compensation is an ArduPilot procedure' };
      case 'esc':
      case 'fixed_yaw_compass':
      case 'accelerometer':
      case 'compass':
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
      methodLabel: 'PX4 MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN (param1=3)',
      expectedTimeoutMs: 12000,
      note: 'Reboots PX4 autopilot and keeps it in bootloader mode for flashing.',
    };
  }

  getBootloaderUpdateSpec(): BootloaderUpdateSpec {
    return {
      supported: false,
      command: 42650, // MAV_CMD_FLASH_BOOTLOADER (ArduPilot dialect only)
      params: [0, 0, 0, 0, 290876, 0, 0],
      methodLabel: 'PX4 serial/DFU bootloader recovery',
      expectedTimeoutMs: 12000,
      note: 'PX4 does not handle MAV_CMD_FLASH_BOOTLOADER. Use the reviewed PX4 serial or DFU bootloader recovery flow instead.',
    };
  }

  getCommandSpecs(): AdapterCommandSpec[] {
    return [GRIPPER_COMMAND_SPEC, MOUNT_CONFIGURE_COMMAND_SPEC];
  }

  supportsMessageIntervalCommand(): boolean {
    return true;
  }

  supportsRequestDataStream(): boolean {
    return false;
  }

  interpretEstimatorStatus(flags: number, ratios: Record<string, number | null>): EstimatorInterpretation {
    const warnings: string[] = [];
    // ESTIMATOR_STATUS_FLAGS: 1=attitude, 2=velocity_horiz, 4=velocity_vert, 8=pos_horiz_rel, 16=pos_horiz_abs
    const attitudeOk = (flags & 1) !== 0;
    const horizPosOk = (flags & (8 | 16)) !== 0;
    if (!attitudeOk) warnings.push('PX4 estimator attitude invalid');
    if (!horizPosOk) warnings.push('PX4 estimator horizontal position invalid');
    for (const [k, v] of Object.entries(ratios)) {
      if (v !== null && v > 1.0) {
        warnings.push(`Estimator ${k} innovation test ratio > 1.0 (${v.toFixed(2)})`);
      }
    }
    return {
      healthy: attitudeOk && warnings.length === 0,
      flags,
      summary: warnings.length === 0 ? 'PX4 estimator healthy' : warnings.join('; '),
      warnings,
    };
  }

  decodeFirmwareVersion(flightSwVersion: number): FirmwareVersionInfo {
    return decodeSemver(flightSwVersion);
  }
}
