import type { Fields, StatusText } from '../contracts.ts';
import {
  evaluateEstimatorHealth,
  evaluateFailsafeStatus,
  evaluateRcHealth,
  unhealthyEnabledSensors,
  type FlightReadiness,
} from './flightReadiness.ts';

// Structured preflight checklist model. Manual items are operator
// confirmations bound to one controller session (vehicleKey + firstSeenAtMs)
// and invalidated by controller/session changes, configuration/parameter
// fingerprint changes, armed-state changes, stale telemetry, or expiry.
// Automated items are derived only from fresh telemetry evidence and are
// never operator-editable.

export const MANUAL_CONFIRMATION_TTL_MS = 10 * 60_000;

export interface ChecklistIdentity {
  vehicleKey: string;
  firstSeenAtMs: number;
}

export interface ManualConfirmation {
  itemId: string;
  confirmedAtMs: number;
  identity: ChecklistIdentity;
  wasArmed: boolean;
  evidenceAtMs: number;
  /** Optional FNV-1a fingerprint of synced vehicle parameters at confirmation time. */
  configFingerprint?: string | null;
  /** Once observed, invalidation is permanent: stale telemetry recovering or
   * parameters returning to their old values never re-confirms the item. */
  invalidatedReason?: InvalidationReason;
  invalidatedAtMs?: number;
}

export type InvalidationReason =
  | 'controller-changed'
  | 'config-changed'
  | 'armed-state-changed'
  | 'stale-telemetry'
  | 'expired';

export type ManualCheckState =
  | { status: 'confirmed'; confirmedAtMs: number }
  | { status: 'unconfirmed' }
  | { status: 'invalidated'; reason: InvalidationReason; confirmedAtMs: number };

export interface ManualCheckItem {
  id: string;
  label: string;
  state: ManualCheckState;
}

export interface ManualItemDefinition {
  id: string;
  label: string;
}

export const MANUAL_ITEMS: ManualItemDefinition[] = [
  { id: 'airframe', label: 'Airframe inspected' },
  { id: 'battery', label: 'Battery checked' },
  { id: 'radio', label: 'Radio verified' },
  { id: 'area', label: 'Flight area clear' },
];

export const AUTOMATED_CHECK_IDS = ['link', 'prearm', 'gps', 'battery', 'sensors', 'estimator', 'rc', 'failsafe'] as const;

export interface ChecklistConfig {
  manualItems: ManualItemDefinition[];
  automatedCheckIds: string[];
}

export const DEFAULT_CHECKLIST_CONFIG: ChecklistConfig = {
  manualItems: MANUAL_ITEMS,
  automatedCheckIds: [...AUTOMATED_CHECK_IDS],
};

/** Sanitize operator-supplied checklist configuration, falling back to defaults per field. */
export function normalizeChecklistConfig(raw: unknown): ChecklistConfig {
  const source = raw && typeof raw === 'object' ? (raw as { manualItems?: unknown; automatedCheckIds?: unknown }) : null;
  const defaults = (): ChecklistConfig => ({
    manualItems: MANUAL_ITEMS.map((item) => ({ ...item })),
    automatedCheckIds: [...AUTOMATED_CHECK_IDS],
  });
  if (!source) return defaults();
  const manualItems: ManualItemDefinition[] = [];
  if (Array.isArray(source.manualItems)) {
    const seen = new Set<string>();
    for (const entry of source.manualItems) {
      if (!entry || typeof entry !== 'object') continue;
      const { id, label } = entry as { id?: unknown; label?: unknown };
      if (typeof id !== 'string' || !id.trim() || typeof label !== 'string' || !label.trim()) continue;
      const trimmedId = id.trim();
      if (seen.has(trimmedId)) continue;
      seen.add(trimmedId);
      manualItems.push({ id: trimmedId, label: label.trim() });
    }
  }
  const automatedCheckIds: string[] = [];
  if (Array.isArray(source.automatedCheckIds)) {
    for (const id of source.automatedCheckIds) {
      if (
        typeof id === 'string' &&
        (AUTOMATED_CHECK_IDS as readonly string[]).includes(id) &&
        !automatedCheckIds.includes(id)
      ) {
        automatedCheckIds.push(id);
      }
    }
  }
  return {
    manualItems: Array.isArray(source.manualItems)
      ? manualItems.length > 0 || source.manualItems.length === 0
        ? manualItems
        : defaults().manualItems
      : defaults().manualItems,
    automatedCheckIds: Array.isArray(source.automatedCheckIds)
      ? automatedCheckIds.length > 0 || source.automatedCheckIds.length === 0
        ? automatedCheckIds
        : defaults().automatedCheckIds
      : defaults().automatedCheckIds,
  };
}

