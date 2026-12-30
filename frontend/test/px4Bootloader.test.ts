import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { DfuTransport } from '../src/planning/dfuse.ts';
import {
  inspectPx4BootloaderFlash,
  matchRestoredPx4Bootloader,
  validateBoardGeometryForTarget,
} from '../src/planning/px4Bootloader.ts';
import { parseInternalFlashDescriptor } from '../src/planning/fpvImage.ts';

const H7_TARGET = {
  id: 'px4:fmu-v6c',
  stack: 'px4' as const,
  model: 'Pixhawk 6C / FMUv6C',
  target: 'px4_fmu-v6c_bootloader',
  boardId: 56,
  mcu: 'STM32H743',
  mcuFamily: 'STM32H7' as const,
  recoveryMethod: 'stm32-dfu' as const,
  flashBytes: 2 * 1024 * 1024,
  firstSector: 131072,
  sectorCount: 16,
  bankModes: ['single' as const, 'dual' as const],
  bootloaderBytes: 131072,
  bootloaderAddress: 0x08000000,
  appOffset: 131072,
  sramRanges: [
    { start: 0x20000000, end: 0x20020000, label: 'DTCM' },
    { start: 0x24000000, end: 0x24080000, label: 'AXI' },
    { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3' },
  ],
  bootloaderUsbIds: ['3185:0038'],
};

function writeAscii(buf: Uint8Array, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) buf[offset + i] = text.charCodeAt(i);
}

function makePx4BootloaderImage(size = 46504): Uint8Array {
  const buf = new Uint8Array(size).fill(0x11);
  const view = new DataView(buf.buffer);
  view.setUint32(0, 0x24001f62, true); // real PX4 v1.18.0 SP alignment
  view.setUint32(4, 0x080002fd, true);
  view.setUint32(0x2fc, 0x47704770, true);
  writeAscii(buf, 0x400, 'PX4BLv1.18.0g\0PX4 BL FMU v6C.x\0STM32H7[4|5]x\0');
  return buf;
}

test('inspectPx4BootloaderFlash classifies missing, damaged, existing, foreign, ambiguous and unknown flash', () => {
  // Blank (missing bootloader)
  const blank = new Uint8Array(H7_TARGET.flashBytes).fill(0xff);
  const missing = inspectPx4BootloaderFlash(blank, H7_TARGET);
  assert.equal(missing.state, 'missing');
  assert.equal(missing.canRecover, true);

  // Erased bootloader sector with PX4 application present -> damaged (recoverable)
  const erasedBl = new Uint8Array(H7_TARGET.flashBytes).fill(0xff);
  writeAscii(erasedBl, H7_TARGET.bootloaderBytes + 0x100, 'PX4 Autopilot NuttX');
  const damaged1 = inspectPx4BootloaderFlash(erasedBl, H7_TARGET);
  assert.equal(damaged1.state, 'damaged');
  assert.equal(damaged1.canRecover, true);
  assert.equal(damaged1.hasAppContent, true);

  // Interrupted write (first 1 KiB erased, later bootloader bytes present) -> damaged (recoverable)
  const interrupted = new Uint8Array(H7_TARGET.flashBytes).fill(0xff);
  interrupted.set(makePx4BootloaderImage(), 0);
  interrupted.fill(0xff, 0, 1024);
  const damaged2 = inspectPx4BootloaderFlash(interrupted, H7_TARGET);
  assert.equal(damaged2.state, 'damaged');
  assert.equal(damaged2.canRecover, true);

  // Valid PX4 bootloader present -> blocked (use serial wizard instead)
  const valid = new Uint8Array(H7_TARGET.flashBytes).fill(0xff);
  valid.set(makePx4BootloaderImage(), 0);
  const present = inspectPx4BootloaderFlash(valid, H7_TARGET);
  assert.equal(present.state, 'bootloader-present');
  assert.equal(present.canRecover, false);
  assert.equal(present.detectedVersion, 'PX4BLv1.18.0g');

  // Foreign Betaflight firmware -> blocked
  const bf = new Uint8Array(H7_TARGET.flashBytes).fill(0xff);
  writeAscii(bf, 0x2000, 'Betaflight\0');
  const foreign = inspectPx4BootloaderFlash(bf, H7_TARGET);
  assert.equal(foreign.state, 'foreign-firmware');
  assert.equal(foreign.canRecover, false);

  // Conflicting PX4 + ArduPilot -> ambiguous (blocked)
  const conflict = new Uint8Array(H7_TARGET.flashBytes).fill(0xff);
  writeAscii(conflict, 0x400, 'PX4BLv1.18.0g\0');
  writeAscii(conflict, 0x2000, 'ArduCopter V4.7.3\0');
  const ambig = inspectPx4BootloaderFlash(conflict, H7_TARGET);
  assert.equal(ambig.state, 'ambiguous');
  assert.equal(ambig.canRecover, false);

  // Unrecognized non-PX4 bootloader -> unknown-content (blocked)
  const other = new Uint8Array(H7_TARGET.flashBytes).fill(0xff);
  const ov = new DataView(other.buffer);
  ov.setUint32(0, 0x24001000, true);
  ov.setUint32(4, 0x080002fd, true);
  ov.setUint32(0x2fc, 0x47704770, true);
  const unknown = inspectPx4BootloaderFlash(other, H7_TARGET);
  assert.equal(unknown.state, 'unknown-content');
  assert.equal(unknown.canRecover, false);
});

