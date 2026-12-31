import type { Fields, StatusText } from '../contracts.ts';

// Readiness is decided only from fresh evidence: the controller's current
// SYS_STATUS health measurement (including the MAV_SYS_STATUS_PREARM_CHECK
// health bit reported by the firmware's own pre-arm validation) and
// STATUSTEXT warnings received within the freshness window. Historical
// status messages remain available in notification history, but they never
// block arming on their own, and readiness is never inferred merely because
// a message aged out of the history buffer either.

export const FRESH_STATUS_TEXT_MS = 15_000;
const PREARM_CHECK_BIT = 268435456; // MAV_SYS_STATUS_PREARM_CHECK
export const RC_RECEIVER_HEALTH_BIT = 65536; // MAV_SYS_STATUS_SENSOR_RC_RECEIVER
const FAILSAFE_TEXT_RE = /failsafe|rc loss|radio loss|battery low|battery crit|fence breach|ekf failsafe/i;
const CORE_SENSORS: [number, string][] = [
  [1, 'gyroscope'],
  [2, 'accelerometer'],
  [4, 'magnetometer'],
  [8, 'absolute pressure'],
  [32, 'GPS'],
];

export interface HealthCheckSummary {
  state: 'pass' | 'fail' | 'unknown';
  detail: string;
}

export interface FlightReadiness {
  state: 'armed' | 'ready' | 'blocked' | 'unknown';
  /** True only when fresh evidence positively supports arming (or already armed). */
  canArm: boolean;
  reasons: string[];
  freshBlockingTexts: string[];
  estimator?: HealthCheckSummary;
  rc?: HealthCheckSummary;
  failsafe?: HealthCheckSummary;
}

const freshValue = (m: Fields | null | undefined): Fields | null =>
  m?.freshness === 'current' && m.validity === 'valid' ? m.value : null;

/** Names of enabled, present core sensors the firmware reports unhealthy. */
export function unhealthyEnabledSensors(health: Fields): string[] {
  return CORE_SENSORS.filter(
    ([mask]) =>
      (health.sensorsPresent & mask) !== 0 &&
      (health.sensorsEnabled & mask) !== 0 &&
      (health.sensorsHealth & mask) === 0,
  ).map(([, name]) => name);
}

/** True when fresh SYS_STATUS health carries the firmware pre-arm pass bit. */
export function prearmPassed(health: Fields): boolean {
  return (health.sensorsHealth & PREARM_CHECK_BIT) !== 0;
}

/** Evaluate EKF/estimator status from a normalized estimator measurement. */
export function evaluateEstimatorHealth(estimator: Fields | null | undefined): HealthCheckSummary {
  const est = freshValue(estimator);
  if (!est) return { state: 'unknown', detail: 'No fresh estimator (EKF) status.' };
  const flags = typeof est.flags === 'number' && Number.isFinite(est.flags) ? est.flags : NaN;
  if (!Number.isFinite(flags)) return { state: 'unknown', detail: 'Estimator flags unavailable.' };
  const issues: string[] = [];
  if ((flags & 1) === 0) issues.push('attitude estimate invalid');
  if ((flags & 128) !== 0) issues.push('constant position mode (no GPS/flow)');
  if ((flags & (8 | 16)) === 0) issues.push('horizontal position uninitialized');
  if ((flags & 1024) !== 0) issues.push('GPS glitch detected');
  if ((flags & 2048) !== 0) issues.push('accelerometer error detected');
  if ((flags & 4096) !== 0) issues.push('estimator uninitialized');
  for (const key of ['velRatio', 'posHorizRatio', 'posVertRatio', 'magRatio'] as const) {
    const val = est[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 1.0) {
      issues.push(`${key} exceeds 1.0 (${val.toFixed(2)})`);
    }
  }
  if (issues.length > 0) return { state: 'fail', detail: 'Estimator unhealthy: ' + issues.join('; ') };
  return { state: 'pass', detail: `Estimator healthy (flags ${flags})` };
}

