import net from 'node:net';
import { StickState } from '../../src/services/flight-control/linux-stick.js';
import { NtripClient } from '../../src/services/rtk/ntrip.js';
import { it, expect } from 'vitest';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { createGcsEngine } from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { media } from '../../src/api/media.js';
import { actuatorValues } from '../../src/api/actuators.js';
import { RtcmDecoder, caster } from '../../src/services/rtk/ntrip.js';
import { evidence } from '../../src/api/evidence.js';

const frame = Buffer.from('d300023ed0a4e000', 'hex');

it('reassembles RTCM across reads and recovers after a bad checksum', () => {
  const decoder = new RtcmDecoder();
  expect([...decoder.push(Buffer.concat([Buffer.from('junk'), frame.subarray(0, 4)]))]).toEqual([]);
  expect([
    ...decoder.push(Buffer.concat([frame.subarray(4), Buffer.from('d300023ed0000000', 'hex'), frame])),
  ]).toEqual([frame, frame]);
  expect(decoder.rejected).toBe(1);
  expect(() => caster.parse({ url: 'http://example.org/test', username: 'u', password: 'p' })).toThrow();
});

it('maps rotor geometry and rejects duplicate motor outputs', () => {
  expect(
    actuatorValues(
      { kind: 'geometry', rotors: [{ axis: [0, 0, -1], position: [1, 2, 3], ct: 1, km: 0, reversible: true }] },
      false,
    ),
  ).toMatchObject({ CA_R_REV: 1, CA_ROTOR0_AZ: -1, CA_ROTOR0_PY: 2 });
  const output = { bank: 'MAIN' as const, channel: 1, functionId: 101, min: 1000, max: 2000 };
  expect(() => actuatorValues({ kind: 'outputs', outputs: [output, { ...output, channel: 2 }] }, false)).toThrow(
    /Duplicate/,
  );
  expect(actuatorValues({ kind: 'airframe', preset: 'quadX' }, true)).toEqual({ FRAME_CLASS: 1, FRAME_TYPE: 1 });
});

it('stores XYZ tiles locally and rolls back a malformed batch', async () => {
  const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
  await g.engine.start();
  try {
    const t = { pack: 'test', z: 1, x: 0, y: 0 },
      base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    await expect(
      media(g, 'POST maps/import', [
        { ...t, base64 },
        { ...t, x: 1, base64: 'YWJj' },
      ]),
    ).rejects.toThrow();
    expect(await media(g, 'GET maps', null)).toEqual([]);
    await media(g, 'POST maps/import', [{ ...t, base64 }]);
    expect(await media(g, 'POST maps/read', t)).toEqual({ mime: 'image/png', base64 });
    expect(await media(g, 'POST maps/delete', { pack: 'test', confirm: true })).toEqual({ removed: 1 });
    await expect(media(g, 'POST video/probe', { uri: 'file:///tmp/a' })).rejects.toThrow();
  } finally {
    await g.engine.stop();
  }
});

