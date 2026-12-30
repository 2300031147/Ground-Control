import { describe, expect, it } from 'vitest';
import { crc32 } from 'node:zlib';
import {
  buildInterruptedRecoveryGuidance,
  detectStorageRegions,
  ExternalBootloaderSerialAdapter,
  ExternalDfuFlashAdapter,
  InternalDualBankAdapter,
  InternalSingleBankAdapter,
  parseDfuStorageDescriptor,
  parseMultiRegionPackage,
  selectStorageAdapter,
  validateMultiRegionPackage,
} from '../../src/services/firmware-flash/storage-adapters.js';

function makeIntelHex(records: Array<{ type: number; addr: number; data: Buffer }>): Buffer {
  const lines = records.map(({ type, addr, data }) => {
    const rec = Buffer.alloc(5 + data.length);
    rec[0] = data.length;
    rec.writeUInt16BE(addr, 1);
    rec[3] = type;
    data.copy(rec, 4);
    const sum = rec.subarray(0, -1).reduce((a, b) => (a + b) & 0xff, 0);
    rec[rec.length - 1] = (-sum) & 0xff;
    return ':' + rec.toString('hex').toUpperCase();
  });
  return Buffer.from(lines.join('\n') + '\n', 'ascii');
}

function makeDfuSe(targets: Array<{ alt: number; name: string; addr: number; data: Buffer }>): Buffer {
  const blocks: Buffer[] = [];
  for (const t of targets) {
    const hdr = Buffer.alloc(274, 0);
    hdr.write('Target', 0, 'ascii');
    hdr[6] = t.alt;
    hdr[7] = 1;
    hdr.write(t.name, 11, 'ascii');
    const elemHdr = Buffer.alloc(8);
    elemHdr.writeUInt32LE(t.addr, 0);
    elemHdr.writeUInt32LE(t.data.length, 4);
    const elemTotal = elemHdr.length + t.data.length;
    hdr.writeUInt32LE(elemTotal, 266);
    hdr.writeUInt32LE(1, 270);
    blocks.push(hdr, elemHdr, t.data);
  }
  const body = Buffer.concat(blocks);
  const prefix = Buffer.alloc(11);
  prefix.write('DfuSe', 0, 'ascii');
  prefix[5] = 1;
  prefix.writeUInt32LE(11 + body.length, 6);
  prefix[10] = targets.length;
  const suffix = Buffer.alloc(16, 0);
  suffix.writeUInt16LE(0x011a, 6);
  suffix.write('UFD', 8, 'ascii');
  suffix[11] = 16;
  const withoutCrc = Buffer.concat([prefix, body, suffix.subarray(0, 12)]);
  suffix.writeUInt32LE(~crc32(withoutCrc) >>> 0, 12);
  return Buffer.concat([prefix, body, suffix]);
}