/** Evaluate RC receiver health from RC_CHANNELS and SYS_STATUS bit 65536. */
export function evaluateRcHealth(
  rcChannels: Fields | null | undefined,
  systemHealth: Fields | null | undefined,
): HealthCheckSummary {
  const health = freshValue(systemHealth);
  const rcBitPresent = !!health && (health.sensorsPresent & RC_RECEIVER_HEALTH_BIT) !== 0;
  const rcBitEnabled = !!health && (health.sensorsEnabled & RC_RECEIVER_HEALTH_BIT) !== 0;
  const rcBitHealthy = !!health && (health.sensorsHealth & RC_RECEIVER_HEALTH_BIT) !== 0;
  if (rcBitPresent && rcBitEnabled && !rcBitHealthy) {
    return { state: 'fail', detail: 'Controller reports RC receiver fault.' };
  }
  const rc = freshValue(rcChannels);
  if (rc) {
    const activeChannels =
      typeof rc.chancount === 'number' && Number.isFinite(rc.chancount)
        ? rc.chancount
        : Array.isArray(rc.channels)
          ? rc.channels.filter((c: unknown) => typeof c === 'number' && c > 0 && c < 65535).length
          : 0;
    if (activeChannels >= 4) {
      const rssiText =
        typeof rc.rssi === 'number' && Number.isFinite(rc.rssi) && rc.rssi !== 255 ? `, RSSI ${rc.rssi}` : '';
      return { state: 'pass', detail: `${activeChannels} RC channels active${rssiText}` };
    }
    return { state: 'fail', detail: `RC reports only ${activeChannels} active channel(s).` };
  }
  if (rcBitPresent && rcBitEnabled && rcBitHealthy) {
    return { state: 'pass', detail: 'Controller reports RC receiver healthy (no channel frame yet).' };
  }
  return { state: 'unknown', detail: 'No fresh RC telemetry or receiver health bit.' };
}

export type ArduPilotVehicleFamily = 'copter' | 'plane' | 'rover' | 'sub' | 'tracker' | 'unknown';

/** Categorize an ArduPilot vehicle by MAV_TYPE (QGC/MP vehicle families). */
export function ardupilotVehicleFamily(mavType: number | null | undefined): ArduPilotVehicleFamily {
  if (typeof mavType !== 'number' || !Number.isFinite(mavType)) return 'unknown';
  if ([2, 3, 4, 13, 14, 15, 29, 35].includes(mavType)) return 'copter';
  if ([1, 19, 20, 21, 22, 23, 24, 25].includes(mavType)) return 'plane';
  if (mavType === 10 || mavType === 11) return 'rover';
  if (mavType === 12) return 'sub';
  if (mavType === 5) return 'tracker';
  return 'unknown';
}

interface FailsafeParamRule {
  name: string;
  /** Values meaning the failsafe/check is disabled. */
  disabledValues?: number[];
  /** Values that pass but only warn; `warnNote` explains the mode. */
  warnValues?: number[];
  warnNote?: string;
}

// PX4 failsafe parameters per QGC's PX4 failsafe rows and parameter metadata.
const PX4_FAILSAFE_RULES: FailsafeParamRule[] = [
  { name: 'NAV_RCL_ACT', disabledValues: [0] },
  { name: 'NAV_DLL_ACT', disabledValues: [0] },
  { name: 'GF_ACTION', disabledValues: [0] },
  { name: 'COM_LOW_BAT_ACT', warnValues: [0], warnNote: 'COM_LOW_BAT_ACT=0 is warning mode only' },
  { name: 'COM_ARMABLE', disabledValues: [0] },
];

