export type TimestampUnit = 'us' | 'ms' | 'unknown';

export interface LogWindowSample {
  messageName?: string;
  name?: string;
  msgId?: number;
  typeId?: number;
  fields?: Record<string, unknown> | null;
}

export interface LogFieldStats {
  name: string;
  type: 'number' | 'string' | 'mixed';
  count: number;
  numericCount: number;
  min: number | null;
  max: number | null;
  unit: string;
}

export interface LogMessageIndexEntry {
  messageType: string;
  count: number;
  fields: string[];
  fieldStats: Record<string, LogFieldStats>;
  timeField: string | null;
  timestampUnit: TimestampUnit;
  minTimeMs: number | null;
  maxTimeMs: number | null;
}

export interface LogWindowIndex {
  totalSamples: number;
  validSamples: number;
  malformedSamples: number;
  messageTypes: Record<string, LogMessageIndexEntry>;
  messageTypeList: string[];
  timeField: string | null;
  timestampUnit: TimestampUnit;
  minTimeMs: number | null;
  maxTimeMs: number | null;
  durationMs: number | null;
  units: Record<string, string>;
}

export interface LogWindowIndexOptions {
  format?: string;
  timeField?: string;
  timestampUnit?: TimestampUnit;
  units?: Readonly<Record<string, string>>;
}

export interface LogWindowQuery {
  startTime?: number;
  endTime?: number;
  messageType?: string;
  fields: string[];
  maxBuckets?: number;
  maxPoints?: number;
  format?: string;
  timeField?: string;
  timestampUnit?: TimestampUnit;
  units?: Readonly<Record<string, string>>;
}

export interface LogWindowPoint {
  index: number;
  time: number;
  messageType: string;
  values: Record<string, number | null>;
}

export interface LogWindowResult {
  points: LogWindowPoint[];
  totalInWindow: number;
  returnedCount: number;
  downsampled: boolean;
  minTime: number | null;
  maxTime: number | null;
  timestampUnit: TimestampUnit;
  units: Record<string, string>;
}

export interface LogPaginationOptions {
  offset?: number;
  limit?: number;
  messageType?: string;
  startTime?: number;
  endTime?: number;
  format?: string;
  timeField?: string;
  timestampUnit?: TimestampUnit;
}

export interface PaginatedLogMessage<T extends LogWindowSample = LogWindowSample> {
  index: number;
  messageType: string;
  timeMs: number | null;
  rawTime: number | null;
  timestampUnit: TimestampUnit;
  sample: T;
}

export interface LogPaginationResult<T extends LogWindowSample = LogWindowSample> {
  items: PaginatedLogMessage<T>[];
  offset: number;
  limit: number;
  totalCount: number;
  returnedCount: number;
  hasMore: boolean;
  messageType: string | null;
  startTime: number | null;
  endTime: number | null;
}

export const DEFAULT_TIME_FIELDS: readonly string[] = [
  'TimeUS',
  'timestamp_us',
  'timestamp',
  'time_boot_ms',
  'time',
];

export const DEFAULT_MAX_BUCKETS = 250;
export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getMessageType(sample: LogWindowSample): string {
  if (typeof sample.messageName === 'string' && sample.messageName.length > 0) return sample.messageName;
  if (typeof sample.name === 'string' && sample.name.length > 0) return sample.name;
  return 'unknown';
}

function resolveUnitFromMap(fieldName: string, units?: Readonly<Record<string, string>> | null): string {
  const explicit = units?.[fieldName];
  if (typeof explicit === 'string' && explicit.trim().length > 0) return explicit.trim();
  return 'unknown';
}

export function resolveTimestampUnit(
  timeField: string | null | undefined,
  format?: string | null,
  explicitUnit?: TimestampUnit,
): TimestampUnit {
  if (explicitUnit === 'us' || explicitUnit === 'ms' || explicitUnit === 'unknown') {
    return explicitUnit;
  }
  if (!timeField) return 'unknown';
  if (timeField === 'TimeUS' || timeField === 'timestamp_us') return 'us';
  if (timeField === 'time_boot_ms') return 'ms';
  if (timeField === 'timestamp') {
    const normalized = (format ?? '').toLowerCase();
    if (normalized.includes('ulog')) return 'us';
    if (normalized.includes('tlog') || normalized.includes('dataflash')) return 'ms';
    return 'unknown';
  }
  return 'unknown';
}