describe('storage region detection and separate adapters', () => {
  it('classifies single-bank, dual-bank (F4/F7/H7), QSPI/OSPI external flash, and blocked system regions', () => {
    const f4Single = parseDfuStorageDescriptor(0, '@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg');
    expect(f4Single.kind).toBe('internal-single-bank');
    expect(selectStorageAdapter(f4Single)).toBeInstanceOf(InternalSingleBankAdapter);

    const f4Dual = parseDfuStorageDescriptor(
      0,
      '@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg,04*016Kg,01*064Kg,07*128Kg',
    );
    expect(f4Dual.kind).toBe('internal-dual-bank');
    expect(f4Dual.bankTopology).toBe('dual-bank-f4-2m');
    expect(f4Dual.bankSummary?.bankCount).toBe(2);
    expect(selectStorageAdapter(f4Dual)).toBeInstanceOf(InternalDualBankAdapter);

    const f7Dual = parseDfuStorageDescriptor(
      0,
      '@Internal Flash /0x08000000/04*032Kg,01*128Kg,03*256Kg,04*032Kg,01*128Kg,03*256Kg',
    );
    expect(f7Dual.kind).toBe('internal-dual-bank');
    expect(f7Dual.bankTopology).toBe('dual-bank-f7-2m');

    const h7Report = detectStorageRegions([
      { alternate: 0, descriptor: '@Internal Flash /0x08000000/08*128Kg,08*128Kg' },
      { alternate: 1, descriptor: '@QuadSPI Flash /0x90000000/256*064Kg' },
      { alternate: 2, descriptor: '@Option Bytes /0x1FFF7800/01*032Kg' },
      { alternate: 3, descriptor: '@OTP Memory /0x1FF07800/01*528Be' },
    ]);
    expect(h7Report.hasDualBank).toBe(true);
    expect(h7Report.hasExternalFlash).toBe(true);
    expect(h7Report.internal[0]!.bankTopology).toBe('dual-bank-h7-2m');
    expect(h7Report.external[0]!.kind).toBe('external-qspi-dfu');
    expect(selectStorageAdapter(h7Report.external[0]!)).toBeInstanceOf(ExternalDfuFlashAdapter);
    expect(h7Report.blocked).toHaveLength(2);
    expect(() => selectStorageAdapter(h7Report.blocked[0]!)).toThrow(/protected|blocked/i);

    const ospi = parseDfuStorageDescriptor(1, '@OctoSPI Flash /0x70000000/64*128Kg');
    expect(ospi.kind).toBe('external-ospi-dfu');
    expect(ospi.size).toBe(8 * 1024 * 1024);

    // RDP-protected internal flash is moved into blocked
    const rdp = detectStorageRegions([
      { alternate: 0, descriptor: '@Internal Flash /0x08000000/08*128Kf,08*128Kf' },
    ]);
    expect(rdp.internal).toHaveLength(0);
    expect(rdp.blocked).toHaveLength(1);
    expect(rdp.blocked[0]!.blockReason).toMatch(/RDP|protection/i);
  });

  it('validates external serial bootloader adapter independently', () => {
    const adapter = new ExternalBootloaderSerialAdapter();
    const region = {
      alternate: 1,
      name: 'External Serial Bootloader Flash',
      rawDescriptor: 'extf/16777216',
      kind: 'external-bootloader-serial' as const,
      bankTopology: 'external-linear' as const,
      baseAddress: 0,
      size: 16 * 1024 * 1024,
      sectors: [],
      readable: true,
      erasable: true,
      writable: true,
      protectedFlags: [],
    };
    const good = {
      id: 'external@extf',
      destination: 'external' as const,
      address: 0,
      size: 4096,
      bytes: Buffer.alloc(4096, 0xaa),
      crc32: 0,
      sha256: 'a'.repeat(64),
    };
    expect(adapter.validateRegion(region, good, []).ok).toBe(true);
    expect(adapter.validateRegion({ ...region, size: 1024 }, good, []).ok).toBe(false);
    expect(adapter.validateRegion(region, { ...good, size: 4095, bytes: Buffer.alloc(4095) }, []).ok).toBe(false);
  });
});

