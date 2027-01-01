// Pure radix-2 FFT plus vibration analysis. Unsuitable data yields explicit
// reasons instead of a fabricated spectrum.

export interface FftResult {
  real: number[];
  imag: number[];
  magnitude: number[];
}

export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

export function nextPowerOfTwo(n: number): number {
  if (!Number.isFinite(n) || n <= 1) return 1;
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** Iterative radix-2 Cooley-Tukey FFT. Input length must be a power of two. */
export function fft(realInput: readonly number[], imagInput?: readonly number[]): FftResult {
  const n = realInput.length;
  if (!isPowerOfTwo(n)) throw new Error(`FFT length must be a power of two, got ${n}`);
  const re = [...realInput];
  const im = imagInput ? [...imagInput] : new Array<number>(n).fill(0);
  if (im.length !== n) throw new Error('Real and imaginary inputs must have the same length');
  if (!re.every(Number.isFinite) || !im.every(Number.isFinite)) throw new Error('FFT input must be finite');

  // Bit-reversal permutation.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang), wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1, wIm = 0;
      for (let j = 0; j < len / 2; j++) {
        const uRe = re[i + j]!, uIm = im[i + j]!;
        const vRe = re[i + j + len / 2]! * wRe - im[i + j + len / 2]! * wIm;
        const vIm = re[i + j + len / 2]! * wIm + im[i + j + len / 2]! * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + len / 2] = uRe - vRe;
        im[i + j + len / 2] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
  return { real: re, imag: im, magnitude: re.map((v, i) => Math.hypot(v, im[i]!)) };
}

export type FftWindowKind = 'hann' | 'hamming' | 'blackman' | 'rectangular';

export const FFT_WINDOWS: readonly FftWindowKind[] = ['hann', 'hamming', 'blackman', 'rectangular'];

export function hannWindow(n: number): number[] {
  if (!Number.isInteger(n) || n <= 0) throw new Error('Window length must be a positive integer');
  if (n === 1) return [1];
  return Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
}

export function windowValues(kind: FftWindowKind, n: number): number[] {
  if (!Number.isInteger(n) || n <= 0) throw new Error('Window length must be a positive integer');
  if (n === 1) return [1];
  if (kind === 'hann') return hannWindow(n);
  if (kind === 'rectangular') return new Array<number>(n).fill(1);
  return Array.from({ length: n }, (_, i) => {
    const phase = (2 * Math.PI * i) / (n - 1);
    const value = kind === 'hamming'
      ? 0.54 - 0.46 * Math.cos(phase)
      : 0.42 - 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
    return Math.min(1, Math.max(0, value));
  });
}

export interface DtStats {
  meanDtMs: number;
  stdDtMs: number;
  maxGapMs: number;
  count: number;
}

export function dtStatsFromTimestamps(tMs: readonly number[]): DtStats {
  if (tMs.length < 2) throw new Error('At least two timestamps are required');
  const dts: number[] = [];
  for (let i = 1; i < tMs.length; i++) dts.push(tMs[i]! - tMs[i - 1]!);
  if (dts.some((d) => !Number.isFinite(d) || d <= 0)) throw new Error('Timestamps must be finite and strictly increasing');
  const mean = dts.reduce((s, v) => s + v, 0) / dts.length;
  const variance = dts.reduce((s, v) => s + (v - mean) ** 2, 0) / dts.length;
  return { meanDtMs: mean, stdDtMs: Math.sqrt(variance), maxGapMs: Math.max(...dts), count: dts.length };
}

export type UnsuitableReason =
  | 'invalid-sample-rate'
  | 'too-few-samples'
  | 'non-finite-sample'
  | 'zero-variance'
  | 'uneven-timestamps'
  | 'sample-rate-too-low';

export interface FreqPeak {
  freqHz: number;
  amplitude: number;
  bin: number;
}

export interface VibrationAnalysis {
  suitable: boolean;
  reasons: UnsuitableReason[];
  sampleRateHz: number;
  binHz: number | null;
  fftSize: number | null;
  peaks: FreqPeak[];
  spectrum: { freqsHz: number[]; magnitudes: number[] } | null;
}

export interface VibrationOptions {
  sampleRateHz: number;
  dtStats?: DtStats | null;
  minFreqHz?: number;
  maxFreqHz?: number;
  topN?: number;
  minSamples?: number;
  maxUnevenCv?: number;
  /** Tapering window applied before the FFT (default hann). */
  window?: FftWindowKind;
}

export const DEFAULT_MIN_SAMPLES = 16;

/**
 * Convert a raw log timestamp field value to milliseconds.
 * - `TimeUS` and `timestamp_us` are always microseconds.
 * - `timestamp` is microseconds in PX4 ULog (per ULog spec), milliseconds in TLog/unknown.
 * - `time_boot_ms` is always milliseconds.
 */
export function logTimestampToMs(
  fieldName: string,
  value: number,
  format?: string | null,
): number {
  if (!Number.isFinite(value)) return NaN;
  if (fieldName === 'TimeUS' || fieldName === 'timestamp_us') return value / 1000;
  if (fieldName === 'timestamp' && (format ?? '').toLowerCase().includes('ulog')) return value / 1000;
  return value;
}

/**
 * Safe dt statistics from timestamps in ms, ignoring non-positive or non-finite
 * deltas rather than throwing on duplicate timestamps in real logs.
 */
export function safeDtStatsFromTimestamps(tMs: readonly number[]): DtStats | null {
  if (tMs.length < 2) return null;
  let sum = 0;
  let maxGapMs = 0;
  let count = 0;
  for (let i = 1; i < tMs.length; i++) {
    const dt = tMs[i]! - tMs[i - 1]!;
    if (!Number.isFinite(dt) || dt <= 0) continue;
    sum += dt;
    if (dt > maxGapMs) maxGapMs = dt;
    count++;
  }
  if (!count || !(sum > 0)) return null;
  const meanDtMs = sum / count;
  let sqSum = 0;
  for (let i = 1; i < tMs.length; i++) {
    const dt = tMs[i]! - tMs[i - 1]!;
    if (!Number.isFinite(dt) || dt <= 0) continue;
    sqSum += (dt - meanDtMs) ** 2;
  }
  return { meanDtMs, stdDtMs: Math.sqrt(sqSum / count), maxGapMs, count };
}

/** Mean sample rate in Hz derived from timestamps in milliseconds. */
export function sampleRateHzFromTimestamps(tMs: readonly number[]): number | null {
  const stats = safeDtStatsFromTimestamps(tMs);
  if (!stats || !(stats.meanDtMs > 0)) return null;
  return 1000 / stats.meanDtMs;
}

export function analyzeVibration(samples: readonly number[], opts: VibrationOptions): VibrationAnalysis {
  const reasons: UnsuitableReason[] = [];
  const fs = opts.sampleRateHz;
  const minSamples = opts.minSamples ?? DEFAULT_MIN_SAMPLES;
  const minFreq = opts.minFreqHz ?? 1;
  const maxFreq = opts.maxFreqHz ?? fs / 2;
  const topN = opts.topN ?? 5;

  if (!Number.isFinite(fs) || fs <= 0) reasons.push('invalid-sample-rate');
  if (samples.length < minSamples) reasons.push('too-few-samples');
  if (samples.some((v) => !Number.isFinite(v))) reasons.push('non-finite-sample');
  if (Number.isFinite(fs) && fs > 0 && maxFreq > fs / 2) reasons.push('sample-rate-too-low');
  if (opts.dtStats && opts.dtStats.meanDtMs > 0) {
    const cv = opts.dtStats.stdDtMs / opts.dtStats.meanDtMs;
    if (cv > (opts.maxUnevenCv ?? 0.2)) reasons.push('uneven-timestamps');
  }
  if (samples.length >= 2 && samples.every(Number.isFinite)) {
    const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
    const variance = samples.reduce((s, v) => s + (v - mean) ** 2, 0) / samples.length;
    if (variance <= 0) reasons.push('zero-variance');
  }

  const base = { sampleRateHz: fs, binHz: null, fftSize: null, peaks: [] as FreqPeak[], spectrum: null };
  if (reasons.length) return { suitable: false, reasons, ...base };

  const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
  const window = windowValues(opts.window ?? 'hann', samples.length);
  const windowSum = window.reduce((s, v) => s + v, 0);
  const fftSize = nextPowerOfTwo(samples.length);
  const re = new Array<number>(fftSize).fill(0);
  for (let i = 0; i < samples.length; i++) re[i] = (samples[i]! - mean) * window[i]!;
  const { magnitude } = fft(re);
  const binHz = fs / fftSize;
  const half = fftSize / 2;
  const freqsHz = Array.from({ length: half + 1 }, (_, k) => k * binHz);
  const magnitudes = magnitude.slice(0, half + 1).map((m) => (2 * m) / windowSum);

  const candidates: FreqPeak[] = [];
  for (let k = 1; k < half; k++) {
    const f = freqsHz[k]!;
    if (f < minFreq || f > maxFreq) continue;
    const mag = magnitudes[k]!;
    if (mag >= magnitudes[k - 1]! && mag >= magnitudes[k + 1]! && mag > 0)
      candidates.push({ freqHz: f, amplitude: mag, bin: k });
  }
  candidates.sort((a, b) => b.amplitude - a.amplitude);
  const peaks: FreqPeak[] = [];
  for (const c of candidates) {
    if (peaks.some((p) => Math.abs(p.bin - c.bin) < 3)) continue;
    peaks.push(c);
    if (peaks.length >= topN) break;
  }
  peaks.sort((a, b) => b.amplitude - a.amplitude);

  return {
    suitable: true,
    reasons: [],
    sampleRateHz: fs,
    binHz,
    fftSize,
    peaks,
    spectrum: { freqsHz, magnitudes },
  };
}

export interface SpectrogramFrame {
  /** Center timestamp of the analysis window, milliseconds. */
  tMs: number;
  /** Linear magnitudes for bins 0..N/2 of this frame. */
  magnitudes: number[];
}

export interface SpectrogramResult {
  freqsHz: number[];
  binHz: number;
  windowSize: number;
  hopSamples: number;
  frames: SpectrogramFrame[];
}

/**
 * STFT spectrogram: fixed power-of-two window with 50% overlap, per-frame mean
 * removal and the same taper family as the single-shot spectrum. Throws when
 * fewer than two windows fit, rather than returning a fabricated image.
 */
export function buildSpectrogram(
  samples: readonly number[],
  tMs: readonly number[],
  opts: { sampleRateHz: number; windowSize?: number; window?: FftWindowKind; maxFreqHz?: number },
): SpectrogramResult {
  const fs = opts.sampleRateHz;
  if (!Number.isFinite(fs) || fs <= 0) throw new Error('Invalid sample rate for spectrogram');
  if (samples.length !== tMs.length) throw new Error('Samples and timestamps must have equal length');
  const requested = opts.windowSize ?? 256;
  const windowSize = Math.max(64, Math.min(1024, nextPowerOfTwo(requested)));
  if (samples.length < windowSize) throw new Error(`Need at least ${windowSize} samples for a spectrogram`);
  const hop = windowSize / 2;
  const win = windowValues(opts.window ?? 'hann', windowSize);
  const binHz = fs / windowSize;
  const maxFreq = opts.maxFreqHz ?? fs / 2;
  const maxBin = Math.min(windowSize / 2, Math.max(1, Math.floor(maxFreq / binHz)));
  const freqsHz = Array.from({ length: maxBin + 1 }, (_, k) => k * binHz);
  const frames: SpectrogramFrame[] = [];
  for (let start = 0; start + windowSize <= samples.length; start += hop) {
    const slice = samples.slice(start, start + windowSize);
    if (slice.some((v) => !Number.isFinite(v))) continue;
    const mean = slice.reduce((s, v) => s + v, 0) / windowSize;
    const re = new Array<number>(windowSize).fill(0);
    for (let i = 0; i < windowSize; i++) re[i] = (slice[i]! - mean) * win[i]!;
    const { magnitude } = fft(re);
    frames.push({ tMs: tMs[start + hop]!, magnitudes: magnitude.slice(0, maxBin + 1) });
  }
  if (frames.length < 2) throw new Error('Not enough samples for a second spectrogram frame');
  return { freqsHz, binHz, windowSize, hopSamples: hop, frames };
}

/** Decibel conversion with a floor to keep silent bins finite. */
export function toDecibels(magnitudes: readonly number[], floorDb = -100): number[] {
  return magnitudes.map((m) => Math.max(floorDb, 20 * Math.log10(Math.max(m, 1e-10))));
}

