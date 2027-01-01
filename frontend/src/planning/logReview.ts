import type { Fields } from '../contracts.ts';

export interface LogFinding {
  severity: 'warning' | 'info';
  title: string;
  detail: string;
}

export interface LogReview {
  format: string;
  recordCount: number;
  findings: LogFinding[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fieldsOf = (row: Fields): Record<string, unknown> =>
  row?.fields && typeof row.fields === 'object' ? (row.fields as Record<string, unknown>) : {};
const nameOf = (row: Fields): string => String(row?.messageName ?? row?.name ?? '');

function groupByName(rows: Fields[]): Map<string, Fields[]> {
  const groups = new Map<string, Fields[]>();
  for (const row of rows) {
    const name = nameOf(row);
    if (!name) continue;
    const list = groups.get(name);
    if (list) list.push(row);
    else groups.set(name, [row]);
  }
  return groups;
}

function reviewDataFlash(groups: Map<string, Fields[]>): LogFinding[] {
  const findings: LogFinding[] = [];

  const errs = groups.get('ERR') ?? [];
  if (errs.length) {
    const pairs = new Map<string, number>();
    for (const row of errs) {
      const f = fieldsOf(row);
      const key = `Subsys ${String(f.Subsys ?? '?')} / ECode ${String(f.ECode ?? '?')}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
    const list = [...pairs.entries()].slice(0, 8).map(([k, n]) => `${k} ×${n}`).join(', ');
    findings.push({
      severity: 'warning',
      title: `Controller error records: ${errs.length}`,
      detail: list + (pairs.size > 8 ? `, and ${pairs.size - 8} more combinations` : ''),
    });
  }

  const vibe = groups.get('VIBE') ?? [];
  if (vibe.length) {
    const maxClip = [0, 1, 2].map((i) => {
      let max = 0;
      for (const row of vibe) {
        const v = num(fieldsOf(row)[`Clip${i}`]);
        if (v !== null && v > max) max = v;
      }
      return max;
    });
    const peak = Math.max(...maxClip);
    if (peak > 0) {
      findings.push({
        severity: 'warning',
        title: `Vibration clipping detected: peak ${peak}`,
        detail: `Peak Clip0/Clip1/Clip2: ${maxClip.join('/')} across ${vibe.length} VIBE records.`,
      });
    } else {
      findings.push({
        severity: 'info',
        title: 'Vibration clipping: none recorded',
        detail: `${vibe.length} VIBE records loaded, all clip counters zero.`,
      });
    }
  }

  const bat = groups.get('BAT') ?? [];
  const batVolts = bat
    .map((row) => {
      const f = fieldsOf(row);
      return num(f.Volt) ?? num(f.VoltR);
    })
    .filter((v): v is number => v !== null);
  if (batVolts.length) {
    const min = Math.min(...batVolts);
    const max = Math.max(...batVolts);
    findings.push({
      severity: 'info',
      title: `Battery voltage: ${min.toFixed(2)}–${max.toFixed(2)} V`,
      detail: `${batVolts.length} BAT records loaded.`,
    });
  }

  const gps = groups.get('GPS') ?? [];
  const sats = gps.map((row) => num(fieldsOf(row).NSats)).filter((v): v is number => v !== null);
  const hdops = gps.map((row) => num(fieldsOf(row).HDop)).filter((v): v is number => v !== null);
  if (sats.length || hdops.length) {
    const minSats = sats.length ? Math.min(...sats) : null;
    const maxHdop = hdops.length ? Math.max(...hdops) : null;
    const weak = (minSats !== null && minSats < 6) || (maxHdop !== null && maxHdop > 2);
    const parts = [
      minSats !== null ? `min satellites ${minSats}` : '',
      maxHdop !== null ? `max HDOP ${maxHdop.toFixed(2)}` : '',
    ].filter(Boolean);
    findings.push({
      severity: weak ? 'warning' : 'info',
      title: weak ? 'GPS fix below 6 satellites or above HDOP 2.0' : 'GPS fix within review thresholds',
      detail: `${parts.join(', ')} across ${gps.length} GPS records.`,
    });
  }

  const modes = groups.get('MODE') ?? [];
  if (modes.length) {
    findings.push({
      severity: 'info',
      title: `Mode changes: ${modes.length}`,
      detail: 'Each MODE record is one reported mode change.',
    });
  }

  const events = groups.get('EV') ?? [];
  if (events.length) {
    findings.push({
      severity: 'info',
      title: `Event records: ${events.length}`,
      detail: 'Read the EV ids against the firmware event table to interpret them.',
    });
  }

  const powr = groups.get('POWR') ?? [];
  const vcc = powr.map((row) => num(fieldsOf(row).Vcc)).filter((v): v is number => v !== null);
  if (vcc.length) {
    findings.push({
      severity: 'info',
      title: `Lowest board voltage: ${Math.min(...vcc).toFixed(2)} V`,
      detail: `${vcc.length} POWR records loaded.`,
    });
  }

  return findings;
}

function reviewUlog(groups: Map<string, Fields[]>): LogFinding[] {
  const findings: LogFinding[] = [];

  const battery = groups.get('battery_status') ?? [];
  const volts = battery
    .map((row) => {
      const f = fieldsOf(row);
      return num(f.voltage_v) ?? num(f.voltage_filtered_v);
    })
    .filter((v): v is number => v !== null);
  if (volts.length) {
    const min = Math.min(...volts);
    const max = Math.max(...volts);
    const currents = battery
      .map((row) => {
        const f = fieldsOf(row);
        return num(f.current_a) ?? num(f.current_filtered_a);
      })
      .filter((v): v is number => v !== null);
    findings.push({
      severity: 'info',
      title: `Battery voltage: ${min.toFixed(2)}–${max.toFixed(2)} V`,
      detail:
        `${volts.length} battery_status samples loaded` +
        (currents.length ? `, peak current ${Math.max(...currents).toFixed(2)} A.` : '.'),
    });
  }

  const cpu = groups.get('cpuload') ?? [];
  const loads = cpu.map((row) => num(fieldsOf(row).load)).filter((v): v is number => v !== null);
  if (loads.length) {
    const peak = Math.max(...loads);
    findings.push({
      severity: peak > 0.9 ? 'warning' : 'info',
      title: `Peak CPU load: ${(peak * 100).toFixed(0)}%`,
      detail: peak > 0.9 ? 'CPU load exceeded 90% in the loaded samples.' : `${loads.length} cpuload samples loaded.`,
    });
  }

  const status = groups.get('vehicle_status') ?? [];
  const states = status.map((row) => num(fieldsOf(row).arming_state)).filter((v): v is number => v !== null);
  if (states.length) {
    let transitions = 0;
    for (let i = 1; i < states.length; i += 1) if (states[i] !== states[i - 1]) transitions += 1;
    const armed = states.filter((v) => v === 2).length;
    findings.push({
      severity: 'info',
      title: `Arming state: ${transitions} change(s)`,
      detail: `${armed} of ${states.length} vehicle_status samples report armed (arming_state 2).`,
    });
  }

  return findings;
}

export function reviewLog(format: string, records: Fields[]): LogReview {
  const normalized = format.toLowerCase();
  const groups = groupByName(records);
  if (normalized === 'dataflash') {
    return { format: normalized, recordCount: records.length, findings: reviewDataFlash(groups) };
  }
  if (normalized === 'ulog') {
    return { format: normalized, recordCount: records.length, findings: reviewUlog(groups) };
  }
  return {
    format: normalized || 'unknown',
    recordCount: records.length,
    findings: [
      {
        severity: 'info',
        title: `Not reviewed: ${normalized || 'unknown'} format`,
        detail: 'Log review covers DataFlash (.bin) and ULog (.ulg) records only.',
      },
    ],
  };
}