interface SampleTimeInfo {
  field: string;
  rawTime: number;
  unit: TimestampUnit;
  timeMs: number | null;
  /** Comparable time value: milliseconds when unit is known, raw value when unknown. */
  axisTime: number;
}

function extractSampleTime(
  fields: Record<string, unknown>,
  preferredTimeField?: string,
  format?: string,
  explicitUnit?: TimestampUnit,
): SampleTimeInfo | null {
  if (preferredTimeField) {
    const raw = fields[preferredTimeField];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const unit = resolveTimestampUnit(preferredTimeField, format, explicitUnit);
      const timeMs = unit === 'us' ? raw / 1000 : unit === 'ms' ? raw : null;
      return {
        field: preferredTimeField,
        rawTime: raw,
        unit,
        timeMs,
        axisTime: timeMs ?? raw,
      };
    }
    return null;
  }

  for (let i = 0; i < DEFAULT_TIME_FIELDS.length; i++) {
    const candidate = DEFAULT_TIME_FIELDS[i]!;
    const raw = fields[candidate];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const unit = resolveTimestampUnit(candidate, format, explicitUnit);
      const timeMs = unit === 'us' ? raw / 1000 : unit === 'ms' ? raw : null;
      return {
        field: candidate,
        rawTime: raw,
        unit,
        timeMs,
        axisTime: timeMs ?? raw,
      };
    }
  }
  return null;
}

function combineUnits(current: TimestampUnit | null, next: TimestampUnit): TimestampUnit {
  if (current === null) return next;
  if (current === next) return current;
  if (current === 'unknown' || next === 'unknown') return 'unknown';
  // Mixed known units ('us' and 'ms') are normalized to 'ms' when computing minTimeMs/maxTimeMs.
  return 'ms';
}

/**
 * Computes a streaming-friendly index over log samples without cloning the full array.
 * Tracks per-message-type counts, field lists, numeric min/max/units metadata,
 * and global time bounds in milliseconds (when timestamp units are known).
 */
