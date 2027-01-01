// Native H.264 playback helpers: decide between the MSE remux pipeline and the
// MJPEG fallback, keep the player near the live edge, and describe failures.
// Pure: the support predicate is injected so tests run without MediaSource.

const H264_MIMES = [
  'video/mp4; codecs="avc1.640028"', // High 4.0
  'video/mp4; codecs="avc1.4D4028"', // Main 4.0
  'video/mp4; codecs="avc1.42E01E"', // Baseline 3.0
] as const;

export type VideoPipelineKind = 'mse-h264' | 'mjpeg';

export function pickH264Mime(isTypeSupported: (mime: string) => boolean): string | null {
  for (const mime of H264_MIMES) if (isTypeSupported(mime)) return mime;
  return null;
}

export interface RemuxAttempt {
  status: number;
  codecHeader: string | null;
  h264Mime: string | null;
}

/** True only when the remux endpoint answered OK, advertises H.264 and the browser can decode it. */
export function shouldAttemptRemux(attempt: RemuxAttempt): boolean {
  return attempt.status === 200 && attempt.codecHeader === 'h264' && attempt.h264Mime !== null;
}

/** Segment interval fed to the SourceBuffer (ms). */
export const MSE_TIMESTSLICE_MS = 1000;

/** Target seconds behind the live edge before a low-latency seek fires. */
export const MSE_LIVE_EDGE_MAX_MS = 250;

/**
 * Returns the seek target when playback fell further behind the buffered live
 * edge than the low-latency budget allows, else null (keep playing).
 */
export function liveEdgeSeek(bufferedEndSec: number, currentSec: number, maxLagMs = MSE_LIVE_EDGE_MAX_MS): number | null {
  if (!Number.isFinite(bufferedEndSec) || !Number.isFinite(currentSec) || bufferedEndSec <= currentSec) return null;
  const lagMs = (bufferedEndSec - currentSec) * 1000;
  if (lagMs <= maxLagMs) return null;
  return Math.max(0, bufferedEndSec - 0.1);
}

/** Browser-side H.264 decode failure taxonomy for user-visible messages. */
export function describeMseError(err: unknown): string {
  const name = err instanceof Error ? err.message : String(err);
  if (/append|decode/i.test(name)) return 'H.264 decode failed on this stream; falling back to the MJPEG pipeline is recommended.';
  if (/quota/i.test(name)) return 'Decoder buffer quota exceeded; the stream bitrate may be too high for this device.';
  if (/ended|network|source/i.test(name)) return 'Video stream ended; reconnect to resume.';
  return 'Video stream error: ' + name;
}
