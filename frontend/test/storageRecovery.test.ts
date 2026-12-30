import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  buildMultiRegionPlan,
  detectDfuStorageLayout,
  executeMultiRegionDfu,
  parseMultiRegionDfuSe,
  parseMultiRegionHex,
  type MultiRegionPayload,
} from '../src/planning/storageRecovery.ts';
import { digest } from '../src/planning/dfuse.ts';

function makeMultiAltFixture(opts: {
  failWriteAlt?: number;
  corruptVerifyAlt?: number;
} = {}) {
  const intBase = 0x08000000;
  const extBase = 0x90000000;
  const intMem = new Uint8Array(256 * 1024).fill(0xff); // 2 x 128 KiB sectors
  const extMem = new Uint8Array(128 * 1024).fill(0xff); // 2 x 64 KiB sectors
  const events: string[] = [];
  let activeAlt = 0;
  let addr = 0;
  let state = 2;

  const currentRegion = () =>
    activeAlt === 0
      ? { base: intBase, mem: intMem, sectorSize: 128 * 1024 }
      : { base: extBase, mem: extMem, sectorSize: 64 * 1024 };

  const device = {
    serialNumber: 'MULTI1234',
    async selectAlternateInterface(_iface: number, alt: number) {
      activeAlt = alt;
      events.push(`select:alt${alt}`);
    },
    async controlTransferOut({ request, value }: { request: number; value: number }, data: Uint8Array) {
      if (request === 6) {
        state = 2;
      } else if (!data.length) {
        state = 6;
      } else if (value === 0) {
        addr = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1, true);
        if (data[0] === 0x41) {
          const { base, mem, sectorSize } = currentRegion();
          const off = addr - base;
          events.push(`erase:alt${activeAlt}@0x${addr.toString(16)}`);
          mem.fill(0xff, off, off + sectorSize);
        }
        state = 5;
      } else {
        if (opts.failWriteAlt === activeAlt) {
          throw Error(`USB write fault on alt${activeAlt}`);
        }
        const { base, mem } = currentRegion();
        const off = addr - base;
        events.push(`write:alt${activeAlt}@0x${addr.toString(16)}`);
        mem.set(data, off);
        state = 5;
      }
      return { status: 'ok', bytesWritten: data.length };
    },
    async controlTransferIn({ request, value }: { request: number; value: number }, size: number) {
      if (request === 3) {
        if (state === 6) {
          events.push(`boot:alt${activeAlt}@0x${addr.toString(16)}`);
          state = 7;
        }
        const b = Uint8Array.of(0, 0, 0, 0, state, 0);
        if (state === 7) state = 2;
        return { data: new DataView(b.buffer), status: 'ok' };
      }
      assert.equal(request, 2);
      assert.equal(value, 2);
      const { base, mem } = currentRegion();
      const off = addr - base;
      const slice = mem.slice(off, off + size);
      if (opts.corruptVerifyAlt === activeAlt && events.some((e) => e.startsWith(`write:alt${activeAlt}`)) && slice.length > 0) {
        slice[0] = (slice[0]! ^ 0xff) & 0xff;
      }
      state = 9;
      return { data: new DataView(slice.buffer), status: 'ok' };
    },
  };
  return { device, events, intMem, extMem };
}

function makeInternalPayload(offset: number, size: number) {
  const bytes = new Uint8Array(size).fill(0x22) as Uint8Array<ArrayBuffer>;
  const v = new DataView(bytes.buffer);
  v.setUint32(0, 0x24001000, true); // H7 AXI SRAM SP
  v.setUint32(4, 0x08000000 + offset + 0x201, true); // Thumb reset handler
  v.setUint32(0x200, 0x47704770, true);
  return bytes;
}

test('detectDfuStorageLayout separates dual-bank internal, QSPI external, and blocked system regions', () => {
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/08*128Kg,08*128Kg' },
        { alternateSetting: 1, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@QuadSPI Flash /0x90000000/256*064Kg' },
        { alternateSetting: 2, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Option Bytes /0x1FFF7800/01*032Kg' },
      ],
    },
  ]);
  assert.equal(detection.hasDualBank, true);
  assert.equal(detection.hasExternalFlash, true);
  assert.equal(detection.internal.length, 1);
  assert.equal(detection.external.length, 1);
  assert.equal(detection.blocked.length, 1);
});

