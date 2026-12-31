import { z } from 'zod';
import {
  closeMspSerialPort,
  openMspSerialPort,
  parseMspBoardInfo,
  queryMspV1,
  MSP_API_VERSION,
  MSP_BOARD_INFO,
  MSP_BUILD_INFO,
  MSP_FC_VARIANT,
  MSP_FC_VERSION,
  type MspStartupStatus,
  type ProbeMspOptions,
} from './msp-probe.js';

// Separate INAV firmware adapter for automatic post-install startup verification.
// Reuses the shared read-only MSP v1 transport from msp-probe.ts; this module owns the
// INAV-specific command set, payload parsing, and verdicts. Strictly read-only: only
// zero-payload identity/status queries are sent — never configuration writes, EEPROM
// saves, calibration, or reboot commands. Firmware verification and sensor health are
// reported as separate verdicts; neither overrides the other.
//
// Documented INAV 9.1.0 MSP (msp_protocol.h / sensors/diagnostics.h):
//   MSP_API_VERSION 1, MSP_FC_VARIANT 2 ("INAV"), MSP_FC_VERSION 3, MSP_BOARD_INFO 4,
//   MSP_BUILD_INFO 5, MSP_STATUS 101, MSP_SENSOR_STATUS 151.

export const MSP_STATUS = 101;
export const MSP_SENSOR_STATUS = 151;

export const INAV_VARIANT = 'INAV';

export const INAV_READ_ONLY_MSP_COMMANDS: ReadonlySet<number> = new Set([
  MSP_API_VERSION,
  MSP_FC_VARIANT,
  MSP_FC_VERSION,
  MSP_BOARD_INFO,
  MSP_BUILD_INFO,
  MSP_STATUS,
  MSP_SENSOR_STATUS,
]);

export type InavSensorName =
  | 'gyro' | 'accelerometer' | 'compass' | 'barometer' | 'gps'
  | 'rangefinder' | 'pitot' | 'opticalFlow';

/** INAV hardwareSensorStatus_e values from MSP_SENSOR_STATUS. */
export type InavHardwareSensorState = 'none' | 'ok' | 'unavailable' | 'unhealthy' | 'unknown';

export interface InavSensorStatusInfo {
  /** Byte 0: isHardwareHealthy() from the firmware. */
  hardwareHealthy: boolean;
  gyro: InavHardwareSensorState;
  accelerometer: InavHardwareSensorState;
  compass: InavHardwareSensorState;
  barometer: InavHardwareSensorState;
  gps: InavHardwareSensorState;
  rangefinder: InavHardwareSensorState;
  pitot: InavHardwareSensorState;
  opticalFlow: InavHardwareSensorState;
}

export type InavSensorHealthState = 'healthy' | 'degraded' | 'unconfirmed';

export interface InavSensorHealth {
  state: InavSensorHealthState;
  /** Sensors reported present/OK (hardware status 'ok', or active bit set). */
  available: string[];
  /** Selected sensors reported unavailable or unhealthy. */
  faults: string[];
  /** Active-sensor names decoded from the MSP_STATUS bitmask, when available. */
  activeSensors: string[];
  hardware?: InavSensorStatusInfo;
  detail: string;
}

export interface InavFirmwareVerification {
  status: MspStartupStatus;
  variant?: string;
  version?: string;
  apiVersion?: string;
  boardId?: string;
  hardwareRevision?: number;
  targetName?: string;
  boardName?: string;
  manufacturerId?: string;
  buildInfo?: string;
  matchesExpected?: boolean;
  mismatchReason?: string;
  autoReflashAllowed: false;
}

export interface InavProbeResult {
  port: string;
  responded: boolean;
  connectionReleased: boolean;
  /** Firmware verification verdict (never influenced by sensor health). */
  firmware: InavFirmwareVerification;
  /** Sensor health verdict (never influenced by the firmware verdict). */
  sensorHealth: InavSensorHealth;
  autoReflashAllowed: false;
}

export const inavProbeSchema = z.strictObject({
  port: z.string().min(1).max(256),
  baudRate: z.number().int().min(9600).max(921600).default(115200),
  expectedVersion: z.string().regex(/^\d+\.\d+\.\d+(?:\.\d+|[-+][0-9A-Za-z.-]+)?$/).optional(),
  expectedTarget: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/i).optional(),
  expectedBoardId: z.string().regex(/^[A-Z0-9]{4}$/i).optional(),
  // INAV MSP_BOARD_INFO does not report a manufacturer string; this is accepted as
  // selection context and only compared when the firmware actually reports one.
  expectedManufacturer: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 _-]{1,63}$/).optional(),
  timeoutMs: z.number().int().min(500).max(15000).default(3500),
});

const HARDWARE_STATE_NAMES: Record<number, InavHardwareSensorState> = {
  0: 'none',
  1: 'ok',
  2: 'unavailable',
  3: 'unhealthy',
};

function hardwareState(value: number | undefined): InavHardwareSensorState {
  return value === undefined ? 'unknown' : (HARDWARE_STATE_NAMES[value] ?? 'unknown');
}

