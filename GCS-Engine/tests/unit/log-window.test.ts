import { describe, expect, it } from 'vitest';
import {
  buildLogWindowIndex,
  MAX_PAGE_LIMIT,
  paginateLogMessages,
  queryLogWindow,
  resolveTimestampUnit,
  type LogWindowSample,
} from '../../src/services/playback/log-window.js';

describe('log-window', () => {
  it('resolves timestamp units honestly without guessing unknown fields', () => {
    expect(resolveTimestampUnit('TimeUS')).toBe('us');
    expect(resolveTimestampUnit('timestamp_us')).toBe('us');
    expect(resolveTimestampUnit('time_boot_ms')).toBe('ms');
    expect(resolveTimestampUnit('timestamp', 'ulog')).toBe('us');
    expect(resolveTimestampUnit('timestamp', 'tlog')).toBe('ms');
    expect(resolveTimestampUnit('timestamp', 'dataflash')).toBe('ms');
    expect(resolveTimestampUnit('timestamp')).toBe('unknown');
    expect(resolveTimestampUnit('time')).toBe('unknown');
    expect(resolveTimestampUnit('time', null, 'ms')).toBe('ms');
  });

  it('indexes 120,000+ samples without cloning and reports exact counts, bounds, and stats', () => {
    const count = 120_000;
    const samples: LogWindowSample[] = new Array(count);
    for (let i = 0; i < count; i++) {
      if (i % 3 === 0) {
        samples[i] = {
          messageName: 'IMU',
          fields: { TimeUS: i * 1000, accX: i === 54_321 ? 999.5 : i === 88_887 ? -888.25 : Math.sin(i * 0.01) },
        };
      } else {
        samples[i] = {
          messageName: 'ATT',
          fields: { TimeUS: i * 1000, roll: (i % 360) - 180, mode: i % 2 === 0 ? 'STABILIZE' : 'AUTO' },
        };
      }
    }

    const start = performance.now();
    const index = buildLogWindowIndex(samples, { units: { accX: 'm/s^2', roll: 'deg' } });
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(2000);
    expect(index.totalSamples).toBe(count);
    expect(index.validSamples).toBe(count);
    expect(index.malformedSamples).toBe(0);
    expect(index.messageTypeList).toEqual(['ATT', 'IMU']);
    expect(index.messageTypes['IMU']!.count).toBe(40_000);
    expect(index.messageTypes['ATT']!.count).toBe(80_000);
    expect(index.timeField).toBe('TimeUS');
    expect(index.timestampUnit).toBe('us');
    expect(index.minTimeMs).toBe(0);
    expect(index.maxTimeMs).toBe(count - 1);
    expect(index.durationMs).toBe(count - 1);

    const accStat = index.messageTypes['IMU']!.fieldStats['accX']!;
    expect(accStat.type).toBe('number');
    expect(accStat.numericCount).toBe(40_000);
    expect(accStat.min).toBe(-888.25);
    expect(accStat.max).toBe(999.5);
    expect(accStat.unit).toBe('m/s^2');

    expect(index.messageTypes['ATT']!.fieldStats['mode']!.type).toBe('string');
    expect(index.messageTypes['ATT']!.fieldStats['mode']!.unit).toBe('unknown');
    expect(index.units['roll']).toBe('deg');
    expect(index.units['mode']).toBe('unknown');
  });

  it('downsamples 120,000 samples with peak-preserving min/max envelope, keeping spikes and exact order', () => {
    const count = 120_000;
    const spikeHighIdx = 37_219;
    const spikeLowIdx = 91_402;
    const samples: LogWindowSample[] = new Array(count);
    for (let i = 0; i < count; i++) {
      let value = 0;
      if (i === spikeHighIdx) value = 12345;
      else if (i === spikeLowIdx) value = -9876;
      else value = Math.sin(i * 0.005);
      samples[i] = { messageName: 'VIBE', fields: { TimeUS: i * 1000, vibeZ: value } };
    }

    const res = queryLogWindow(samples, {
      messageType: 'VIBE',
      fields: ['vibeZ'],
      maxBuckets: 250,
    });

    expect(res.downsampled).toBe(true);
    expect(res.totalInWindow).toBe(count);
    expect(res.returnedCount).toBe(res.points.length);
    expect(res.returnedCount).toBeLessThanOrEqual(250 * 4);
    expect(res.minTime).toBe(0);
    expect(res.maxTime).toBe(count - 1);
    expect(res.timestampUnit).toBe('us');
    expect(res.units['vibeZ']).toBe('unknown');

    // First and last points preserved.
    expect(res.points[0]!.index).toBe(0);
    expect(res.points.at(-1)!.index).toBe(count - 1);

    // Spikes never dropped.
    expect(res.points.some((p) => p.index === spikeHighIdx && p.values['vibeZ'] === 12345)).toBe(true);
    expect(res.points.some((p) => p.index === spikeLowIdx && p.values['vibeZ'] === -9876)).toBe(true);

    // Strict ascending stream order with no duplicate indices.
    for (let i = 1; i < res.points.length; i++) {
      expect(res.points[i]!.index).toBeGreaterThan(res.points[i - 1]!.index);
      expect(res.points[i]!.time).toBeGreaterThanOrEqual(res.points[i - 1]!.time);
    }
  });

  it('slices windows accurately by [startTime, endTime], messageType, and multi-field envelopes', () => {
    const samples: LogWindowSample[] = [];
    for (let i = 0; i < 10_000; i++) {
      samples.push({
        messageName: i % 2 === 0 ? 'GPS' : 'ATT',
        fields: {
          timestamp: i * 1000, // us in ulog
          alt: i === 5000 ? 777 : 10,
          spd: i === 5002 ? -55 : 5,
        },
      });
    }

    const res = queryLogWindow(samples, {
      format: 'ulog',
      messageType: 'GPS',
      startTime: 2000,
      endTime: 6000,
      fields: ['alt', 'spd'],
      maxBuckets: 20,
      units: { alt: 'm', spd: 'm/s' },
    });

    expect(res.timestampUnit).toBe('us');
    expect(res.units).toEqual({ alt: 'm', spd: 'm/s' });
    // Even indices from 2000..6000 inclusive => 2001 samples.
    expect(res.totalInWindow).toBe(2001);
    expect(res.downsampled).toBe(true);
    expect(res.minTime).toBe(2000);
    expect(res.maxTime).toBe(6000);
    expect(res.points.some((p) => p.values['alt'] === 777)).toBe(true);
    expect(res.points.some((p) => p.values['spd'] === -55)).toBe(true);
    for (const p of res.points) {
      expect(p.messageType).toBe('GPS');
      expect(p.time).toBeGreaterThanOrEqual(2000);
      expect(p.time).toBeLessThanOrEqual(6000);
    }

    // Small window passes through without downsampling.
    const small = queryLogWindow(samples, {
      format: 'ulog',
      messageType: 'GPS',
      startTime: 100,
      endTime: 110,
      fields: ['alt'],
      maxBuckets: 10,
    });
    expect(small.downsampled).toBe(false);
    expect(small.returnedCount).toBe(small.totalInWindow);
    expect(small.totalInWindow).toBe(6);
  });

  it('paginates messages with exact totalCount, hasMore, filtering, and limit clamping', () => {
    const samples: LogWindowSample[] = [];
    for (let i = 0; i < 1200; i++) {
      samples.push({
        messageName: i % 4 === 0 ? 'ERR' : 'STAT',
        fields: { time_boot_ms: i * 10, seq: i },
      });
    }

    const page1 = paginateLogMessages(samples, { messageType: 'ERR', offset: 0, limit: 100 });
    expect(page1.totalCount).toBe(300);
    expect(page1.returnedCount).toBe(100);
    expect(page1.hasMore).toBe(true);
    expect(page1.items[0]!.index).toBe(0);
    expect(page1.items[0]!.timeMs).toBe(0);
    expect(page1.items[99]!.index).toBe(396);

    const page3 = paginateLogMessages(samples, { messageType: 'ERR', offset: 200, limit: 100 });
    expect(page3.totalCount).toBe(300);
    expect(page3.returnedCount).toBe(100);
    expect(page3.hasMore).toBe(false);

    const pastEnd = paginateLogMessages(samples, { messageType: 'ERR', offset: 500, limit: 50 });
    expect(pastEnd.totalCount).toBe(300);
    expect(pastEnd.returnedCount).toBe(0);
    expect(pastEnd.hasMore).toBe(false);

    const timeFiltered = paginateLogMessages(samples, { startTime: 100, endTime: 200, limit: 5 });
    expect(timeFiltered.totalCount).toBe(11);
    expect(timeFiltered.returnedCount).toBe(5);
    expect(timeFiltered.hasMore).toBe(true);

    const clamped = paginateLogMessages(samples, { limit: 99999, offset: -10 });
    expect(clamped.offset).toBe(0);
    expect(clamped.limit).toBe(MAX_PAGE_LIMIT);
    expect(clamped.returnedCount).toBe(MAX_PAGE_LIMIT);
    expect(clamped.totalCount).toBe(1200);
    expect(clamped.hasMore).toBe(true);
  });

  it('handles empty inputs, malformed rows, non-finite values, and unknown time units gracefully', () => {
    const emptyIdx = buildLogWindowIndex([]);
    expect(emptyIdx.totalSamples).toBe(0);
    expect(emptyIdx.minTimeMs).toBeNull();
    expect(emptyIdx.maxTimeMs).toBeNull();
    expect(emptyIdx.timestampUnit).toBe('unknown');

    const emptyQuery = queryLogWindow([], { fields: ['a'] });
    expect(emptyQuery.points).toEqual([]);
    expect(emptyQuery.totalInWindow).toBe(0);
    expect(emptyQuery.downsampled).toBe(false);

    const malformed = [
      null,
      undefined,
      'bad',
      { messageName: 'NO_FIELDS' },
      { messageName: 'BAD_TIME', fields: { TimeUS: Number.NaN, v: 5 } },
      { messageName: 'OK', fields: { time: 10, v: 1 } },
      { messageName: 'OK', fields: { time: 20, v: Number.POSITIVE_INFINITY } },
      { messageName: 'OK', fields: { time: 30, v: 3 } },
    ] as unknown as LogWindowSample[];

    const idx = buildLogWindowIndex(malformed);
    expect(idx.totalSamples).toBe(8);
    expect(idx.malformedSamples).toBe(4);
    expect(idx.validSamples).toBe(4);
    expect(idx.timestampUnit).toBe('unknown');
    expect(idx.minTimeMs).toBeNull();
    expect(idx.maxTimeMs).toBeNull();
    expect(idx.messageTypes['OK']!.fieldStats['v']!.min).toBe(1);
    expect(idx.messageTypes['OK']!.fieldStats['v']!.max).toBe(3);

    const q = queryLogWindow(malformed, { messageType: 'OK', fields: ['v'] });
    expect(q.totalInWindow).toBe(3);
    expect(q.points[1]!.values['v']).toBeNull();

    const reversed = queryLogWindow(malformed, { startTime: 50, endTime: 10, fields: ['v'] });
    expect(reversed.totalInWindow).toBe(0);

    expect(() => queryLogWindow([], { fields: ['v'], maxBuckets: 0 })).toThrow(/maxBuckets/);
    expect(() => queryLogWindow([], { fields: ['v'], maxPoints: -5 })).toThrow(/maxPoints/);
  });

  it('supports non-array iterables (streaming generators) identically', () => {
    function* gen(): Generator<LogWindowSample> {
      for (let i = 0; i < 5000; i++) {
        yield {
          messageName: 'ALT',
          fields: { TimeUS: i * 1000, rel: i === 2501 ? 500 : 1 },
        };
      }
    }

    const res = queryLogWindow(gen(), { fields: ['rel'], maxBuckets: 50 });
    expect(res.totalInWindow).toBe(5000);
    expect(res.downsampled).toBe(true);
    expect(res.returnedCount).toBeLessThanOrEqual(200);
    expect(res.points.some((p) => p.index === 2501 && p.values['rel'] === 500)).toBe(true);
  });
});
