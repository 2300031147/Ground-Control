import type { CompatibleLibraryPackage } from '../../planning/firmwareContracts.ts';

/** Byte-count formatting for the offline library panel (Prompt 118). */
export function fmtBytes(n: number): string {
  return n > 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MiB` : n > 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} B`;
}

export interface LibraryPackageGroup { key: string; heading: string; items: CompatibleLibraryPackage[] }

/**
 * Organized display grouping (Prompt 118): group consecutive packages (the
 * list is sorted by stack/target/version) under stack + model headings.
 * Non-consecutive repeats intentionally form their own group, matching the
 * panel's previous rendering exactly.
 */
export function groupLibraryPackages(packages: CompatibleLibraryPackage[]): LibraryPackageGroup[] {
  const groups: LibraryPackageGroup[] = [];
  for (const p of packages) {
    const key = `${p.stack}/${p.target}`;
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(p);
    else groups.push({ key, heading: `${p.stack} · ${p.manufacturer ? `${p.manufacturer} · ` : ''}${p.target}`, items: [p] });
  }
  return groups;
}
