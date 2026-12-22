export interface ParameterRow {
  name: string;
  wireType: number;
  value: number;
  metadata?: { min?: number; max?: number; defaultValue?: number | null; description?: string; units?: string };
}
interface SearchOptions {
  query: string;
  scope?: RegExp;
  names?: ReadonlySet<string>;
  different: boolean;
}
interface Labels {
  title?: string;
  options: readonly (readonly [string, string])[];
}

export function filterParameters<T extends ParameterRow>(
  rows: T[],
  choices: Record<string, Labels>,
  { query, scope, names, different }: SearchOptions,
): T[] {
  const term = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (scope && !scope.test(row.name)) return false;
    if (names && !names.has(row.name)) return false;
    const { defaultValue, description, units } = row.metadata ?? {};
    if (different) {
      if (defaultValue == null) return false;
      const reference = row.wireType === 9 ? Math.fround(defaultValue) : defaultValue;
      if (row.value === reference) return false;
    }
    if (!term) return true;
    const labels = choices[row.name];
    return (
      [row.name, description, units, labels?.title].some((value) => value?.toLowerCase().includes(term)) ||
      !!labels?.options.some(([, label]) => label?.toLowerCase().includes(term))
    );
  });
}