test('validateBoardGeometryForTarget blocks mismatched MCU, flash size, sector size, and memory protection', () => {
  const h7Diag = parseInternalFlashDescriptor('@Internal Flash /0x08000000/08*128Kg,08*128Kg');
  assert.equal(validateBoardGeometryForTarget(h7Diag, H7_TARGET).ok, true);

  const f7Diag = parseInternalFlashDescriptor('@Internal Flash /0x08000000/04*032Kg,01*128Kg,07*256Kg');
  const f7Check = validateBoardGeometryForTarget(f7Diag, H7_TARGET);
  assert.equal(f7Check.ok, false);
  assert.ok(f7Check.errors.some((e) => /First sector mismatch/i.test(e)));
  assert.ok(f7Check.errors.some((e) => /Processor family mismatch/i.test(e)));

  // Protected descriptor throws immediately
  assert.throws(
    () => parseInternalFlashDescriptor('@Internal Flash /0x08000000/08*128Kf,08*128Kf'),
    /protection/i,
  );
});

function createDfuBootloaderFixture(totalSize: number, sectorSize: number, corruptAfterWrite?: () => void) {
  const memory = new Uint8Array(totalSize).fill(0xff);
  // Seed untouched trailing application bytes to prove recovery preserves and verifies full flash
  memory.fill(0x5a, sectorSize, totalSize);
  const erased: number[] = [];
  const writeOffsets: number[] = [];
  const starts: number[] = [];
  let offset = 0;
  let state = 2;
  let wroteFinalBlock = false;
  const device = {
    async controlTransferOut({ request, value }: { request: number; value: number }, data: Uint8Array) {
      if (request === 6) {
        state = 2;
      } else if (!data.length) {
        assert.equal(request, 1);
        assert.equal(value, 0);
        state = 6;
      } else {
        assert.equal(request, 1);
        if (value === 0) {
          offset = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1, true) - 0x08000000;
          if (data[0] === 0x41) {
            erased.push(offset);
            memory.fill(0xff, offset, offset + sectorSize);
          } else {
            assert.equal(data[0], 0x21);
          }
        } else {
          assert.equal(value, 2);
          writeOffsets.push(offset);
          memory.set(data, offset);
          if (offset === 0) {
            wroteFinalBlock = true;
            corruptAfterWrite?.();
          }
        }
        state = 5;
      }
      return { status: 'ok', bytesWritten: data.length };
    },
    async controlTransferIn({ request, value }: { request: number; value: number }, size: number) {
      let bytes: Uint8Array;
      if (request === 3) {
        if (state === 6) {
          starts.push(0x08000000 + offset);
          state = 7;
        }
        bytes = Uint8Array.of(0, 0, 0, 0, state, 0);
        if (state === 7) state = 2;
      } else {
        assert.equal(request, 2);
        assert.equal(value, 2);
        bytes = memory.slice(offset, offset + size);
        state = 9;
      }
      return { data: new DataView(bytes.buffer), status: 'ok' };
    },
  };
  return { transport: new DfuTransport(device, 0), memory, erased, writeOffsets, starts, getWroteFinal: () => wroteFinalBlock };
}

