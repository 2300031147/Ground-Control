// Align photos to camera-trigger events and interpolate log positions.
// Originals are never modified: results carry new output file names.

export interface PhotoInput {
  fileName: string;
  /** EXIF-ish capture time already converted to epoch ms, or null when absent. */
  capturedAtMs: number | null;
}

export interface CameraTriggerEvent {
  /** Trigger time in epoch ms (converted from the log's clock by the caller). */
  tMs: number;
  source: 'dataflash' | 'ulog' | 'mavlink' | 'manual';
  name?: string;
}

export interface LogPosition {
  tMs: number;
  lat: number;
  lon: number;
  altM: number;
}

export type MatchStrategy = 'nearest-trigger' | 'nearest-track';

export interface GeotagConfig {
  /** Added to photo capture times (camera clock offset). */
  offsetMs: number;
  maxDeltaMs: number;
  strategy: MatchStrategy;
}

export const DEFAULT_GEOTAG_CONFIG: GeotagConfig = { offsetMs: 0, maxDeltaMs: 1000, strategy: 'nearest-trigger' };

export type UnmatchedReason = 'missing-timestamp' | 'no-trigger-in-window' | 'no-position-in-window';

export interface PhotoGeotagResult {
  fileName: string;
  outputFileName: string;
  status: 'matched' | 'unmatched';
  reason?: UnmatchedReason;
  adjustedCaptureMs: number | null;
  triggerTms: number | null;
  deltaMs: number | null;
  position: { lat: number; lon: number; altM: number } | null;
  positionInterpolated: boolean;
}

function sanitize(name: string): string {
  return name.replace(/[^a-z0-9._-]/gi, '_');
}

/** Linear interpolation between bracketing log positions; null outside the range (no extrapolation). */
export function interpolatePosition(
  positions: readonly LogPosition[],
  tMs: number,
): { lat: number; lon: number; altM: number; interpolated: boolean } | null {
  if (!positions.length || !Number.isFinite(tMs)) return null;
  const sorted = positions
    .filter(
      (p) =>
        Number.isFinite(p.tMs) &&
        Number.isFinite(p.lat) &&
        Math.abs(p.lat) <= 90 &&
        Number.isFinite(p.lon) &&
        Math.abs(p.lon) <= 180 &&
        Number.isFinite(p.altM),
    )
    .sort((a, b) => a.tMs - b.tMs);
  if (!sorted.length) return null;
  const exact = sorted.find((p) => p.tMs === tMs);
  if (exact) return { lat: exact.lat, lon: exact.lon, altM: exact.altM, interpolated: false };
  if (tMs < sorted[0]!.tMs || tMs > sorted[sorted.length - 1]!.tMs) return null;
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1]!, b = sorted[i]!;
    if (tMs > a.tMs && tMs < b.tMs) {
      const f = (tMs - a.tMs) / (b.tMs - a.tMs);
      return {
        lat: a.lat + (b.lat - a.lat) * f,
        lon: a.lon + (b.lon - a.lon) * f,
        altM: a.altM + (b.altM - a.altM) * f,
        interpolated: true,
      };
    }
  }
  return null;
}

function nearestTrigger(events: readonly CameraTriggerEvent[], tMs: number): CameraTriggerEvent | null {
  let best: CameraTriggerEvent | null = null;
  let bestDelta = Infinity;
  for (const e of events) {
    if (!Number.isFinite(e.tMs)) continue;
    const d = Math.abs(e.tMs - tMs);
    if (d < bestDelta) {
      bestDelta = d;
      best = e;
    }
  }
  return best;
}