export function buildLogWindowIndex(
  samples: Iterable<LogWindowSample>,
  opts: LogWindowIndexOptions = {},
): LogWindowIndex {
  const messageTypes: Record<string, LogMessageIndexEntry> = Object.create(null) as Record<string, LogMessageIndexEntry>;
  const fieldSets = new Map<string, Set<string>>();
  const globalUnits: Record<string, string> = Object.create(null) as Record<string, string>;

  let totalSamples = 0;
  let validSamples = 0;
  let malformedSamples = 0;
  let globalTimeField: string | null = null;
  let globalTimeUnit: TimestampUnit | null = null;
  let globalMinTimeMs = Infinity;
  let globalMaxTimeMs = -Infinity;

  for (const sample of samples) {
    totalSamples++;
    if (!isRecord(sample) || !isRecord(sample.fields)) {
      malformedSamples++;
      continue;
    }

    validSamples++;
    const msgType = getMessageType(sample);
    let entry = messageTypes[msgType];
    if (!entry) {
      entry = {
        messageType: msgType,
        count: 0,
        fields: [],
        fieldStats: Object.create(null) as Record<string, LogFieldStats>,
        timeField: null,
        timestampUnit: 'unknown',
        minTimeMs: null,
        maxTimeMs: null,
      };
      messageTypes[msgType] = entry;
      fieldSets.set(msgType, new Set());
    }
    entry.count++;

    const fields = sample.fields;
    const fieldSet = fieldSets.get(msgType)!;
    for (const key in fields) {
      if (!Object.prototype.hasOwnProperty.call(fields, key)) continue;
      const value = fields[key];
      let stat = entry.fieldStats[key];
      if (!stat) {
        const unit = resolveUnitFromMap(key, opts.units);
        stat = {
          name: key,
          type: typeof value === 'number' ? 'number' : 'string',
          count: 0,
          numericCount: 0,
          min: null,
          max: null,
          unit,
        };
        entry.fieldStats[key] = stat;
        fieldSet.add(key);
        entry.fields.push(key);
        if (globalUnits[key] === undefined) {
          globalUnits[key] = unit;
        }
      }

      stat.count++;
      if (typeof value === 'number' && Number.isFinite(value)) {
        if (stat.type === 'string') stat.type = 'mixed';
        stat.numericCount++;
        if (stat.min === null || value < stat.min) stat.min = value;
        if (stat.max === null || value > stat.max) stat.max = value;
      } else if (typeof value === 'string') {
        if (stat.type === 'number') stat.type = 'mixed';
      }
    }

    const tInfo = extractSampleTime(fields, opts.timeField, opts.format, opts.timestampUnit);
    if (tInfo) {
      if (entry.timeField === null) {
        entry.timeField = tInfo.field;
        entry.timestampUnit = tInfo.unit;
      } else {
        entry.timestampUnit = combineUnits(entry.timestampUnit, tInfo.unit);
      }

      if (globalTimeField === null) {
        globalTimeField = tInfo.field;
      }
      globalTimeUnit = combineUnits(globalTimeUnit, tInfo.unit);

      if (tInfo.timeMs !== null) {
        if (entry.minTimeMs === null || tInfo.timeMs < entry.minTimeMs) entry.minTimeMs = tInfo.timeMs;
        if (entry.maxTimeMs === null || tInfo.timeMs > entry.maxTimeMs) entry.maxTimeMs = tInfo.timeMs;
        if (tInfo.timeMs < globalMinTimeMs) globalMinTimeMs = tInfo.timeMs;
        if (tInfo.timeMs > globalMaxTimeMs) globalMaxTimeMs = tInfo.timeMs;
      }
    }
  }

  const finalUnits: Record<string, string> = {};
  for (const key in globalUnits) {
    if (Object.prototype.hasOwnProperty.call(globalUnits, key)) {
      finalUnits[key] = globalUnits[key]!;
    }
  }

  const plainMessageTypes: Record<string, LogMessageIndexEntry> = {};
  const messageTypeList = Object.keys(messageTypes).sort();
  for (let i = 0; i < messageTypeList.length; i++) {
    const k = messageTypeList[i]!;
    const entry = messageTypes[k]!;
    const plainStats: Record<string, LogFieldStats> = {};
    for (let j = 0; j < entry.fields.length; j++) {
      const f = entry.fields[j]!;
      plainStats[f] = entry.fieldStats[f]!;
    }
    plainMessageTypes[k] = { ...entry, fieldStats: plainStats };
  }

  const hasTimeBounds = Number.isFinite(globalMinTimeMs) && Number.isFinite(globalMaxTimeMs);
  return {
    totalSamples,
    validSamples,
    malformedSamples,
    messageTypes: plainMessageTypes,
    messageTypeList,
    timeField: globalTimeField,
    timestampUnit: globalTimeUnit ?? 'unknown',
    minTimeMs: hasTimeBounds ? globalMinTimeMs : null,
    maxTimeMs: hasTimeBounds ? globalMaxTimeMs : null,
    durationMs: hasTimeBounds ? globalMaxTimeMs - globalMinTimeMs : null,
    units: finalUnits,
  };
}

function buildPoint(
  index: number,
  time: number,
  messageType: string,
  fields: Record<string, unknown>,
  requestedFields: readonly string[],
): LogWindowPoint {
  const values: Record<string, number | null> = {};
  for (let i = 0; i < requestedFields.length; i++) {
    const key = requestedFields[i]!;
    const raw = fields[key];
    values[key] = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  }
  return { index, time, messageType, values };
}

interface BucketTracker {
  first: LogWindowPoint;
  last: LogWindowPoint;
  minByField: Array<LogWindowPoint | null>;
  maxByField: Array<LogWindowPoint | null>;
  minValByField: number[];
  maxValByField: number[];
}

