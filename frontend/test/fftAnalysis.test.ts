import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fft,
  hannWindow,
  windowValues,
  analyzeVibration,
  dtStatsFromTimestamps,
  logTimestampToMs,
  sampleRateHzFromTimestamps,
  safeDtStatsFromTimestamps,
} from '../src/planning/fftAnalysis.ts';

test('selectable FFT windows are symmetric and normalized at the ends', () => {
  assert.deepEqual(windowValues('rectangular', 4), [1, 1, 1, 1]);
  for (const kind of ['hann', 'hamming', 'blackman'] as const) {
    const w = windowValues(kind, 8);
    assert.equal(w.length, 8);
    assert.ok(Math.abs(w[0]! - w[7]!) < 1e-12);
    assert.ok(Math.abs(w[1]! - w[6]!) < 1e-12);
    assert.ok(w.every((v) => v >= 0 && v <= 1));
  }
  assert.throws(() => windowValues('hann', 0), /Window length/);
});

test('radix-2 FFT matches known transforms', () => {
  const impulse = fft([1, 0, 0, 0]);
  assert.deepEqual(impulse.magnitude, [1, 1, 1, 1]);
  const dc = fft([1, 1, 1, 1]);
  assert.ok(Math.abs(dc.magnitude[0]! - 4) < 1e-9);
  assert.ok(Math.abs(dc.magnitude[1]!) < 1e-9);
  const cos = fft([1, 0, -1, 0]);
  assert.ok(Math.abs(cos.magnitude[1]! - 2) < 1e-9);
  assert.throws(() => fft([1, 2, 3]), /power of two/);
  assert.equal(hannWindow(4).length, 4);
  assert.ok(Math.abs(hannWindow(5)[2]! - 1) < 1e-9);
});

test('vibration analysis finds a sine peak at the right frequency', () => {
  const fs = 256;
  const n = 256;
  const samples = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 32 * i) / fs));
  const result = analyzeVibration(samples, { sampleRateHz: fs, minFreqHz: 1, maxFreqHz: 100 });
  assert.equal(result.suitable, true);
  assert.ok(result.peaks.length >= 1);
  assert.ok(Math.abs(result.peaks[0]!.freqHz - 32) <= 1, `peak ${result.peaks[0]!.freqHz}`);
  assert.ok(result.peaks[0]!.amplitude > 0.8 && result.peaks[0]!.amplitude < 1.2);
});

test('unsuitable data yields explicit reasons, no spectrum', () => {
  const flat = analyzeVibration(new Array(64).fill(3), { sampleRateHz: 200 });
  assert.equal(flat.suitable, false);
  assert.ok(flat.reasons.includes('zero-variance'));
  assert.equal(flat.spectrum, null);

  const few = analyzeVibration([1, 2, 3], { sampleRateHz: 200 });
  assert.ok(few.reasons.includes('too-few-samples'));

  const nan = analyzeVibration([...new Array(63).fill(0), NaN], { sampleRateHz: 200 });
  assert.ok(nan.reasons.includes('non-finite-sample'));

  const lowFs = analyzeVibration(new Array(64).fill(0).map((_, i) => Math.sin(i)), { sampleRateHz: 40, maxFreqHz: 100 });
  assert.ok(lowFs.reasons.includes('sample-rate-too-low'));

  const uneven = analyzeVibration(Array.from({ length: 64 }, (_, i) => Math.sin(i / 3)), {
    sampleRateHz: 200,
    dtStats: { meanDtMs: 10, stdDtMs: 9, maxGapMs: 50, count: 63 },
  });
  assert.ok(uneven.reasons.includes('uneven-timestamps'));

  assert.equal(analyzeVibration(new Array(64).fill(1), { sampleRateHz: 0 }).reasons.includes('invalid-sample-rate'), true);
});

test('dt stats from timestamps', () => {
  const s = dtStatsFromTimestamps([0, 10, 20, 30]);
  assert.equal(s.meanDtMs, 10);
  assert.equal(s.stdDtMs, 0);
  assert.equal(s.maxGapMs, 10);
  assert.throws(() => dtStatsFromTimestamps([0, 0]), /strictly increasing/);
});

test('logTimestampToMs converts ULog microsecond timestamps without altering TLog ms timestamps', () => {
  assert.equal(logTimestampToMs('TimeUS', 1_500_000, 'dataflash'), 1500);
  assert.equal(logTimestampToMs('timestamp_us', 2_000_000, 'unknown'), 2000);
  assert.equal(logTimestampToMs('timestamp', 2_000_000, 'ulog'), 2000);
  assert.equal(logTimestampToMs('timestamp', 1_700_000_000_000, 'tlog'), 1_700_000_000_000);
  assert.equal(logTimestampToMs('time_boot_ms', 4200, 'tlog'), 4200);
  assert.ok(Number.isNaN(logTimestampToMs('timestamp', NaN, 'ulog')));
});

test('ULog microsecond timestamps yield accurate FFT peak frequency (not off by 1000x)', () => {
  // 200 Hz sampling (5000 us per sample), 50 Hz sine wave.
  const n = 256;
  const rawTimestampsUs = Array.from({ length: n }, (_, i) => i * 5000);
  const tMs = rawTimestampsUs.map((t) => logTimestampToMs('timestamp', t, 'ulog'));
  const fs = sampleRateHzFromTimestamps(tMs)!;
  assert.ok(Math.abs(fs - 200) < 1e-6, `sampleRateHz=${fs}`);
  const dtStats = safeDtStatsFromTimestamps(tMs);
  const samples = tMs.map((t) => Math.sin((2 * Math.PI * 50 * t) / 1000));
  const result = analyzeVibration(samples, { sampleRateHz: fs, dtStats });
  assert.equal(result.suitable, true);
  assert.ok(result.peaks.length >= 1);
  assert.ok(Math.abs(result.peaks[0]!.freqHz - 50) <= 1, `peak=${result.peaks[0]!.freqHz}`);
  // Duplicate timestamps should be ignored cleanly by safeDtStatsFromTimestamps.
  assert.equal(safeDtStatsFromTimestamps([0, 0, 10, 20])?.meanDtMs, 10);
  assert.equal(safeDtStatsFromTimestamps([5]), null);
});
