// Run after npm run build. Only connects to an isolated child SITL process.
// Usage: node simulations/mission-readback.mjs /path/to/arducopter [arduplane ardurover]
import { createGcsEngine } from '../dist/index.js';
import { planItem } from '../dist/services/missions/plan-file.js';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomInt } from 'node:crypto';
import { join, basename, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const models = { arducopter: 'quad', arduplane: 'plane', ardurover: 'rover' };
const programs = process.argv.slice(2);
assert(programs.length, 'Pass one or more local ArduPilot SITL binaries');
for (const program of programs) {
  const model = models[basename(program)];
  assert(model, 'Expected arducopter, arduplane or ardurover');
  const dir = await mkdtemp(join(tmpdir(), 'gcs-mission-'));
  const port = randomInt(30000, 48000);
  const sys = randomInt(10, 200);
  const key = 'sitl:' + sys + ':1';
  const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent', security: { allowFlightControlCommands: true } });
  const sim = spawn(resolve(program), ['-w', '-M', model, '--base-port', String(port), '-I0',
    '--sysid', String(sys), '--serial1=none', '--serial2=none'], { cwd: dir });
  let log = '';
  sim.stdout.on('data', chunk => { log += chunk; });
  sim.stderr.on('data', chunk => { log += chunk; });
  const exit = once(sim, 'exit');
  try {
    await g.engine.start();
    for (let i = 0; i < 100 && !log.includes('Waiting for connection') && sim.exitCode === null; i++) await wait(50);
    assert(log.includes('SERIAL0 on TCP port ' + port) && sim.exitCode === null, log);
    await g.connections.addLink({ id: 'sitl', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await g.connections.connect('sitl');
    for (let i = 0; i < 120 && !g.vehicles.getActiveVehicle(); i++) await wait(100);
    // The first heartbeat can precede initialization of the mission store.
    await wait(3000);
    const v = g.vehicles.getActiveVehicle();
    assert.equal(v?.identity.vehicleKey, key);
    assert.equal(v.armed, false);
    assert.equal(v.identity.firmwareFamily, 'ardupilot');
    g.vehicles.trustVehicle(key, true);
    const auth = { actor: 'sitl-regression', authorized: true };
    const a = planItem(0, model === 'quad' ? 22 : 16, -35.36216, 149.16413, 30);
    const b = planItem(1, 16, -35.36330, 149.16521, 40);
    const plan = { type: 'mission', items: [a,b] };
    let next = plan;
    for (const mode of ['initial', 'replacement', 'download and re-upload', 'single item']) {
      if (mode === 'single item') next = { type: 'mission', items: [a] };
      await g.missions.uploadMission(key, next, auth);
      const read = await g.missions.downloadMission(key);
      assert.deepEqual(read.items.map(i => [i.seq, i.command, i.altM]), next.items.map(i => [i.seq, i.command, i.altM]));
      assert(Math.abs(read.items[0].latDeg - a.latDeg) < 1e-6);
      console.log(model, mode, JSON.stringify(read.items.map(i => [i.seq,i.command,i.altM,i.latDeg,i.lonDeg])));
      if (mode === 'replacement') {
        next = read;
        await g.flightControl.setCurrentMissionItem(key, 2, auth);
        console.log(model, 'confirmed MISSION_CURRENT sequence 2');
      }
    }
    const wpl = ['QGC WPL 110','0 1 0 16 0 0 0 0 -35.362 149.164 584 1',
      '1 0 3 22 0 0 0 NaN -35.36216 149.16413 30 1','2 0 3 16 0 0 0 NaN -35.36330 149.16521 40 1'].join('\n');
    assert.throws(() => g.missions.importWpl(wpl), /home/);
    await g.missions.uploadMission(key, g.missions.importWpl(wpl, 'mission', 'home'), auth);
    assert.deepEqual((await g.missions.downloadMission(key)).items.map(i => i.command), [22, 16]);
    console.log(model, 'WPL home excluded, takeoff first');
    for (const fields of [{param1:1.5},{param4:90},{param2:5}]) {
      const changed = {type:'mission',items:[a,{...b,...fields}]};
      const allowed = model === 'plane' && fields.param2 === 5;
      if (allowed) await g.missions.uploadMission(key, changed, auth);
      else await assert.rejects(g.missions.uploadMission(key, changed, auth), /Mission unchanged/);
      const actual = await g.missions.downloadMission(key);
      if (allowed) assert.equal(actual.items[1].param2,5);
      else assert.deepEqual(actual.items.map(i => [i.command,i.param1,i.param2,i.param4 || 0]),
        [[22,0,0,0],[16,0,0,0]]);
      console.log(model, JSON.stringify(fields), allowed ? 'retained' : 'blocked before replacement');
    }
    const more = [
      {type: 'mission', items: [a, b, {...b, seq: 2, command: 20}]},
      {type: 'mission', items: [a, b, {...b, seq: 2, command: 206, param1: 10, param3: 1}]},
      {type: 'mission', items: [a, b, {...b, seq: 2, command: 177, param1: 1, param2: 2}]},
      {type: 'rally', items: [{...b, seq: 0, command: 5100, param4: 0}]},
      {type: 'fence', items: [{...b, seq: 0, command: 5003, param1: 120, param4: 0, frame: 0, altM: 0}]},
    ];
    if (model === 'quad') more.push({type: 'mission', items: [a,b,{...b, seq: 2, command: 21, altM: 0}]});
    for (const test of more) {
      await g.missions.uploadMission(key, test, auth);
      const read = await g.missions.downloadMission(key, test.type);
      assert.deepEqual(read.items.map(i => i.command), test.items.map(i => i.command));
      if (test.items.at(-1).command === 177) assert.equal(read.items.at(-1).param1, 1);
      console.log(model, test.type, 'verified', read.items.map(i => i.command).join(','));
    }
    for (const type of ['mission', 'fence', 'rally']) {
      await g.missions.clearMission(key, type, auth);
      assert.equal((await g.missions.downloadMission(key, type)).items.length, 0);
      console.log(model, type, 'clear confirmed');
    }
  } finally {
    sim.kill();
    await exit;
    await g.engine.stop();
    await rm(dir, { recursive: true, force: true });
  }
}