function createBucketTracker(point: LogWindowPoint, fields: readonly string[]): BucketTracker {
  const minByField: Array<LogWindowPoint | null> = new Array(fields.length).fill(null);
  const maxByField: Array<LogWindowPoint | null> = new Array(fields.length).fill(null);
  const minValByField: number[] = new Array(fields.length).fill(Infinity);
  const maxValByField: number[] = new Array(fields.length).fill(-Infinity);
  for (let i = 0; i < fields.length; i++) {
    const v = point.values[fields[i]!];
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      minByField[i] = point;
      maxByField[i] = point;
      minValByField[i] = v;
      maxValByField[i] = v;
    }
  }
  return { first: point, last: point, minByField, maxByField, minValByField, maxValByField };
}

function updateBucketTracker(tracker: BucketTracker, point: LogWindowPoint, fields: readonly string[]): void {
  tracker.last = point;
  for (let i = 0; i < fields.length; i++) {
    const v = point.values[fields[i]!];
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    if (v < tracker.minValByField[i]!) {
      tracker.minValByField[i] = v;
      tracker.minByField[i] = point;
    }
    if (v > tracker.maxValByField[i]!) {
      tracker.maxValByField[i] = v;
      tracker.maxByField[i] = point;
    }
  }
}

function flushBucketTracker(tracker: BucketTracker, out: LogWindowPoint[]): void {
  const picked: LogWindowPoint[] = [tracker.first, tracker.last];
  for (let i = 0; i < tracker.minByField.length; i++) {
    const mn = tracker.minByField[i];
    const mx = tracker.maxByField[i];
    if (mn) picked.push(mn);
    if (mx) picked.push(mx);
  }
  // Preserve exact stream order and deduplicate shared sample indices.
  picked.sort((a, b) => a.index - b.index);
  let lastIndex = -1;
  for (let i = 0; i < picked.length; i++) {
    const pt = picked[i]!;
    if (pt.index !== lastIndex) {
      out.push(pt);
      lastIndex = pt.index;
    }
  }
}

/**
 * Filters samples by [startTime, endTime], optional messageType, and requested fields[],
 * and downsamples large series using peak-preserving min/max bucket envelopes.
 *
 * Each bucket preserves its first, per-field min, per-field max, and last sample in
 * exact original order (never dropping spikes or glitches).
 *
 * Time filtering and returned `point.time` values are in milliseconds when the timestamp
 * unit is `'us'` or `'ms'`, and raw numeric units when `'unknown'`.
 */
