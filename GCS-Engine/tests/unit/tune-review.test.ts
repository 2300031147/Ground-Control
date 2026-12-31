import { expect, it, vi } from 'vitest';
import { tuneReview, getPersistedTuneRun, gainNames } from '../../src/api/tune-review.js';
import { StorageDatabase } from '../../src/storage/index.js';
function fixture(mode = 1) {
  const values: Record<string, number> = {
    MC_AT_APPLY: mode,
    ...Object.fromEntries(gainNames.map((n) => [n, 1])),
  };
  const v = {
    armed: true,
    firstSeenAtMs: 12,
    connectionStatus: 'connected',
    heartbeatAgeMs: 12,
    identity: { vehicleKey: 'sim:1:1', trusted: true, firmwareFamily: 'px4' },
  };
  const startAutoTune = vi
    .fn()
    .mockResolvedValueOnce({ progress: 10, accepted: true })
    .mockResolvedValue({ progress: 100, accepted: true });
  const get = (_: string, n: string) => ({ value: values[n] });
  const audit = vi.fn();
  const g = {
    storage: { getConnection: () => ({ prepare: () => ({ run: audit }) }) },
    vehicles: { getVehicle: () => v, getActiveVehicle: () => v },
    parameters: { getParameter: get, refreshParameter: get },
    flightControl: { startAutoTune },
    telemetry: { getSnapshot: () => ({ flight: { landedState: 1, landedReceivedAtMs: Date.now() } }) },
  };
  const call = (action: string, extra = {}) =>
    tuneReview(g as never, 'sim:1:1', action, {
      auth: { actor: 'pilot', authorized: true },
      firstSeenAtMs: 12,
      pilotConfirmed: true,
      ...extra,
    }) as Promise<{ runId: string; phase: string; review: string }>;
  return { call, values, v, startAutoTune, audit };
}
it('checks pilot polling, post-disarm changes, independent second readback and single acceptance', async () => {
  vi.useFakeTimers();
  try {
    const { call, v, values, audit } = fixture();
    const run = { runId: (await call('start')).runId };
    await expect(call('poll', run)).rejects.toThrow();
    vi.advanceTimersByTime(1000);
    expect((await call('poll', run)).phase).toBe('complete');
    await expect(call('poll', run)).rejects.toThrow();
    await expect(call('verify', run)).rejects.toThrow();
    v.armed = false;
    await expect(call('verify', run)).rejects.toThrow();
    values.MC_ROLL_P = 2;
    const approval = { ...run, confirmGains: true, review: (await call('verify', run)).review };
    values.MC_ROLL_P = 3;
    await expect(call('accept', approval)).rejects.toThrow(/changed/);
    approval.review = (await call('verify', run)).review;
    expect((await call('accept', approval)).phase).toBe('accepted');
    await expect(call('accept', approval)).rejects.toThrow();
    expect(audit).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
it('never accepts test-only gains or polls across controller sessions', async () => {
  const { call, v, startAutoTune } = fixture(0);
  const run = { runId: (await call('start')).runId };
  v.armed = false;
  expect((await call('verify', run)).phase).toBe('test-only');
  v.firstSeenAtMs++;
  await expect(call('poll', run)).rejects.toThrow();
  expect(startAutoTune).toHaveBeenCalledTimes(1);
});
it('stops issuing PX4 commands at the disarm prompt and expires the reviewed gains', async () => {
  vi.useFakeTimers();
  try {
    const { call, v, startAutoTune, values, audit } = fixture();
    const run = { runId: (await call('start')).runId };
    startAutoTune.mockResolvedValueOnce({ accepted: true, progress: 95 });
    vi.advanceTimersByTime(1000);
    expect((await call('poll', run)).phase).toBe('awaiting-disarm');
    vi.advanceTimersByTime(1000);
    await expect(call('poll', run)).rejects.toThrow();
    expect(startAutoTune).toHaveBeenCalledTimes(2);
    v.armed = false;
    values.MC_YAW_P = 2;
    const review = (await call('verify', run)).review;
    vi.advanceTimersByTime(60001);
    await expect(call('accept', { ...run, review, confirmGains: true })).rejects.toThrow(/expired/);
    expect(audit).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
it('rejects progress regressions and stops after a broken stream', async () => {
  vi.useFakeTimers();
  try {
    const { call, startAutoTune } = fixture();
    const run = { runId: (await call('start')).runId };
    startAutoTune.mockResolvedValueOnce({ accepted: true, progress: 0 });
    vi.advanceTimersByTime(1000);
    await expect(call('poll', run)).rejects.toThrow(/regression/);
    vi.advanceTimersByTime(1000);
    await expect(call('poll', run)).rejects.toThrow();
    expect(startAutoTune).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('persists AutoTune review sessions in SQLite across backend instance restarts (Task 044)', async () => {
  const storage = new StorageDatabase(':memory:');
  storage.start();
  try {
    const values: Record<string, number> = {
      MC_AT_APPLY: 1,
      ...Object.fromEntries(gainNames.map((n) => [n, 1])),
    };
    const v = {
      armed: true,
      firstSeenAtMs: 77,
      connectionStatus: 'connected',
      heartbeatAgeMs: 10,
      identity: { vehicleKey: 'sim:1:1', trusted: true, firmwareFamily: 'px4' },
    };
    const makeApi = () => ({
      storage,
      vehicles: { getVehicle: () => v, getActiveVehicle: () => v },
      parameters: {
        getParameter: (_: string, n: string) => ({ value: values[n] }),
        refreshParameter: (_: string, n: string) => ({ value: values[n] }),
      },
      flightControl: {
        startAutoTune: vi.fn().mockResolvedValue({ accepted: true, progress: 95 }),
      },
      telemetry: { getSnapshot: () => ({ flight: { landedState: 1, landedReceivedAtMs: Date.now() } }) },
    });
    const firstApi = makeApi();
    const started = (await tuneReview(firstApi as never, 'sim:1:1', 'start', {
      auth: { actor: 'pilot', authorized: true },
      firstSeenAtMs: 77,
      pilotConfirmed: true,
    })) as { runId: string; phase: string };
    expect(started.phase).toBe('awaiting-disarm');

    // Simulate process restart with a brand new API object sharing the same SQLite DB.
    const secondApi = makeApi();
    const persisted = getPersistedTuneRun(secondApi as never, 'sim:1:1');
    expect(persisted?.runId).toBe(started.runId);
    expect(persisted?.phase).toBe('awaiting-disarm');

    v.armed = false;
    values.MC_ROLL_P = 2;
    const verified = (await tuneReview(secondApi as never, 'sim:1:1', 'verify', {
      auth: { actor: 'pilot', authorized: true },
      firstSeenAtMs: 77,
      pilotConfirmed: true,
      runId: started.runId,
    })) as { phase: string; review: string };
    expect(verified.phase).toBe('review');
  } finally {
    storage.stop();
  }
});
