import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  buildMultiRegionPlan,
  detectDfuStorageLayout,
  executeMultiRegionDfu,
  mandatoryFlashProtection,
  parseMultiRegionDfuSe,
  parseMultiRegionHex,
  selectRecoveryMethod,
  type DfuStorageDetection,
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
  assert.equal(res.restart?.outcome, 'acknowledged');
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

test('selectRecoveryMethod auto-selects single, dual-bank, external and blocked layouts', () => {
  const region = (over: Record<string, unknown>) => ({
    interfaceNumber: 0, alternate: 0, name: 'Internal Flash', rawDescriptor: '', kind: 'internal-single-bank',
    bankTopology: 'single-bank', baseAddress: 0x08000000, size: 1024 * 1024,
    sectors: [{ address: 0x08000000, bytes: 128 * 1024, perm: 'rwe' }],
    readable: true, erasable: true, writable: true, protectedFlags: [],
    ...over,
  }) as any;
  const payload = (over: Record<string, unknown> = {}) => ({
    id: 'p0', destination: 'internal', address: 0x08020000, size: 1024,
    bytes: new Uint8Array(1024), sha256: 'a'.repeat(64), ...over,
  }) as MultiRegionPayload;
  const detection = (over: Partial<DfuStorageDetection> = {}): DfuStorageDetection => ({
    internal: [region({})], external: [], blocked: [], hasDualBank: false, hasExternalFlash: false,
    summary: 'Internal 1024 KiB (single-bank)', ...over,
  });

  // Single internal single-bank + one payload -> single-region.
  assert.equal(selectRecoveryMethod(detection(), [payload()]).method, 'single-region');

  // Dual-bank layout -> multi-region even for one payload.
  const dual = detection({
    internal: [region({
      kind: 'internal-dual-bank', bankTopology: 'dual-bank',
      bankSummary: { bankCount: 2, bank1Range: [0x08000000, 0x08080000], bank2Range: [0x08080000, 0x08100000], bank1Sectors: 4, bank2Sectors: 4 },
    })],
    hasDualBank: true, summary: 'Internal 1024 KiB (dual-bank)',
  });
  const dualSel = selectRecoveryMethod(dual, [payload()]);
  assert.equal(dualSel.method, 'multi-region');
  assert.match(dualSel.reasons.join(' '), /Dual-bank/);

  // Payload spanning both banks -> multi-region with span reason.
  const spanning = selectRecoveryMethod(dual, [payload({ address: 0x0807f000, size: 0x2000, bytes: new Uint8Array(0x2000) })]);
  assert.equal(spanning.method, 'multi-region');
  assert.match(spanning.reasons.join(' '), /spans both/);

  // External flash present or external payload -> multi-region.
  const withExternal = detection({
    external: [region({ name: 'QSPI Flash', kind: 'external-qspi-dfu', baseAddress: 0x90000000 })],
    hasExternalFlash: true, summary: 'Internal 1024 KiB (single-bank) · External: QSPI Flash 8192 KiB',
  });
  assert.equal(selectRecoveryMethod(withExternal, [payload()]).method, 'multi-region');
  assert.equal(
    selectRecoveryMethod(withExternal, [payload({ destination: 'external', address: 0x90000000 })]).method,
    'multi-region',
  );

  // Multiple payloads -> multi-region.
  assert.equal(selectRecoveryMethod(detection(), [payload(), payload({ id: 'p1', address: 0x08040000 })]).method, 'multi-region');

  // Blocked: no writable regions, empty package, payload into blocked/option-byte region,
  // and payload with no routed destination.
  assert.equal(selectRecoveryMethod(detection({ internal: [] }), [payload()]).method, 'blocked');
  assert.equal(selectRecoveryMethod(detection(), []).method, 'blocked');
  const blockedOpt = detection({
    blocked: [region({ name: 'Option Bytes', kind: 'blocked-system', baseAddress: 0x1ff00000, size: 65536, blockReason: 'Option bytes are blocked.' })],
  });
  const blockedSel = selectRecoveryMethod(blockedOpt, [payload({ address: 0x1ff00000 })]);
  assert.equal(blockedSel.method, 'blocked');
  assert.match(blockedSel.reasons.join(' '), /blocked storage/);
  assert.equal(selectRecoveryMethod(detection(), [payload({ destination: 'external', address: 0x90000000 })]).method, 'blocked');
});

test('firmware wizard exposes STM32 DFU recovery entry', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { default: Firmware } = await server.ssrLoadModule('/src/components/Firmware.tsx');
  const html = renderToStaticMarkup(React.createElement(Firmware, { controller: null }));
  assert.match(html, /STM32 DFU recovery/);
  assert.match(html, /Betaflight/);
});

