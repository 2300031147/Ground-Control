import { Recovery } from '../../src/api/recovery.js';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LocalApiServer,
  computeCrc32,
  createGcsEngine,
  createSrtmElevationProvider,
  formatSrtmTileName,
  parseFirmwareImage,
  parseParameterXmlCatalog,
  sampleSrtmTileBuffer,
} from '../../src/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';

class MockBootloaderSerial extends EventEmitter {
  public isOpen = false;
  public erases = 0;
  public failWrite = false;
  public corruptCRC = false;
  public boots = 0;
  private programmed = new Uint8Array(0);
  private readonly boardId: number;
  constructor(boardId: number, private readonly flashSize = 4096) {
    super();
    this.boardId = boardId;
  }

  open(cb?: (err: Error | null) => void): void {
    this.isOpen = true;
    cb?.(null);
  }

  close(cb?: (err: Error | null) => void): void {
    this.isOpen = false;
    cb?.(null);
  }

  write(data: Uint8Array, cb?: (err: Error | null) => void): boolean {
    cb?.(null);
    const bytes = Uint8Array.from(data);
    // Strip leading NOPs
    let idx = 0;
    while (idx < bytes.length && bytes[idx] === 0x00) idx++;
    const cmd = bytes[idx];
    const reply = (out: number[]) => {
      setImmediate(() => this.emit('data', Buffer.from(out)));
    };
    const u32le = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];

    if (cmd === 0x21 || cmd === 0x23 || cmd === 0x30) {
      // GET_SYNC / CHIP_ERASE / BOOT
      if (cmd === 0x30) this.boots++;
      if (cmd === 0x23) this.erases++;
      if (cmd === 0x23) this.programmed = new Uint8Array(0);
      reply([0x12, 0x10]);
    } else if (cmd === 0x22) {
      // GET_DEVICE
      const param = bytes[idx + 1];
      const val = param === 1 ? 5 : param === 2 ? this.boardId : param === 3 ? 1 : this.flashSize;
      reply([...u32le(val), 0x12, 0x10]);
    } else if (cmd === 0x27) {
      // PROG_MULTI
      if(this.failWrite){setImmediate(()=>this.emit('error',Error('lost USB')));return true;}
      const len = bytes[idx + 1]!;
      const chunk = bytes.subarray(idx + 2, idx + 2 + len);
      const next = new Uint8Array(this.programmed.length + chunk.length);
      next.set(this.programmed);
      next.set(chunk, this.programmed.length);
      this.programmed = next;
      reply([0x12, 0x10]);
    } else if (cmd === 0x29) {
      // GET_CRC
      const crc = zlib.crc32(Buffer.concat([this.programmed,
        Buffer.alloc(this.flashSize - this.programmed.length, 255)]), 0xffffffff) ^ 0xffffffff;
      reply([...u32le(this.corruptCRC?crc^1:crc), 0x12, 0x10]);
    }
    return true;
  }
}