test('DfuTransport.flashBootloader handles non-1024-multiple PX4 binary, commits block 0 last, verifies FULL flash and restarts', async () => {
  const sectorSize = 131072;
  const totalSize = 2 * sectorSize; // 256 KiB simulated internal flash
  const payload = makePx4BootloaderImage(46504); // NOT divisible by 1024!
  const fx = createDfuBootloaderFixture(totalSize, sectorSize);
  const fullBackup = fx.memory.slice();
  const labels: string[] = [];

  const restart = await fx.transport.flashBootloader(
    0x08000000,
    payload,
    [{ address: 0x08000000, bytes: sectorSize }],
    (label) => labels.push(label),
    { fullBackup, sramRanges: H7_TARGET.sramRanges, allowUnalignedSp: true },
  );

  // Only sector 0 erased, block 0 written LAST
  assert.deepEqual(fx.erased, [0]);
  assert.equal(fx.writeOffsets.at(-1), 0);
  assert.ok(fx.writeOffsets.slice(0, -1).every((o) => o > 0));
  // Payload exact, remainder of sector 0 is 0xFF, untouched sector 1 intact
  assert.deepEqual(fx.memory.slice(0, payload.length), payload);
  assert.ok(fx.memory.slice(payload.length, sectorSize).every((b) => b === 0xff));
  assert.ok(fx.memory.slice(sectorSize).every((b) => b === 0x5a));
  // Full verification ran and restart was requested & acknowledged
  assert.ok(labels.some((l) => /complete flash/i.test(l)));
  assert.equal(restart.bootRequested, true);
  assert.equal(restart.bootAcknowledged, true);
  assert.equal(restart.outcome, 'acknowledged');
  assert.deepEqual(fx.starts, [0x08000000]);

  // Reject non-base address
  await assert.rejects(
    fx.transport.flashBootloader(0x08020000, payload, [{ address: 0x08020000, bytes: sectorSize }]),
    /0x08000000/,
  );

  // Corrupt untouched trailing byte after vector commit -> readback mismatch MUST NOT request restart
  let fx2Ref: ReturnType<typeof createDfuBootloaderFixture>;
  fx2Ref = createDfuBootloaderFixture(totalSize, sectorSize, () => {
    fx2Ref.memory[totalSize - 1] = 0x00;
  });
  const backup2 = fx2Ref.memory.slice();
  await assert.rejects(
    fx2Ref.transport.flashBootloader(
      0x08000000,
      payload,
      [{ address: 0x08000000, bytes: sectorSize }],
      undefined,
      { fullBackup: backup2, sramRanges: H7_TARGET.sramRanges, allowUnalignedSp: true },
    ),
    /mismatch/i,
  );
  assert.deepEqual(fx2Ref.starts, []);
});

test('matchRestoredPx4Bootloader detects exact USB ID/serial, new port after serial change, and blocks ambiguity', () => {
  const dev1 = { path: '/dev/ttyACM0', vendorId: '3185', productId: '0038', serialNumber: '3756335A3236' };
  const dev2 = { path: '/dev/ttyACM1', vendorId: '3185', productId: '0038', serialNumber: 'OTHER001' };
  const wrongVid = { path: '/dev/ttyACM0', vendorId: '26ac', productId: '0011', serialNumber: '3756335A3236' };

  const exact = matchRestoredPx4Bootloader([dev1], ['3185:0038'], '3756335A3236', []);
  assert.equal(exact.status, 'detected');
  if (exact.status === 'detected') assert.equal(exact.matchMethod, 'usb-id-and-serial');

  const changedSerial = matchRestoredPx4Bootloader([dev2], ['3185:0038'], 'DFU_SERIAL_1', []);
  assert.equal(changedSerial.status, 'detected');
  if (changedSerial.status === 'detected') assert.equal(changedSerial.matchMethod, 'usb-id-new-device');

  const ambig = matchRestoredPx4Bootloader([dev1, dev2], ['3185:0038'], 'DFU_SERIAL_1', []);
  assert.equal(ambig.status, 'ambiguous');

  const mismatch = matchRestoredPx4Bootloader([wrongVid], ['3185:0038'], '3756335A3236', []);
  assert.equal(mismatch.status, 'mismatch');
});

test('BootloaderRecovery component renders reviewed catalog and safety flow cleanly in SSR', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { default: BootloaderRecovery } = await server.ssrLoadModule('/src/components/BootloaderRecovery.tsx');
  const html = renderToStaticMarkup(React.createElement(BootloaderRecovery, { back: () => {} }));
  assert.match(html, /Reviewed hardware compatibility catalog/);
  assert.match(html, /PX4 Bootloader \(STM32 DFU\)/);
  assert.match(html, /RadioLink Bootloader Recovery/);
});
