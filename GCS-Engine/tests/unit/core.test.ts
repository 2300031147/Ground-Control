import { describe, expect, it } from 'vitest';
import {
  EngineLifecycle,
  ServiceRegistry,
  TaskScheduler,
  TypedEventBus,
  parseGcsConfig,
} from '../../src/core/index.js';
import { BoundedRingBuffer } from '../../src/utilities/index.js';

describe('Core Engine & Utilities', () => {
  it('enforces bounded ring buffer FIFO and tracks drops', () => {
    const buf = new BoundedRingBuffer<number>(3);
    expect(buf.push(1)).toBe(true);
    expect(buf.push(2)).toBe(true);
    expect(buf.push(3)).toBe(true);
    expect(buf.push(4)).toBe(false);
    expect(buf.droppedCount).toBe(1);
    expect(buf.drain()).toEqual([2, 3, 4]);
  });

  it('isolates subscriber errors and respects AbortSignal cleanup', async () => {
    const bus = new TypedEventBus(16);
    const ac = new AbortController();
    const received: number[] = [];

    bus.on('EngineStarted', () => {
      throw new Error('bad listener');
    });
    bus.on(
      'EngineStarted',
      (p) => {
        received.push(p.timestampMs);
      },
      { signal: ac.signal },
    );

    bus.emit('EngineStarted', { timestampMs: 100 });
    await Promise.resolve();
    await Promise.resolve();
    expect(received).toEqual([100]);

    ac.abort();
    bus.emit('EngineStarted', { timestampMs: 200 });
    await Promise.resolve();
    expect(received).toEqual([100]);
  });

  it('runs lifecycle start/stop in dependency order and cancels scheduler', async () => {
    const events: string[] = [];
    const registry = new ServiceRegistry();
    const bus = new TypedEventBus();
    const scheduler = new TaskScheduler();
    const lifecycle = new EngineLifecycle(registry, bus, scheduler);

    registry.register({
      name: 'svc-a',
      start: () => { events.push('start-a'); },
      stop: () => { events.push('stop-a'); },
    });
    registry.register({
      name: 'svc-b',
      start: () => { events.push('start-b'); },
      stop: () => { events.push('stop-b'); },
    });

    scheduler.scheduleInterval('tick', 1000, () => {});
    expect(scheduler.activeCount).toBe(1);

    await lifecycle.start();
    expect(lifecycle.getState()).toBe('Running');
    expect(events).toEqual(['start-a', 'start-b']);

    await lifecycle.stop();
    expect(lifecycle.getState()).toBe('Stopped');
    expect(scheduler.activeCount).toBe(0);
    expect(events).toEqual(['start-a', 'start-b', 'stop-b', 'stop-a']);
  });

  it('validates GcsConfig defaults', () => {
    const cfg = parseGcsConfig({});
    expect(cfg.gcsSystemId).toBe(255);
    expect(cfg.gcsComponentId).toBe(190);
    expect(cfg.heartbeatIntervalMs).toBe(1000);
  });
});
