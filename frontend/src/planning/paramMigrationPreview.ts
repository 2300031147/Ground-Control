// Migration preview rows built from a backend-shaped report (see
// GCS-Engine/src/services/parameters/migration.ts: ParameterMigrationReport
// with changed / missingInCurrent / addedInCurrent / unchangedCount) plus
// optional caller-supplied rename and unit-change rules. The backend report
// has no rename/unit knowledge, so those actions only appear when rules say
// so. Uncertain rows are never auto-appliable.

export interface MigrationReportLike {
  changed: Array<{ name: string; previousValue: number; currentValue: number; delta: number; identitySensitive: boolean }>;
  missingInCurrent: Array<{ name: string; previousValue: number }>;
  addedInCurrent: Array<{ name: string; currentValue: number }>;
  unchangedCount: number;
}

export interface MigrationRules {
  renames?: Readonly<Record<string, string>>;
  unitChanges?: Readonly<Record<string, { fromUnit: string; toUnit: string; conversionFactor?: number }>>;
}

export type MigrationAction = 'rename' | 'removed' | 'unit-changed' | 'unchanged' | 'uncertain';

export interface MigrationPreviewRow {
  name: string;
  action: MigrationAction;
  requiresApproval: boolean;
  autoAppliable: boolean;
  previousValue: number | null;
  currentValue: number | null;
  targetName: string | null;
  detail: string;
}

export function buildMigrationPreview(
  report: MigrationReportLike,
  rules: MigrationRules = {},
  opts: { unchangedNames?: readonly string[] } = {},
): MigrationPreviewRow[] {
  const rows: MigrationPreviewRow[] = [];
  const added = new Map(report.addedInCurrent.map((a) => [a.name, a.currentValue]));
  const changedNames = new Set(report.changed.map((c) => c.name));

  for (const missing of report.missingInCurrent) {
    const target = rules.renames?.[missing.name];
    if (target && added.has(target)) {
      rows.push({
        name: missing.name, action: 'rename', requiresApproval: true, autoAppliable: false,
        previousValue: missing.previousValue, currentValue: added.get(target) ?? null, targetName: target,
        detail: `Renamed to ${target} per supplied rule; value needs review before applying.`,
      });
      added.delete(target);
    } else if (target) {
      rows.push({
        name: missing.name, action: 'uncertain', requiresApproval: true, autoAppliable: false,
        previousValue: missing.previousValue, currentValue: null, targetName: target,
        detail: `Rename rule points to ${target}, which is absent from current parameters; outcome uncertain.`,
      });
    } else {
      rows.push({
        name: missing.name, action: 'removed', requiresApproval: true, autoAppliable: false,
        previousValue: missing.previousValue, currentValue: null, targetName: null,
        detail: 'Present in backup, absent in current parameters; no rename rule supplied.',
      });
    }
  }

  for (const change of report.changed) {
    const unit = rules.unitChanges?.[change.name];
    if (unit) {
      rows.push({
        name: change.name, action: 'unit-changed', requiresApproval: true, autoAppliable: false,
        previousValue: change.previousValue, currentValue: change.currentValue, targetName: null,
        detail: `Unit changed ${unit.fromUnit} -> ${unit.toUnit}${unit.conversionFactor !== undefined ? ` (factor ${unit.conversionFactor})` : ''}; identity-sensitive=${change.identitySensitive}.`,
      });
    } else if (change.identitySensitive) {
      rows.push({
        name: change.name, action: 'uncertain', requiresApproval: true, autoAppliable: false,
        previousValue: change.previousValue, currentValue: change.currentValue, targetName: null,
        detail: 'Identity-sensitive parameter changed; review required, never auto-applied.',
      });
    } else {
      rows.push({
        name: change.name, action: 'uncertain', requiresApproval: true, autoAppliable: false,
        previousValue: change.previousValue, currentValue: change.currentValue, targetName: null,
        detail: 'Value changed without a reviewed rename/unit rule; operator review required before applying.',
      });
    }
    void changedNames;
  }

  for (const [name, value] of added) {
    rows.push({
      name, action: 'unchanged', requiresApproval: false, autoAppliable: true,
      previousValue: null, currentValue: value, targetName: null,
      detail: 'Added in current parameters; no migration action needed.',
    });
  }

  for (const name of opts.unchangedNames ?? []) {
    if (rows.some((r) => r.name === name)) continue;
    rows.push({
      name, action: 'unchanged', requiresApproval: false, autoAppliable: true,
      previousValue: null, currentValue: null, targetName: null,
      detail: 'Unchanged between backup and current parameters.',
    });
  }

  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.action.localeCompare(b.action));
}

export function summarizeMigrationPreview(rows: readonly MigrationPreviewRow[]): Record<MigrationAction, number> & { total: number } {
  const counts: Record<MigrationAction, number> = { rename: 0, removed: 0, 'unit-changed': 0, unchanged: 0, uncertain: 0 };
  for (const r of rows) counts[r.action]++;
  return { ...counts, total: rows.length };
}