test('executeMultiRegionDfu backs up all, writes external before internal, commits block 0 last, verifies all before restart', async () => {
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/02*128Kg' },
        { alternateSetting: 1, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@QuadSPI Flash /0x90000000/02*064Kg' },
      ],
    },
  ]);
  const intBytes = makeInternalPayload(0x20000, 2048);
  const extBytes = new Uint8Array(2048).fill(0x55) as Uint8Array<ArrayBuffer>;
  const payloads: MultiRegionPayload[] = [
    { id: 'internal@0x08020000', destination: 'internal', alternate: 0, address: 0x08020000, size: intBytes.length, bytes: intBytes, sha256: await digest(intBytes) },
    { id: 'external@0x90000000', destination: 'external', alternate: 1, address: 0x90000000, size: extBytes.length, bytes: extBytes, sha256: await digest(extBytes) },
  ];
  const { ok, plan, errors } = buildMultiRegionPlan(detection, payloads, [
    { destination: 'internal', startAddress: 0x08000000, endAddress: 0x08020000, label: 'Bootloader' },
  ]);
  assert.equal(ok, true, errors.join('; '));
  assert.deepEqual(plan.map((p) => p.payload.destination), ['external', 'internal']);

  // Happy path
  const fx = makeMultiAltFixture();
  const res = await executeMultiRegionDfu(fx.device, plan);
  assert.equal(res.overallStatus, 'complete-verified');
  assert.ok(res.regions.every((r) => r.status === 'verified'));
  assert.equal(res.restart?.bootAcknowledged, true);
  const extErase = fx.events.indexOf('erase:alt1@0x90000000');
  const intErase = fx.events.indexOf('erase:alt0@0x8020000');
  assert.ok(extErase >= 0 && intErase > extErase, 'external must be erased/written before internal');
  const intWrites = fx.events.filter((e) => e.startsWith('write:alt0@'));
  assert.equal(intWrites.at(-1), 'write:alt0@0x8020000', 'internal block 0 must commit last');
  assert.ok(fx.events.some((e) => e.startsWith('boot:alt0@')));

  // Failure injection 1: external write fault -> partial-interrupted, internal untouched, NO boot!
  const fxExtFail = makeMultiAltFixture({ failWriteAlt: 1 });
  const r1 = await executeMultiRegionDfu(fxExtFail.device, plan);
  assert.equal(r1.overallStatus, 'partial-interrupted');
  assert.equal(r1.restart, undefined);
  assert.ok(!fxExtFail.events.some((e) => e.startsWith('erase:alt0')));
  assert.ok(!fxExtFail.events.some((e) => e.startsWith('boot:')));
  assert.match(r1.recoveryGuidance, /External flash was modified/i);

  // Failure injection 2: internal write fault after external written -> partial-interrupted, NO boot!
  const fxIntFail = makeMultiAltFixture({ failWriteAlt: 0 });
  const r2 = await executeMultiRegionDfu(fxIntFail.device, plan);
  assert.equal(r2.overallStatus, 'partial-interrupted');
  assert.equal(r2.restart, undefined);
  assert.ok(!fxIntFail.events.some((e) => e.startsWith('boot:')));
  assert.match(r2.recoveryGuidance, /Both external and internal/i);

  // Failure injection 3: final external readback corrupted -> partial-interrupted, NO boot!
  const fxVerifyFail = makeMultiAltFixture({ corruptVerifyAlt: 1 });
  const r3 = await executeMultiRegionDfu(fxVerifyFail.device, plan);
  assert.equal(r3.overallStatus, 'partial-interrupted');
  assert.equal(r3.restart, undefined);
  assert.ok(!fxVerifyFail.events.some((e) => e.startsWith('boot:')));
});

test('parseMultiRegionHex splits internal and external XIP records cleanly and DfuRecovery renders SSR', async (t) => {
  const mkLine = (type: number, addr: number, data: number[]) => {
    const rec = [data.length, (addr >> 8) & 0xff, addr & 0xff, type, ...data];
    const sum = rec.reduce((a, b) => (a + b) & 0xff, 0);
    rec.push((-sum) & 0xff);
    return ':' + rec.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  };
  const hex = new TextEncoder().encode([
    mkLine(4, 0, [0x08, 0x02]),
    mkLine(0, 0, [1, 2, 3, 4]),
    mkLine(4, 0, [0x90, 0x00]),
    mkLine(0, 0, [5, 6, 7, 8]),
    mkLine(1, 0, []),
  ].join('\n'));
  const regions = await parseMultiRegionHex(hex);
  assert.deepEqual(regions.map((r) => r.destination).sort(), ['external', 'internal']);
  await assert.rejects(parseMultiRegionDfuSe(new Uint8Array(32)), /DfuSe/);

  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { default: DfuRecovery } = await server.ssrLoadModule('/src/components/DfuRecovery.tsx');
  const html = renderToStaticMarkup(React.createElement(DfuRecovery));
  assert.match(html, /dual-bank/i);
  assert.match(html, /external flash/i);
});
