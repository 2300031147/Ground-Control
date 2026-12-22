import test from 'node:test';
import assert from 'node:assert/strict';
import { createRefreshQueue, subscribeWithRetry } from '../src/api/connection.ts';

test('refresh bursts produce one follow-up read and skip busy timer ticks', async () => {
  const first = Promise.withResolvers<number>();
  let reads = 0;
  const results: number[] = [];
  const queue = createRefreshQueue(
    async () => (++reads === 1 ? first.promise : reads),
    (v) => results.push(v),
    (error) => assert.fail(String(error)),
  );
  const done = queue.refresh();
  queue.poll();
  assert.equal(queue.refresh(), done);
  assert.equal(queue.refresh(), done);
  await Promise.resolve();
  assert.equal(reads, 1);
  first.resolve(1);
  await done;
  assert.deepEqual(results, [1, 2]);
});

test('disposed sessions discard pending results, failures and queued reads', async () => {
  for (const outcome of ['resolve', 'reject'] as const) {
    const pending = Promise.withResolvers();
    let reads = 0;
    const seen: unknown[] = [];
    const queue = createRefreshQueue(
      () => {
        reads++;
        return pending.promise;
      },
      (v) => seen.push(v),
      (e) => seen.push(e),
    );
    const done = queue.refresh();
    queue.refresh();
    queue.dispose();
    pending[outcome]('old session');
    await done;
    await queue.refresh();
    assert.equal(reads, 1);
    assert.deepEqual(seen, []);
  }
});

test('subscription retries on close and cancels pending retries on cleanup', async () => {
  let count = 0;
  let status!: (status: 'disconnected') => void;
  const connect: Parameters<typeof subscribeWithRetry>[0] = (_, report) => {
    count++;
    status = report;
    return () => report('disconnected');
  };
  const stop = subscribeWithRetry(
    connect,
    () => {},
    () => {},
    0,
  );
  status('disconnected');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(count, 2);
  status('disconnected');
  stop();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(count, 2);
});

test('a failed read releases the queue so the next poll can recover', async () => {
  const events: unknown[] = [];
  const queue = createRefreshQueue(
    () => {
      if (!events.length) throw new Error('offline');
      return 'online';
    },
    (value) => events.push(value),
    (error) => events.push(error instanceof Error ? error.message : String(error)),
  );
  await queue.refresh();
  await queue.poll();
  assert.deepEqual(events, ['offline', 'online']);
});

test('duplicate closes and stale events cannot affect a replacement socket', async () => {
  const sockets: Array<{ receive: (event: unknown) => void; report: (status: 'disconnected') => void }> = [];
  const events: unknown[] = [];
  const stop = subscribeWithRetry(
    (receive, report) => {
      sockets.push({ receive, report });
      return () => {};
    },
    (event) => events.push(event),
    () => {},
    0,
  );
  const first = sockets[0];
  first!.report('disconnected');
  first!.report('disconnected');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(sockets.length, 2);
  first!.receive('obsolete');
  sockets[1]!.receive('live');
  stop();
  sockets[1]!.receive('stopped');
  assert.deepEqual(events, ['live']);
});
