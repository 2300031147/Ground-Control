import { z } from 'zod';
import { GcsError, type VehicleKey } from '../../models/index.js';
import type { GcsBackendApi } from '../../api/index.js';

export interface ParameterMigrationEntry {
  name: string;
  previousValue: number;
  currentValue: number;
  delta: number;
  identitySensitive: boolean;
}

export interface ParameterMigrationReport {
  vehicleKey: VehicleKey;
  sourceLabel: string;
  unchangedCount: number;
  changed: ParameterMigrationEntry[];
  missingInCurrent: Array<{ name: string; previousValue: number }>;
  addedInCurrent: Array<{ name: string; currentValue: number }>;
  restoreParamText: string;
}

const IDENTITY_SENSITIVE_RE = /^(SYSID_|MAV_SYS_ID|MAV_COMP_ID|SERIAL\d_BAUD|CAN_P\d_|EK3_SRC|FRAME_CLASS|FRAME_TYPE|SYS_AUTOSTART)/;

export const migrationRequestSchema = z.strictObject({
  backupId: z.string().min(1).optional(),
  paramText: z.string().min(1).max(2 * 1024 * 1024).optional(),
  includeIdentitySensitive: z.boolean().default(false),
  excludeNames: z.array(z.string().regex(/^[A-Za-z0-9_]{1,16}$/)).max(500).optional(),
}).refine((v) => !!(v.backupId || v.paramText), 'Provide either backupId or paramText.');

function parseParamFile(text: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    // Support both ArduPilot (NAME,VALUE) and QGC/PX4 TSV (SYS COMP NAME VALUE TYPE)
    if (line.includes(',')) {
      const [name, valueStr] = line.split(',', 2);
      const val = Number(valueStr?.trim());
      if (name && /^[A-Za-z0-9_]{1,16}$/.test(name.trim()) && Number.isFinite(val)) {
        map.set(name.trim(), val);
      }
    } else {
      const parts = line.split(/\s+/);
      if (parts.length >= 4 && /^[A-Za-z0-9_]{1,16}$/.test(parts[2]!)) {
        const val = Number(parts[3]);
        if (Number.isFinite(val)) map.set(parts[2]!, val);
      }
    }
  }
  return map;
}

/**
 * Generates a read-only parameter diff and selective restore preview comparing a saved
 * pre-flash backup (or uploaded `.param` file) against the vehicle's current synced parameters.
 * Does NOT write anything to the vehicle.
 */
export function buildParameterMigrationReport(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  body: unknown,
): ParameterMigrationReport {
  const input = migrationRequestSchema.parse(body);
  const currentParams = gcs.parameters.listParameters(vehicleKey);
  if (!currentParams.length) {
    throw new GcsError('PRECONDITION_FAILED', 'Sync vehicle parameters before computing a migration diff.');
  }

  let previous = new Map<string, number>();
  let sourceLabel = 'uploaded .param file';

  if (input.backupId) {
    const backups = gcs.parameters.listBackups(vehicleKey);
    if (!backups.some((b) => b.backupId === input.backupId)) {
      throw new GcsError('VALIDATION_ERROR', 'Backup not found for this vehicle.');
    }
    const diff = gcs.parameters.compareParameters({ backupId: input.backupId }, { vehicleKey });
    sourceLabel = `backup ${input.backupId}`;
    const currentMap = new Map(currentParams.map((p) => [p.name, p.value]));
    const unchangedCount = Math.max(
      0,
      currentParams.length - diff.filter((d) => d.status === 'changed' || d.status === 'added_in_b').length,
    );
    const exclude = new Set(input.excludeNames ?? []);

    const changed: ParameterMigrationEntry[] = [];
    const missingInCurrent: Array<{ name: string; previousValue: number }> = [];
    const addedInCurrent: Array<{ name: string; currentValue: number }> = [];

    for (const item of diff) {
      if (item.status === 'removed_in_b' && item.valueA !== null) {
        missingInCurrent.push({ name: item.name, previousValue: item.valueA });
      } else if (item.status === 'added_in_b' && item.valueB !== null) {
        addedInCurrent.push({ name: item.name, currentValue: item.valueB });
      } else if (item.status === 'changed' && item.valueA !== null && item.valueB !== null) {
        changed.push({
          name: item.name,
          previousValue: item.valueA,
          currentValue: currentMap.get(item.name) ?? item.valueB,
          delta: item.valueB - item.valueA,
          identitySensitive: IDENTITY_SENSITIVE_RE.test(item.name),
        });
      }
    }

    const restoreLines = changed
      .filter((c) => !exclude.has(c.name) && (input.includeIdentitySensitive || !c.identitySensitive))
      .map((c) => `${c.name},${c.previousValue}`);

    return {
      vehicleKey,
      sourceLabel,
      unchangedCount,
      changed,
      missingInCurrent,
      addedInCurrent,
      restoreParamText: restoreLines.join('\n'),
    };
  }

  previous = parseParamFile(input.paramText!);
  if (!previous.size) {
    throw new GcsError('VALIDATION_ERROR', 'No valid numeric parameters found in provided parameter file.');
  }

  const currentMap = new Map(currentParams.map((p) => [p.name, p.value]));
  const exclude = new Set(input.excludeNames ?? []);
  const changed: ParameterMigrationEntry[] = [];
  const missingInCurrent: Array<{ name: string; previousValue: number }> = [];
  const addedInCurrent: Array<{ name: string; currentValue: number }> = [];
  let unchangedCount = 0;

  for (const [name, prevVal] of previous.entries()) {
    const curVal = currentMap.get(name);
    if (curVal === undefined) {
      missingInCurrent.push({ name, previousValue: prevVal });
    } else if (Math.abs(curVal - prevVal) <= 1e-6) {
      unchangedCount++;
    } else {
      changed.push({
        name,
        previousValue: prevVal,
        currentValue: curVal,
        delta: curVal - prevVal,
        identitySensitive: IDENTITY_SENSITIVE_RE.test(name),
      });
    }
  }
  for (const [name, curVal] of currentMap.entries()) {
    if (!previous.has(name)) {
      addedInCurrent.push({ name, currentValue: curVal });
    }
  }

  const restoreLines = changed
    .filter((c) => !exclude.has(c.name) && (input.includeIdentitySensitive || !c.identitySensitive))
    .map((c) => `${c.name},${c.previousValue}`);

  return {
    vehicleKey,
    sourceLabel,
    unchangedCount,
    changed,
    missingInCurrent,
    addedInCurrent,
    restoreParamText: restoreLines.join('\n'),
  };
}
