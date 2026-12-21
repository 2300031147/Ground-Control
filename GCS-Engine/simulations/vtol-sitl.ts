import { createGcsEngine } from '../src/index.js';
import { previewSettings } from '../src/api/settings.js';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
const px = process.argv[2] === 'px4';
assert(['px4', 'ardupilot'].includes(process.argv[2] ?? ''));
const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
const auth = { authorized: true, actor: 'sitl' };
await g.engine.start();
try {
  await g.connections.addLink({
    id: 'sim',
    type: 'udp',
    mode: 'server',
    localHost: '127.0.0.1',
    localPort: px ? 14540 : 14639,
  });
  await g.connections.connect('sim');
  await wait(2400);
  const v = g.vehicles.listVehicles()[0]!;
  assert(v, 'No heartbeat');
  const key = v.identity.vehicleKey;
  console.log(key, v.identity.firmwareFamily, v.identity.mavType, v.armed);
  assert.equal(v.identity.firmwareFamily, process.argv[2]);
  await g.vehicles.requestAutopilotVersion(key).catch(() => {});
  const sync = await g.parameters.syncParameters(key, { timeoutMs: 35000 });
  console.log(sync.receivedCount, sync.complete, g.vehicles.getVehicle(key).identity.firmwareVersion?.formatted);
  const val = (n: string) => g.parameters.getParameter(key, n)?.value;
  for (const n of [
    'Q_ENABLE',
    'Q_OPTIONS',
    'Q_TRANS_DECEL',
    'AIRSPEED_CRUISE',
    'WP_RADIUS',
    'FW_AIRSPD_TRIM',
    'VT_B_DEC_MSS',
    'VT_B_TRANS_DUR',
    'MPC_XY_CRUISE',
    'NAV_ACC_RAD',
    'FW_RR_P',
    'RLL_RATE_P',
    'SYS_AUTOSTART',
    'SIM_SPEEDUP',
  ])
    if (val(n) != null) console.log(n, val(n));
  console.log(
    'attitude',
    g.telemetry.getSnapshot(key).flight.attitude.freshness,
    'tracking',
    g.inspector.tuning(key).length,
  );
  assert(sync.complete);
  assert.equal(v.armed, false);
  assert.equal(px ? val('SYS_AUTOSTART') : val('SIM_SPEEDUP'), px ? 10043 : 1);
  assert.equal(g.telemetry.getSnapshot(key).flight.attitude.freshness, 'current');
  assert(g.inspector.tuning(key).length);
  assert.equal(process.env.GCS_DISPOSABLE_SITL, 'yes', 'Use disposable SITL only');
  g.vehicles.trustVehicle(key, true);
  if (px) {
    const { token } = await g.inputs.terminal(key, { auth, action: 'open', confirmed: true });
    let output = '';
    try {
      for (let i = 0; i < 30; i++) {
        await wait(130);
        output += (
          await g.inputs.terminal(key, { auth, action: 'exchange', token, input: i === 1 ? 'ver all\n' : '' })
        ).output;
        if (output.includes('PX4 version') && output.trim().endsWith('pxh>')) break;
      }
      console.log('shell', output.slice(0, 350));
      assert.match(output, /PX4 (git|version)/);
    } finally {
      await g.inputs.terminal(key, { auth, action: 'close', token });
    }
  }
  const gain = px ? 'FW_RR_P' : 'RLL_RATE_P',
    original = val(gain)!;
  const changed = Math.fround(original * 1.01);
  const review = previewSettings(g, key, { [gain]: changed });
  try {
    const applied = await g.parameters.applyFile(key, review.text, review.revision, auth);
    assert(applied.complete, applied.error);
    assert.equal((await g.parameters.refreshParameter(key, gain)).value, changed);
  } finally {
    await g.parameters.setParameter(key, gain, original, auth);
    assert.equal((await g.parameters.refreshParameter(key, gain)).value, original);
  }
  console.log('gain verified and restored');
  const lat = px ? 47.397742 : -35.363261,
    lon = px ? 8.545594 : 149.16523;
  const commands = px ? [84, 16, 189, 16, 85] : [16, 84, 16, 16, 85];
  const mission = {
    type: 'mission' as const,
    items: commands.map((command, seq) => ({
      command,
      seq,
      current: false,
      autocontinue: true,
      frame: 3,
      param1: 0,
      param2: 0,
      param3: 0,
      param4: null,
      latDeg:
        lat + (command === 189 || seq === commands.length - 2 ? 0.006 : command === 16 && seq !== 0 ? 0.01 : 0),
      lonDeg: lon,
      altM: command === 85 || (!px && seq === 0) ? 0 : 60,
    })),
  };
  if (!px) {
    const conflict = structuredClone(mission);
    conflict.items[2]!.command = 189;
    assert.throws(() => g.missions.checkLanding(key, conflict), /RTL_AUTOLAND/);
  }
  const short = structuredClone(mission);
  short.items.at(-2)!.latDeg = lat + 0.0001;
  await assert.rejects(g.missions.uploadMission(key, short, auth), /transition distance/);
  console.log(g.missions.checkLanding(key, mission));
  await g.missions.uploadMission(key, mission, auth);
  const read = await g.missions.downloadMission(key);
  console.log(
    'readback',
    read.items.map((p) => [p.command, p.frame, p.altM, p.latDeg, p.lonDeg, p.param4]),
  );
  assert.deepEqual(
    read.items.map((i) => i.command),
    commands,
  );
  for (const [i, item] of read.items.entries()) {
    if (item.command === 189 || (!px && i === 0)) continue;
    const expected = mission.items[i]!;
    assert(
      Math.abs(item.latDeg - expected.latDeg) < 1e-6 && Math.abs(item.lonDeg - expected.lonDeg) < 1e-6,
      'Position mismatch at ' + i,
    );
    assert.equal(item.altM, expected.altM);
  }
  console.log(g.missions.checkLanding(key, read));
  console.log('PASS');
} finally {
  await g.engine.stop();
}
