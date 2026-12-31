import { createHash } from 'node:crypto';
import { GcsError } from '../../models/index.js';

/**
 * Automatic parameter metadata retrieval (Tasks 045/046).
 *
 * Selects the catalog matching the detected firmware family, aircraft
 * type and exact release, validates it before caching, and refuses
 * mismatched metadata outright. Catalogs are supplied by injected
 * loaders (onboard metadata or trusted official downloads); this module
 * owns selection, validation and the offline cache semantics — it never
 * substitutes metadata from an incompatible release.
 */
export type MetadataFirmwareFamily = 'ardupilot' | 'px4';

export interface ParameterCatalogDescriptor {
  id: string;
  family: MetadataFirmwareFamily;
  /** ArduPilot vehicle (Copter, Plane, ...) or PX4 airframe group. */
  vehicle: string;
  /** Exact release the catalog describes, e.g. '4.7.3' or 'v1.18.0'. */
  version: string;
  source: 'onboard' | 'bundled' | 'official-download';
  /** SHA-256 of the catalog bytes, when the source publishes one. */
  sha256?: string;
  loadedAtMs: number;
  /** Parameter count claimed by the catalog header, for integrity checks. */
  parameterCount: number;
}

export interface DetectedFirmware {
  family: MetadataFirmwareFamily;
  vehicle: string;
  version: string;
}

export type MetadataSelection =
  | { outcome: 'matched'; catalog: ParameterCatalogDescriptor; cacheHit: boolean }
  | { outcome: 'mismatch'; problem: string }
  | { outcome: 'unavailable'; problem: string };

function normalizeVersion(v: string): string {
  return v.trim().replace(/^v/i, '').toLowerCase();
}

export class ParameterMetadataRetriever {
  private readonly cache = new Map<string, ParameterCatalogDescriptor>();

  constructor(private readonly load: (detected: DetectedFirmware) => Promise<ParameterCatalogDescriptor | null>) {}

  cacheKey(detected: DetectedFirmware): string {
    return `${detected.family}:${detected.vehicle}:${normalizeVersion(detected.version)}`;
  }

  async retrieve(detected: DetectedFirmware): Promise<MetadataSelection> {
    const key = this.cacheKey(detected);
    const cached = this.cache.get(key);
    if (cached) return { outcome: 'matched', catalog: cached, cacheHit: true };
    let catalog: ParameterCatalogDescriptor | null;
    try {
      catalog = await this.load(detected);
    } catch (e) {
      return {
        outcome: 'unavailable',
        problem: `Metadata load failed for ${detected.family} ${detected.vehicle} ${detected.version}: ${
          e instanceof Error ? e.message : String(e)
        }`,
      };
    }
    if (!catalog) return { outcome: 'unavailable', problem: `No metadata catalog for ${key}` };
    return this.validateAndCache(detected, catalog);
  }

  validateAndCache(detected: DetectedFirmware, catalog: ParameterCatalogDescriptor): MetadataSelection {
    if (catalog.family !== detected.family)
      return {
        outcome: 'mismatch',
        problem: `Catalog family ${catalog.family} does not match detected firmware family ${detected.family}`,
      };
    if (catalog.vehicle !== detected.vehicle)
      return {
        outcome: 'mismatch',
        problem: `Catalog vehicle ${catalog.vehicle} does not match detected vehicle ${detected.vehicle}`,
      };
    if (normalizeVersion(catalog.version) !== normalizeVersion(detected.version))
      return {
        outcome: 'mismatch',
        problem: `Catalog version ${catalog.version} does not match detected firmware version ${detected.version}; refusing to substitute incompatible metadata`,
      };
    if (!Number.isInteger(catalog.parameterCount) || catalog.parameterCount <= 0)
      return { outcome: 'mismatch', problem: 'Catalog reports no parameters; refusing empty metadata' };
    if (catalog.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(catalog.sha256))
      return { outcome: 'mismatch', problem: 'Catalog SHA-256 digest is malformed; refusing unverified metadata' };
    if (!Number.isFinite(catalog.loadedAtMs) || catalog.loadedAtMs <= 0)
      return { outcome: 'mismatch', problem: 'Catalog load timestamp is invalid; refusing metadata of unknown age' };
    this.cache.set(this.cacheKey(detected), catalog);
    return { outcome: 'matched', catalog, cacheHit: false };
  }

  /** Strict variant for callers that must not proceed without metadata. */
  async require(detected: DetectedFirmware): Promise<ParameterCatalogDescriptor> {
    const result = await this.retrieve(detected);
    if (result.outcome !== 'matched') throw new GcsError('PRECONDITION_FAILED', result.problem);
    return result.catalog;
  }

  /** Integrity digest of cached catalog ids, for offline-use verification. */
  cacheDigest(): string {
    const ids = [...this.cache.values()].map((c) => c.id).sort();
    return createHash('sha256').update(ids.join('\n')).digest('hex');
  }

  cached(detected: DetectedFirmware): ParameterCatalogDescriptor | undefined {
    return this.cache.get(this.cacheKey(detected));
  }
}
