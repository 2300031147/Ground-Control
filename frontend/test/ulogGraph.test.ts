import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createUlogStreamSession,
  startUlogStream,
  beginStreaming,
  onChunk,
  onAck,
  terminateUlogStream,
  unackedChunks,
} from '../src/planning/ulogStream.ts';
import {
  buildUploadPlan,
  advanceUpload,
  isFlightReviewUrl,
  FLIGHT_REVIEW_UPLOAD_URL,
  FLIGHT_REVIEW_FILE_FIELD,
  buildFlightReviewFormFields,
  extractFlightReviewUrl,
} from '../src/planning/flightReview.ts';
import {
  alignSeries,
  zoomWindow,
  panWindow,
  nearestSample,
  groupByUnit,
  downsampleMinMax,
  downsamplePeakEnvelope,
  sliceSeriesWindow,
  rangeExportRows,
  seriesValueRange,
  resolveSignalUnit,
  type SignalSeries,
} from '../src/planning/graphSeries.ts';

test('ulog stream: capability gate blocks unsupported sessions', () => {
  const s = createUlogStreamSession({ supported: false, maxBufferedBytes: 1000 });
  assert.equal(startUlogStream(s).state, 'failed');
  assert.equal(terminateUlogStream(s, 'unsupported-capability').state, 'failed');
});

test('ulog stream: sequence gaps, duplicates, acks and cap enforcement', () => {
  let s = beginStreaming(startUlogStream(createUlogStreamSession({ supported: true, maxBufferedBytes: 100 })));
  assert.equal(s.state, 'streaming');
  let out = onChunk(s, 0, 10);
  assert.equal(out.accepted, true);
  s = out.session;
  out = onChunk(s, 0, 10);
  assert.equal(out.accepted, false);
  assert.equal(out.session.duplicateChunks, 1);
  out = onChunk(s, 3, 10); // gap: seq 1,2 lost
  assert.equal(out.lostChunksAdded, 2);
  s = out.session;
  assert.equal(s.partial, true);
  s = onAck(s, 3);
  assert.equal(unackedChunks(s), 0);
  out = onChunk(s, 4, 1000); // exceeds cap
  assert.equal(out.accepted, false);
  assert.equal(out.session.droppedBytes, 1000);
  assert.equal(out.session.state, 'degraded');
  const done = terminateUlogStream(out.session, 'operator-stop');
  assert.equal(done.state, 'terminated');
  assert.equal(done.partial, true);
  assert.ok(done.bufferedBytes <= done.maxBufferedBytes);
});

test('ulog stream: clean completion is not partial', () => {
  let s = beginStreaming(startUlogStream(createUlogStreamSession({ supported: true, maxBufferedBytes: 1000 })));
  s = onChunk(s, 0, 10).session;
  s = onChunk(s, 1, 10).session;
  const done = terminateUlogStream(s, 'complete');
  assert.equal(done.partial, false);
  assert.equal(done.lostChunks, 0);
});

test('flight review: blocked without consent, never auto-starts', () => {
  const blocked = buildUploadPlan({ fileName: 'log.ulg', sizeBytes: 100, consent: false, privacyAcknowledged: true });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.state, 'blocked');
  assert.ok(blocked.blockedReasons.includes('explicit-consent-required'));
  const started = advanceUpload(blocked, { type: 'start' });
  assert.equal(started.accepted, false);
  assert.equal(started.state, 'blocked');

  const ready = buildUploadPlan({ fileName: 'log.ulg', sizeBytes: 100, consent: true, privacyAcknowledged: true });
  assert.equal(ready.allowed, true);
  assert.equal(ready.state, 'ready');
  const uploading = advanceUpload(ready, { type: 'start' });
  assert.equal(uploading.accepted, true);
  const processing = advanceUpload(uploading.plan, { type: 'uploaded' });
  assert.equal(processing.state, 'processing');
  const badLink = advanceUpload(processing.plan, { type: 'result', url: 'https://example.com/x' });
  assert.equal(badLink.accepted, false);
  const done = advanceUpload(processing.plan, { type: 'result', url: 'https://flightreview.px4.io/flightlog?id=abc' });
  assert.equal(done.state, 'done');
  assert.equal(isFlightReviewUrl('http://flightreview.px4.io/x'), false);
  assert.equal(buildUploadPlan({ fileName: null, sizeBytes: 0, consent: true, privacyAcknowledged: false }).allowed, false);
});

const seriesA: SignalSeries = { id: 'alt', unit: 'm', samples: [{ tMs: 0, value: 1 }, { tMs: 10, value: 2 }, { tMs: 20, value: 3 }] };
const seriesB: SignalSeries = { id: 'spd', unit: 'm/s', samples: [{ tMs: 10, value: 5 }, { tMs: 30, value: 6 }] };

test('graph series align on a common axis with nulls for gaps', () => {
  const aligned = alignSeries([seriesA, seriesB]);
  assert.deepEqual(aligned.times, [0, 10, 20, 30]);
  assert.equal(aligned.rows[0]!.values['spd'], null);
  assert.equal(aligned.rows[1]!.values['alt'], 2);
  assert.equal(aligned.rows[3]!.values['alt'], null);
  assert.equal(nearestSample(seriesA, 12)?.sample.value, 2);
  assert.equal(nearestSample(seriesA, 12)?.deltaMs, -2);
  assert.equal(groupByUnit([seriesA, seriesB, { id: 'alt2', unit: 'm', samples: [] }]).get('m')?.length, 2);
});