describe('Additional Backend Features (Flash, XML Catalog, SRTM, Video FFmpeg, Local Auth Server)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('parses .apj/.px4 images and executes verified serial bootloader flashing', async () => {
    const rawBin = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0xaa, 0xbb, 0xcc, 0xdd]);
    const apjJson = JSON.stringify({
      board_id: 50,
      board_revision: 1,
      image_maxsize: 4096,
      mav_autopilot: 3,
      image: zlib.deflateSync(Buffer.from(rawBin)).toString('base64'),
    });
    const apjBytes = new TextEncoder().encode(apjJson);
    const withExternal = (extf_image:string) => Buffer.from(JSON.stringify({
      ...JSON.parse(apjJson), extf_image_size:0, extf_image
    }));
    expect(parseFirmwareImage(withExternal('eNoDAAAAAAE=')).boardId).toBe(50);
    expect(()=>parseFirmwareImage(withExternal(zlib.deflateSync(Buffer.from('x')).toString('base64')))).toThrow(/External/);
    expect(()=>parseFirmwareImage(withExternal('invalid'))).toThrow(/External/);
    const parsed = parseFirmwareImage(apjBytes);
    expect(parsed.format).toBe('apj');
    expect(parsed.boardId).toBe(50);
    expect(parsed.crc32).toBe(0x339e49f3);
    expect(computeCrc32(Buffer.from('123456789'))).toBe(0x2dfd2d88);

    const gcs = createGcsEngine(
      { dbPath: ':memory:', logLevel: 'silent' },
      { serialPortFactory: () => new MockBootloaderSerial(50) as never },
    );
    await gcs.engine.start();
    cleanups.push(() => gcs.engine.stop());

    const phases: string[] = [];
    await expect(gcs.firmwareFlash.flashFirmware({
      confirmErase:true,portPath:'/dev/ttyMockBoot',firmwareBytes:apjBytes,expectedBoardId:50,
      inspectedGeometry:{boardRev:999,flashSize:4096},onProgress:p=>phases.push(p.phase)
    })).rejects.toThrow(/changed after inspection/);
    expect(phases).not.toContain('erase');
    const res = await gcs.firmwareFlash.flashFirmware({
      confirmErase: true,
      portPath: '/dev/ttyMockBoot',
      firmwareBytes: apjBytes,
      expectedBoardId: 50,
      onProgress: (p) => phases.push(p.phase),
    });

    expect(res.crcVerified).toBe(true);
    expect(res.boardId).toBe(50);
    expect(phases).toContain('verify');
    expect(phases).toContain('done');
    const rec=new Recovery();
    gcs.connections.listSerialDevices=async()=>[{path:'mock',serialNumber:'abc',vendorId:'test'}];
    const payload={base64:Buffer.from(apjBytes).toString('base64'),port:'mock',boardId:50,confirmBench:true,
      sha256:crypto.createHash('sha256').update(apjBytes).digest('hex')};
    await expect(rec.handle(gcs,'POST inspect',{...payload,boardId:12})).rejects.toThrow(/board/i);
    const comparison=await rec.handle(gcs,"POST inspect",{...payload,verifyInstalled:true});
    expect(comparison).toMatchObject({crcVerified:false});
    expect(comparison).not.toHaveProperty("ticket");
    const inspection=await rec.handle(gcs,'POST inspect',payload) as any;
    expect(inspection.crcVerified).toBe(false);
    const apply={ticket:inspection.ticket,confirmErase:true,confirmBackup:true,auth:{actor:'tester',authorized:true}};
    expect(await rec.handle(gcs,'POST execute',apply)).toMatchObject({crcVerified:true});
    await expect(rec.handle(gcs,'POST execute',apply)).rejects.toThrow(/again/);
  });

  it('prevents a Mini Pix image from erasing a CrossFlight even if USB was mislabeled', async () => {
    const serial = new MockBootloaderSerial(3, 1908736);
    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' }, { serialPortFactory: () => serial as never });
    await gcs.engine.start();
    cleanups.push(() => gcs.engine.stop());
    const firmwareBytes = Buffer.from(JSON.stringify({
      board_id: 3, magic: 'APJFWv1', summary: 'mini-pix', description: 'Firmware for a STM32F405xx board',
      image_maxsize: 1032192, image: zlib.deflateSync('test').toString('base64'),
    }));
    const request = { portPath: 'COM8', expectedBoardId: 3, firmwareBytes, confirmErase: true };
    await expect(gcs.firmwareFlash.flashFirmware(request)).rejects.toThrow(/shared/);
    await expect(gcs.firmwareFlash.flashFirmware({
      ...request, usbDevice: { path: 'COM8', friendlyName: 'mini-pix' },
    })).rejects.toThrow(/capacity/);
    expect(serial.erases).toBe(0);
    expect(serial.boots).toBe(0);
    expect(serial.isOpen).toBe(false);
  });

  it('closes the serial handle after interruption or CRC failure without reboot or automatic erase retries',async()=>{
    const serial=new MockBootloaderSerial(56);
    const gcs=createGcsEngine({dbPath:':memory:',logLevel:'silent'},{serialPortFactory:()=>serial as never});
    await gcs.engine.start();
    cleanups.push(()=>gcs.engine.stop());
    const firmwareBytes=Buffer.from(JSON.stringify({board_id:56,magic:'PX4FWv1',image:zlib.deflateSync('test').toString('base64')}));
    const write=()=>gcs.firmwareFlash.flashFirmware({portPath:'COM18',expectedBoardId:56,confirmErase:true,firmwareBytes});
    serial.failWrite=true;
    await expect(write()).rejects.toThrow(/lost USB/);
    expect(serial.isOpen).toBe(false);
    expect(serial.erases).toBe(1);
    serial.failWrite=false;
    serial.corruptCRC=true;
    await expect(write()).rejects.toThrow(/CRC mismatch/);
    expect(serial.isOpen).toBe(false);
    expect(serial.erases).toBe(2);
    expect(serial.boots).toBe(0);
  });

  it.each([['COM8',56],['/dev/ttyACM0',1009],['COM3',1063],['/dev/ttyACM2',8100]] as const)('identifies, authorizes, flashes and skips identical images on %s',async(path,boardId)=>{
    const serial=new MockBootloaderSerial(boardId);
    const gcs=createGcsEngine({dbPath:':memory:',logLevel:'silent'},{serialPortFactory:()=>serial as never});
    await gcs.engine.start();
    cleanups.push(()=>gcs.engine.stop());
    let device={path:String(path),serialNumber:'test-fc',vendorId:'26ac',productId:'0001'};
    gcs.connections.listSerialDevices=async()=>[device];
    let held=0;
    const rec=new Recovery({suspend:async()=>{held++},resume:()=>{held--},releaseForFirmware:async()=>{},status:()=>({ports:[],enabled:true,radios:false,error:'',candidates:[]})});
    const payload=Buffer.from(JSON.stringify({board_id:boardId,magic:'APJFWv1',image:zlib.deflateSync(Buffer.alloc(1027,33)).toString('base64')}));
    const body=()=>({serial:'test-fc',port:device.path,confirmBench:true});
    const check=async()=>{
      const start=await rec.handle(gcs,'POST begin',body()) as {session:string};
      const session={session:start.session};
      expect(held).toBe(1);
      device.path=path.startsWith('COM')?'COM22':'/dev/ttyACM7';
      await expect(rec.handle(gcs,'POST probe',{...body(),...session,serial:'wrong'})).rejects.toThrow(/session/);
      expect(await rec.handle(gcs,'POST probe',{...body(),...session})).toMatchObject({boardId,flashSize:4096,blRev:5});
      return await rec.handle(gcs,'POST inspect',{...session,port:device.path,boardId,base64:payload.toString('base64'),sha256:crypto.createHash('sha256').update(payload).digest('hex'),skipMatching:true,confirmBench:true}) as {ticket?:string};
    };
    const execute=(ticket?:string)=>rec.handle(gcs,'POST execute',{ticket,confirmErase:true,confirmBackup:true,auth:{actor:'test',authorized:true}});
    const first=await check();
    expect(serial.erases).toBe(0);
    device.serialNumber='different';
    await expect(execute(first.ticket)).rejects.toThrow(/serial/);
    expect(held).toBe(0);
    expect(serial.erases).toBe(0);
    device.serialNumber='test-fc';
    const next=await check();
    expect(await execute(next.ticket)).toMatchObject({boardId,crcVerified:true});
    expect(held).toBe(0);
    expect(serial.erases).toBe(1);
    const matched=await check();
    expect(matched).toMatchObject({alreadyInstalled:true,crcVerified:true});
    expect(matched.ticket).toBeUndefined();
    expect(held).toBe(0);
    expect(serial.erases).toBe(1);
  });

  it('parses ArduPilot apm.pdef.xml and PX4 parameters.xml catalogs and enriches live params', async () => {
    const apXml = `
      <paramfile><vehicles><parameters name="ArduCopter">
        <param name="ArduCopter:BATT_CAPACITY" documentation="Total battery capacity">
          <field name="Units">mAh</field>
          <field name="Range">100 100000</field>
        </param>
      </parameters></vehicles></paramfile>`;
    const pxXml = `
      <parameters><group name="Battery">
        <parameter name="BAT1_CAPACITY" default="5000">
          <short_desc>Battery 1 capacity</short_desc>
          <min>500</min><max>50000</max><unit>mAh</unit>
        </parameter>
      </group></parameters>`;

    expect(parseParameterXmlCatalog(apXml)[0]).toMatchObject({ name: 'BATT_CAPACITY', units: 'mAh', min: 100, max: 100000 });
    expect(parseParameterXmlCatalog(pxXml)[0]).toMatchObject({ name: 'BAT1_CAPACITY', units: 'mAh', min: 500, max: 50000 });

    const sim = createArduPilotSimulator({ sysId: 1 });
    const port = await sim.startTcpServer(0);
    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();
    cleanups.push(async () => {
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'xml-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port });
    await gcs.connections.connect('xml-tcp');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 35));

    const vKey = 'xml-tcp:1:1';
    await gcs.parameters.syncParameters(vKey);
    const count = gcs.parameters.loadParameterXmlCatalog(vKey, apXml);
    expect(count).toBe(1);
    expect(gcs.parameters.getParameter(vKey, 'BATT_CAPACITY')?.metadata?.max).toBe(100000);
  });

  it('parses SRTM3 .hgt tiles with bilinear interpolation and serves terrain requests', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-srtm-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Create synthetic 1201x1201 SRTM3 tile for N37W123 (lat 37..38, lon -123..-122)
    const tileName = formatSrtmTileName(37.42, -122.08);
    expect(tileName).toBe('N37W123.hgt');
    const samples = 1201;
    const buf = Buffer.alloc(samples * samples * 2);
    // Fill with elevation 250m everywhere
    for (let i = 0; i < samples * samples; i++) {
      buf.writeInt16BE(250, i * 2);
    }
    fs.writeFileSync(path.join(tmpDir, tileName), buf);

    expect(sampleSrtmTileBuffer(buf, 37.42, -122.08)).toBeCloseTo(250, 2);
    const provider = createSrtmElevationProvider(tmpDir, { fallbackElevationM: 0 });
    expect(await provider(37.42, -122.08)).toBeCloseTo(250, 2);
    expect(await provider(10.0, 10.0)).toBe(0); // missing tile fallback
  });

  it('probes and records video stream media headlessly using ffprobe/ffmpeg', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-vid-'));
    const sampleMp4 = path.join(tmpDir, 'sample.mp4');
    const recMp4 = path.join(tmpDir, 'recorded.mp4');
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Generate tiny synthetic H.264 video via ffmpeg lavfi
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi',
      '-i', 'color=c=blue:s=320x240:r=15:d=0.4',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      sampleMp4,
    ], { stdio: 'ignore' });

    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();
    cleanups.push(() => gcs.engine.stop());

    const probe = await gcs.videoStreams.probeStream(sampleMp4);
    const snapshot=await gcs.videoStreams.snapshot(sampleMp4);
    expect(Buffer.from(snapshot.base64,"base64").subarray(0,2).toString("hex")).toBe("ffd8");
    expect(probe.width).toBe(320);
    expect(probe.height).toBe(240);
    expect(probe.codecName).toBe('h264');

    const sess = gcs.videoStreams.startStreamRecording(sampleMp4, recMp4);
    expect(sess.active).toBe(true);
    await new Promise((r) => setTimeout(r, 350));
    expect(fs.existsSync(recMp4)).toBe(true);
    expect(fs.statSync(recMp4).size).toBeGreaterThan(0);
  });

  it('serves authenticated local HTTP & WebSocket API and rejects unauthenticated requests', async () => {
    const sim = createArduPilotSimulator({ sysId: 1 });
    const tcpPort = await sim.startTcpServer(0);

    const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
    await gcs.engine.start();

    const token = crypto.randomBytes(24).toString('hex');
    const apiServer = new LocalApiServer(gcs, { authToken: token, port: 0 });
    const { host, port } = await apiServer.start();

    cleanups.push(async () => {
      await apiServer.stop();
      await gcs.engine.stop();
      await sim.stop();
    });

    await gcs.connections.addLink({ id: 'api-tcp', type: 'tcp', mode: 'client', host: '127.0.0.1', port: tcpPort });
    await gcs.connections.connect('api-tcp');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 35));

    // Unauthenticated rejected with 401
    const unauth = await fetch(`http://${host}:${port}/api/vehicles`);
    expect(unauth.status).toBe(401);

    // Authenticated GET /api/vehicles
    const vResp = await fetch(`http://${host}:${port}/api/vehicles`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(vResp.status).toBe(200);
    const vJson = (await vResp.json()) as { vehicles: Array<{ identity: { vehicleKey: string } }> };
    expect(vJson.vehicles[0]?.identity.vehicleKey).toBe('api-tcp:1:1');

    // WebSocket upgrade & event delivery
    const wsPayload = await new Promise<string>((resolve, reject) => {
      const wsKey = crypto.randomBytes(16).toString('base64');
      const sock = net.connect(port, host, () => {
        sock.write(
          [
            `GET /ws?token=${token} HTTP/1.1`,
            `Host: ${host}:${port}`,
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${wsKey}`,
            'Sec-WebSocket-Version: 13',
            '',
            '',
          ].join('\r\n'),
        );
      });
      let upgraded = false;
      sock.on('data', (chunk) => {
        if (!upgraded && chunk.toString().includes('101 Switching Protocols')) {
          upgraded = true;
          sim.emitTelemetryTick(1);
          return;
        }
        if (upgraded && chunk.length > 2 && (chunk[0]! & 0x0f) === 0x01) {
          const len = chunk[1]! & 0x7f;
          const off = len === 126 ? 4 : 2;
          const text = chunk.subarray(off).toString('utf8');
          sock.destroy();
          resolve(text);
        }
      });
      sock.on('error', reject);
    });

    expect(wsPayload).toContain('TelemetryUpdated');
  });
});
