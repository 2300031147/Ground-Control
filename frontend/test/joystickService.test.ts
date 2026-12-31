import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JoystickService, type JoystickServiceDeps } from '../src/api/joystickService.ts';
import type { Mapping, Range } from '../src/planning/gamepad.ts';

const mapping: Mapping = {
  roll: { axis: 0, reverse: false, deadband: 0.05 },
  pitch: { axis: 1, reverse: false, deadband: 0.05 },
  yaw: { axis: 2, reverse: false, deadband: 0.05 },
  throttle: { axis: 3, reverse: false, deadband: 0 },
  deadmanButton: 0,
};
const ranges: Range[] = [
  { min: -1, max: 1, center: 0 },
  { min: -1, max: 1, center: 0 },
  { min: -1, max: 1, center: 0 },
  { min: 0, max: 1, center: 0 },
];

function fakePad(id = 'pad-1', pressed = true): Gamepad {
  return {
    id,
    index: 0,
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: [{ pressed }],
  } as unknown as Gamepad;
}

function harness(sendImpl?: (key: string, payload: any) => Promise<unknown>) {
  const sent: { key: string; payload: any }[] = [];
  const listeners = new Map<string, Set<() => void>>();
  let tickFn: (() => void) | null = null;
  let now = 1_700_000_000_000;
  let pads: (Gamepad | null)[] = [fakePad()];
  let hidden = false;
  const deps: JoystickServiceDeps = {
    send: (key, payload) => {
      sent.push({ key, payload });
      return sendImpl ? sendImpl(key, payload) : Promise.resolve({});
    },
    getGamepads: () => pads,
    now: () => (now += 50),
    setIntervalFn: (fn) => {
      tickFn = fn;
      return 1;
    },
    clearIntervalFn: () => {
      tickFn = null;
    },
    events: {
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    },
    isHidden: () => hidden,
    hasFocus: () => true,
  };
  const service = new JoystickService(deps);
  const config = {
    vehicleKey: 'usb-1:1:1',
    firstSeenAtMs: 4242,
    deviceIndex: 0,
    deviceId: 'pad-1',
    mapping,
    ranges,
    auth: { actor: 'op' } as any,
  };
  return {
    service,
    sent,
    config,
    setPads: (next: (Gamepad | null)[]) => (pads = next),
    setHidden: (v: boolean) => (hidden = v),
    emit: (type: string) => listeners.get(type)?.forEach((fn) => fn()),
    listenerCount: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
    tick: async () => {
      tickFn?.();
      // Let the async tick settle.
      await new Promise((r) => setTimeout(r, 0));
    },
    tickFnNull: () => tickFn === null,
  };
}

test('start sends bound deadman samples and stop sends one neutral release', async () => {
  const h = harness();
  h.service.start(h.config);
  assert.equal(h.service.getState().running, true);
  await h.tick();
  await h.tick();
  assert.equal(h.sent.length, 2);
  assert.equal(h.sent[0]!.key, 'usb-1:1:1');
  assert.equal(h.sent[0]!.payload.deadman, true);
  assert.equal(h.sent[0]!.payload.firstSeenAtMs, 4242);
  assert.equal(h.sent[0]!.payload.throttle, 0);
  assert.ok(h.sent[1]!.payload.sampleMs > h.sent[0]!.payload.sampleMs);
  h.service.stop('operator');
  assert.equal(h.service.getState().running, false);
  assert.equal(h.service.getState().stopReason, 'operator');
  assert.equal(h.sent.length, 3);
  assert.deepEqual(
    [h.sent[2]!.payload.pitch, h.sent[2]!.payload.roll, h.sent[2]!.payload.yaw, h.sent[2]!.payload.throttle],
    [0, 0, 0, 0],
  );
  // Idempotent: a second stop sends nothing more.
  h.service.stop('operator');
  assert.equal(h.sent.length, 3);
  assert.equal(h.tickFnNull(), true);
  assert.equal(h.listenerCount(), 0);
});

test('blur, hidden and disconnect events stop transmission without further samples', async () => {
  for (const [event, reason] of [
    ['blur', 'blur'],
    ['gamepaddisconnected', 'disconnected'],
    ['pagehide', 'exit'],
  ] as const) {
    const h = harness();
    h.service.start(h.config);
    await h.tick();
    const before = h.sent.length;
    h.emit(event);
    assert.equal(h.service.getState().running, false, event);
    assert.equal(h.service.getState().stopReason, reason, event);
    await h.tick();
    // Only the neutral release may be added after the stop.
    assert.equal(h.sent.length, before + 1, event);
  }
  const h = harness();
  h.service.start(h.config);
  h.setHidden(true);
  h.emit('visibilitychange');
  assert.equal(h.service.getState().stopReason, 'hidden');
});

test('deadman release stops with the sampling error recorded', async () => {
  const h = harness();
  h.service.start(h.config);
  h.setPads([fakePad('pad-1', false)]);
  await h.tick();
  assert.equal(h.service.getState().running, false);
  assert.equal(h.service.getState().stopReason, 'error');
  assert.match(h.service.getState().lastError ?? '', /Deadman released/);
});

