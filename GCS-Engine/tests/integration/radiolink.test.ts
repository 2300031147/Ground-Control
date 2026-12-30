import { inflateSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { Recovery } from '../../src/api/recovery.js';
import { classifyUsb } from '../../src/api/usbIdentity.js';
import { fetchFirmware, listFirmware } from '../../src/api/firmwareCatalog.js';
import type { GcsBackendApi } from '../../src/api/index.js';
import { FirmwareFlashService } from '../../src/services/firmware-flash/index.js';
import { radioLinkModels, radioLinkProbe, radioLinkReleases } from '../../src/services/firmware-flash/radiolink.js';
import releases from '../../src/services/firmware-flash/radiolink-releases.json' with { type: 'json' };
import { CrossFlightFixture } from '../fixtures/crossflight.js';

function bench() {
  const fc = new CrossFlightFixture();
  const rec = new Recovery({
    suspend: async () => {}, resume: () => {}, releaseForFirmware: async () => {},
    status: () => ({ ports: [], candidates: [], enabled: true, radios: false, error: '' }),
  });
  const gcs = {
    vehicles: { listVehicles: () => [] },
    connections: { serialInUse: () => false, listSerialDevices: async () => [fc.device] },
    firmwareFlash: new FirmwareFlashService(() => fc.port()),
  } as unknown as GcsBackendApi;
  const target = () => ({ port: fc.device.path, serial: fc.device.serialNumber, confirmBench: true });
  const begin = () => rec.handle(gcs, 'POST begin', target()) as Promise<{session: string}>;
  const probe = (session: string) => rec.handle(gcs, 'POST probe', { session, ...target() });
  const inspect = (body: object) => rec.handle(gcs, 'POST inspect', {
    boardId: 3, port: fc.device.path, confirmBench: true, skipMatching: true, ...body,
  }) as Promise<{ticket?: string; alreadyInstalled?: boolean}>;
  const execute = (ticket?: string) => rec.handle(gcs, 'POST execute', {
    ticket, confirmBackup: true, confirmErase: true, auth: { actor: 'test', authorized: true },
  });
  return { fc, begin, probe, inspect, execute, cleanup: () => rec.endSession() };
}

it('detects RadioLink controllers without claiming radios, bridges or secondary interfaces', () => {
  const d = new CrossFlightFixture().device;
  expect(classifyUsb(d)).toMatchObject({ role: 'controller', recoveryEligible: true });
  for (const device of [{ ...d, friendlyName: 'CrossFlight telemetry radio' }, { ...d, pnpId: 'USB&MI_01' },
    { ...d, friendlyName: 'CrossFlight', vendorId: '0403', productId: '6001' }])
    expect(classifyUsb(device).recoveryEligible).toBe(false);
});

it('uses a CE USB label across a port change and rejects a generic or swapped release before erase', async () => {
  const b = bench();
  b.fc.device.friendlyName = 'RadioLink CrossFlight-CE';
  const {session} = await b.begin();
  Object.assign(b.fc.device, { path: 'COM9', vendorId: '1209', productId: '5741', friendlyName: 'Bootloader' });
  await expect(b.probe(session)).resolves.toMatchObject({ radioLink: { model: 'CrossFlight-CE' } });
  const id = radioLinkReleases('CrossFlight')[0]!.id;
  const req = { session, sha256: id, base64: 'YQ==' };
  await expect(b.inspect(req)).rejects.toThrow(/confirm/);
  await expect(b.inspect({ ...req, radioLink: {
    model: 'CrossFlight', releaseId: id, confirmModelAndBootloader: true,
  } })).rejects.toThrow(/printed/);
  expect(b.fc.erases).toBe(0);
  b.cleanup();
});

it('distinguishes known installed images but refuses to infer the physical variant from the shared USB ID', () => {
  expect(radioLinkProbe('CrossFlight', 0, 5).model).toBeUndefined();
  for (const r of releases) {
    const info = radioLinkProbe(r.model === 'CrossRace' ? 'CrossRace' : 'CrossFlight', r.crc32, 5,
      r.model === 'CrossRace-Pro' ? 1703936 : 1908736);
    expect(info.model).toBe(r.model);
    expect(info.installed?.family).toBe(r.family);
    if (r.model === 'CrossFlight') expect(() => radioLinkProbe('CrossFlight-CE', r.crc32, 5)).toThrow(/conflicts/);
  }
});

it('blocks mismatched board geometry and unsupported bootloaders without erasing', async () => {
  for (const change of [{ boardId: 9 }, { boardRev: 1 }, { flash: Buffer.alloc(1032192) }, { blRev: 6 }]) {
    const b = bench();
    Object.assign(b.fc, change);
    await expect(b.probe((await b.begin()).session)).rejects.toThrow(/RadioLink recovery/);
    expect(b.fc.erases).toBe(0);
    b.cleanup();
  }
});

it('serves distinct pinned catalogs, rejects arbitrary URLs, altered downloads and variant substitution', async () => {
  const request = { stack: 'radiolink', boardId: 3, model: 'CrossFlight' };
  const {releases: catalog} = await listFirmware(request);
  expect(catalog).toHaveLength(12);
  expect(radioLinkReleases('CrossFlight').filter(r => r.legacy)).toHaveLength(6);
  expect(radioLinkReleases('CrossFlight-CE').some(r => r.legacy)).toBe(false);
  const id = catalog[0]!.id;
  const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(Buffer.alloc(releases[0]!.bytes)));
  try {
    await expect(fetchFirmware({...request, id, model: 'CrossFlight-CE'})).rejects.toThrow(/No matching/);
    await expect(fetchFirmware({...request, id, url: 'https://example.com'})).rejects.toThrow();
    expect(network).not.toHaveBeenCalled();
    await expect(fetchFirmware({...request, id})).rejects.toThrow(/changed/);
    expect(network).toHaveBeenCalledWith('https://www.radiolink.com/download/' + releases[0]!.download,
      expect.objectContaining({ redirect: 'error' }));
  } finally { network.mockRestore(); }
});