export function matchPhotos(
  photos: readonly PhotoInput[],
  triggers: readonly CameraTriggerEvent[],
  positions: readonly LogPosition[],
  config: GeotagConfig = DEFAULT_GEOTAG_CONFIG,
): PhotoGeotagResult[] {
  if (!Number.isFinite(config.offsetMs)) throw new Error('offsetMs must be finite');
  if (!Number.isFinite(config.maxDeltaMs) || config.maxDeltaMs < 0) throw new Error('maxDeltaMs must be a non-negative number');
  // Output names are always new (1-based prefix, like the PhotoMatch UI) so originals stay untouched.
  const usedNames = new Map<string, number>();
  const outputNameFor = (fileName: string, index: number): string => {
    const base = `${index + 1}-${sanitize(fileName)}`;
    const n = (usedNames.get(base) ?? 0) + 1;
    usedNames.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };

  return photos.map((photo, index) => {
    const outputFileName = outputNameFor(photo.fileName, index);
    const base = {
      fileName: photo.fileName,
      outputFileName,
      adjustedCaptureMs: photo.capturedAtMs == null ? null : photo.capturedAtMs + config.offsetMs,
    };
    if (photo.capturedAtMs == null || !Number.isFinite(photo.capturedAtMs))
      return { ...base, status: 'unmatched' as const, reason: 'missing-timestamp' as const, triggerTms: null, deltaMs: null, position: null, positionInterpolated: false };

    const adjusted = photo.capturedAtMs + config.offsetMs;

    if (config.strategy === 'nearest-trigger') {
      const trigger = nearestTrigger(triggers, adjusted);
      if (!trigger || Math.abs(trigger.tMs - adjusted) > config.maxDeltaMs)
        return { ...base, status: 'unmatched' as const, reason: 'no-trigger-in-window' as const, triggerTms: trigger?.tMs ?? null, deltaMs: trigger ? trigger.tMs - adjusted : null, position: null, positionInterpolated: false };
      const pos = interpolatePosition(positions, trigger.tMs);
      if (!pos)
        return { ...base, status: 'unmatched' as const, reason: 'no-position-in-window' as const, triggerTms: trigger.tMs, deltaMs: trigger.tMs - adjusted, position: null, positionInterpolated: false };
      return {
        ...base,
        status: 'matched' as const,
        triggerTms: trigger.tMs,
        deltaMs: trigger.tMs - adjusted,
        position: { lat: pos.lat, lon: pos.lon, altM: pos.altM },
        positionInterpolated: pos.interpolated,
      };
    }

    // nearest-track: match directly against interpolated log positions.
    const pos = interpolatePosition(positions, adjusted);
    if (!pos) {
      const nearest = positions.reduce<{ p: LogPosition; d: number } | null>((best, p) => {
        const d = Math.abs(p.tMs - adjusted);
        return !best || d < best.d ? { p, d } : best;
      }, null);
      return {
        ...base,
        status: 'unmatched' as const,
        reason: 'no-position-in-window' as const,
        triggerTms: null,
        deltaMs: nearest ? nearest.p.tMs - adjusted : null,
        position: null,
        positionInterpolated: false,
      };
    }
    return {
      ...base,
      status: 'matched' as const,
      triggerTms: null,
      deltaMs: 0,
      position: { lat: pos.lat, lon: pos.lon, altM: pos.altM },
      positionInterpolated: pos.interpolated,
    };
  });
}

export interface GeotagFix {
  utcMs: number;
  latitude: number;
  longitude: number;
  altitudeMslM: number;
}

/** Matched result converted to the Fix shape used by the JPEG/XMP tagging helpers. */
export function resultFix(result: PhotoGeotagResult): GeotagFix | null {
  if (result.status !== 'matched' || !result.position) return null;
  const utcMs = result.adjustedCaptureMs ?? result.triggerTms;
  if (utcMs == null || !Number.isFinite(utcMs)) return null;
  const { lat, lon, altM } = result.position;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(altM)) return null;
  return { utcMs, latitude: lat, longitude: lon, altitudeMslM: altM };
}

export interface GeotagSummary {
  total: number;
  matched: number;
  unmatched: number;
  byReason: Partial<Record<UnmatchedReason, number>>;
}

export function summarizeGeotag(results: readonly PhotoGeotagResult[]): GeotagSummary {
  const byReason: Partial<Record<UnmatchedReason, number>> = {};
  let matched = 0;
  for (const r of results) {
    if (r.status === 'matched') matched++;
    else if (r.reason) byReason[r.reason] = (byReason[r.reason] ?? 0) + 1;
  }
  return { total: results.length, matched, unmatched: results.length - matched, byReason };
}
