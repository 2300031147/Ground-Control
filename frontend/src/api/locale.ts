// Date formatting only. Protocol timestamps and numeric inputs always use wire units.
export let regionalFormat: string | undefined;
export function applyRegionalFormat(value: unknown) {
  try {
    regionalFormat = typeof value === 'string' ? Intl.getCanonicalLocales(value)[0] : undefined;
  } catch {
    regionalFormat = undefined;
  }
}