test('multi-region plan merges payloads sharing a sector and validates reserved alignment', async () => {
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/02*128Kg' },
      ],
    },
  ]);
  const a = new Uint8Array(512).fill(0xaa) as Uint8Array<ArrayBuffer>;
  const b = new Uint8Array(512).fill(0xbb) as Uint8Array<ArrayBuffer>;
  const payloads: MultiRegionPayload[] = [
    { id: 'a@0x08020100', destination: 'internal', alternate: 0, address: 0x08020100, size: a.length, bytes: a, sha256: await digest(a) },
    { id: 'b@0x08021000', destination: 'internal', alternate: 0, address: 0x08021000, size: b.length, bytes: b, sha256: await digest(b) },
  ];
  const { ok, plan, errors } = buildMultiRegionPlan(detection, payloads, [
    { destination: 'internal', startAddress: 0x08000000, endAddress: 0x08020000, label: 'Bootloader' },
  ]);
  assert.equal(ok, true, errors.join('; '));
  assert.equal(plan.length, 1, 'payloads sharing a sector must merge into one programmed span');
  assert.deepEqual(plan[0]?.payloads.map((p) => p.id), ['a@0x08020100', 'b@0x08021000']);

  const badReserve = buildMultiRegionPlan(detection, payloads, [
    { destination: 'internal', startAddress: 0x08000000, endAddress: 0x08020100, label: 'Misaligned' },
  ]);
  assert.equal(badReserve.ok, false);
  assert.ok(badReserve.errors.some((e) => /sector boundary/.test(e)));

  const clash = buildMultiRegionPlan(detection, [
    payloads[0]!,
    { id: 'clash@0x08020100', destination: 'internal', alternate: 0, address: 0x08020100, size: 512, bytes: new Uint8Array(512).fill(0xcc) as Uint8Array<ArrayBuffer>, sha256: await digest(new Uint8Array(512).fill(0xcc)) },
  ]);
  assert.equal(clash.ok, false);
  assert.ok(clash.errors.some((e) => /disagree on shared flash bytes/.test(e)));
});

test('executeMultiRegionDfu preserves backup bytes outside payloads and persists backups before erase', async () => {
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/02*128Kg' },
      ],
    },
  ]);
  const a = new Uint8Array(512).fill(0xaa) as Uint8Array<ArrayBuffer>;
  const b = new Uint8Array(512).fill(0xbb) as Uint8Array<ArrayBuffer>;
  const payloads: MultiRegionPayload[] = [
    { id: 'a@0x08020100', destination: 'internal', alternate: 0, address: 0x08020100, size: a.length, bytes: a, sha256: await digest(a) },
    { id: 'b@0x08021000', destination: 'internal', alternate: 0, address: 0x08021000, size: b.length, bytes: b, sha256: await digest(b) },
  ];
  const { ok, plan, errors } = buildMultiRegionPlan(detection, payloads);
  assert.equal(ok, true, errors.join('; '));

  const fx = makeMultiAltFixture();
  // Pre-existing device contents in the shared sector, outside both payloads.
  const sectorOff = 0x20000;
  fx.intMem.fill(0x3c, sectorOff, sectorOff + 128 * 1024);
  const res = await executeMultiRegionDfu(fx.device, plan, () => {}, {
    onBackup: async (info) => { fx.events.push(`persist-backup:0x${info.address.toString(16)}`); return `idb:test-${info.address}`; },
  });
  assert.equal(res.overallStatus, 'complete-verified', res.recoveryGuidance);
  assert.equal(res.regions[0]?.backupPersisted, true);
  // Backup persisted before the (single) sector erase.
  const persistAt = fx.events.findIndex((e) => e.startsWith('persist-backup:'));
  const eraseAt = fx.events.findIndex((e) => e.startsWith('erase:'));
  assert.ok(persistAt >= 0 && eraseAt > persistAt, 'backup must be persisted before erase');
  assert.equal(fx.events.filter((e) => e.startsWith('erase:')).length, 1, 'shared sector erased exactly once');
  // Payloads written; every other byte in the sector preserved from backup.
  assert.equal(fx.intMem[sectorOff + 0x100], 0xaa);
  assert.equal(fx.intMem[sectorOff + 0x1000], 0xbb);
  assert.equal(fx.intMem[sectorOff + 0x800], 0x3c);
  assert.equal(fx.intMem[sectorOff + 0x1200], 0x3c);
});

