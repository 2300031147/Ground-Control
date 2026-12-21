#!/bin/bash
# Requires a built engine, bubblewrap, Node, and a PX4 SIH install. Runs a disposable simulated flight.
set -eu
engine=$(realpath "$(dirname "$0")/..")
px=$(realpath "${1:?Pass the PX4 SIH installation directory}")
test -x "$px/bin/px4" && test -f "$engine/dist/index.js" || exit 1
# Never fall back to host networking or host devices. Only temporary state is writable.
exec bwrap --unshare-all --die-with-parent --ro-bind /usr /usr \
  --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib /lib64 \
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /dev/shm \
  --ro-bind "$engine" /engine --ro-bind "$px" /opt/px4 \
  --chdir /tmp --clearenv --setenv PATH /usr/bin --setenv HOME /tmp /bin/bash -eu <<'SANDBOX'
PX4_SIM_MODEL=sihsim_quadx /opt/px4/bin/px4 -d >/tmp/pxlog 2>&1 &
sleep 4
cd /engine
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createGcsEngine } from '/engine/dist/index.js';
import { setTimeout as wait } from 'node:timers/promises';
const g = createGcsEngine({
  dbPath: ':memory:',
  security: { allowFlightControlCommands: true },
  logLevel: 'silent',
});
await g.engine.start();
for (const [id, opts] of [['px', { type: 'udp', mode: 'server', localHost: '127.0.0.1', localPort: 14540 }]]) {
  try {
    await g.connections.addLink({ id, ...opts });
    await g.connections.connect(id);
    await wait(2700);
    const v = g.vehicles.listVehicles().find((v) => v.identity.linkId === id && v.identity.componentId === 1),
      k = v.identity.vehicleKey;
    if (v.armed !== false) throw Error('armed or unknown');
    await g.vehicles.requestAutopilotVersion(k);
    g.vehicles.trustVehicle(k, true);

    const sync = await g.parameters.syncParameters(k, { timeoutMs: 25000 });
    if (!sync.complete) throw Error('sync');
    console.log(id, g.vehicles.getVehicle(k).identity.firmwareVersion?.formatted, sync.receivedCount);

    g.vehicles.setActiveVehicle(k);
    const auth = { authorized: true, actor: 'sitl' };
    assert.equal(v.identity.firmwareFamily, 'px4');
    assert.equal(g.parameters.getParameter(k, 'SYS_AUTOSTART').value, 10040);
    assert.equal(g.parameters.getParameter(k, 'MC_AT_APPLY').value, 1);
    // Both simulated pilot streams have the same axes. The vehicle emits its own RC_CHANNELS.
    // The sandbox is mandatory, including for failure paths.
    let throttle = 1000;
    const joy = setInterval(
      () =>
        g.inputs
          .joystick(k, {
            auth,
            deadman: true,
            sampleMs: Date.now(),
            pitch: 0,
            roll: 0,
            yaw: 0,
            throttle: (throttle - 1000) / 1000,
          })
          .catch(() => {}),
      60,
    );
    const stick = setInterval(
      () =>
        g.flightControl.router
          .sendMessage(id, 'RC_CHANNELS_OVERRIDE', {
            target_system: 1,
            target_component: 1,
            chan1_raw: 1500,
            chan2_raw: 1500,
            chan3_raw: throttle,
            chan4_raw: 1500,
            chan5_raw: 1500,
            chan6_raw: 1500,
            chan7_raw: 1500,
            chan8_raw: 1500,
          })
          .catch(console.error),
      50,
    );
    try {
      const snap = () => g.telemetry.getSnapshot(k);
      const log = () => {
        const s = snap();
        console.log(
          s.flight.modeName,
          s.flight.armed,
          s.flight.landedState,
          s.flight.globalPosition.value?.relativeAltM,
          s.rcChannels.value?.channels.slice(0, 5),
          s.recentStatusTexts.slice(-3).map((x) => x.text),
        );
      };
      for (const m of [65, 245, 33]) await g.telemetry.requestRate(k, m, 5, 'essential');
      console.log(g.parameters.getParameter(k, 'COM_RC_IN_MODE').value);
      await wait(4000);
      log();
      await wait(8000);
      log();
      let review;
      const fc = g.flightControl;
      const cmd = async (p) => {
        const r = await p;
        console.log(r.message);
        await wait(1500);
        log();
        assert(r.accepted);
      };
      await cmd(fc.setFlightMode(k, 'POSCTL', auth));
      await cmd(fc.armDisarm(k, true, auth));
      try {
        await cmd(fc.takeoff(k, 12, auth, 'above-launch'));
        throttle = 1500;
        await wait(12500);
        log();
        await cmd(fc.setFlightMode(k, 'POSCTL', auth));
        await wait(2500);
        log();
        assert(Math.abs(snap().flight.globalPosition.value.relativeAltM - 12) < 2);
        const { tuneReview } = await import('/engine/dist/api/tune-review.js');
        const act = (a, extra = {}) =>
          tuneReview(g, k, a, { auth, firstSeenAtMs: v.firstSeenAtMs, pilotConfirmed: true, ...extra });
        let r = await act('start');
        console.log(r.phase, r.progress);
        for (let i = 0; i < 95 && r.phase === 'running'; i++) {
          await wait(1020);
          r = await act('poll', { runId: r.runId });
          console.log('Progress', r.phase, r.progress);
          if (i % 5 === 0) log();
        }
        console.log('end', r.phase);
        review = async () => {
          const s = await act('verify', { runId: r.runId });
          console.log('verification', s.phase, s.changes);
          assert.equal(s.phase, 'review');
          assert(s.changes.length > 0);
          const accepted = await act('accept', { runId: r.runId, review: s.review, confirmGains: true });
          assert.equal(accepted.phase, 'accepted');
          console.log('PASS', accepted.phase);
        };
      } finally {
        log();
        if (snap().flight.armed) await cmd(fc.setFlightMode(k, 'AUTO.LAND', auth));
        for (let i = 0; i < 100 && snap().flight.armed; i++) await wait(1000);
        log();
      }
      assert.equal(snap().flight.armed, false);
      await review();
    } finally {
      clearInterval(stick);
      clearInterval(joy);
    }
  } catch (e) {
    console.log(e);
    process.exitCode = 1;
  }
}
await g.engine.stop();
JS
SANDBOX