export function queryLogWindow(
  samples: Iterable<LogWindowSample>,
  query: LogWindowQuery,
): LogWindowResult {
  const fields = [...new Set(query.fields.filter((f) => typeof f === 'string' && f.length > 0))];
  const units: Record<string, string> = {};
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]!;
    units[f] = resolveUnitFromMap(f, query.units);
  }

  if (query.maxBuckets !== undefined && (!Number.isInteger(query.maxBuckets) || query.maxBuckets <= 0)) {
    throw new Error('maxBuckets must be a positive integer');
  }
  if (query.maxPoints !== undefined && (!Number.isInteger(query.maxPoints) || query.maxPoints <= 0)) {
    throw new Error('maxPoints must be a positive integer');
  }

  const startTime =
    query.startTime !== undefined && Number.isFinite(query.startTime) ? query.startTime : undefined;
  const endTime =
    query.endTime !== undefined && Number.isFinite(query.endTime) ? query.endTime : undefined;

  if (fields.length === 0 || (startTime !== undefined && endTime !== undefined && startTime > endTime)) {
    return {
      points: [],
      totalInWindow: 0,
      returnedCount: 0,
      downsampled: false,
      minTime: null,
      maxTime: null,
      timestampUnit: query.timestampUnit ?? 'unknown',
      units,
    };
  }

  const maxPointsPerBucket = 2 + 2 * fields.length;
  const maxBuckets =
    query.maxBuckets !== undefined
      ? query.maxBuckets
      : query.maxPoints !== undefined
        ? Math.max(1, Math.floor(query.maxPoints / maxPointsPerBucket))
        : DEFAULT_MAX_BUCKETS;
  const downsampleThreshold =
    query.maxPoints !== undefined ? query.maxPoints : maxBuckets * maxPointsPerBucket;

  // Fast O(1)-extra-memory two-pass path for arrays (handles 100k–1M+ samples without buffering).
  if (Array.isArray(samples)) {
    let totalInWindow = 0;
    let minTime = Infinity;
    let maxTime = -Infinity;
    let detectedUnit: TimestampUnit | null = null;

    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      if (!isRecord(sample) || !isRecord(sample.fields)) continue;
      if (query.messageType !== undefined && getMessageType(sample) !== query.messageType) continue;
      const tInfo = extractSampleTime(sample.fields, query.timeField, query.format, query.timestampUnit);
      if (!tInfo) continue;
      const t = tInfo.axisTime;
      if (startTime !== undefined && t < startTime) continue;
      if (endTime !== undefined && t > endTime) continue;
      totalInWindow++;
      if (t < minTime) minTime = t;
      if (t > maxTime) maxTime = t;
      detectedUnit = combineUnits(detectedUnit, tInfo.unit);
    }

    if (totalInWindow === 0) {
      return {
        points: [],
        totalInWindow: 0,
        returnedCount: 0,
        downsampled: false,
        minTime: null,
        maxTime: null,
        timestampUnit: detectedUnit ?? query.timestampUnit ?? 'unknown',
        units,
      };
    }

    const shouldDownsample = totalInWindow > downsampleThreshold;
    const points: LogWindowPoint[] = [];

    if (!shouldDownsample) {
      for (let i = 0; i < samples.length; i++) {
        const sample = samples[i];
        if (!isRecord(sample) || !isRecord(sample.fields)) continue;
        const msgType = getMessageType(sample);
        if (query.messageType !== undefined && msgType !== query.messageType) continue;
        const tInfo = extractSampleTime(sample.fields, query.timeField, query.format, query.timestampUnit);
        if (!tInfo) continue;
        const t = tInfo.axisTime;
        if (startTime !== undefined && t < startTime) continue;
        if (endTime !== undefined && t > endTime) continue;
        points.push(buildPoint(i, t, msgType, sample.fields, fields));
      }
    } else {
      const bucketSize = Math.ceil(totalInWindow / maxBuckets);
      let seenInWindow = 0;
      let currentBucketId = -1;
      let tracker: BucketTracker | null = null;

      for (let i = 0; i < samples.length; i++) {
        const sample = samples[i];
        if (!isRecord(sample) || !isRecord(sample.fields)) continue;
        const msgType = getMessageType(sample);
        if (query.messageType !== undefined && msgType !== query.messageType) continue;
        const tInfo = extractSampleTime(sample.fields, query.timeField, query.format, query.timestampUnit);
        if (!tInfo) continue;
        const t = tInfo.axisTime;
        if (startTime !== undefined && t < startTime) continue;
        if (endTime !== undefined && t > endTime) continue;

        const bucketId = Math.floor(seenInWindow / bucketSize);
        seenInWindow++;
        const pt = buildPoint(i, t, msgType, sample.fields, fields);
        if (bucketId !== currentBucketId) {
          if (tracker) flushBucketTracker(tracker, points);
          currentBucketId = bucketId;
          tracker = createBucketTracker(pt, fields);
        } else {
          updateBucketTracker(tracker!, pt, fields);
        }
      }
      if (tracker) flushBucketTracker(tracker, points);
    }

    return {
      points,
      totalInWindow,
      returnedCount: points.length,
      downsampled: shouldDownsample,
      minTime: Number.isFinite(minTime) ? minTime : null,
      maxTime: Number.isFinite(maxTime) ? maxTime : null,
      timestampUnit: detectedUnit ?? 'unknown',
      units,
    };
  }

  // Generic single-pass fallback for non-array Iterables.
  const collected: LogWindowPoint[] = [];
  let minTime = Infinity;
  let maxTime = -Infinity;
  let detectedUnit: TimestampUnit | null = null;
  let idx = 0;
  for (const sample of samples) {
    const i = idx++;
    if (!isRecord(sample) || !isRecord(sample.fields)) continue;
    const msgType = getMessageType(sample);
    if (query.messageType !== undefined && msgType !== query.messageType) continue;
    const tInfo = extractSampleTime(sample.fields, query.timeField, query.format, query.timestampUnit);
    if (!tInfo) continue;
    const t = tInfo.axisTime;
    if (startTime !== undefined && t < startTime) continue;
    if (endTime !== undefined && t > endTime) continue;
    if (t < minTime) minTime = t;
    if (t > maxTime) maxTime = t;
    detectedUnit = combineUnits(detectedUnit, tInfo.unit);
    collected.push(buildPoint(i, t, msgType, sample.fields, fields));
  }

  const totalInWindow = collected.length;
  if (totalInWindow === 0) {
    return {
      points: [],
      totalInWindow: 0,
      returnedCount: 0,
      downsampled: false,
      minTime: null,
      maxTime: null,
      timestampUnit: detectedUnit ?? query.timestampUnit ?? 'unknown',
      units,
    };
  }

  if (totalInWindow <= downsampleThreshold) {
    return {
      points: collected,
      totalInWindow,
      returnedCount: collected.length,
      downsampled: false,
      minTime: Number.isFinite(minTime) ? minTime : null,
      maxTime: Number.isFinite(maxTime) ? maxTime : null,
      timestampUnit: detectedUnit ?? 'unknown',
      units,
    };
  }

  const bucketSize = Math.ceil(totalInWindow / maxBuckets);
  const points: LogWindowPoint[] = [];
  for (let start = 0; start < collected.length; start += bucketSize) {
    const end = Math.min(collected.length, start + bucketSize);
    const tracker = createBucketTracker(collected[start]!, fields);
    for (let j = start + 1; j < end; j++) {
      updateBucketTracker(tracker, collected[j]!, fields);
    }
    flushBucketTracker(tracker, points);
  }

  return {
    points,
    totalInWindow,
    returnedCount: points.length,
    downsampled: true,
    minTime: Number.isFinite(minTime) ? minTime : null,
    maxTime: Number.isFinite(maxTime) ? maxTime : null,
    timestampUnit: detectedUnit ?? 'unknown',
    units,
  };
}

