// Video buffering profiles from the lowLatency preference plus backend
// pipeline info. Unknown pipelines stay explicitly unknown; a preference
// alone never counts as achieved low latency.

export type BufferingProfileName = 'low-latency' | 'balanced' | 'unknown';

export interface PipelineInfo {
  /** Backend pipeline identifier, e.g. 'gst-webrtc', 'ffmpeg-hls'. null/undefined = unknown. */
  pipeline: string | null;
  codec?: string | null;
  bufferMsHint?: number | null;
}

export interface DecoderSettings {
  lowLatencyMode: boolean;
  maxBufferMs: number | null;
  description: string;
}

export interface BufferingProfile {
  profile: BufferingProfileName;
  known: boolean;
  bufferMs: number | null;
  /** True only when a measurement at/below the threshold backs a known pipeline. */
  achievedLowLatency: boolean;
  decoder: DecoderSettings;
  reason: string;
}

export const LOW_LATENCY_MAX_BUFFER_MS = 250;
export const BALANCED_MIN_BUFFER_MS = 251;
export const BALANCED_MAX_BUFFER_MS = 2000;
export const MIN_BUFFER_MS = 0;
export const MAX_BUFFER_MS = 10000;
export const LOW_LATENCY_MEASURED_MAX_MS = 250;

const KNOWN_PIPELINES = new Set(['gst-webrtc', 'gst-rtsp', 'ffmpeg-rtsp', 'ffmpeg-udp', 'webrtc', 'rtsp', 'udp']);

export function isKnownPipeline(pipeline: string | null | undefined): boolean {
  return pipeline != null && KNOWN_PIPELINES.has(pipeline.toLowerCase());
}

function validateBufferMs(ms: number): void {
  if (!Number.isFinite(ms) || ms < MIN_BUFFER_MS || ms > MAX_BUFFER_MS)
    throw new Error(`bufferMs must be within ${MIN_BUFFER_MS}-${MAX_BUFFER_MS}, got ${ms}`);
}

export function resolveBufferingProfile(input: {
  lowLatency: boolean;
  pipeline: PipelineInfo;
  measuredLatencyMs?: number | null;
}): BufferingProfile {
  const { pipeline } = input;
  const hint = pipeline.bufferMsHint;
  if (hint != null) validateBufferMs(hint);
  if (input.measuredLatencyMs != null) validateBufferMs(input.measuredLatencyMs);

  if (!isKnownPipeline(pipeline.pipeline)) {
    return {
      profile: 'unknown',
      known: false,
      bufferMs: null,
      achievedLowLatency: false,
      decoder: { lowLatencyMode: false, maxBufferMs: null, description: 'Unknown pipeline; decoder buffering cannot be tuned for low latency.' },
      reason:
        `Pipeline '${pipeline.pipeline ?? 'unknown'}' is not a known low-latency-capable pipeline. ` +
        'Latency behaviour is unknown; no low-latency claim is made.',
    };
  }

  if (input.lowLatency) {
    const bufferMs = hint != null ? Math.min(hint, LOW_LATENCY_MAX_BUFFER_MS) : 120;
    const achieved = input.measuredLatencyMs != null && input.measuredLatencyMs <= LOW_LATENCY_MEASURED_MAX_MS;
    return {
      profile: 'low-latency',
      known: true,
      bufferMs,
      achievedLowLatency: achieved,
      decoder: {
        lowLatencyMode: true,
        maxBufferMs: bufferMs,
        description: 'Prefer latest frame; minimal jitter/decoding buffering.',
      },
      reason: achieved
        ? `Low-latency preference on known pipeline '${pipeline.pipeline}' with a measurement of ${input.measuredLatencyMs} ms.`
        : `Low-latency preference on known pipeline '${pipeline.pipeline}'; achieved latency is unmeasured, so low latency is not claimed.`,
    };
  }

  const bufferMs = hint != null ? Math.max(hint, BALANCED_MIN_BUFFER_MS) : 800;
  const clamped = Math.min(bufferMs, BALANCED_MAX_BUFFER_MS);
  return {
    profile: 'balanced',
    known: true,
    bufferMs: clamped,
    achievedLowLatency: false,
    decoder: {
      lowLatencyMode: false,
      maxBufferMs: clamped,
      description: 'Balanced buffering favouring smoothness over latency.',
    },
    reason: `Balanced preference on known pipeline '${pipeline.pipeline}'.`,
  };
}

export interface LatencyMeasurement {
  streamId: string;
  measuredMs: number;
  capturedAtMs: number;
  method: string;
}

export function recordLatencyMeasurement(input: {
  streamId: string;
  measuredMs: number;
  capturedAtMs: number;
  method?: string;
}): LatencyMeasurement {
  if (!input.streamId.trim()) throw new Error('streamId is required');
  if (!Number.isFinite(input.measuredMs) || input.measuredMs < 0 || input.measuredMs > 60000)
    throw new Error('measuredMs must be within 0-60000');
  if (!Number.isFinite(input.capturedAtMs) || input.capturedAtMs <= 0)
    throw new Error('capturedAtMs must be a positive timestamp');
  return {
    streamId: input.streamId,
    measuredMs: input.measuredMs,
    capturedAtMs: input.capturedAtMs,
    method: input.method?.trim() || 'manual',
  };
}

export interface LatencySummary {
  count: number;
  minMs: number | null;
  maxMs: number | null;
  meanMs: number | null;
  medianMs: number | null;
  p95Ms: number | null;
  lowLatencyAchieved: boolean;
}

function percentile(sorted: readonly number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

export function summarizeMeasurements(records: readonly LatencyMeasurement[]): LatencySummary {
  if (!records.length)
    return { count: 0, minMs: null, maxMs: null, meanMs: null, medianMs: null, p95Ms: null, lowLatencyAchieved: false };
  const values = records.map((r) => r.measuredMs).sort((a, b) => a - b);
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const median = values.length % 2 ? values[(values.length - 1) / 2]! : (values[values.length / 2 - 1]! + values[values.length / 2]!) / 2;
  const p95 = percentile(values, 95);
  return {
    count: values.length,
    minMs: values[0]!,
    maxMs: values[values.length - 1]!,
    meanMs: mean,
    medianMs: median,
    p95Ms: p95,
    lowLatencyAchieved: p95 <= LOW_LATENCY_MEASURED_MAX_MS,
  };
}
