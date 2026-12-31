/**
 * Historical firmware browsing helpers (Task 020).
 *
 * Catalogs already classify releases into Stable / Previous / Beta /
 * Development (ArduPilot manifest tracks, PX4 GitHub prerelease flags and
 * the rolling development build). This module adds the shared filtering
 * and downgrade-risk semantics the UI needs: filtering by channel,
 * manufacturer-specific tracks, and an explicit downgrade warning when
 * the selected version is older than the reviewed release for that
 * stack. Publication dates are only reported when the source catalog
 * actually provides them — they are never synthesized.
 */
import { hardwareCompatibilityDb } from './hardware-db.js';
import { parseFirmwareVersionIdentity } from './firmwareVersion.js';

export type ReleaseChannel = 'Stable' | 'Previous' | 'Beta' | 'Development' | 'RadioLink';

export interface CatalogReleaseLike {
  stack: string;
  version: string;
  channel: ReleaseChannel | string;
  model?: string;
  family?: string;
  /** Publication timestamp (epoch ms) when the upstream catalog provides one. */
  publishedAtMs?: number;
  sha256?: string;
  legacy?: boolean;
}

export interface NormalizedHistoricalRelease extends CatalogReleaseLike {
  publishedAtMs?: number;
  isDowngrade: boolean;
  downgradeWarning: string | null;
}

export interface ReleaseHistoryFilter {
  channel?: ReleaseChannel;
  /** Manufacturer-specific track filter (e.g. a vendor model family segment). */
  manufacturerTrack?: string;
}

export function filterReleaseHistory<T extends CatalogReleaseLike>(
  releases: readonly T[],
  filter: ReleaseHistoryFilter,
): T[] {
  return releases.filter((r) => {
    if (filter.channel && r.channel !== filter.channel) return false;
    if (filter.manufacturerTrack) {
      const haystack = `${r.model ?? ''} ${r.family ?? ''} ${r.version}`.toLowerCase();
      if (!haystack.includes(filter.manufacturerTrack.toLowerCase())) return false;
    }
    return true;
  });
}

function prereleaseRank(kind: string): number {
  if (kind === 'official') return 3;
  if (kind === 'rc') return 2;
  if (kind === 'beta') return 1;
  if (kind === 'alpha' || kind === 'dev') return 0;
  return 0;
}

/** True when `version` ranks below the reviewed release for `stack` in the compatibility DB. */
export function isDowngradeFromReviewed(stack: string, version: string): boolean {
  const reviewed = hardwareCompatibilityDb.releases[stack as keyof typeof hardwareCompatibilityDb.releases];
  if (!reviewed) return false;
  const wanted = parseFirmwareVersionIdentity(version);
  const current = parseFirmwareVersionIdentity(reviewed);
  if (!wanted || !current) return false;
  const rank = (v: NonNullable<typeof wanted>) =>
    [v.major, v.minor, v.patch, v.build ?? 0] as const;
  const a = rank(wanted);
  const b = rank(current);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i]! < b[i]!;
  }
  // Same numeric series (+build): compare prerelease kind and number (alpha < beta < rc < official).
  const ka = prereleaseRank(wanted.kind);
  const kb = prereleaseRank(current.kind);
  if (ka !== kb) return ka < kb;
  if (wanted.kind === current.kind && wanted.kind !== 'official') {
    const na = wanted.tagNumber ?? 0;
    const nb = current.tagNumber ?? 0;
    if (na !== nb) return na < nb;
  }
  return false;
}

export function downgradeWarning(stack: string, version: string, channel: string, legacy?: boolean): string | null {
  if (legacy === true) {
    return (
      `${version} is a legacy ${stack} release. ` +
      'Legacy releases may lack fixes and parameter compatibility with newer builds; confirm rollback explicitly before installing.'
    );
  }
  if (isDowngradeFromReviewed(stack, version))
    return (
      `${version} is older than the reviewed ${stack} release ` +
      `${hardwareCompatibilityDb.releases[stack as keyof typeof hardwareCompatibilityDb.releases]}. ` +
      'Downgrading can remove safety fixes and may be incompatible with saved parameters; review the migration report before installing.'
    );
  if (channel === 'Beta')
    return 'Beta firmware is not a stable release; expect defects and review release notes before installing.';
  if (channel === 'Development')
    return 'Development firmware is built from the rolling main branch and is not release-tested.';
  return null;
}

/**
 * Canonical normalization for historical release metadata across ArduPilot,
 * PX4, Betaflight, INAV and RadioLink (Task 020). Preserves publication dates
 * only when the upstream source provides a valid finite positive epoch ms —
 * dates are never synthesized.
 */
export function normalizeHistoricalReleaseMetadata<T extends CatalogReleaseLike>(
  release: T,
): T & NormalizedHistoricalRelease {
  const validPublished =
    typeof release.publishedAtMs === 'number' &&
    Number.isFinite(release.publishedAtMs) &&
    release.publishedAtMs > 0
      ? release.publishedAtMs
      : undefined;
  const isDowngrade = release.legacy === true || isDowngradeFromReviewed(release.stack, release.version);
  const out: T & NormalizedHistoricalRelease = {
    ...release,
    isDowngrade,
    downgradeWarning: downgradeWarning(release.stack, release.version, release.channel, release.legacy),
  };
  if (validPublished !== undefined) {
    out.publishedAtMs = validPublished;
  } else {
    delete out.publishedAtMs;
  }
  return out;
}