// ArduPilot failsafe parameters per vehicle family (QGC APM failsafe config and
// Mission Planner parameter metadata). FS_SHORT_ACTN=3 disables the short
// failsafe; 0 is the automatic CIRCLE/continue behavior.
const ARDUPILOT_FAMILY_RULES: Record<Exclude<ArduPilotVehicleFamily, 'unknown'>, FailsafeParamRule[]> = {
  copter: [
    { name: 'ARMING_CHECK', disabledValues: [0] },
    { name: 'FS_THR_ENABLE', disabledValues: [0] },
    { name: 'FS_GCS_ENABLE', disabledValues: [0] },
    { name: 'FS_CRASH_CHECK', disabledValues: [0] },
    { name: 'BATT_FS_LOW_ACT', disabledValues: [0] },
  ],
  plane: [
    { name: 'ARMING_CHECK', disabledValues: [0] },
    { name: 'THR_FAILSAFE', disabledValues: [0] },
    { name: 'FS_GCS_ENABL', disabledValues: [0] },
    { name: 'FS_SHORT_ACTN', disabledValues: [3] },
    { name: 'FS_LONG_ACTN' },
    { name: 'BATT_FS_LOW_ACT', disabledValues: [0] },
  ],
  rover: [
    { name: 'ARMING_CHECK', disabledValues: [0] },
    { name: 'FS_THR_ENABLE', disabledValues: [0] },
    { name: 'FS_ACTION', disabledValues: [0] },
    { name: 'FS_GCS_ENABLE', disabledValues: [0] },
    { name: 'FS_CRASH_CHECK', disabledValues: [0] },
    { name: 'FS_EKF_ACTION', disabledValues: [0] },
    { name: 'BATT_FS_LOW_ACT', disabledValues: [0] },
  ],
  sub: [
    { name: 'ARMING_CHECK', disabledValues: [0] },
    { name: 'FS_GCS_ENABLE', disabledValues: [0] },
    { name: 'FS_LEAK_ENABLE', disabledValues: [0] },
    { name: 'FS_PRESS_ENABLE', disabledValues: [0] },
    { name: 'FS_TEMP_ENABLE', disabledValues: [0] },
    { name: 'FS_CRASH_CHECK', disabledValues: [0] },
    { name: 'FS_EKF_ACTION', disabledValues: [0] },
    { name: 'BATT_FS_LOW_ACT', disabledValues: [0] },
  ],
  tracker: [{ name: 'BATT_FS_LOW_ACT', disabledValues: [0] }],
};

const ARDUPILOT_COMMON_RULES: FailsafeParamRule[] = [
  { name: 'ARMING_CHECK', disabledValues: [0] },
  { name: 'BATT_FS_LOW_ACT', disabledValues: [0] },
];

function failsafeRulesFor(
  firmwareFamily: string | null | undefined,
  mavType: number | null | undefined,
  params: Fields,
): FailsafeParamRule[] {
  if (firmwareFamily === 'px4') {
    const rcMode = typeof params.COM_RC_IN_MODE === 'number' ? params.COM_RC_IN_MODE : null;
    // COM_RC_IN_MODE: 1 = MAVLink only, 4 = manual control disabled; no RC loss applies.
    const rcActive = rcMode !== 1 && rcMode !== 4;
    return rcActive ? PX4_FAILSAFE_RULES : PX4_FAILSAFE_RULES.filter((r) => r.name !== 'NAV_RCL_ACT');
  }
  const family = ardupilotVehicleFamily(mavType);
  return family === 'unknown' ? ARDUPILOT_COMMON_RULES : ARDUPILOT_FAMILY_RULES[family];
}

/** Evaluate active failsafe alerts and key synced failsafe parameters. */
export function evaluateFailsafeStatus(args: {
  recentStatusTexts: StatusText[];
  nowMs: number;
  parameters?: Fields | null;
  firmwareFamily?: string | null;
  mavType?: number | null;
}): HealthCheckSummary {
  const activeAlerts = args.recentStatusTexts
    .filter((w) => FAILSAFE_TEXT_RE.test(w.text) && args.nowMs - w.receivedAtMs <= FRESH_STATUS_TEXT_MS)
    .map((w) => w.text);
  if (activeAlerts.length > 0) {
    return { state: 'fail', detail: 'Active failsafe alert: ' + activeAlerts.join(' ') };
  }
  const params = args.parameters;
  if (!params || typeof params !== 'object') {
    return { state: 'unknown', detail: 'No failsafe parameters synced.' };
  }
  const rules = failsafeRulesFor(args.firmwareFamily, args.mavType, params);
  const hasValue = (k: string): boolean => typeof params[k] === 'number' && Number.isFinite(params[k]);
  const present = rules.filter((r) => hasValue(r.name));
  const missing = rules.filter((r) => !hasValue(r.name));
  if (present.length === 0) {
    return { state: 'unknown', detail: 'Key failsafe parameters not synced yet.' };
  }
  const disabled = present.filter((r) => r.disabledValues?.includes(params[r.name] as number));
  if (disabled.length > 0) {
    return {
      state: 'fail',
      detail:
        'Disabled safety/failsafe parameter(s): ' +
        disabled.map((r) => `${r.name}=${params[r.name]}`).join(', '),
    };
  }
  if (missing.length > 0) {
    return {
      state: 'unknown',
      detail:
        'Failsafe parameters not synced yet: ' +
        missing.map((r) => r.name).join(', ') +
        '. Checked ' +
        present.map((r) => `${r.name}=${params[r.name]}`).join(', ') +
        '.',
    };
  }
  const warnings = present
    .filter((r) => r.warnValues?.includes(params[r.name] as number) && r.warnNote)
    .map((r) => r.warnNote as string);
  return {
    state: 'pass',
    detail:
      'Checked ' +
      present.map((r) => `${r.name}=${params[r.name]}`).join(', ') +
      (warnings.length > 0 ? '; ' + warnings.join('; ') : ''),
  };
}

