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

test('frontend-wired Station, peripheral, camera, and file routes match backend contracts', { timeout: 15000 }, async (t) => {
  const { server, token } = await isolatedBackend(t);
  const settings = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => settings.get(key) ?? null, setItem: (key, value) => settings.set(key, value) },
  });
  t.after(() => {
    delete globalThis.localStorage;
  });
  const { host, port } = await server.start();
  saveGcsConfig(`http://${host}:${port}`, token);

  const sec = await apiFetch('/api/security/events');
  assert.ok(Array.isArray(sec.events));

  const redundant = await apiFetch('/api/links/redundant');
  assert.ok(Array.isArray(redundant.vehicles));
  assert.ok(Array.isArray(redundant.physicalControllers));

  const controllers = await apiFetch('/api/links/physical-controllers');
  assert.ok(Array.isArray(controllers.controllers));

  const deps = await apiFetch('/api/video/dependencies');
  assert.equal(typeof deps, 'object');

  // Verify newly wired POST routes exist and enforce strict Zod/auth contracts.
  await assert.rejects(
    apiFetch('/api/dronecan/slcan/param-read', { method: 'POST', body: JSON.stringify({}) }),
    { name: 'ApiError', status: 400 },
  );
  await assert.rejects(
    apiFetch('/api/dronecan/slcan/param-write', {
      method: 'POST',
      body: JSON.stringify({
        port: '/dev/null',
        nodeId: 1,
        name: 'TEST',
        value: { type: 'integer', value: 1 },
        auth: { authorized: false, actor: 'test' },
      }),
    }),
    { name: 'ApiError', status: 400 },
  );
  await assert.rejects(
    apiFetch('/api/sik/radio/apply', { method: 'POST', body: JSON.stringify({}) }),
    { name: 'ApiError', status: 400 },
  );
  await assert.rejects(
    apiFetch('/api/camera/params/read', {
      method: 'POST',
      body: JSON.stringify({ vehicleKey: 'missing:1:1', targetCompId: 100 }),
    }),
    { name: 'ApiError', status: 400 },
  );

  // MAVFTP requires a leading slash (vehicle-tools.ts); missing slash must fail with 400.
  await assert.rejects(gcsApi.listFiles('missing:1:1', 'APM/scripts'), { name: 'ApiError', status: 400 });
});