/**
 * Bounded pagination over raw log messages with exact `totalCount` and `hasMore`.
 * Never silently truncates rows past a hardcoded slice limit.
 */
export function paginateLogMessages<T extends LogWindowSample>(
  samples: Iterable<T>,
  options: LogPaginationOptions = {},
): LogPaginationResult<T> {
  const rawOffset = options.offset ?? 0;
  const rawLimit = options.limit ?? DEFAULT_PAGE_LIMIT;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.floor(rawLimit)))
    : DEFAULT_PAGE_LIMIT;
  const startTime =
    options.startTime !== undefined && Number.isFinite(options.startTime) ? options.startTime : null;
  const endTime =
    options.endTime !== undefined && Number.isFinite(options.endTime) ? options.endTime : null;
  const filterMsgType =
    options.messageType !== undefined && options.messageType.length > 0 ? options.messageType : null;

  const items: PaginatedLogMessage<T>[] = [];
  let totalCount = 0;
  let index = 0;

  for (const sample of samples) {
    const currentIndex = index++;
    if (!isRecord(sample) || !isRecord(sample.fields)) continue;
    const msgType = getMessageType(sample);
    if (filterMsgType !== null && msgType !== filterMsgType) continue;

    const tInfo = extractSampleTime(sample.fields, options.timeField, options.format, options.timestampUnit);
    if (startTime !== null || endTime !== null) {
      if (!tInfo) continue;
      if (startTime !== null && tInfo.axisTime < startTime) continue;
      if (endTime !== null && tInfo.axisTime > endTime) continue;
    }

    if (totalCount >= offset && items.length < limit) {
      items.push({
        index: currentIndex,
        messageType: msgType,
        timeMs: tInfo ? tInfo.timeMs : null,
        rawTime: tInfo ? tInfo.rawTime : null,
        timestampUnit: tInfo ? tInfo.unit : 'unknown',
        sample,
      });
    }
    totalCount++;
  }

  return {
    items,
    offset,
    limit,
    totalCount,
    returnedCount: items.length,
    hasMore: offset + items.length < totalCount,
    messageType: filterMsgType,
    startTime,
    endTime,
  };
}
