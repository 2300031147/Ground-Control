import crypto from 'node:crypto';

/**
 * Pure guided-restore policy for parameter backups.
 *
 * Restoration is selective and conservative by default:
 * - `identity` and `calibration` parameters are HARD-excluded: they describe
 *   board/system identity and sensor calibration materialized for one airframe
 *   on one bench session. They are never written by a guided restore, even if
 *   the caller includes their category or names them explicitly.
 * - `actuator` and `safety` parameters are preset-excluded: they are only
 *   restorable when the caller opts the category in via `includeCategories`.
 * - `general` parameters are restorable by default.
 *
 * Precedence (first match wins): identity > calibration > actuator > safety >
 * general. The ordering matters for overlapping names such as
 * `ESC_CALIBRATION` (actuator hardware, set through a dedicated bench flow):
 * it classifies as calibration and is therefore hard-excluded.
 */

export type RestoreParameterCategory = 'identity' | 'calibration' | 'actuator' | 'safety' | 'general';

export interface ParameterClassification {
  category: RestoreParameterCategory;
  /** True when the parameter is excluded from a default restore plan. */
  excluded: boolean;
  /** True for identity/calibration: excluded even when the category is opted in. */
  hardExcluded?: boolean;
  reason?: string;
}

export type RestorePlanStatus =
  | 'restorable'
  | 'unchanged'
  | 'excluded'
  | 'missing-in-current'
  | 'not-selected';

export interface RestorePlanEntry {
  name: string;
  backupValue?: number;
  currentValue?: number;
  category: RestoreParameterCategory;
  status: RestorePlanStatus;
  reason?: string;
}

export interface BuildRestorePlanOptions {
  /** When provided, only these names may be `restorable`; others become `not-selected`. */
  selectedNames?: readonly string[];
  /**
   * Allowlist of categories eligible for restore. Defaults to `['general']`.
   * Identity and calibration stay excluded regardless of this list.
   */
  includeCategories?: readonly RestoreParameterCategory[];
}

export const RESTORE_VALUE_EPSILON = 1e-6;

/** Categories restorable without an explicit opt-in. */
export const DEFAULT_RESTORE_CATEGORIES: readonly RestoreParameterCategory[] = ['general'];

// Extends the IDENTITY_SENSITIVE_RE policy from migration.ts (kept in sync by intent:
// system/component ids, serial port config, CAN node ids, estimator source selection,
// frame/autostart identity, and board serial identity).
const IDENTITY_RE =
  /^(SYSID_|MAV_SYS_ID$|MAV_COMP_ID$|SERIAL\d+_|CAN_P\d+_|EK3_SRC|EK2_SRC|FRAME_CLASS$|FRAME_TYPE$|SYS_AUTOSTART|SYS_DEVICE|BRD_SERIAL|UUID_|AUTOSTART_\d)/;

const CALIBRATION_RE =
  /(^CAL|_CAL(_|$)|CALIBRATION|^INS_(ACCOFFS|ACCSCALE|GYROFFS|GYROSCALE|ACC_CAL|GYR_CAL)|^AP_(ACCEL|GYRO|MAG)\w*CAL|^COMPASS_(OFS|DIA|ODI|MOT_|.*_DEV_ID|PRIO.*_ID)|^SENS_(ACC|GYRO|MAG)\d+_(ID|MIN|MAX|OFF|SCALE)|(_DEV_ID$|_ACC_ID$|_GYRO_ID$|_MAG_ID$|_BARO_ID$)|ACCEL.*CAL|GYRO.*CAL|MAG\w*CAL)/;

const ACTUATOR_RE =
  /^(MOT_|MOTOR_|SERVO\d*_|SERVO$|ESC_|PWM_(MAIN|AUX)_|CA_(ROTOR|MOTOR|PWMI|PWM|SV)_|RCMAP_|ACT_(MOT|SV)_)/;

const SAFETY_RE =
  /(^FS_|^FAILSAFE|FS_BATT|_FAILSAFE|FAIL_SAFE|^BATT\d*_FS_|^BATT_FS_|_FS_(LOW|CRITICAL|L|C)_ACT|^ARMING_|^ARM_|COM_ARM_|^GF_|COM_BAT_(ACT|LOW_ACT|CRIT_ACT)|^BATT.*FAILSAFE)/;

