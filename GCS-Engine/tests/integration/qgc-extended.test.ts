import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { createGcsEngine, parseDataFlashSummary, parseULogSummary } from '../../src/index.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';

async function waitUntil(pred: () => boolean, timeoutMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pred()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('Extended QGC-Comparable Backend Capabilities', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('supports full MAVFTP lifecycle and dynamic gzipped COMPONENT_METADATA parameter enrichment', async () => {
    const compMetaDoc = {
      version: 3,
      parameters: [
        {
          name: 'BAT{n}_CAPACITY',
          shortDesc: 'Battery {n} capacity',
          units: 'mAh',
          min: 100,
          max: 50000,
          rebootRequired: false,
        },
      ],
    };
    const gzMeta = zlib.gzipSync(Buffer.from(JSON.stringify(compMetaDoc)));

    const sim = createPx4Simulator({
      sysId: 1,
      files: {
        '/etc/version.txt': new TextEncoder().encode('px4-v1.15\n'),
        '/etc/params.json.gz': new Uint8Array(gzMeta),
      },
    });
    const tcpPort = await sim.startTcpServer(0);

    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();
    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'ftp-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port: tcpPort });
    await gcs.connections.connect('ftp-tcp');
    sim.emitHeartbeat();
    await waitUntil(() => gcs.vehicles.listVehicles().length > 0);
    const vKey = 'ftp-tcp:1:1';

    // MAVFTP directory list, upload, download, crc, remove
    const dirEntries = await gcs.vehicles.listDirectory(vKey, '/etc');
    expect(dirEntries.some((e) => e.kind === 'file' && e.name === 'version.txt')).toBe(true);

    await gcs.vehicles.createDirectory(vKey, '/etc/custom');
    await gcs.vehicles.uploadFile(vKey, '/etc/custom/test.txt', new TextEncoder().encode('hello-mavftp'));
    const downloaded = await gcs.vehicles.downloadFile(vKey, '/etc/custom/test.txt');
    expect(new TextDecoder().decode(downloaded)).toBe('hello-mavftp');
    expect(await gcs.vehicles.calcFileCrc32(vKey, '/etc/custom/test.txt')).toBe(12);
    await gcs.vehicles.removeFile(vKey, '/etc/custom/test.txt');
    await gcs.vehicles.removeDirectory(vKey, '/etc/custom');

    // Dynamic Component Metadata load over MAVFTP + {n} wildcard resolution
    await gcs.parameters.syncParameters(vKey);
    const loadedCount = await gcs.parameters.loadComponentMetadataFromMavftp(vKey, 'mftp:///etc/params.json.gz');
    expect(loadedCount).toBe(1);
    const batParam = gcs.parameters.getParameter(vKey, 'BAT1_CAPACITY');
    expect(batParam?.metadata?.description).toBe('Battery 1 capacity');
    expect(batParam?.metadata?.min).toBe(100);
  });

  it('supports Camera/Gimbal commands & telemetry, RTK RTCM fragmentation, ADS-B, and Terrain grid serving', async () => {
    const sim = createPx4Simulator({ sysId: 3 });
    const tcpPort = await sim.startTcpServer(0);

    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();
    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'ext-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port: tcpPort });
    await gcs.connections.connect('ext-tcp');
    sim.emitHeartbeat();
    await waitUntil(() => gcs.vehicles.listVehicles().length > 0);
    const vKey = 'ext-tcp:3:1';
    const auth = { authorized: true, actor: 'payload-operator' };

    // Camera & Gimbal commands
    const capRes = await gcs.camera.startImageCapture(vKey, auth, { intervalS: 2, totalImages: 5 });
    expect(capRes.accepted).toBe(true);
    const gimRes = await gcs.camera.setGimbalPitchYaw(vKey, -45, 90, auth);
    expect(gimRes.accepted).toBe(true);

    // Camera / VideoStream / Gimbal / ADS-B / TerrainReport telemetry
    sim.sendMessage('VIDEO_STREAM_INFORMATION', {
      stream_id: 1,
      count: 1,
      type: 1,
      flags: 1,
      framerate: 30,
      resolution_h: 1920,
      resolution_v: 1080,
      bitrate: 4000000,
      name: 'MainHD',
      uri: 'rtsp://192.168.144.25:8554/main.264',
    });
    sim.sendMessage('ADSB_VEHICLE', {
      ICAO_address: 0xabcdef,
      lat: 374250000,
      lon: -1220800000,
      altitude: 150000,
      heading: 18000,
      hor_velocity: 4500,
      ver_velocity: 100,
      callsign: 'N12345',
      squawk: 1200,
      emitter_type: 1,
      tslc: 1,
      flags: 0x1f,
    });
    await waitUntil(() => {
      const s = gcs.telemetry.getSnapshot(vKey);
      return Boolean(s.videoStreams['1:1']?.value && s.adsbTraffic[0xabcdef]?.value);
    });

    const snap = gcs.telemetry.getSnapshot(vKey);
    expect(snap.videoStreams['1:1']?.value?.uri).toBe('rtsp://192.168.144.25:8554/main.264');
    expect(snap.adsbTraffic[0xabcdef]?.value?.callsign).toBe('N12345');

    // RTK RTCM fragmentation (400 bytes -> 3 fragments: 180 + 180 + 40)
    const rtcm = new Uint8Array(400).fill(0xd3);
    const fragsSent = await gcs.rtkTerrain.injectRtcm(rtcm, { vehicleKey: vKey });
    expect(fragsSent).toBe(3);
    await waitUntil(() => sim.receivedRtcmFragments.length >= 3);
    expect(sim.receivedRtcmFragments).toHaveLength(3);
    expect(sim.receivedRtcmFragments[0]?.len).toBe(180);
    expect(sim.receivedRtcmFragments[2]?.len).toBe(40);

    expect(await gcs.rtkTerrain.injectRtcm(new Uint8Array(360), { vehicleKey: vKey })).toBe(3);
    await waitUntil(() => sim.receivedRtcmFragments.length === 6);
    expect(sim.receivedRtcmFragments.slice(3).map(f => f.len)).toEqual([180,180,0]);

    // Terrain request -> TERRAIN_DATA grid reply
    gcs.rtkTerrain.setElevationProvider(() => 142);
    sim.sendMessage('TERRAIN_REQUEST', {
      lat: 374200000,
      lon: -1220800000,
      grid_spacing: 100,
      mask: 1,
    });
    await waitUntil(() => sim.receivedTerrainTiles.length >= 1);
    expect(sim.receivedTerrainTiles).toHaveLength(1);
    expect(sim.receivedTerrainTiles[0]?.data[0]).toBe(142);
    gcs.rtkTerrain.setElevationProvider((lat,lon) => Math.round(111319.49*lat/100)*100 + Math.round(111319.49*lon/100));
    sim.sendMessage('TERRAIN_REQUEST', {lat:0,lon:0,grid_spacing:100,mask:(1n<<55n)|1n});
    await waitUntil(() => sim.receivedTerrainTiles.length === 3);
    expect(sim.receivedTerrainTiles[1]?.data.slice(0,5)).toEqual([0,1,2,3,100]);
    expect(sim.receivedTerrainTiles[2]?.gridbit).toBe(55);
    expect(sim.receivedTerrainTiles[2]?.data[15]).toBe(2731);
  });

  it('decodes full ArduPilot DataFlash body records and PX4 ULog Format+Data samples', () => {
    // DataFlash: FMT for ATT (type 10, len 15, "IHhh" -> TimeUS, DesRoll, Roll, Pitch) + 1 ATT record
    const df = new Uint8Array(89 + 15);
    df[0] = 0xa3;
    df[1] = 0x95;
    df[2] = 0x80;
    df[3] = 10;
    df[4] = 15;
    df.set(new TextEncoder().encode('ATT\0'), 5);
    df.set(new TextEncoder().encode('IHhh\0'), 9);
    df.set(new TextEncoder().encode('TimeUS,DesRoll,Roll,Pitch\0'), 25);

    // Body record ATT at offset 89
    df[89] = 0xa3;
    df[90] = 0x95;
    df[91] = 10;
    const dfView = new DataView(df.buffer);
    dfView.setUint32(92, 500000, true);
    dfView.setUint16(96, 100, true);
    dfView.setInt16(98, -25, true);
    dfView.setInt16(100, 15, true);

    const parsedDf = parseDataFlashSummary(df, { includeRecords: true });
    expect(parsedDf.records).toHaveLength(1);
    expect(parsedDf.records![0]?.name).toBe('ATT');
    expect(parsedDf.records![0]?.fields).toEqual({ TimeUS: 500000, DesRoll: 100, Roll: -25, Pitch: 15 });

    // ULog: Header + 'F' Format + 'A' Subscription + 'D' Data sample
    const fmtStr = new TextEncoder().encode('sensor_baro:uint64_t timestamp;float pressure;');
    const addPayload = new Uint8Array(3 + 'sensor_baro'.length);
    addPayload[0] = 0; // multi_id
    new DataView(addPayload.buffer).setUint16(1, 7, true); // msg_id = 7
    addPayload.set(new TextEncoder().encode('sensor_baro'), 3);

    const dataPayload = new Uint8Array(2 + 8 + 4);
    const dpv = new DataView(dataPayload.buffer);
    dpv.setUint16(0, 7, true);
    dpv.setBigUint64(2, 999000n, true);
    dpv.setFloat32(10, 1013.25, true);

    const totalLen = 16 + (3 + fmtStr.length) + (3 + addPayload.length) + (3 + dataPayload.length);
    const ulog = new Uint8Array(totalLen);
    ulog.set([0x55, 0x4c, 0x6f, 0x67, 0x01, 0x12, 0x35, 1], 0);
    new DataView(ulog.buffer).setBigUint64(8, 1000n, true);

    let p = 16;
    const writeMsg = (typeByte: number, body: Uint8Array) => {
      new DataView(ulog.buffer).setUint16(p, body.length, true);
      ulog[p + 2] = typeByte;
      ulog.set(body, p + 3);
      p += 3 + body.length;
    };
    writeMsg(0x46, fmtStr);
    writeMsg(0x41, addPayload);
    writeMsg(0x44, dataPayload);

    const parsedUlog = parseULogSummary(ulog, { includeSamples: true });
    expect(parsedUlog?.formats.sensor_baro?.fields).toHaveLength(2);
    expect(parsedUlog?.samples).toHaveLength(1);
    expect(parsedUlog?.samples![0]?.messageName).toBe('sensor_baro');
    expect(parsedUlog?.samples![0]?.fields.pressure).toBeCloseTo(1013.25, 2);
  });
});
