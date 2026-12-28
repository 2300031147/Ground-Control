import { it, expect } from 'vitest';
import { configureBase, ReceiverStream, ubx } from '../../src/services/rtk/base-station.js';
import { decodeSbs } from '../../src/api/station-runtime.js';
import { validateWaypointFields } from '../../src/services/missions/waypoints.js';
import { planItem, importPlan, exportPlan } from '../../src/services/missions/plan-file.js';
import { StationRuntime } from '../../src/api/station-runtime.js';
import type { GcsBackendApi } from '../../src/api/index.js';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { vi } from 'vitest';

it('decodes fragmented receiver updates, rejects corrupt packets and preserves high precision ECEF', () => {
  const r = new ReceiverStream(() => {
    throw Error('unexpected correction');
  });
  const capture = Buffer.alloc(40);
  capture.writeUInt32LE(125, 8);
  capture.writeInt32LE(-637100000, 12);
  capture.writeInt8(-13, 24);
  capture.writeUInt32LE(7812, 28);
  capture[36] = 1;
  const bytes = ubx(1, 0x3b, capture);
  r.push(bytes.subarray(0, 17));
  expect(r.survey).toBeUndefined();
  r.push(bytes.subarray(17));
  expect(r.survey?.seconds).toEqual(125);
  expect(r.survey?.valid).toBe(true);
  const fixed = configureBase({
    mode: 'fixed',
    position: { ecef: r.survey!.ecef, accuracyM: r.survey!.accuracyM },
  });
  expect(fixed.readInt32LE(10)).toBe(-637100000);
  expect(fixed.readInt8(22)).toBe(-13);
  const survey = configureBase({ mode: 'survey', seconds: 90, accuracyM: 1.25 });
  expect(survey.readUInt32LE(30)).toBe(90);
  expect(survey.readUInt32LE(34)).toBe(12500);
  bytes[15] = 55;
  r.push(bytes);
  expect(r.invalid).toBe(1);
  expect(() => configureBase({ mode: 'fixed', position: { ecef: [0, 0, 0], accuracyM: 1 } })).toThrow();
});
it('only reports SBS aircraft positions with populated, valid coordinates', () => {
  const line = 'MSG,3,1,1,AB12CD,1,,,,,,4500,,,21.12,73.1';
  expect(decodeSbs(line)).toMatchObject({ latitude: 21.12, longitude: 73.1, altitudeFt: 4500 });
  expect(decodeSbs(line.replace('21.12', ''))).toBeUndefined();
  expect(decodeSbs(line.replace('73.1', '190'))).toBeUndefined();
});
it('guards waypoint values before replacement without rejecting the Plane radius', () => {
  const p = planItem(0, 16, 1, 2, 30);
  const verify = (mavType: number, changes: Partial<typeof p>) =>
    validateWaypointFields({ type: 'mission', items: [{ ...p, ...changes }] }, mavType);
  for (const type of [1, 2, 10]) {
    expect(() => verify(type, { param1: 1.5 })).toThrow(/hold/);
    expect(() => verify(type, { param4: 90 })).toThrow(/heading/);
  }
  expect(() => verify(2, { param2: 5 })).toThrow(/radius/);
  expect(() => verify(1, { param2: 5 })).not.toThrow();
});
it('preserves terrain height and command frame and rejects ambiguous height', () => {
  const point = {
    type: 'SimpleItem',
    frame: 0,
    command: 16,
    params: [0, 0, 0, null, 40, -2, null],
    AltitudeMode: 3,
    Altitude: 88,
    autoContinue: true,
  };
  const file = {
    fileType: 'Plan',
    version: 1,
    mission: {
      version: 2,
      firmwareType: 3,
      vehicleType: 2,
      plannedHomePosition: [40, -2, 500],
      items: [
        point,
        { type: 'SimpleItem', frame: 2, command: 178, autoContinue: true, params: [1, 12, -1, 0, 0, 0, 0] },
      ],
    },
    geoFence: { version: 1, polygon: [] },
    rallyPoints: { version: 1, points: [] },
  };
  const loaded = importPlan(JSON.stringify(file));
  expect(loaded.mission.items[0]).toMatchObject({ altM: 88, frame: 10 });
  expect(importPlan(exportPlan(loaded))).toEqual(loaded);
  point.AltitudeMode = 0;
  expect(() => importPlan(JSON.stringify(file))).toThrow(/altitude/);
});

it('receives fragmented SBS reports over loopback and clears them on disconnect', async () => {
  const server = createServer((socket) => {
    socket.write('MSG,3,1,1,AB');
    socket.write('12CD,1,,,,,,4500,,,21.12,73.1\r\n');
  });
  server.listen(0, '127.0.0.1');
  const runtime = new StationRuntime({} as GcsBackendApi);
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing port');
    await runtime.action({ action: 'traffic-start', host: '127.0.0.1', port: address.port });
    await vi.waitFor(() => expect(runtime.status().traffic[0]?.icao).toBe('AB12CD'));
    await runtime.action({ action: 'traffic-stop' });
    expect(runtime.status().traffic).toEqual([]);
  } finally {
    runtime.stop();
    server.close();
  }
});

it('keeps consecutive RTCM frames ordered and discards pending frames after controller replacement', async () => {
  const v = {
    identity: { vehicleKey: 'usb:1:1', trusted: true },
    firstSeenAtMs: 1,
    connectionStatus: 'connected',
    heartbeatAgeMs: 300,
  };
  const sent: number[] = [];
  const runtime = new StationRuntime({
    vehicles: { getVehicle: () => v, getActiveVehicle: () => v },
    rtkTerrain: { injectRtcm: async (frame: Buffer) => sent.push(frame[0]!) },
  } as unknown as GcsBackendApi);
  const stream = runtime as unknown as {
    selected: unknown;
    forward: (frame: Buffer) => void;
    correctionChain: Promise<void>;
  };
  stream.selected = { key: v.identity.vehicleKey, firstSeen: v.firstSeenAtMs };
  for (const i of [1, 2, 3]) stream.forward(Buffer.from([i]));
  await stream.correctionChain;
  expect(sent).toEqual([1, 2, 3]);
  stream.forward(Buffer.from([4]));
  v.firstSeenAtMs = 2;
  await stream.correctionChain;
  expect(sent).toEqual([1, 2, 3]);
  expect(runtime.status().forwarding).toBeUndefined();
});