/**
 * Classify one parameter name for guided restore. Matching is case-insensitive
 * (names are normalized to upper case); the name itself is never mutated.
 */
export function classifyRestoreParameter(name: string): ParameterClassification {
  const n = name.toUpperCase();

  if (IDENTITY_RE.test(n)) {
    return {
      category: 'identity',
      excluded: true,
      hardExcluded: true,
      reason: 'Identity-sensitive parameter (system/component id, port, frame or autostart): never restored by guided restore',
    };
  }
  if (CALIBRATION_RE.test(n)) {
    return {
      category: 'calibration',
      excluded: true,
      hardExcluded: true,
      reason: 'Calibration/sensor-device parameter: recalibrate on this airframe instead of restoring from a backup',
    };
  }
  if (ACTUATOR_RE.test(n)) {
    return {
      category: 'actuator',
      excluded: true,
      reason: 'Actuator/output parameter: excluded unless the actuator category is explicitly included',
    };
  }
  if (SAFETY_RE.test(n)) {
    return {
      category: 'safety',
      excluded: true,
      reason: 'Failsafe/arming safety parameter: excluded unless the safety category is explicitly included',
    };
  }
  return { category: 'general', excluded: false };
}

function countStatuses(entries: RestorePlanEntry[]): Record<RestorePlanStatus, number> {
  const counts: Record<RestorePlanStatus, number> = {
    restorable: 0,
    unchanged: 0,
    excluded: 0,
    'missing-in-current': 0,
    'not-selected': 0,
  };
  for (const e of entries) counts[e.status]++;
  return counts;
}

export interface RestorePlanCounts extends Record<RestorePlanStatus, number> {
  total: number;
}

/**
 * Build a restore plan (backup -> current direction) over the backup's names,
 * sorted by name. Parameters present only in `current` produce no entry:
 * a restore never deletes or invents parameters.
 *
 * Status precedence per entry: missing-in-current > excluded > unchanged >
 * not-selected > restorable.
 */
export function buildRestorePlan(
  current: Map<string, number>,
  backup: Map<string, number>,
  opts: BuildRestorePlanOptions = {},
): RestorePlanEntry[] {
  const include = new Set<RestoreParameterCategory>(opts.includeCategories ?? DEFAULT_RESTORE_CATEGORIES);
  const selected = opts.selectedNames ? new Set(opts.selectedNames) : null;
  const entries: RestorePlanEntry[] = [];

  for (const name of [...backup.keys()].sort()) {
    const backupValue = backup.get(name)!;
    const classification = classifyRestoreParameter(name);
    const currentValue = current.get(name);
    const base: Omit<RestorePlanEntry, 'status'> = { name, backupValue, category: classification.category };
    if (currentValue !== undefined) base.currentValue = currentValue;

    if (currentValue === undefined) {
      entries.push({
        ...base,
        status: 'missing-in-current',
        reason: classification.reason
          ? `${classification.reason}; also absent from current firmware`
          : 'Parameter absent from current firmware; cannot be restored',
      });
    } else if (classification.hardExcluded || !include.has(classification.category)) {
      entries.push({
        ...base,
        status: 'excluded',
        reason:
          classification.reason ??
          `${classification.category} parameters are not included in this restore plan`,
      });
    } else if (Math.abs(currentValue - backupValue) <= RESTORE_VALUE_EPSILON) {
      entries.push({ ...base, status: 'unchanged' });
    } else if (selected && !selected.has(name)) {
      entries.push({ ...base, status: 'not-selected' });
    } else {
      entries.push({ ...base, status: 'restorable' });
    }
  }
  return entries;
}

export function countRestorePlanStatuses(entries: readonly RestorePlanEntry[]): RestorePlanCounts {
  return { total: entries.length, ...countStatuses([...entries]) };
}

/**
 * Revision hash over a plan: sha256 of canonical JSON (entries sorted by name,
 * fixed field order [name, status, category, backupValue, currentValue]).
 * Selection-independent revisions are obtained by hashing a plan built without
 * `selectedNames` (see ParameterService.previewRestore).
 */
export function hashRestorePlan(entries: readonly RestorePlanEntry[]): string {
  const canonical = [...entries]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((e) => [e.name, e.status, e.category, e.backupValue ?? null, e.currentValue ?? null]);
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/** Alias matching the revision-bound preview/apply vocabulary used by applyFile. */
export const computeRestoreRevision = hashRestorePlan;
