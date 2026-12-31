import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRtcmMessageTypes } from '../src/planning/rtcmFilter.ts';
import { validateSigningKey, validateSigningLinkId } from '../src/planning/signingKey.ts';
import { RemoteIdBroadcastService, validateRemoteIdFields } from '../src/api/remoteIdService.ts';

test('tasks 080/081: parseRtcmMessageTypes never coerces empty string to 0 and flags invalid tokens', () => {
  assert.deepEqual(parseRtcmMessageTypes(''), { types: [], invalid: [] });
  assert.deepEqual(parseRtcmMessageTypes('   , ,  '), { types: [], invalid: [] });
  assert.deepEqual(parseRtcmMessageTypes('1077, 1087 1077, , 1005'), {
    types: [1077, 1087, 1005],
    invalid: [],
  });
  assert.deepEqual(parseRtcmMessageTypes('0, -1, 4096, abc, 1077.5, 1077'), {
    types: [1077],
    invalid: ['0', '-1', '4096', 'abc', '1077.5'],
  });
});

test('task 087: signing key validation rejects wrong length, empty linkId, and all-zero keys', () => {
  assert.equal(validateSigningLinkId('  link-1  '), 'link-1');
  assert.throws(() => validateSigningLinkId('   '), /required/);

  const raw32 = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6';
  assert.equal(validateSigningKey(raw32, 'utf8').bytes.length, 32);
  assert.throws(() => validateSigningKey('short-key', 'utf8'), /got 9/);
  assert.throws(() => validateSigningKey('\0'.repeat(32), 'utf8'), /all zeros/);

  const hex32 = '01'.repeat(32);
  assert.equal(validateSigningKey(hex32, 'hex').bytes.length, 32);
  assert.throws(() => validateSigningKey('00'.repeat(32), 'hex'), /all zeros/);
  assert.throws(() => validateSigningKey('zz', 'hex'), /hexadecimal/);

  const b64 = Buffer.alloc(32, 7).toString('base64');
  assert.equal(validateSigningKey(b64, 'base64').bytes.length, 32);
  assert.throws(() => validateSigningKey(Buffer.alloc(16, 7).toString('base64'), 'base64'), /got 16/);
});

test('tasks 083-086/108: RemoteIdBroadcastService respects fixed mode without calling geolocation and validates regions', async () => {
  let geoCalls = 0;
  const fullCalls: Record<string, unknown>[] = [];
  const updateCalls: Record<string, unknown>[] = [];
  let nowMs = 1_000_000;
  const scheduled: Array<() => void> = [];

  const svc = new RemoteIdBroadcastService({
    sendFull: async (_v, payload) => {
      fullCalls.push(payload);
    },
    sendUpdate: async (_v, payload) => {
      updateCalls.push(payload);
    },
    getCurrentPosition: async () => {
      geoCalls++;
      return { latitude: 1, longitude: 2, altitudeGeoM: 3, fixMs: nowMs };
    },
    now: () => nowMs,
    setTimeoutFn: (fn) => {
      scheduled.push(fn);
      return scheduled.length;
    },
    clearTimeoutFn: () => {},
  });

  // Unsubscribing (analogous to closing Settings) does not stop active broadcast.
  let seenActive = false;
  const unsubscribe = svc.subscribe((s) => {
    seenActive = s.active;
  });

  svc.start({
    vehicleKey: 'sys:1:1',
    region: 'us',
    operatorLocationSource: 'fixed',
    fixedPosition: { latitude: 47.3769, longitude: 8.5417, altitudeGeoM: 408 },
    form: { targetComponent: 236, operatorId: 'OP12345' },
    auth: { authorized: true, actor: 'op' },
  });
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(seenActive, true);
  unsubscribe();
  assert.equal(svc.getState().active, true);
  assert.equal(geoCalls, 0);
  assert.equal(fullCalls.length, 1);
  assert.equal(fullCalls[0]?.locationType, 2);
  assert.equal(fullCalls[0]?.latitude, 47.3769);
  assert.equal(svc.getState().broadcastVerified, false);

  // Subsequent tick sends update (not full) and still never calls geolocation.
  nowMs += 1000;
  const next = scheduled.shift();
  assert.ok(next);
  next();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(geoCalls, 0);
  assert.equal(updateCalls.length, 1);
  assert.equal(updateCalls[0]?.latitude, 47.3769);

  // Session change stops active broadcast cleanly.
  assert.equal(svc.invalidateForSession('sys:2:1', 's2'), true);
  assert.equal(svc.getState().active, false);
  assert.equal(svc.getState().stopReason, 'session-changed');

  // Missing fixed coords rejected upfront.
  assert.throws(
    () =>
      svc.start({
        vehicleKey: 'sys:1:1',
        region: 'eu',
        operatorLocationSource: 'fixed',
        form: { targetComponent: 236, operatorId: 'EU123' },
        auth: { authorized: true, actor: 'op' },
      }),
    /Fixed operator coordinates/,
  );

  // Region validation reports EU warnings and missing UAS ID when required.
  const euCheck = validateRemoteIdFields({
    region: 'eu',
    operatorLocationSource: 'gnss',
    form: { targetComponent: 236, operatorId: 'EU123' },
    requireUasId: true,
  });
  assert.ok(euCheck.errors.some((e) => e.includes('UAS ID')));
  assert.ok(euCheck.warnings.some((w) => w.includes('category/class')));
});
