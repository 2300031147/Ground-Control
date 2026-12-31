import test from 'node:test';
import assert from 'node:assert/strict';
import { isolatedBackend } from './test-server.mjs';
import { apiFetch, connectGcsEvents, gcsApi, saveGcsConfig } from '../frontend/src/api/gcsClient.ts';
import { subscribeWithRetry } from '../frontend/src/api/connection.ts';

test('frontend reconnects to a restarted local backend without hardware', { timeout: 15000 }, async (t) => {
  const { server, token } = await isolatedBackend(t);
  const settings = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => settings.get(key) ?? null, setItem: (key, value) => settings.set(key, value) },
  });
  let unsubscribe;
  t.after(() => {
    unsubscribe?.();
    delete globalThis.localStorage;
  });
  const start = async () => {
    const { host, port } = await server.start();
    const url = `http://${host}:${port}`;
    saveGcsConfig(url, token);
    return url;
  };
  const url = await start();
  saveGcsConfig(url, 'invalid-token');
  await assert.rejects(gcsApi.vehicles(), { name: 'ApiError', status: 401, code: 'UNAUTHORIZED' });
  saveGcsConfig(url, token);
  const opened = Promise.withResolvers();
  const lost = Promise.withResolvers();
  const recovered = Promise.withResolvers();
  let connections = 0;
  unsubscribe = subscribeWithRetry(
    connectGcsEvents,
    () => {},
    (status) => {
      if (status === 'connected') (++connections === 1 ? opened : recovered).resolve();
      if (status === 'disconnected') lost.resolve();
    },
    50,
  );
  await opened.promise;
  assert.deepEqual((await gcsApi.vehicles()).vehicles, []);
  await server.stop();
  await lost.promise;
  await start();
  await recovered.promise;
  assert.deepEqual((await gcsApi.links()).links, []);
  assert.equal(connections, 2);
});