// Opt-in real network test. Every serial operation still uses in-memory flash.
for (const model of radioLinkModels) for (const entry of radioLinkReleases(model)) {
  it.runIf(process.env.GCS_TEST_RADIOLINK_DOWNLOADS === '1')('downloads, installs and matches ' + model + ' ' + entry.family,
    async () => {
      const pkg = await fetchFirmware({ stack: 'radiolink', model, boardId: 3, id: entry.id });
      const fw = JSON.parse(Buffer.from(pkg.base64, 'base64').toString());
      const expected = inflateSync(Buffer.from(fw.image, 'base64'));
      const b = bench();
      const {fc} = b;
      if (model === 'CrossRace') fc.device.productId = '1718';
      if (model === 'CrossRace-Pro') {
        fc.device.friendlyName = 'CrossRace-Pro';
        fc.flash = Buffer.alloc(1703936, 255);
      }
      if (model === 'CrossFlight-CE') fc.device.path = '/dev/ttyACM0';
      async function review() {
        const {session} = await b.begin();
        await b.probe(session);
        return b.inspect({ session, sha256: pkg.sha256, base64: pkg.base64,
          radioLink: { model, releaseId: entry.id, confirmModelAndBootloader: true,
            ...(entry.legacy && { confirmLegacy: true }) } });
      }
      const ticket = (await review()).ticket;
      expect(fc.erases).toBe(0);
      await expect(b.execute(ticket)).resolves.toMatchObject({ crcVerified: true });
      expect(fc.programmed).toBe(expected.length);
      expect(fc.flash.subarray(0, fc.programmed).equals(expected)).toBe(true);
      await expect(review()).resolves.toMatchObject({ alreadyInstalled: true });
      expect(fc.erases).toBe(1);
      expect(fc.boots).toBe(1);
      fc.flash.fill(255);
      const stale = await review();
      fc.flash[0] = 0;
      await expect(b.execute(stale.ticket)).rejects.toThrow(/changed/);
      expect(fc.erases).toBe(1);
      if (entry.family === 'Copter') {
        fc.programmed = 0;
        fc.corrupt = true;
        await expect(b.execute((await review()).ticket)).rejects.toThrow(/CRC mismatch/);
        expect(fc.boots).toBe(1);
      }
      b.cleanup();
    }, 65000);
}

it('rejects substituted bytes at the serial service before opening a port', async () => {
  const factory = vi.fn(() => { throw Error('unexpected port access'); });
  const service = new FirmwareFlashService(factory);
  const device = new CrossFlightFixture().device;
  const selection = { model: 'CrossFlight', releaseId: radioLinkReleases('CrossFlight')[0]!.id,
    confirmModelAndBootloader: true } as const;
  await expect(service.flashFirmware({
    firmwareBytes: Buffer.alloc(releases[0]!.bytes), usbDevice: device, portPath: device.path,
    expectedBoardId: 3, confirmErase: true, inspectedGeometry: { boardRev: 0, flashSize: 1908736 },
    radioLink: { selection, probe: radioLinkProbe('CrossFlight', 0, 5) },
  })).rejects.toThrow(/package changed/);
  expect(factory).not.toHaveBeenCalled();
});

it('rejects conflicting product labels or changed serials during bootloader handover', async () => {
  const b = bench();
  const {session} = await b.begin();
  b.fc.device.friendlyName = 'Mini-Pix';
  await expect(b.probe(session)).rejects.toThrow(/Conflicting/);
  b.fc.device.friendlyName = 'CrossFlight';
  b.fc.device.serialNumber = 'different';
  await expect(b.probe(session)).rejects.toThrow(/session/);
  expect(b.fc.erases).toBe(0);
  b.cleanup();
});
