#!/bin/bash
# Requires a built engine, bubblewrap, Node, ArduCopter SITL and a PX4 SIH install.
set -eu
engine=$(realpath "$(dirname "$0")/..")
ap=$(realpath "${1:?Pass the ArduCopter SITL executable}")
px=$(realpath "${2:?Pass the PX4 SIH installation directory}")
test -x "$ap" && test -x "$px/bin/px4" && test -f "$engine/dist/index.js" || exit 1
# Never fall back to host networking or host devices. Only temporary state is writable.
exec bwrap --unshare-all --die-with-parent --ro-bind /usr /usr \
  --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib /lib64 \
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /dev/shm \
  --ro-bind "$engine" /engine --ro-bind "$ap" /arducopter --ro-bind "$px" /opt/px4 \
  --chdir /tmp --clearenv --setenv PATH /usr/bin --setenv HOME /tmp --setenv FRAME "${FRAME:-quadx}" --setenv REQUIRE_RPM "${REQUIRE_RPM:-1}" --setenv SWAP "${SWAP:-0}" /bin/bash -eu <<'SANDBOX'
mkdir /tmp/ap
cd /tmp/ap
cat >quad.parm <<'PARAMETERS'
FRAME_CLASS 1
FRAME_TYPE 1
SERVO1_FUNCTION 33
SERVO2_FUNCTION 34
SERVO3_FUNCTION 35
SERVO4_FUNCTION 36
SIM_ESC_TELEM 1
PARAMETERS
case "$FRAME" in
  quadx) ;;
  plus) sed -i "s/FRAME_TYPE 1/FRAME_TYPE 0/" quad.parm ;;
  h) sed -i "s/FRAME_TYPE 1/FRAME_TYPE 3/" quad.parm ;;
  octo|octox|x8|x8plus)
    class=3
    case "$FRAME" in x8*) class=4 ;; esac
    sed -i "s/FRAME_CLASS 1/FRAME_CLASS $class/" quad.parm
    case "$FRAME" in octo|x8plus) sed -i 's/FRAME_TYPE 1/FRAME_TYPE 0/' quad.parm ;; esac
    printf 'SERVO5_FUNCTION 37\nSERVO6_FUNCTION 38\nSERVO7_FUNCTION 39\nSERVO8_FUNCTION 40\n' >>quad.parm ;;
  hexa|hexax) sed -i "s/FRAME_CLASS 1/FRAME_CLASS 2/" quad.parm; printf "SERVO5_FUNCTION 37\nSERVO6_FUNCTION 38\n" >>quad.parm; if [ "$FRAME" = hexa ]; then sed -i "s/FRAME_TYPE 1/FRAME_TYPE 0/" quad.parm; fi ;;
  *) exit 2 ;;
esac
if [ "$SWAP" = 1 ]; then
  sed -i 's/SERVO1_FUNCTION 33/SERVO1_FUNCTION 34/;s/SERVO2_FUNCTION 34/SERVO2_FUNCTION 33/' quad.parm
fi
/arducopter --wipe --defaults /tmp/ap/quad.parm --model quad --speedup 1 >/tmp/aplog 2>&1 &
cd /tmp
PX4_SIM_MODEL=sihsim_quadx /opt/px4/bin/px4 -d >/tmp/pxlog 2>&1 &
sleep 4
cd /engine
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createGcsEngine } from '/engine/dist/index.js';
import { setTimeout as wait } from 'node:timers/promises';
const g = createGcsEngine({
  dbPath: ':memory:',
  security: { allowFlightControlCommands: true, allowBenchOutputs: true },
  logLevel: 'silent',
});
await g.engine.start();
for (const [id, opts] of [
  ['ap', { type: 'tcp', mode: 'client', host: '127.0.0.1', port: 5760 }],
  ['px', { type: 'udp', mode: 'server', localHost: '127.0.0.1', localPort: 14540 }],
]) {
  try {
    await g.connections.addLink({ id, ...opts });
    await g.connections.connect(id);
    await wait(2700);
    const v = g.vehicles.listVehicles().find((v) => v.identity.linkId === id && v.identity.componentId === 1),
      k = v.identity.vehicleKey;
    if (v.armed !== false) throw Error('armed or unknown');
    await g.vehicles.requestAutopilotVersion(k);
    g.vehicles.trustVehicle(k, true);
    for (const m of [36, 291, 11030]) await g.telemetry.requestRate(k, m, m === 36 ? 10 : 5, 'normal');
    const sync = await g.parameters.syncParameters(k, { timeoutMs: 25000 });
    if (!sync.complete) throw Error('sync');
    console.log(id, g.vehicles.getVehicle(k).identity.firmwareVersion?.formatted, sync.receivedCount);
    const { identificationPlan, identifyMotor } = await import('/engine/dist/api/motor-identification.js');
    g.vehicles.setActiveVehicle(k);
    const auth = { authorized: true, actor: 'sitl' };
    const key = k;
    if (id === 'px') {
      const { tuneReview, gainNames } = await import("/engine/dist/api/tune-review.js");
      console.log("PX4 gain fields",gainNames.filter(n=>g.parameters.getParameter(k,n)), "policy",g.parameters.getParameter(k,"MC_AT_APPLY")?.value);
      await assert.rejects(tuneReview(g,k,"start",{auth,firstSeenAtMs:v.firstSeenAtMs,pilotConfirmed:true}),/airborne/);
      await assert.rejects(g.flightControl.startAutoTune(key, v.firstSeenAtMs, auth), /airborne/);
      const sample = async (roll) =>
        g.inputs.joystick(key, { auth, deadman: true, sampleMs: Date.now(), pitch: 0, roll, yaw: 0, throttle: 0 });
      for (let i = 0; i < 10; i++) {
        await sample(0.125);
        await wait(60);
      }
      const { token } = await g.inputs.terminal(key, { auth, action: 'open', confirmed: true });
      let msg = '';
      try {
        for (let i = 0; i < 30; i++) {
          await sample(0.125);
          msg += (
            await g.inputs.terminal(key, {
              auth,
              action: 'exchange',
              token,
              input: i === 1 ? 'listener manual_control_setpoint\n' : '',
            })
          ).output;
          await wait(70);
          if (msg.includes('roll:') && msg.trim().endsWith('pxh>')) break;
        }
        console.log(msg);
        assert.match(msg, /roll: 0.125/);
      } finally {
        await sample(0);
        await g.inputs.terminal(key, { auth, action: 'close', token });
      }
    }
    const p = identificationPlan(g, k);
    const expected = id !== 'ap' ? 4 : /^(octo|x8)/.test(process.env.FRAME) ? 8 : process.env.FRAME.startsWith('hexa') ? 6 : 4;
    if (p.rows.length !== expected) throw Error('Unexpected motor count');
    if (id === 'ap' && process.env.SWAP === '1' && p.rows[0].channel !== 2)
      throw Error('Swapped assignment missing');
    console.log(JSON.stringify(p.rows));
    for (const row of p.rows) {
      const r = await identifyMotor(g, k, {
        revision: p.revision,
        motor: row.motor,
        propellersRemoved: true,
        secured: true,
        auth: { actor: 'sitl', authorized: true },
      });
      console.log(JSON.stringify(r));
      if (!r.match || r.peakUs <= r.idleUs || (id === 'px' && !r.peakRpm && process.env.REQUIRE_RPM !== '0')) throw Error('mismatch');
    }
  } catch (e) {
    console.log('FAIL', id, e.message);
    process.exitCode = 1;
  }
}
await g.engine.stop();
JS
SANDBOX