test('sparse HEX gaps preserve original device bytes; unverified backups block erase', async () => {
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/02*128Kg' },
      ],
    },
  ]);
  // Sparse HEX: two records with a 0x100-byte gap between them in one sector.
  const rec = (addr: number, bytes: number[], type = 0) => {
    const body = [bytes.length, (addr >> 8) & 0xff, addr & 0xff, type, ...bytes];
    const sum = (256 - (body.reduce((a, b) => a + b, 0) % 256)) % 256;
    return ':' + [...body, sum].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  };
  const hexText = [
    rec(0, [0x08, 0x02], 4),
    rec(0x0100, new Array(16).fill(0x11)),
    rec(0x0200, new Array(16).fill(0x22)),
    ':00000001FF',
  ].join('\n');
  const payloads = await parseMultiRegionHex(new TextEncoder().encode(hexText));
  assert.equal(payloads.length, 1);
  assert.ok(payloads[0]!.segments && payloads[0]!.segments.length === 2, 'gap must stay undefined as separate segments');
  const { ok, plan, errors } = buildMultiRegionPlan(detection, payloads);
  assert.equal(ok, true, errors.join('; '));

  const fx = makeMultiAltFixture();
  const sectorOff = 0x20000;
  fx.intMem.fill(0x5a, sectorOff, sectorOff + 0x1000);
  // 1) Persisted backup that fails read-back verification blocks erase.
  const blocked = await executeMultiRegionDfu(fx.device, plan, () => {}, {
    onBackup: async () => 'idb:fake',
    verifyBackup: async () => false,
  });
  assert.equal(blocked.overallStatus, 'failed-before-erase');
  assert.equal(fx.events.filter((e) => e.startsWith('erase:')).length, 0);
  // 2) Backup handler returning no identifier also blocks erase.
  const blocked2 = await executeMultiRegionDfu(fx.device, plan, () => {}, {
    onBackup: async () => '',
  });
  assert.equal(blocked2.overallStatus, 'failed-before-erase');
  assert.equal(fx.events.filter((e) => e.startsWith('erase:')).length, 0);
  // 3) Verified persistence: defined runs written, gap preserved from device.
  const res = await executeMultiRegionDfu(fx.device, plan, () => {}, {
    onBackup: async () => 'idb:ok',
    verifyBackup: async () => true,
  });
  assert.equal(res.overallStatus, 'complete-verified', res.recoveryGuidance);
  assert.equal(fx.intMem[sectorOff + 0x100], 0x11);
  assert.equal(fx.intMem[sectorOff + 0x200], 0x22);
  assert.equal(fx.intMem[sectorOff + 0x180], 0x5a, 'sparse gap must keep original device content, not 0xFF');
});

test('mandatoryFlashProtection resolves the exact board profile and protects its offsets', () => {
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg' },
      ],
    },
  ]);
  // F405 geometry is shared by many reviewed boards: ambiguous without selection.
  const ambiguous = mandatoryFlashProtection(detection);
  assert.ok('error' in ambiguous && /Ambiguous flash geometry/.test(ambiguous.error), JSON.stringify(ambiguous));
  assert.ok((ambiguous.candidates ?? []).length > 1);

  const m = mandatoryFlashProtection(detection, {
    boardId: 'holybro:kakute-f4',
    revision: 'Kakute F4 v1 / v2 (board ID 122)',
  });
  assert.ok(!('error' in m), JSON.stringify(m));
  assert.equal(m.processor, 'STM32F405');
  assert.equal(m.board.id, 'holybro:kakute-f4');
  assert.equal(m.bootloaderKiB, 64);
  assert.equal(m.reserved[0]!.startAddress, 0x08000000);
  assert.equal(m.reserved[0]!.endAddress, 0x08000000 + 64 * 1024);
});

test('mandatoryFlashProtection does not double-count dual-bank capacity', () => {
  // F427 dual-bank: one 2 MiB region whose sectors span both banks.
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg,04*016Kg,01*064Kg,07*128Kg' },
      ],
    },
  ]);
  assert.equal(detection.internal[0]!.size, 2 * 1024 * 1024);
  const m = mandatoryFlashProtection(detection, {
    boardId: 'cubepilot:cube-black',
    revision: 'CubeBlack / CubeBlack+ (STM32F427, board ID 9, 2 MiB)',
  });
  assert.ok(!('error' in m), JSON.stringify(m));
  assert.equal(m.processor, 'STM32F427');
  assert.equal(m.bootloaderKiB, 16);
});

test('mandatoryFlashProtection requires revision confirmation for a sole candidate whose profile mandates it', () => {
  // CubeBlack geometry (2 MiB, 16 KiB first sector) matches exactly one
  // reviewed profile, but that profile requires revision confirmation:
  // geometry alone must never auto-accept it, even with a single revision.
  const detection = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg,04*016Kg,01*064Kg,07*128Kg' },
      ],
    },
  ]);
  const unconfirmed = mandatoryFlashProtection(detection);
  assert.ok('error' in unconfirmed && /requires hardware revision confirmation/.test(unconfirmed.error), JSON.stringify(unconfirmed));
  assert.equal((unconfirmed.candidates ?? [])[0]?.id, 'cubepilot:cube-black');

  const confirmed = mandatoryFlashProtection(detection, {
    boardId: 'cubepilot:cube-black',
    revision: 'CubeBlack / CubeBlack+ (STM32F427, board ID 9, 2 MiB)',
  });
  assert.ok(!('error' in confirmed), JSON.stringify(confirmed));
});

test('mandatoryFlashProtection blocks layouts with no verified profile', () => {
  const unknown = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Internal Flash /0x08000000/02*128Kg' },
      ],
    },
  ]);
  const m1 = mandatoryFlashProtection(unknown);
  assert.ok('error' in m1 && /no reviewed board profile/.test(m1.error), JSON.stringify(m1));

  const noInternal = detectDfuStorageLayout([
    {
      interfaceNumber: 0,
      alternates: [
        { alternateSetting: 0, interfaceClass: 254, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: '@Option Bytes /0x1FFF7800/01*032Kg' },
      ],
    },
  ]);
  const m2 = mandatoryFlashProtection(noInternal);
  assert.ok('error' in m2 && /cannot be verified/.test(m2.error), JSON.stringify(m2));
});
