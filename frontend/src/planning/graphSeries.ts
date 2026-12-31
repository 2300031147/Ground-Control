// Synchronized multi-signal series: common-axis alignment, zoom/pan windows,
// nearest-sample cursor lookup, unit grouping, min/max downsampling, range export.

export interface SeriesSample {
  tMs: number;
  value: number;
}

export interface SignalSeries {
  id: string;
  unit: string;
  samples: SeriesSample[];
}

export interface TimeWindow {
  startMs: number;
  endMs: number;
}

export interface AlignedRow {
  tMs: number;
  values: Record<string, number | null>;
}

export interface AlignedSeries {
  times: number[];
  rows: AlignedRow[];
  seriesIds: string[];
}

function assertSortedSamples(s: SignalSeries): void {
  for (let i = 0; i < s.samples.length; i++) {
    const v = s.samples[i]!;
    if (!Number.isFinite(v.tMs) || !Number.isFinite(v.value)) throw new Error(`Series ${s.id} contains a non-finite sample`);
    if (i > 0 && v.tMs < s.samples[i - 1]!.tMs) throw new Error(`Series ${s.id} samples must be sorted by time`);
  }
}

/** Aligns series on the union of their timestamps within an optional window; missing values are null. */
export function alignSeries(series: readonly SignalSeries[], window?: TimeWindow): AlignedSeries {
  series.forEach(assertSortedSamples);
  const ids = series.map((s) => s.id);
  if (new Set(ids).size !== ids.length) throw new Error('Series ids must be unique');
  const byTime = new Map<number, Record<string, number | null>>();
  for (const s of series) {
    for (const sample of s.samples) {
      if (window && (sample.tMs < window.startMs || sample.tMs > window.endMs)) continue;
      let row = byTime.get(sample.tMs);
      if (!row) {
        row = Object.fromEntries(ids.map((id) => [id, null]));
        byTime.set(sample.tMs, row);
      }
      row[s.id] = sample.value;
    }
  }
  const times = [...byTime.keys()].sort((a, b) => a - b);
  return { times, rows: times.map((tMs) => ({ tMs, values: byTime.get(tMs)! })), seriesIds: ids };
}

export function clampWindow(window: TimeWindow, bounds: TimeWindow): TimeWindow {
  const span = bounds.endMs - bounds.startMs;
  let { startMs, endMs } = window;
  if (endMs - startMs > span) endMs = startMs + span;
  if (startMs < bounds.startMs) {
    endMs += bounds.startMs - startMs;
    startMs = bounds.startMs;
  }
  if (endMs > bounds.endMs) {
    startMs -= endMs - bounds.endMs;
    endMs = bounds.endMs;
  }
  if (startMs < bounds.startMs) startMs = bounds.startMs;
  return { startMs, endMs };
}

/** Zooms around a center time; factor > 1 zooms in (shorter span), < 1 zooms out. */
export function zoomWindow(window: TimeWindow, centerMs: number, factor: number, bounds?: TimeWindow): TimeWindow {
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('Zoom factor must be positive');
  const span = (window.endMs - window.startMs) / factor;
  const center = Math.min(window.endMs, Math.max(window.startMs, centerMs));
  let next: TimeWindow = { startMs: center - span / 2, endMs: center + span / 2 };
  if (bounds) next = clampWindow(next, bounds);
  return next;
}

export function panWindow(window: TimeWindow, deltaMs: number, bounds?: TimeWindow): TimeWindow {
  let next = { startMs: window.startMs + deltaMs, endMs: window.endMs + deltaMs };
  if (bounds) next = clampWindow(next, bounds);
  return next;
}

export interface NearestSample {
  sample: SeriesSample;
  index: number;
  deltaMs: number;
}

export function nearestSample(series: SignalSeries, tMs: number): NearestSample | null {
  assertSortedSamples(series);
  const { samples } = series;
  if (!samples.length) return null;
  let lo = 0, hi = samples.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.tMs === tMs) return { sample: samples[mid]!, index: mid, deltaMs: 0 };
    if (samples[mid]!.tMs < tMs) lo = mid + 1;
    else hi = mid - 1;
  }
  if (hi < 0) return { sample: samples[lo]!, index: lo, deltaMs: samples[lo]!.tMs - tMs };
  if (lo >= samples.length) return { sample: samples[hi]!, index: hi, deltaMs: samples[hi]!.tMs - tMs };
  const useLo = Math.abs(samples[lo]!.tMs - tMs) < Math.abs(samples[hi]!.tMs - tMs);
  const bestIdx = useLo ? lo : hi;
  const best = samples[bestIdx]!;
  return { sample: best, index: bestIdx, deltaMs: best.tMs - tMs };
}

/** Loop-based min/max range (O(n) time, O(1) stack — safe on large logs). */
export function seriesValueRange(samples: readonly SeriesSample[]): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const s of samples) {
    if (!Number.isFinite(s.value)) continue;
    if (s.value < min) min = s.value;
    if (s.value > max) max = s.value;
  }
  return Number.isFinite(min) ? { min, max } : null;
}