test('zoom/pan window math and range export', () => {
  const w = { startMs: 0, endMs: 100 };
  assert.deepEqual(zoomWindow(w, 50, 2), { startMs: 25, endMs: 75 });
  assert.deepEqual(panWindow(w, 500, { startMs: 0, endMs: 200 }), { startMs: 100, endMs: 200 });
  const aligned = alignSeries([seriesA, seriesB]);
  assert.equal(rangeExportRows(aligned, { startMs: 10, endMs: 20 }).length, 2);
});

test('min/max downsampling preserves bucket peaks and passes small series through', () => {
  const samples = Array.from({ length: 100 }, (_, i) => ({ tMs: i, value: i % 10 }));
  const down = downsampleMinMax(samples, 5);
  assert.ok(down.length <= 10);
  assert.ok(down.some((s) => s.value === 9));
  assert.equal(downsampleMinMax(seriesA.samples, 5).length, 3);
  assert.throws(() => alignSeries([{ id: 'bad', unit: 'm', samples: [{ tMs: 10, value: 1 }, { tMs: 5, value: 2 }] }]), /sorted/);
});

test('flight review accepts official PX4 hosts and builds flight_review form fields safely', () => {
  assert.equal(FLIGHT_REVIEW_UPLOAD_URL, 'https://review.px4.io/upload');
  assert.equal(FLIGHT_REVIEW_FILE_FIELD, 'filearg');
  assert.equal(isFlightReviewUrl('https://review.px4.io/plot_app?log=abc123'), true);
  assert.equal(isFlightReviewUrl('https://logs.px4.io/plot_app?log=abc123'), true);
  assert.equal(isFlightReviewUrl('https://flightreview.px4.io/?id=abc123'), true);
  assert.equal(isFlightReviewUrl('http://review.px4.io/plot_app?log=abc123'), false);
  assert.equal(isFlightReviewUrl('https://evil.example.com/review.px4.io'), false);

  const fields = buildFlightReviewFormFields({ description: 'test hover', obfuscation: true });
  assert.equal(fields.description, 'test hover');
  assert.equal(fields.type, 'flightreport');
  assert.equal(fields.source, 'Aerovhyn');
  assert.equal(fields.public, 'false');
  assert.equal(fields.allowForAnalysis, 'false');
  assert.equal(fields.obfuscation, 'true');

  assert.equal(
    extractFlightReviewUrl('<html>see https://example.com and https://review.px4.io/plot_app?log=xyz</html>'),
    'https://review.px4.io/plot_app?log=xyz',
  );
  assert.equal(extractFlightReviewUrl('<html>no link</html>'), null);
});

test('seriesValueRange handles large arrays without stack overflow and resolveSignalUnit stays honest', () => {
  const big = Array.from({ length: 200_000 }, (_, i) => ({ tMs: i, value: i === 123_456 ? -42 : i }));
  assert.deepEqual(seriesValueRange(big), { min: -42, max: 199_999 });
  assert.equal(seriesValueRange([]), null);
  assert.equal(resolveSignalUnit('alt', { alt: 'm' }), 'm');
  assert.equal(resolveSignalUnit('unknown_field', { alt: 'm' }), 'unknown');
  assert.equal(resolveSignalUnit('alt', null), 'unknown');
  assert.equal(nearestSample(seriesA, 12)?.index, 1);
  assert.equal(nearestSample(seriesA, 100)?.index, 2);
  assert.equal(nearestSample(seriesA, -5)?.index, 0);
});

test('sliceSeriesWindow and downsamplePeakEnvelope preserve first, min, max, last and exact counts', () => {
  const big = Array.from({ length: 100_000 }, (_, i) => ({
    tMs: i,
    value: i === 23_456 ? 9999 : i === 77_777 ? -5555 : i % 10,
  }));
  const win = sliceSeriesWindow(big, { startMs: 10_000, endMs: 90_000 });
  assert.equal(win.length, 80_001);
  assert.equal(win[0]!.tMs, 10_000);
  assert.equal(win.at(-1)!.tMs, 90_000);

  const env = downsamplePeakEnvelope(win, 200);
  assert.equal(env.downsampled, true);
  assert.equal(env.totalInWindow, 80_001);
  assert.equal(env.returnedCount, env.points.length);
  assert.ok(env.returnedCount <= 800);
  assert.equal(env.points[0]!.tMs, 10_000);
  assert.equal(env.points.at(-1)!.tMs, 90_000);
  assert.ok(env.points.some((p) => p.tMs === 23_456 && p.value === 9999));
  assert.ok(env.points.some((p) => p.tMs === 77_777 && p.value === -5555));
  for (let i = 1; i < env.points.length; i++) {
    assert.ok(env.points[i]!.tMs > env.points[i - 1]!.tMs);
  }

  const small = downsamplePeakEnvelope(seriesA.samples, 5);
  assert.equal(small.downsampled, false);
  assert.equal(small.totalInWindow, 3);
  assert.equal(small.returnedCount, 3);
  assert.equal(sliceSeriesWindow(big, { startMs: 500, endMs: 100 }).length, 0);
});