test('device replacement stops as device-changed and sends nothing that tick', async () => {
  const h = harness();
  h.service.start(h.config);
  h.setPads([fakePad('other-pad')]);
  await h.tick();
  assert.equal(h.service.getState().stopReason, 'device-changed');
  // Only the neutral release was sent.
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0]!.payload.roll, 0);
});

test('controller change stops transmission', async () => {
  const h = harness();
  h.service.start(h.config);
  h.service.setTarget('usb-1:1:1', 4242);
  assert.equal(h.service.getState().running, true);
  h.service.setTarget('usb-9:1:1');
  assert.equal(h.service.getState().running, false);
  assert.equal(h.service.getState().stopReason, 'controller-changed');
});

test('start rejects a non-centered device and double-start', () => {
  const h = harness();
  const tilted = fakePad();
  (tilted as any).axes = [0.5, 0, 0, 0];
  h.setPads([tilted]);
  assert.throws(() => h.service.start(h.config), /Center sticks/);
  assert.equal(h.service.getState().running, false);
  h.setPads([fakePad()]);
  h.service.start(h.config);
  assert.throws(() => h.service.start(h.config), /already running/);
  h.service.stop('operator');
});

test('slow sends are not overlapped', async () => {
  let release: (() => void) | null = null;
  const h = harness(
    () =>
      new Promise<unknown>((resolve) => {
        release = () => resolve({});
      }),
  );
  h.service.start(h.config);
  await h.tick();
  await h.tick();
  assert.equal(h.sent.length, 1);
  release!();
  await new Promise((r) => setTimeout(r, 0));
  await h.tick();
  assert.equal(h.sent.length, 2);
  h.service.stop('operator');
});

test('mapped buttons execute on rising edge with deadman held; critical actions need confirmation', async () => {
  const actions: string[] = [];
  const h = harness();
  const padWith = (extra: boolean[]): Gamepad =>
    ({
      id: 'pad-1',
      index: 0,
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: [{ pressed: true }, { pressed: extra[0] ?? false }, { pressed: extra[1] ?? false }],
    }) as unknown as Gamepad;
  // Inject recorder as onAction via a fresh service sharing the harness deps shape.
  const service = h.service as unknown as { deps: JoystickServiceDeps };
  service.deps = { ...service.deps, onAction: async (_k, action) => { actions.push(action); return {}; } };
  const cfg = {
    ...h.config,
    mapping: {
      ...mapping,
      buttons: {
        1: { action: 'loiter' as const },
        2: { action: 'arm' as const },
      },
    },
  };
  h.service.start(cfg);
  h.setPads([padWith([true, true])]);
  await h.tick();
  // loiter (non-critical) executed; arm ignored without profile confirmation.
  assert.deepEqual(actions, ['loiter']);
  // Held button does not re-fire.
  await h.tick();
  assert.deepEqual(actions, ['loiter']);
  // Release and press again inside debounce window: still no re-fire.
  h.setPads([padWith([false, false])]);
  await h.tick();
  h.setPads([padWith([true, false])]);
  await h.tick();
  assert.deepEqual(actions, ['loiter']);
  h.service.stop('operator');
});

test('confirmed critical button actions execute', async () => {
  const actions: string[] = [];
  const h = harness();
  const service = h.service as unknown as { deps: JoystickServiceDeps };
  service.deps = { ...service.deps, onAction: async (_k, action) => { actions.push(action); return {}; } };
  const cfg = {
    ...h.config,
    mapping: {
      ...mapping,
      buttons: { 1: { action: 'rtl' as const, confirmed: true } },
    },
  };
  const padWith = (pressed: boolean): Gamepad =>
    ({ id: 'pad-1', index: 0, connected: true, axes: [0, 0, 0, 0], buttons: [{ pressed: true }, { pressed }] }) as unknown as Gamepad;
  h.service.start(cfg);
  h.setPads([padWith(true)]);
  await h.tick();
  assert.deepEqual(actions, ['rtl']);
  h.service.stop('operator');
});

test('stop during in-flight send prevents subsequent button actions (059/112)', async () => {
  const actions: string[] = [];
  let releaseSend!: () => void;
  let sendCount = 0;
  const h = harness((_k, _p) => {
    sendCount += 1;
    if (sendCount === 1) {
      return new Promise<void>((resolve) => {
        releaseSend = resolve;
      });
    }
    return Promise.resolve({});
  });
  const service = h.service as unknown as { deps: JoystickServiceDeps };
  service.deps = { ...service.deps, onAction: async (_k, action) => { actions.push(action); return {}; } };
  const cfg = {
    ...h.config,
    mapping: { ...mapping, buttons: { 1: { action: 'rtl' as const, confirmed: true } } },
  };
  h.setPads([{ id: 'pad-1', index: 0, connected: true, axes: [0, 0, 0, 0], buttons: [{ pressed: true }, { pressed: true }] } as unknown as Gamepad]);
  h.service.start(cfg);
  // Fire tick without waiting for send() to resolve, then stop before send completes.
  const tickPromise = h.tick();
  h.service.stop('controller-changed');
  releaseSend();
  await tickPromise;
  assert.deepEqual(actions, []);
  assert.equal(h.service.getState().running, false);
});