/** Return explicit unit metadata when recorded; otherwise honestly return 'unknown'. */
export function resolveSignalUnit(fieldName: string, unitMap?: Readonly<Record<string, string>> | null): string {
  const explicit = unitMap?.[fieldName]?.trim();
  return explicit ? explicit : 'unknown';
}

export function groupByUnit(series: readonly SignalSeries[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of series) {
    const list = out.get(s.unit) ?? [];
    list.push(s.id);
    out.set(s.unit, list);
  }
  return out;
}

/** Min/max bucket downsampling: at most ~2 points per bucket, preserving peaks. */
export function downsampleMinMax(samples: readonly SeriesSample[], maxBuckets: number): SeriesSample[] {
  if (!Number.isInteger(maxBuckets) || maxBuckets <= 0) throw new Error('maxBuckets must be a positive integer');
  if (samples.length <= maxBuckets * 2) return samples.map((s) => ({ ...s }));
  const bucketSize = Math.ceil(samples.length / maxBuckets);
  const out: SeriesSample[] = [];
  for (let start = 0; start < samples.length; start += bucketSize) {
    const bucket = samples.slice(start, start + bucketSize);
    let min = bucket[0]!, max = bucket[0]!;
    for (const s of bucket) {
      if (s.value < min.value) min = s;
      if (s.value > max.value) max = s;
    }
    if (min === max) out.push({ ...min });
    else if (min.tMs <= max.tMs) out.push({ ...min }, { ...max });
    else out.push({ ...max }, { ...min });
  }
  return out;
}

export interface DownsampledSeries {
  points: SeriesSample[];
  totalInWindow: number;
  returnedCount: number;
  downsampled: boolean;
}

/**
 * Slices a time-sorted sample array to `[window.startMs, window.endMs]` using
 * binary search (O(log n + k)) without sorting or cloning out-of-window entries.
 */
export function sliceSeriesWindow(samples: readonly SeriesSample[], window: TimeWindow): SeriesSample[] {
  if (samples.length === 0 || window.startMs > window.endMs) return [];
  let lo = 0;
  let hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.tMs < window.startMs) lo = mid + 1;
    else hi = mid;
  }
  const startIdx = lo;
  lo = startIdx;
  hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.tMs <= window.endMs) lo = mid + 1;
    else hi = mid;
  }
  return samples.slice(startIdx, lo);
}

/**
 * Peak-preserving min/max bucket envelope downsampling:
 * keeps first, min, max, and last point per bucket (deduplicated, in original order)
 * and reports exact `totalInWindow`, `returnedCount`, and `downsampled` metadata.
 */
export function downsamplePeakEnvelope(
  samples: readonly SeriesSample[],
  maxBuckets: number,
): DownsampledSeries {
  if (!Number.isInteger(maxBuckets) || maxBuckets <= 0) {
    throw new Error('maxBuckets must be a positive integer');
  }
  const totalInWindow = samples.length;
  if (totalInWindow <= maxBuckets * 4) {
    const points = samples.slice();
    return { points, totalInWindow, returnedCount: points.length, downsampled: false };
  }
  const bucketSize = Math.ceil(totalInWindow / maxBuckets);
  const points: SeriesSample[] = [];
  for (let start = 0; start < totalInWindow; start += bucketSize) {
    const end = Math.min(totalInWindow, start + bucketSize);
    let minIdx = start;
    let maxIdx = start;
    let minVal = samples[start]!.value;
    let maxVal = samples[start]!.value;
    for (let i = start + 1; i < end; i++) {
      const v = samples[i]!.value;
      if (v < minVal) {
        minVal = v;
        minIdx = i;
      }
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    }
    const indices = [start, minIdx, maxIdx, end - 1];
    indices.sort((a, b) => a - b);
    let prev = -1;
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i]!;
      if (idx !== prev) {
        points.push(samples[idx]!);
        prev = idx;
      }
    }
  }
  return { points, totalInWindow, returnedCount: points.length, downsampled: true };
}

/** Export rows for a selected range from already-aligned series. */
export function rangeExportRows(aligned: AlignedSeries, range: TimeWindow): AlignedRow[] {
  return aligned.rows
    .filter((r) => r.tMs >= range.startMs && r.tMs <= range.endMs)
    .map((r) => ({ tMs: r.tMs, values: { ...r.values } }));
}

export function seriesBounds(series: readonly SignalSeries[]): TimeWindow | null {
  let min = Infinity, max = -Infinity;
  for (const s of series) {
    for (const sample of s.samples) {
      if (sample.tMs < min) min = sample.tMs;
      if (sample.tMs > max) max = sample.tMs;
    }
  }
  return Number.isFinite(min) ? { startMs: min, endMs: max } : null;
}