export function evaluateFlightReadiness(args: {
  armed: boolean | undefined;
  systemHealth: Fields | null | undefined;
  recentStatusTexts: StatusText[];
  nowMs: number;
  estimator?: Fields | null;
  rcChannels?: Fields | null;
  parameters?: Fields | null;
  firmwareFamily?: string | null;
  mavType?: number | null;
}): FlightReadiness {
  const estimator = args.estimator !== undefined ? evaluateEstimatorHealth(args.estimator) : undefined;
  const rc =
    args.rcChannels !== undefined
      ? evaluateRcHealth(args.rcChannels, args.systemHealth)
      : undefined;
  const failsafe =
    args.parameters !== undefined
      ? evaluateFailsafeStatus({
          recentStatusTexts: args.recentStatusTexts,
          nowMs: args.nowMs,
          parameters: args.parameters,
          firmwareFamily: args.firmwareFamily,
          mavType: args.mavType,
        })
      : undefined;

  if (args.armed === true)
    return { state: 'armed', canArm: true, reasons: [], freshBlockingTexts: [], estimator, rc, failsafe };

  const freshBlockingTexts = args.recentStatusTexts
    .filter(
      (w) =>
        (w.severity <= 4 || /prearm/i.test(w.text) || FAILSAFE_TEXT_RE.test(w.text)) &&
        args.nowMs - w.receivedAtMs <= FRESH_STATUS_TEXT_MS,
    )
    .map((w) => w.text);

  const health = freshValue(args.systemHealth);
  if (!health) {
    return {
      state: 'unknown',
      canArm: false,
      reasons: ['No fresh controller health evidence (SYS_STATUS).'],
      freshBlockingTexts,
      estimator,
      rc,
      failsafe,
    };
  }

  const faults = unhealthyEnabledSensors(health);
  const prearmPassedFlag = prearmPassed(health);
  const subsystemFaults: string[] = [];
  if (estimator?.state === 'fail') subsystemFaults.push(estimator.detail);
  if (rc?.state === 'fail') subsystemFaults.push(rc.detail);
  if (failsafe?.state === 'fail') subsystemFaults.push(failsafe.detail);

  if (!prearmPassedFlag) {
    const reasons = [
      ...(faults.length > 0
        ? ['Controller reports unhealthy enabled sensors: ' + faults.join(', ') + '.']
        : ['Controller has not reported a passed firmware pre-arm check.']),
      ...subsystemFaults,
    ];
    const blocked = faults.length > 0 || subsystemFaults.length > 0;
    return { state: blocked ? 'blocked' : 'unknown', canArm: false, reasons, freshBlockingTexts, estimator, rc, failsafe };
  }
  if (freshBlockingTexts.length > 0) {
    return {
      state: 'blocked',
      canArm: false,
      reasons: ['Fresh controller warnings contradict the pre-arm pass: ' + freshBlockingTexts.join(' '), ...subsystemFaults],
      freshBlockingTexts,
      estimator,
      rc,
      failsafe,
    };
  }
  if (faults.length > 0) {
    return {
      state: 'blocked',
      canArm: false,
      reasons: ['Controller reports unhealthy enabled sensors: ' + faults.join(', ') + '.', ...subsystemFaults],
      freshBlockingTexts,
      estimator,
      rc,
      failsafe,
    };
  }
  if (subsystemFaults.length > 0) {
    return {
      state: 'blocked',
      canArm: false,
      reasons: subsystemFaults,
      freshBlockingTexts,
      estimator,
      rc,
      failsafe,
    };
  }
  return { state: 'ready', canArm: true, reasons: [], freshBlockingTexts, estimator, rc, failsafe };
}