it('delivers live manual input, Remote ID and local caster data over simulated MAVLink', async () => {
  const sim = createArduPilotSimulator({ sysId: 1 });
  sim.params.push({ name: 'INS_ACCOFFS_X', type: 9, value: 0.25 });
  const port = await sim.startTcpServer(0);
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'gnss/data' });
    res.write(frame);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const g = createGcsEngine({
    dbPath: ':memory:',
    logLevel: 'silent',
    security: { allowFlightControlCommands: true },
  });
  await g.engine.start();
  const k = 'live:1:1',
    auth = { authorized: true, actor: 'sim' };
  try {
    await g.connections.addLink({ id: 'live', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await g.connections.connect('live');
    sim.emitHeartbeat();
    await delay(60);
    const sample = { auth, deadman: true, pitch: -0.5, roll: 0.2, yaw: 0, throttle: 0.25, sampleMs: Date.now() };
    await expect(g.inputs.joystick(k, sample)).rejects.toThrow(/trust/i);
    g.vehicles.trustVehicle(k, true);
    await g.inputs.joystick(k, sample);
    await expect(g.inputs.joystick(k, sample)).rejects.toThrow(/stale/i);
    await g.inputs.remoteId(k, {
      auth,
      targetComponent: 236,
      confirmBroadcast: true,
      operatorId: 'TEST',
      locationType: 1,
      latitude: 12,
      longitude: 15,
      fixMs: Date.now(),
      altitudeGeoM: 42,
      description: 'Test',
    });
    g.inputs.startCaster(k, {
      auth,
      config: { url: 'http://127.0.0.1:' + (server.address() as any).port + '/mount' },
    });
    for (let i = 0; i < 50 && !sim.receivedRtcmFragments.length; i++) await delay(20);
    expect(sim.receivedRtcmFragments).toHaveLength(1);
    expect(g.inputs.stopCaster(k).state).toBe('stopped');
    expect(sim.receivedInputs).toHaveLength(4);
    expect(sim.receivedInputs[0]?.fields).toMatchObject({ x: -500, y: 200, z: 250, r: 0 });
    expect(sim.receivedInputs[1]?.fields).toMatchObject({ operator_latitude: 120000000 });
    expect(sim.receivedInputs[2]?.fields.operator_id).toBe('TEST');
    await g.inputs.updateRemoteId(k, {
      auth,
      targetComponent: 236,
      confirmBroadcast: true,
      latitude: 13,
      longitude: 15,
      fixMs: Date.now(),
      altitudeGeoM: 42,
    });
    await g.parameters.syncParameters(k);
    expect(sim.receivedInputs[4]?.fields.operator_latitude).toBe(130000000);
    const backupId = g.parameters.createBackup(k).backupId;
    await g.parameters.setParameter(k, 'INS_ACCOFFS_X', 0.5, auth);
    expect((await evidence(g, k, { group: 'accelerometer', backupId })).changes).toMatchObject([
      { valueA: 0.25, valueB: 0.5 },
    ]);
  } finally {
    await g.engine.stop();
    server.closeAllConnections();
    server.close();
    await sim.stop();
  }
});

it('requires deadman release, neutral axes and low throttle for device engagement', () => {
  const map = (axis: number) => ({ axis, reverse: false, deadband: 0.1 });
  const stick = new StickState({
    device: '/dev/input/js0',
    deadmanButton: 0,
    pitch: map(0),
    roll: map(1),
    yaw: map(2),
    throttle: map(3),
  });
  const event = (kind: number, index: number, value: number) => {
    const b = Buffer.alloc(8);
    b.writeInt16LE(value, 4);
    b[6] = kind;
    b[7] = index;
    stick.consume(b);
  };
  for (let i = 0; i < 4; i++) event(130, i, 0);
  event(129, 0, 1);
  expect(stick.sample()).toBeUndefined();
  event(1, 0, 0);
  event(1, 0, 1);
  expect(stick.sample()).toBeUndefined();
  event(2, 3, -32767);
  expect(stick.sample()).toBeUndefined();
  event(1, 0, 0);
  event(1, 0, 1);
  expect(stick.sample()?.throttle).toBe(0);
  event(2, 1, 32767);
  expect(stick.sample()?.roll).toBe(1);
  event(1, 0, 0);
  expect(stick.sample()).toBeUndefined();
});

it('negotiates a legacy ICY caster and sends checked NMEA GGA', async () => {
  const gga = '$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47';
  let received = '';
  const server = net.createServer((s) => {
    s.on('data', (chunk) => {
      received += chunk.toString();
    });
    s.once('data', () => s.write(Buffer.concat([Buffer.from('ICY 200 OK\r\n'), frame])));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const frames: Buffer[] = [];
  const client = new NtripClient(
    { url: 'http://127.0.0.1:' + (server.address() as any).port + '/test', revision: 1, gga },
    async (f) => {
      frames.push(f);
    },
  );
  try {
    for (let i = 0; i < 50 && !received.includes(gga); i++) await delay(20);
    expect(received).toContain('GET /test HTTP/1.0');
    expect(received).toContain(gga);
    expect(frames).toEqual([frame]);
  } finally {
    client.stop();
    server.close();
  }
});
