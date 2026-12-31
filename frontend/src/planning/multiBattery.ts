// Multi-battery inventory from BATTn_* (ArduPilot) / BATn_* (PX4) parameters
// actually present. Field names for battery 1 (unscaled BATT_*) are those the
// repo already uses (SetupFields.tsx, CalibrationDashboard.tsx); numbered
// batteries follow the BATT2_* pattern present in copter metadata.
// A write is only supported when its backing parameter was actually read.

export type ParamValues = Readonly<Record<string, number | undefined>>;

export interface BatteryMonitor {
  index: number; // 1-based
  family: 'ardupilot' | 'px4';
  monitorType: number | null;
  capacityMah: number | null;
  lowVoltage: number | null;
  criticalVoltage: number | null;
  lowFailsafeAction: number | null;
  criticalFailsafeAction: number | null;
  presentParams: string[];
  missingCalibrationFields: string[];
}

const AP_FIELDS = [
  { key: 'capacityMah', suffix: 'CAPACITY', label: 'capacity' },
  { key: 'lowVoltage', suffix: 'LOW_VOLT', label: 'low voltage' },
  { key: 'criticalVoltage', suffix: 'CRT_VOLT', label: 'critical voltage' },
  { key: 'lowFailsafeAction', suffix: 'FS_LOW_ACT', label: 'low failsafe action' },
  { key: 'criticalFailsafeAction', suffix: 'FS_CRT_ACT', label: 'critical failsafe action' },
] as const;

// PX4 stores per-battery calibration on BATn_* and global thresholds on BAT_* / COM_LOW_BAT_ACT.
const PX4_FIELDS = [
  { key: 'capacityMah', suffix: 'CAPACITY', label: 'capacity' },
  { key: 'emptyVoltage', suffix: 'V_EMPTY', label: 'empty cell voltage' },
  { key: 'chargedVoltage', suffix: 'V_CHARGED', label: 'charged cell voltage' },
  { key: 'cellCount', suffix: 'N_CELLS', label: 'cell count' },
] as const;

function prefixFor(family: 'ardupilot' | 'px4', index: number): string {
  if (family === 'ardupilot') return index === 1 ? 'BATT_' : `BATT${index}_`;
  return `BAT${index}_`;
}

export function listBatteryMonitors(params: ParamValues): BatteryMonitor[] {
  const monitors: BatteryMonitor[] = [];
  const read = (name: string) => (typeof params[name] === 'number' && Number.isFinite(params[name] as number) ? (params[name] as number) : null);

  const collect = (family: 'ardupilot' | 'px4', index: number) => {
    const prefix = prefixFor(family, index);
    const monitorName = family === 'ardupilot' ? `${prefix}MONITOR` : `${prefix}SOURCE`;
    const present = Object.keys(params).filter((n) => n.startsWith(prefix) && params[n] !== undefined).sort();
    if (!present.length) return;
    const missing: string[] = [];
    const values: Record<string, number | null> = {};
    if (family === 'px4') {
      for (const f of PX4_FIELDS) {
        const name = `${prefix}${f.suffix}`;
        values[f.key] = read(name);
        if (values[f.key] === null) missing.push(name);
      }
      values['lowVoltage'] = read('BAT_LOW_THR');
      if (values['lowVoltage'] === null) missing.push('BAT_LOW_THR');
      values['criticalVoltage'] = read('BAT_CRIT_THR');
      if (values['criticalVoltage'] === null) missing.push('BAT_CRIT_THR');
      values['lowFailsafeAction'] = read('COM_LOW_BAT_ACT');
      if (values['lowFailsafeAction'] === null) missing.push('COM_LOW_BAT_ACT');
      values['criticalFailsafeAction'] = read('COM_LOW_BAT_ACT');
    } else {
      for (const f of AP_FIELDS) {
        const name = `${prefix}${f.suffix}`;
        values[f.key] = read(name);
        if (values[f.key] === null) missing.push(name);
      }
    }
    monitors.push({
      index, family,
      monitorType: read(monitorName),
      capacityMah: values['capacityMah'] ?? null,
      lowVoltage: values['lowVoltage'] ?? null,
      criticalVoltage: values['criticalVoltage'] ?? null,
      lowFailsafeAction: values['lowFailsafeAction'] ?? null,
      criticalFailsafeAction: values['criticalFailsafeAction'] ?? null,
      presentParams: present,
      missingCalibrationFields: missing,
    });
  };

  collect('ardupilot', 1);
  for (let i = 2; i <= 8; i++) collect('ardupilot', i);
  for (let i = 1; i <= 4; i++) collect('px4', i);
  return monitors.sort((a, b) => a.family.localeCompare(b.family) || a.index - b.index);
}

export function evaluateBatteryWrites(
  monitor: BatteryMonitor,
  changes: Readonly<Record<string, number>>,
  params: ParamValues,
): Array<{ name: string; allowed: boolean; reason: string }> {
  return Object.keys(changes).map((name) => {
    if (typeof params[name] === 'number')
      return { name, allowed: true, reason: 'Backing parameter was read from the vehicle.' };
    return { name, allowed: false, reason: `Parameter ${name} was not read for battery ${monitor.index}; write unsupported until synced.` };
  });
}

export function batteryParamName(monitor: Pick<BatteryMonitor, 'family' | 'index'>, suffix: string): string {
  return `${prefixFor(monitor.family, monitor.index)}${suffix}`;
}

/** Numeric MAVLink battery ids present in a telemetry snapshot, ascending. */
export function availableBatteryIds(batteries: Readonly<Record<number, unknown>> | undefined | null): number[] {
  if (!batteries || typeof batteries !== 'object') return [];
  return Object.keys(batteries)
    .map((key) => Number(key))
    .filter(
      (id) =>
        Number.isInteger(id) &&
        id >= 0 &&
        (batteries as Record<number, unknown>)[id] !== undefined &&
        (batteries as Record<number, unknown>)[id] !== null,
    )
    .sort((a, b) => a - b);
}

/**
 * Resolve the battery displayed in the HUD. A remembered choice is kept while
 * that battery is still reported; otherwise fall back to battery 0, then to the
 * lowest reported id. Never falls back across families or invents a battery.
 */
export function resolveBatterySelection<T>(
  batteries: Readonly<Record<number, T | undefined>> | undefined | null,
  preferredId: number | null | undefined,
): { ids: number[]; selectedId: number | null; measurement: T | null } {
  const ids = availableBatteryIds(batteries);
  if (!ids.length) return { ids, selectedId: null, measurement: null };
  const selectedId =
    typeof preferredId === 'number' && ids.includes(preferredId) ? preferredId : ids.includes(0) ? 0 : ids[0]!;
  const measurement = (batteries as Record<number, T | undefined>)[selectedId] ?? null;
  return { ids, selectedId, measurement };
}
