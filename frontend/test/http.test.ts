import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from '../src/api/http.ts';

test('partial parameter failure preserves progress and never retries the write', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ failed: 'PARAM_B', applied: ['PARAM_A'], error: 'CONFLICT' }, { status: 409 }),
  );
  await assert.rejects(
    request({ baseUrl: 'http://localhost', token: 'test' }, '/parameters', { method: 'POST' }),
    {
      status: 409,
      code: 'CONFLICT',
      message: 'Stopped at PARAM_B after 1 changes. CONFLICT',
    },
  );
  assert.equal(fetch.mock.callCount(), 1);
});