/** Canonical FNV-1a fingerprint of synced vehicle parameters for invalidation. */
export function computeConfigFingerprint(params: Fields | null | undefined): string | null {
  if (!params || typeof params !== 'object') return null;
  const entries = Object.entries(params)
    .filter(([, v]) => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string' || typeof v === 'boolean')
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return null;
  let h = 0x811c9dc5;
  const body = entries.map(([k, v]) => `${k}=${String(v)}`).join(';');
  for (const ch of body) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'cfg-' + h.toString(16).padStart(8, '0') + '-' + entries.length;
}

export function evaluateManualCheck(
  record: ManualConfirmation | undefined,
  identity: ChecklistIdentity | null,
  live: {
    heartbeatAgeMs: number | undefined;
    armed: boolean | undefined;
    nowMs: number;
    configFingerprint?: string | null;
  },
): ManualCheckState {
  if (!record) return { status: 'unconfirmed' };
  if (record.invalidatedReason)
    return { status: 'invalidated', reason: record.invalidatedReason, confirmedAtMs: record.confirmedAtMs };
  if (
    !identity ||
    record.identity.vehicleKey !== identity.vehicleKey ||
    record.identity.firstSeenAtMs !== identity.firstSeenAtMs
  )
    return { status: 'invalidated', reason: 'controller-changed', confirmedAtMs: record.confirmedAtMs };
  if (
    record.configFingerprint !== undefined &&
    live.configFingerprint !== undefined &&
    record.configFingerprint !== live.configFingerprint
  )
    return { status: 'invalidated', reason: 'config-changed', confirmedAtMs: record.confirmedAtMs };
  if (live.armed !== undefined && record.wasArmed !== live.armed)
    return { status: 'invalidated', reason: 'armed-state-changed', confirmedAtMs: record.confirmedAtMs };
  if (live.heartbeatAgeMs === undefined || live.heartbeatAgeMs >= 3000)
    return { status: 'invalidated', reason: 'stale-telemetry', confirmedAtMs: record.confirmedAtMs };
  if (live.nowMs - record.confirmedAtMs > MANUAL_CONFIRMATION_TTL_MS)
    return { status: 'invalidated', reason: 'expired', confirmedAtMs: record.confirmedAtMs };
  return { status: 'confirmed', confirmedAtMs: record.confirmedAtMs };
}

export interface AutomatedCheck {
  id: string;
  label: string;
  state: 'pass' | 'fail' | 'unknown';
  detail: string;
  evidenceAtMs: number | null;
}

export const BATTERY_MIN_REMAINING_PCT = 20;
export const BATTERY_MIN_CELL_V = 3.3;
const MAX_SINGLE_CELL_V = 4.5;

const MAV_BATTERY_FAULTS: Array<[number, string]> = [
  [1, 'deep discharge'],
  [2, 'voltage spikes'],
  [4, 'cell fail'],
  [8, 'over-current'],
  [16, 'over-temperature'],
  [32, 'under-temperature'],
  [64, 'incompatible voltage'],
  [128, 'incompatible firmware'],
  [256, 'incompatible cell configuration'],
];

function decodeBatteryFaults(bitmask: number): string[] {
  return MAV_BATTERY_FAULTS.filter(([bit]) => (bitmask & bit) !== 0).map(([, name]) => name);
}

function evaluateBatteryCheck(args: {
  battery: Fields | null;
  evidenceAtMs: number | null;
  parameters?: Fields | null;
  firmwareFamily?: string | null;
}): AutomatedCheck {
  const { battery, evidenceAtMs } = args;
  if (!battery) {
    return { id: 'battery', label: 'Battery telemetry', state: 'unknown', detail: 'No fresh battery evidence', evidenceAtMs: null };
  }
  const faultBitmask =
    typeof battery.faultBitmask === 'number' && Number.isFinite(battery.faultBitmask) ? battery.faultBitmask : 0;
  if (faultBitmask !== 0) {
    const names = decodeBatteryFaults(faultBitmask);
    const label = names.length > 0 ? names.join(', ') : `bitmask ${faultBitmask}`;
    return {
      id: 'battery',
      label: 'Battery telemetry',
      state: 'fail',
      detail: `Battery fault reported: ${label}`,
      evidenceAtMs,
    };
  }
  const voltage =
    typeof battery.voltageV === 'number' && Number.isFinite(battery.voltageV) ? battery.voltageV : null;
  if (voltage === null || voltage <= 0) {
    return { id: 'battery', label: 'Battery telemetry', state: 'fail', detail: 'Invalid battery voltage', evidenceAtMs };
  }
  const params = args.parameters;
  // PX4 BAT_LOW_THR is the low-battery fraction; ArduPilot BATT_LOW_VOLT is a pack voltage.
  const px4LowPct =
    params &&
    args.firmwareFamily === 'px4' &&
    typeof params.BAT_LOW_THR === 'number' &&
    Number.isFinite(params.BAT_LOW_THR) &&
    params.BAT_LOW_THR > 0 &&
    params.BAT_LOW_THR < 1
      ? params.BAT_LOW_THR * 100
      : null;
  const minRemainingPct = px4LowPct ?? BATTERY_MIN_REMAINING_PCT;
  const remainingPct =
    typeof battery.remainingPct === 'number' && Number.isFinite(battery.remainingPct) ? battery.remainingPct : null;
  const rawCells = Array.isArray(battery.cellVoltagesV)
    ? (battery.cellVoltagesV as unknown[]).filter(
        (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0,
      )
    : [];
  // MAVLink BATTERY_STATUS allows some autopilots to report whole-pack voltage
  // in voltages[0] alone; never interpret a >4.5 V single entry as one cell.
  const packVoltageOnly = rawCells.length === 1 && rawCells[0]! > MAX_SINGLE_CELL_V;
  const cells = packVoltageOnly || rawCells.some((v) => v > MAX_SINGLE_CELL_V) ? [] : rawCells;
  const arduLowVolt =
    params &&
    args.firmwareFamily !== 'px4' &&
    typeof params.BATT_LOW_VOLT === 'number' &&
    Number.isFinite(params.BATT_LOW_VOLT) &&
    params.BATT_LOW_VOLT > 0
      ? params.BATT_LOW_VOLT
      : null;
  const issues: string[] = [];
  if (remainingPct !== null && remainingPct < minRemainingPct) {
    issues.push(`remaining ${remainingPct.toFixed(0)}% is below ${minRemainingPct.toFixed(0)}%`);
  }
  if (cells.length > 0) {
    const minCell = Math.min(...cells);
    if (minCell < BATTERY_MIN_CELL_V) {
      issues.push(`lowest cell ${minCell.toFixed(2)} V is below ${BATTERY_MIN_CELL_V} V`);
    }
  }
  if (arduLowVolt !== null && voltage < arduLowVolt) {
    issues.push(`voltage ${voltage.toFixed(1)} V is below BATT_LOW_VOLT ${arduLowVolt} V`);
  }
  if (issues.length > 0) {
    return {
      id: 'battery',
      label: 'Battery telemetry',
      state: 'fail',
      detail: 'Battery low: ' + issues.join('; '),
      evidenceAtMs,
    };
  }
  // Pack voltage alone without remaining %, valid per-cell voltages, or a
  // configured low-voltage threshold cannot prove the battery is flight-ready.
  if (remainingPct === null && cells.length === 0 && arduLowVolt === null) {
    return {
      id: 'battery',
      label: 'Battery telemetry',
      state: 'unknown',
      detail: `${voltage.toFixed(1)} V reported, but no remaining %, per-cell voltages, or BATT_LOW_VOLT threshold available`,
      evidenceAtMs,
    };
  }
  const detail =
    voltage.toFixed(1) +
    ' V' +
    (remainingPct !== null ? `, ${remainingPct.toFixed(0)}% remaining` : '') +
    (cells.length > 0 ? `, ${cells.length} cells` : '');
  return { id: 'battery', label: 'Battery telemetry', state: 'pass', detail, evidenceAtMs };
}

export function automatedChecks(args: {
  ready: boolean;
  readiness: FlightReadiness;
  gps: Fields | null;
  battery: Fields | null;
  evidenceAtMs: number | null;
  systemHealth?: Fields | null;
  estimator?: Fields | null;
  rcChannels?: Fields | null;
  parameters?: Fields | null;
  recentStatusTexts?: StatusText[];
  nowMs?: number;
  firmwareFamily?: string | null;
  mavType?: number | null;
}): AutomatedCheck[] {
  const { ready, readiness, gps, battery, evidenceAtMs } = args;
  const link: AutomatedCheck = ready
    ? { id: 'link', label: 'Controller link fresh', state: 'pass', detail: 'Trusted controller with fresh heartbeat', evidenceAtMs }
    : { id: 'link', label: 'Controller link fresh', state: 'fail', detail: 'No trusted controller or heartbeat is stale', evidenceAtMs };
  const prearm: AutomatedCheck =
    readiness.state === 'ready' || readiness.state === 'armed'
      ? { id: 'prearm', label: 'Firmware pre-arm checks', state: 'pass', detail: 'Fresh controller evidence reports a pass', evidenceAtMs }
      : readiness.state === 'blocked'
        ? { id: 'prearm', label: 'Firmware pre-arm checks', state: 'fail', detail: readiness.reasons.join(' ') || 'Blocked by fresh controller evidence', evidenceAtMs }
        : { id: 'prearm', label: 'Firmware pre-arm checks', state: 'unknown', detail: readiness.reasons.join(' ') || 'No fresh pre-arm evidence', evidenceAtMs };
  const gpsCheck: AutomatedCheck = !gps
    ? { id: 'gps', label: 'Position fix', state: 'unknown', detail: 'No fresh GPS evidence', evidenceAtMs: null }
    : typeof gps.fixType === 'number' && gps.fixType >= 3
      ? { id: 'gps', label: 'Position fix', state: 'pass', detail: '3D fix with ' + (gps.satellitesVisible ?? '—') + ' satellites', evidenceAtMs }
      : { id: 'gps', label: 'Position fix', state: 'fail', detail: 'No 3D fix reported', evidenceAtMs };
  const batteryCheck = evaluateBatteryCheck({
    battery,
    evidenceAtMs,
    parameters: args.parameters,
    firmwareFamily: args.firmwareFamily,
  });

  const out = [link, prearm, gpsCheck, batteryCheck];
  const extended =
    args.systemHealth !== undefined ||
    args.estimator !== undefined ||
    args.rcChannels !== undefined ||
    args.parameters !== undefined ||
    args.recentStatusTexts !== undefined;
  if (!extended) return out;

  const healthVal =
    args.systemHealth?.freshness === 'current' && args.systemHealth?.validity === 'valid'
      ? args.systemHealth.value
      : null;
  const sensorCheck: AutomatedCheck = !healthVal
    ? { id: 'sensors', label: 'Sensor health', state: 'unknown', detail: 'No fresh SYS_STATUS sensor bitmask', evidenceAtMs: null }
    : (() => {
        const faults = unhealthyEnabledSensors(healthVal);
        return faults.length > 0
          ? { id: 'sensors', label: 'Sensor health', state: 'fail', detail: 'Unhealthy: ' + faults.join(', '), evidenceAtMs }
          : { id: 'sensors', label: 'Sensor health', state: 'pass', detail: 'Enabled core sensors healthy', evidenceAtMs };
      })();
  const estSummary = readiness.estimator ?? evaluateEstimatorHealth(args.estimator);
  const estimatorCheck: AutomatedCheck = {
    id: 'estimator',
    label: 'Estimator (EKF) health',
    state: estSummary.state,
    detail: estSummary.detail,
    evidenceAtMs: estSummary.state === 'unknown' ? null : evidenceAtMs,
  };
  const rcSummary = readiness.rc ?? evaluateRcHealth(args.rcChannels, args.systemHealth);
  const rcCheck: AutomatedCheck = {
    id: 'rc',
    label: 'RC receiver health',
    state: rcSummary.state,
    detail: rcSummary.detail,
    evidenceAtMs: rcSummary.state === 'unknown' ? null : evidenceAtMs,
  };
  const fsSummary =
    readiness.failsafe ??
    evaluateFailsafeStatus({
      recentStatusTexts: args.recentStatusTexts ?? [],
      nowMs: args.nowMs ?? evidenceAtMs ?? Date.now(),
      parameters: args.parameters,
      firmwareFamily: args.firmwareFamily,
      mavType: args.mavType,
    });
  const failsafeCheck: AutomatedCheck = {
    id: 'failsafe',
    label: 'Failsafe status',
    state: fsSummary.state,
    detail: fsSummary.detail,
    evidenceAtMs: fsSummary.state === 'unknown' ? null : evidenceAtMs,
  };
  return [...out, sensorCheck, estimatorCheck, rcCheck, failsafeCheck];
}

/** Persist newly detected invalidations into the stored confirmation records. */
export function recordInvalidations(
  confirmations: Record<string, ManualConfirmation>,
  identity: ChecklistIdentity | null,
  live: {
    heartbeatAgeMs: number | undefined;
    armed: boolean | undefined;
    nowMs: number;
    configFingerprint?: string | null;
  },
): Record<string, ManualConfirmation> {
  let changed = false;
  const next: Record<string, ManualConfirmation> = { ...confirmations };
  for (const [id, record] of Object.entries(confirmations)) {
    const state = evaluateManualCheck(record, identity, live);
    if (state.status === 'invalidated' && !record.invalidatedReason) {
      next[id] = { ...record, invalidatedReason: state.reason, invalidatedAtMs: live.nowMs };
      changed = true;
    }
  }
  return changed ? next : confirmations;
}

export function evaluateChecklist(args: {
  identity: ChecklistIdentity | null;
  confirmations: Record<string, ManualConfirmation>;
  heartbeatAgeMs: number | undefined;
  armed: boolean | undefined;
  nowMs: number;
  configFingerprint?: string | null;
  automated: AutomatedCheck[];
  manualItems?: ManualItemDefinition[];
  automatedCheckIds?: string[];
}): { manual: ManualCheckItem[]; automated: AutomatedCheck[]; confirmations: Record<string, ManualConfirmation> } {
  const live = {
    heartbeatAgeMs: args.heartbeatAgeMs,
    armed: args.armed,
    nowMs: args.nowMs,
    configFingerprint: args.configFingerprint,
  };
  const confirmations = recordInvalidations(args.confirmations, args.identity, live);
  const manualItems = args.manualItems ?? MANUAL_ITEMS;
  const automated = args.automatedCheckIds
    ? args.automated.filter((check) => args.automatedCheckIds!.includes(check.id))
    : args.automated;
  return {
    manual: manualItems.map((item) => ({
      ...item,
      state: evaluateManualCheck(confirmations[item.id], args.identity, live),
    })),
    automated,
    confirmations,
  };
}
