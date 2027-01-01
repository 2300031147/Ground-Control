import { parseFirmwareVersionIdentity } from './firmwareVersion.ts';
import type { Release } from './firmwareUpdate.ts';

export type UpdateCheckStatus = 'update-available' | 'up-to-date' | 'ahead' | 'unknown';

export interface UpdateCheckRelease {
  id: string;
  version: string;
  channel: Release['channel'];
  family: string;
  model: string;
  size?: number;
  downgradeWarning?: string | null;
}

export interface FirmwareUpdateCheck {
  status: UpdateCheckStatus;
  currentVersion: string | null;
  latestStable: UpdateCheckRelease | null;
  latestBeta: UpdateCheckRelease | null;
  /** Newer stable release to install, when one exists. */
  recommended: UpdateCheckRelease | null;
}

const kindRank = (kind: string) =>
  kind === 'official' ? 5 : kind === 'rc' ? 4 : kind === 'beta' ? 3 : kind === 'alpha' ? 2 : 1;

/** Orders two firmware versions by release number, build, prerelease kind and
 *  tag number. Returns null when either version cannot be parsed. */
export function compareFirmwareVersions(a: string, b: string): number | null {
  const pa = parseFirmwareVersionIdentity(a);
  const pb = parseFirmwareVersionIdentity(b);
  if (!pa || !pb) return null;
  const deltas = [
    pa.major - pb.major,
    pa.minor - pb.minor,
    pa.patch - pb.patch,
    (pa.build ?? 0) - (pb.build ?? 0),
    kindRank(pa.kind) - kindRank(pb.kind),
    (pa.tagNumber ?? 0) - (pb.tagNumber ?? 0),
  ];
  for (const delta of deltas) if (delta !== 0) return delta > 0 ? 1 : -1;
  return 0;
}

function latestRelease(releases: Release[], channel: Release['channel']): Release | null {
  let best: Release | null = null;
  for (const release of releases) {
    if (release.channel !== channel || !parseFirmwareVersionIdentity(release.version)) continue;
    if (!best || (compareFirmwareVersions(release.version, best.version) ?? 0) > 0) best = release;
  }
  return best;
}

function summarize(release: Release | null): UpdateCheckRelease | null {
  if (!release) return null;
  return {
    id: release.id,
    version: release.version,
    channel: release.channel,
    family: release.family,
    model: release.model,
    ...(release.size !== undefined ? { size: release.size } : {}),
    ...(release.downgradeWarning ? { downgradeWarning: release.downgradeWarning } : {}),
  };
}

/** Compares a controller's running firmware with the newest catalog releases
 *  for its board. Only the stable track is offered as a recommended update;
 *  beta and newer-than-stable builds are reported for context. */
export function checkFirmwareUpdates(
  releases: Release[],
  currentVersion: string | null | undefined,
): FirmwareUpdateCheck {
  const stable = latestRelease(releases, 'Stable');
  const beta = latestRelease(releases, 'Beta');
  const current = currentVersion?.trim() || null;
  const result: FirmwareUpdateCheck = {
    status: 'unknown',
    currentVersion: current,
    latestStable: summarize(stable),
    latestBeta: summarize(beta),
    recommended: null,
  };
  if (!current || !parseFirmwareVersionIdentity(current)) return result;
  if (!stable) return result;
  const order = compareFirmwareVersions(current, stable.version);
  if (order === null) return result;
  if (order < 0) return { ...result, status: 'update-available', recommended: summarize(stable) };
  if (order > 0) return { ...result, status: 'ahead' };
  return { ...result, status: 'up-to-date' };
}
