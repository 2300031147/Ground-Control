import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createStreamSession,
  addStream,
  updateStreamStatus,
  updateStreamHealth,
  pipLayout,
  routingGuard,
  removeStream,
  selectPrimary,
  selectSecondary,
  streamKey,
  parseStreamKey,
  getStream,
} from '../src/planning/videoStreams.ts';
import {
  resolveBufferingProfile,
  recordLatencyMeasurement,
  summarizeMeasurements,
} from '../src/planning/videoLatency.ts';

function sessions() {
  const a = updateStreamStatus([], 'x', 'running'); // no-op sanity, replaced below
  void a;
  const s1 = { ...createStreamSession({ streamId: 's1', componentId: 1, cameraId: 1, uri: 'udp://0.0.0.0:5600' }), status: 'running' as const };
  const s2 = { ...createStreamSession({ streamId: 's2', componentId: 2, cameraId: 1, uri: 'rtsp://cam2/stream' }), status: 'running' as const };
  return addStream(addStream([], s1), s2);
}

test('stream sessions: primary/secondary selection and PiP layout', () => {
  const list = sessions();
  assert.equal(selectPrimary(list, 's1').componentId, 1);
  assert.equal(selectSecondary(list, 's1', 's2').streamId, 's2');
  assert.throws(() => selectSecondary(list, 's1', 's1'), /differ/);
  assert.equal(pipLayout(list, 's1', 's2').mode, 'pip');
  assert.equal(pipLayout(list, 's1').mode, 'single');
  assert.equal(pipLayout([], null).mode, 'none');
  const errList = updateStreamStatus(list, 's1', 'error');
  assert.equal(pipLayout(errList, 's1', 's2').primaryStreamId, 's2');
  assert.throws(() => createStreamSession({ streamId: 'bad', componentId: 1, cameraId: 1, uri: 'http://x' }), /Unsupported/);
});

test('routing guard targets the selected stream component only', () => {
  const list = sessions();
  assert.equal(routingGuard(list, 's1', 1).ok, true);
  const wrong = routingGuard(list, 's1', 2);
  assert.equal(wrong.ok, false);
  assert.equal(wrong.expectedComponentId, 1);
  assert.equal(routingGuard(list, null, 1).ok, false);
  assert.equal(routingGuard(list, 'gone', 1).ok, false);
});

test('removal cleans up and promotes a new primary', () => {
  const list = sessions();
  const result = removeStream(list, 's1', 's1');
  assert.equal(result.sessions.length, 1);
  assert.equal(result.newPrimaryStreamId, 's2');
  assert.ok(result.cleanupActions.length > 0);
  assert.equal(list.length, 2); // input untouched
  const last = removeStream(result.sessions, 's2', 's2');
  assert.equal(last.newPrimaryStreamId, null);
});

test('tasks 063/094: streams sharing bare streamId across cameras never collide when keyed by compId:streamId', () => {
  const cam100 = { ...createStreamSession({ streamId: '1', componentId: 100, cameraId: 1, uri: 'rtsp://cam100/live' }), status: 'running' as const };
  const cam101 = { ...createStreamSession({ streamId: '1', componentId: 101, cameraId: 1, uri: 'rtsp://cam101/live' }), status: 'running' as const };
  const list = addStream(addStream([], cam100), cam101);
  assert.equal(list.length, 2);
  assert.throws(() => addStream(list, cam100), /100:1 already exists/);

  assert.equal(streamKey(100, 1), '100:1');
  assert.deepEqual(parseStreamKey('101:1'), { componentId: 101, streamId: '1' });
  assert.equal(parseStreamKey('1'), null);

  // Ambiguous bare id returns undefined rather than picking the wrong camera.
  assert.equal(getStream(list, '1'), undefined);
  assert.equal(selectPrimary(list, '100:1').uri, 'rtsp://cam100/live');
  assert.equal(selectSecondary(list, '100:1', '101:1').uri, 'rtsp://cam101/live');
  assert.throws(() => selectSecondary(list, '100:1', '100:1'), /differ/);

  const layout = pipLayout(list, '100:1', '101:1');
  assert.equal(layout.mode, 'pip');
  assert.equal(layout.primaryKey, '100:1');
  assert.equal(layout.secondaryKey, '101:1');

  assert.equal(routingGuard(list, '101:1', 100).ok, false);
  assert.equal(routingGuard(list, '101:1', 100).expectedComponentId, 101);
  assert.equal(routingGuard(list, '101:1', 101).ok, true);

  const updated = updateStreamHealth(updateStreamStatus(list, '100:1', 'error'), '101:1', {
    state: 'healthy',
    lastFrameAtMs: 1234,
    fps: 30,
  });
  assert.equal(getStream(updated, '100:1')?.status, 'error');
  assert.equal(getStream(updated, '101:1')?.status, 'running');
  assert.equal(getStream(updated, '101:1')?.health.fps, 30);

  const removed = removeStream(list, '100:1', '100:1');
  assert.equal(removed.sessions.length, 1);
  assert.equal(removed.sessions[0]?.componentId, 101);
  assert.equal(removed.newPrimaryKey, '101:1');
});

test('latency profiles: unknown pipeline never claims low latency', () => {
  const unknown = resolveBufferingProfile({ lowLatency: true, pipeline: { pipeline: null } });
  assert.equal(unknown.profile, 'unknown');
  assert.equal(unknown.known, false);
  assert.equal(unknown.achievedLowLatency, false);
  assert.equal(unknown.bufferMs, null);

  const lowUnmeasured = resolveBufferingProfile({ lowLatency: true, pipeline: { pipeline: 'gst-webrtc' } });
  assert.equal(lowUnmeasured.profile, 'low-latency');
  assert.equal(lowUnmeasured.achievedLowLatency, false);

  const lowMeasured = resolveBufferingProfile({ lowLatency: true, pipeline: { pipeline: 'gst-webrtc' }, measuredLatencyMs: 90 });
  assert.equal(lowMeasured.achievedLowLatency, true);

  const balanced = resolveBufferingProfile({ lowLatency: false, pipeline: { pipeline: 'ffmpeg-rtsp' } });
  assert.equal(balanced.profile, 'balanced');
  assert.ok(balanced.bufferMs! >= 251);

  assert.throws(() => resolveBufferingProfile({ lowLatency: true, pipeline: { pipeline: 'webrtc', bufferMsHint: -5 } }), /bufferMs/);
});

test('latency measurements summarize with p95 gate', () => {
  const recs = [50, 80, 120, 900].map((measuredMs, i) => recordLatencyMeasurement({ streamId: 's1', measuredMs, capturedAtMs: 1000 + i }));
  const s = summarizeMeasurements(recs);
  assert.equal(s.count, 4);
  assert.equal(s.minMs, 50);
  assert.equal(s.maxMs, 900);
  assert.equal(s.lowLatencyAchieved, false);
  assert.equal(summarizeMeasurements(recs.slice(0, 3)).lowLatencyAchieved, true);
  assert.equal(summarizeMeasurements([]).count, 0);
  assert.throws(() => recordLatencyMeasurement({ streamId: 's1', measuredMs: -1, capturedAtMs: 1000 }), /measuredMs/);
});
