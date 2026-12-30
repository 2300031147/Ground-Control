import test from 'node:test';
import assert from 'node:assert/strict';
import { postMandatory } from '../src/planning/installSessionPersistence.ts';

const noSleep = async () => {};

test('mandatory post passes through on first success without retrying', async () => {
  let calls = 0;
  const result = await postMandatory(async () => { calls += 1; return 'ok'; }, { label: 'phase', sleep: noSleep });
  assert.equal(result, 'ok');
  assert.equal(calls, 1);
});

test('mandatory post retries the same idempotent send until it succeeds', async () => {
  let calls = 0;
  const result = await postMandatory(async () => {
    calls += 1;
    if (calls < 3) throw new Error('transient 503');
    return 'recorded';
  }, { label: 'readback', sleep: noSleep });
  assert.equal(result, 'recorded');
  assert.equal(calls, 3);
});

test('mandatory post fails loudly with label, attempt count and cause after exhausting retries', async () => {
  let calls = 0;
  await assert.rejects(
    postMandatory(async () => { calls += 1; throw new Error('ECONNREFUSED'); },
      { label: 'DFU readback verification', attempts: 2, sleep: noSleep }),
    (e: unknown) => {
      assert.match((e as Error).message, /DFU readback verification/);
      assert.match((e as Error).message, /after 2 attempts/);
      assert.match((e as Error).message, /ECONNREFUSED/);
      assert.match((e as Error).message, /do not reflash/);
      return true;
    },
  );
  assert.equal(calls, 2);
});