/**
 * Decodes documented INAV MSP_SENSOR_STATUS (151) payload:
 * [0] isHardwareHealthy (1/0), [1] gyro, [2] accelerometer, [3] compass, [4] barometer,
 * [5] gps, [6] rangefinder, [7] pitotmeter, [8] optical flow — each a
 * hardwareSensorStatus_e byte (0 none, 1 ok, 2 unavailable, 3 unhealthy).
 */
export function parseInavSensorStatus(buf: Buffer): InavSensorStatusInfo | undefined {
  if (buf.length < 9) return undefined;
  return {
    hardwareHealthy: buf[0] === 1,
    gyro: hardwareState(buf[1]),
    accelerometer: hardwareState(buf[2]),
    compass: hardwareState(buf[3]),
    barometer: hardwareState(buf[4]),
    gps: hardwareState(buf[5]),
    rangefinder: hardwareState(buf[6]),
    pitot: hardwareState(buf[7]),
    opticalFlow: hardwareState(buf[8]),
  };
}

/** INAV sensors_e bitmask (sensors.h), as packed into MSP_STATUS by packSensorStatus(). */
export const INAV_ACTIVE_SENSOR_BITS: ReadonlyArray<{ bit: number; name: string }> = [
  { bit: 1 << 0, name: 'gyro' },
  { bit: 1 << 1, name: 'accelerometer' },
  { bit: 1 << 2, name: 'barometer' },
  { bit: 1 << 3, name: 'compass' },
  { bit: 1 << 4, name: 'rangefinder' },
  { bit: 1 << 5, name: 'pitot' },
  { bit: 1 << 6, name: 'opticalFlow' },
  { bit: 1 << 7, name: 'gps' },
  { bit: 1 << 8, name: 'gpsMag' },
  { bit: 1 << 9, name: 'temperature' },
];

/**
 * Decodes the active-sensor bitmask from MSP_STATUS (101):
 * [0..1] cycleTime, [2..3] i2cErrorCounter, [4..5] activeSensors, [6..9] modeFlags, [10] profile.
 */
export function parseInavActiveSensors(buf: Buffer): string[] | undefined {
  if (buf.length < 6) return undefined;
  const mask = buf.readUInt16LE(4);
  return INAV_ACTIVE_SENSOR_BITS.filter(({ bit }) => (mask & bit) !== 0).map(({ name }) => name);
}

const SENSOR_STATUS_FIELDS: ReadonlyArray<{ key: InavSensorName; label: string }> = [
  { key: 'gyro', label: 'gyro' },
  { key: 'accelerometer', label: 'accelerometer' },
  { key: 'compass', label: 'compass' },
  { key: 'barometer', label: 'barometer' },
  { key: 'gps', label: 'gps' },
  { key: 'rangefinder', label: 'rangefinder' },
  { key: 'pitot', label: 'pitot' },
  { key: 'opticalFlow', label: 'optical flow' },
];

/**
 * Evaluates sensor health independently of the firmware verdict. A selected sensor that
 * is unavailable/unhealthy degrades health; no sensor response at all leaves health
 * unconfirmed. Either way the firmware verdict is unaffected.
 */
export function evaluateInavSensorHealth(
  hardware: InavSensorStatusInfo | undefined,
  activeSensors: string[] | undefined,
): InavSensorHealth {
  const active = activeSensors ?? [];
  if (!hardware && activeSensors === undefined) {
    return {
      state: 'unconfirmed',
      available: [],
      faults: [],
      activeSensors: [],
      detail: 'No MSP_SENSOR_STATUS or MSP_STATUS response received. Sensor health is unconfirmed; this does not change the firmware verification result.',
    };
  }

  const available: string[] = [...active];
  const faults: string[] = [];
  if (hardware) {
    for (const { key, label } of SENSOR_STATUS_FIELDS) {
      const state = hardware[key];
      if (state === 'ok' && !available.includes(key)) available.push(key);
      if (state === 'unavailable') faults.push(`${label} unavailable (selected but not detected)`);
      if (state === 'unhealthy') faults.push(`${label} unhealthy (detected but not healthy)`);
    }
  }

  if (faults.length > 0 || hardware?.hardwareHealthy === false) {
    return {
      state: 'degraded',
      available,
      faults,
      activeSensors: active,
      ...(hardware ? { hardware } : {}),
      detail:
        `Sensor health degraded: ${faults.join('; ') || 'firmware reports unhealthy hardware'}. ` +
        `Available sensors: ${available.join(', ') || 'none reported'}. Firmware verification is reported separately.`,
    };
  }

  return {
    state: 'healthy',
    available,
    faults,
    activeSensors: active,
    ...(hardware ? { hardware } : {}),
    detail: `All selected sensors healthy. Available sensors: ${available.join(', ') || 'none reported in bitmask'}.`,
  };
}

/**
 * Probes a freshly restarted controller with strictly read-only INAV MSP queries and
 * compares the running firmware (family, version, board identifier, hardware target)
 * against the reviewed package. Sensor health (MSP_SENSOR_STATUS / MSP_STATUS) is
 * reported separately and never changes the firmware verdict. The port is always
 * released, and automatic reflashing is never authorised.
 */