describe('multi-region package parsing, validation, and interrupted recovery guidance', () => {
  it('parses multi-region DfuSe and Intel HEX, orders external before internal, and preserves reserved ranges', () => {
    const detection = detectStorageRegions([
      { alternate: 0, descriptor: '@Internal Flash /0x08000000/08*128Kg,08*128Kg' },
      { alternate: 1, descriptor: '@QuadSPI Flash /0x90000000/256*064Kg' },
    ]);

    const dfuse = makeDfuSe([
      { alt: 0, name: '@Internal Flash', addr: 0x08020000, data: Buffer.alloc(4096, 0x11) },
      { alt: 1, name: '@QuadSPI Flash', addr: 0x90100000, data: Buffer.alloc(8192, 0x22) },
    ]);
    const pkg = parseMultiRegionPackage('dfuse', dfuse);
    expect(pkg.regions).toHaveLength(2);

    // SPRacingH7-style reserved bootloader (128 KiB internal) and reserved QSPI start (1 MiB) / tail (448 KiB)
    const reserved = [
      { destination: 'internal' as const, startAddress: 0x08000000, endAddress: 0x08020000, label: 'Bootloader' },
      { destination: 'external' as const, startAddress: 0x90000000, endAddress: 0x90100000, label: 'QSPI reserved start' },
      { destination: 'external' as const, startAddress: 0x90f90000, endAddress: 0x91000000, label: 'QSPI reserved tail' },
    ];
    const ok = validateMultiRegionPackage(pkg, detection, reserved);
    expect(ok.ok).toBe(true);
    expect(ok.orderedPlan.map((p) => p.payload.destination)).toEqual(['external', 'internal']);

    // Writing into reserved bootloader is blocked
    const hitsBl = parseMultiRegionPackage(
      'dfuse',
      makeDfuSe([{ alt: 0, name: '@Internal Flash', addr: 0x08000000, data: Buffer.alloc(4096, 0x33) }]),
    );
    const blRes = validateMultiRegionPackage(hitsBl, detection, reserved);
    expect(blRes.ok).toBe(false);
    expect(blRes.errors.some((e) => /Bootloader/.test(e))).toBe(true);

    // Multi-region Intel HEX covering internal + external XIP
    const hex = makeIntelHex([
      { type: 4, addr: 0, data: Buffer.from([0x08, 0x02]) },
      { type: 0, addr: 0x0000, data: Buffer.alloc(16, 0x44) },
      { type: 4, addr: 0, data: Buffer.from([0x90, 0x10]) },
      { type: 0, addr: 0x0000, data: Buffer.alloc(16, 0x55) },
      { type: 1, addr: 0, data: Buffer.alloc(0) },
    ]);
    const hexPkg = parseMultiRegionPackage('hex', hex);
    expect(hexPkg.regions.map((r) => r.destination).sort()).toEqual(['external', 'internal']);

    // Option bytes in Intel HEX rejected immediately
    const optHex = makeIntelHex([
      { type: 4, addr: 0, data: Buffer.from([0x1f, 0xff]) },
      { type: 0, addr: 0x7800, data: Buffer.alloc(16, 0xaa) },
      { type: 1, addr: 0, data: Buffer.alloc(0) },
    ]);
    expect(() => parseMultiRegionPackage('hex', optHex)).toThrow(/Option bytes|blocked/i);
  });

  it('produces clear recovery guidance for failed-before-erase and partial interrupted states', () => {
    const pre = buildInterruptedRecoveryGuidance([
      { regionId: 'ext', destination: 'external', address: 0x90100000, status: 'backed-up' },
      { regionId: 'int', destination: 'internal', address: 0x08020000, status: 'pending' },
    ]);
    expect(pre.overallStatus).toBe('failed-before-erase');

    const partialExt = buildInterruptedRecoveryGuidance([
      { regionId: 'ext', destination: 'external', address: 0x90100000, status: 'failed', error: 'USB reset' },
      { regionId: 'int', destination: 'internal', address: 0x08020000, status: 'backed-up' },
    ]);
    expect(partialExt.overallStatus).toBe('partial-interrupted');
    expect(partialExt.recoveryGuidance).toMatch(/External flash was (?:erased or partially written|modified)/i);

    const partialBoth = buildInterruptedRecoveryGuidance([
      { regionId: 'ext', destination: 'external', address: 0x90100000, status: 'verified' },
      { regionId: 'int', destination: 'internal', address: 0x08020000, status: 'failed', error: 'CRC mismatch' },
    ]);
    expect(partialBoth.overallStatus).toBe('partial-interrupted');
    expect(partialBoth.recoveryGuidance).toMatch(/Both internal and external/i);

    const ok = buildInterruptedRecoveryGuidance([
      { regionId: 'ext', destination: 'external', address: 0x90100000, status: 'verified' },
      { regionId: 'int', destination: 'internal', address: 0x08020000, status: 'verified' },
    ]);
    expect(ok.overallStatus).toBe('complete-verified');
  });
});
