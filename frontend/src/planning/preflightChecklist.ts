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

export const MANUAL_ITEMS: { id: string; label: string }[] = [
  { id: 'airframe', label: 'Airframe inspected' },
  { id: 'battery', label: 'Battery checked' },
  { id: 'radio', label: 'Radio verified' },
  { id: 'area', label: 'Flight area clear' },
];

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
  const batteryCheck: AutomatedCheck = !battery
    ? { id: 'battery', label: 'Battery telemetry', state: 'unknown', detail: 'No fresh battery evidence', evidenceAtMs: null }
    : typeof battery.voltageV === 'number' && battery.voltageV > 0
      ? { id: 'battery', label: 'Battery telemetry', state: 'pass', detail: battery.voltageV.toFixed(1) + ' V', evidenceAtMs }
      : { id: 'battery', label: 'Battery telemetry', state: 'fail', detail: 'Invalid battery voltage', evidenceAtMs };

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

export function evaluateChecklist(args: {
  identity: ChecklistIdentity | null;
  confirmations: Record<string, ManualConfirmation>;
  heartbeatAgeMs: number | undefined;
  armed: boolean | undefined;
  nowMs: number;
  configFingerprint?: string | null;
  automated: AutomatedCheck[];
}): { manual: ManualCheckItem[]; automated: AutomatedCheck[] } {
  return {
    manual: MANUAL_ITEMS.map((item) => ({
      ...item,
      state: evaluateManualCheck(args.confirmations[item.id], args.identity, {
        heartbeatAgeMs: args.heartbeatAgeMs,
        armed: args.armed,
        nowMs: args.nowMs,
        configFingerprint: args.configFingerprint,
      }),
    })),
    automated: args.automated,
  };
}