export async function probeInavStartup(body: unknown, options?: ProbeMspOptions): Promise<InavProbeResult> {
  const input = inavProbeSchema.parse(body);
  const perCmdTimeout = Math.max(350, Math.floor(input.timeoutMs / 4));
  const serial = await openMspSerialPort(input.port, input.baudRate, options);

  try {
    const query = (cmd: number) => queryMspV1(serial, cmd, perCmdTimeout, INAV_READ_ONLY_MSP_COMMANDS);
    const apiBuf = await query(MSP_API_VERSION);
    const variantBuf = await query(MSP_FC_VARIANT);
    const versionBuf = await query(MSP_FC_VERSION);
    const boardBuf = await query(MSP_BOARD_INFO);
    const buildBuf = await query(MSP_BUILD_INFO);
    const statusBuf = await query(MSP_STATUS);
    const sensorStatusBuf = await query(MSP_SENSOR_STATUS);

    const responded = !!(apiBuf || variantBuf || versionBuf);
    const apiVersion = apiBuf && apiBuf.length >= 3 ? `${apiBuf[1]}.${apiBuf[2]}` : undefined;
    const variant =
      variantBuf && variantBuf.length >= 4
        ? variantBuf.subarray(0, 4).toString('ascii').replace(/\0/g, '').trim()
        : undefined;
    const version = versionBuf && versionBuf.length >= 3 ? `${versionBuf[0]}.${versionBuf[1]}.${versionBuf[2]}` : undefined;
    const boardInfo = boardBuf ? parseMspBoardInfo(boardBuf) : undefined;
    const buildInfo =
      buildBuf && buildBuf.length >= 19 ? buildBuf.toString('ascii').replace(/\0/g, ' ').trim() : undefined;
    const reportedTarget = boardInfo?.boardName || boardInfo?.targetName;

    const mismatches: string[] = [];
    const missingChecks: string[] = [];

    if (!variant) missingChecks.push('firmware family');
    else if (variant !== INAV_VARIANT) mismatches.push(`variant ${variant} != ${INAV_VARIANT}`);

    if (input.expectedVersion) {
      if (!version) missingChecks.push('firmware version');
      else if (version !== input.expectedVersion) mismatches.push(`version ${version} != ${input.expectedVersion}`);
    }
    if (input.expectedTarget) {
      const want = input.expectedTarget.toUpperCase();
      const candidates = [boardInfo?.boardName, boardInfo?.targetName].filter((v): v is string => !!v);
      if (!candidates.length) missingChecks.push('hardware target');
      else if (!candidates.includes(want)) mismatches.push(`target ${reportedTarget} != ${want}`);
    }
    if (input.expectedBoardId && boardInfo?.boardId) {
      if (boardInfo.boardId.toUpperCase() !== input.expectedBoardId.toUpperCase()) {
        mismatches.push(`board identifier ${boardInfo.boardId} != ${input.expectedBoardId.toUpperCase()}`);
      }
    } else if (input.expectedBoardId) {
      missingChecks.push('board identifier');
    }
    // INAV MSP_BOARD_INFO carries no manufacturer string (boardIdentifier + targetName
    // only), so a manufacturer mismatch is only enforceable when one is reported;
    // the expected manufacturer remains display/context information otherwise. The
    // board identifier itself is compared strictly above.
    if (input.expectedManufacturer && boardInfo?.manufacturerId) {
      const wantMfr = input.expectedManufacturer.toUpperCase();
      if (boardInfo.manufacturerId.toUpperCase() !== wantMfr) {
        mismatches.push(`manufacturer ${boardInfo.manufacturerId} != ${wantMfr}`);
      }
    }

    const status: MspStartupStatus = !responded
      ? 'unconfirmed'
      : mismatches.length > 0
        ? 'mismatch'
        : missingChecks.length > 0
          ? 'unconfirmed'
          : 'confirmed';

    const sensorHealth = responded
      ? evaluateInavSensorHealth(
          sensorStatusBuf ? parseInavSensorStatus(sensorStatusBuf) : undefined,
          statusBuf ? parseInavActiveSensors(statusBuf) : undefined,
        )
      : evaluateInavSensorHealth(undefined, undefined);

    return {
      port: input.port,
      responded,
      connectionReleased: true,
      firmware: {
        status,
        variant,
        version,
        apiVersion,
        boardId: boardInfo?.boardId,
        hardwareRevision: boardInfo?.hardwareRevision,
        targetName: reportedTarget,
        boardName: boardInfo?.boardName,
        manufacturerId: boardInfo?.manufacturerId,
        buildInfo,
        matchesExpected: status === 'confirmed',
        ...(mismatches.length
          ? { mismatchReason: mismatches.join('; ') }
          : missingChecks.length
            ? { mismatchReason: `Missing identity field(s): ${missingChecks.join(', ')}` }
            : {}),
        autoReflashAllowed: false,
      },
      sensorHealth,
      autoReflashAllowed: false,
    };
  } finally {
    await closeMspSerialPort(serial);
  }
}
