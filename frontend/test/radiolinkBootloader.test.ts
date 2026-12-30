import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectRadioLinkStm32Flash,
  matchRestoredRadioLinkBootloader,
} from '../src/planning/radiolinkBootloader.ts';

const CROSSRACE_PRO_TARGET = {
  id: 'radiolink:crossrace-pro',
  stack: 'radiolink' as const,
  model: 'RadioLink CrossRace Pro',
  target: 'CrossRace-Pro',
  boardId: 3,
  mcu: 'STM32H743',
  mcuFamily: 'STM32H7' as const,
  recoveryMethod: 'stm32-dfu' as const,
  flashBytes: 2 * 1024 * 1024,
  firstSector: 131072,
  sectorCount: 16,
  bankModes: ['single' as const, 'dual' as const],
  bootloaderBytes: 131072,
  bootloaderAddress: 0x08000000,
  appOffset: 393216,
  sramRanges: [
    { start: 0x20000000, end: 0x20020000, label: 'DTCM' },
    { start: 0x24000000, end: 0x24080000, label: 'AXI' },
    { start: 0x30000000, end: 0x30048000, label: 'SRAM1-3' },
  ],
  bootloaderUsbIds: ['1209:5741', '8836:1717'],
};

function writeAscii(buf: Uint8Array, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) buf[offset + i] = text.charCodeAt(i);
}

function makeProBl(size = 17652): Uint8Array {
  const buf = new Uint8Array(size).fill(0x11);
  const view = new DataView(buf.buffer);
  view.setUint32(0, 0x20000600, true);
  view.setUint32(4, 0x080002e1, true);
  view.setUint32(0x2e0, 0x47704770, true);
  writeAscii(buf, 0x400, 'STM32H743/753/750\0ArduPilot\0%BOARD%\0Crossrace-Pro\0');
  return buf;
}

test('inspectRadioLinkStm32Flash classifies blank, damaged, valid, foreign, wrong-variant and ambiguous dumps', () => {
  // Blank flash -> missing (recoverable)
  const blank = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  const missing = inspectRadioLinkStm32Flash(blank, CROSSRACE_PRO_TARGET);
  assert.equal(missing.state, 'missing');
  assert.equal(missing.canRecover, true);

  // Erased sector 0 with Crossrace-Pro app at 0x08060000 -> damaged (recoverable)
  const erasedBl = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  writeAscii(erasedBl, CROSSRACE_PRO_TARGET.appOffset + 0x100, 'ArduCopter Crossrace-Pro');
  const damaged1 = inspectRadioLinkStm32Flash(erasedBl, CROSSRACE_PRO_TARGET);
  assert.equal(damaged1.state, 'damaged');
  assert.equal(damaged1.canRecover, true);

  // Interrupted bootloader write -> damaged (recoverable)
  const interrupted = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  interrupted.set(makeProBl(), 0);
  interrupted.fill(0xff, 0, 1024);
  const damaged2 = inspectRadioLinkStm32Flash(interrupted, CROSSRACE_PRO_TARGET);
  assert.equal(damaged2.state, 'damaged');
  assert.equal(damaged2.canRecover, true);

  // Valid Crossrace-Pro bootloader -> blocked (use guided RadioLink serial update)
  const valid = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  valid.set(makeProBl(), 0);
  const present = inspectRadioLinkStm32Flash(valid, CROSSRACE_PRO_TARGET);
  assert.equal(present.state, 'bootloader-present');
  assert.equal(present.canRecover, false);
  assert.equal(present.detectedMarker, 'Crossrace-Pro');

  // Foreign PX4 bootloader -> blocked
  const px4 = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  writeAscii(px4, 0x400, 'PX4BLv1.18.0g\0PX4 BL FMU v6C.x\0');
  assert.equal(inspectRadioLinkStm32Flash(px4, CROSSRACE_PRO_TARGET).state, 'foreign-firmware');
  assert.equal(inspectRadioLinkStm32Flash(px4, CROSSRACE_PRO_TARGET).canRecover, false);

  // Wrong RadioLink variant (HC32 minipix-v2) -> blocked
  const hc32 = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  writeAscii(hc32, 0x400, 'HC32F4A0\0%BOARD%\0minipix-v2\0');
  assert.equal(inspectRadioLinkStm32Flash(hc32, CROSSRACE_PRO_TARGET).canRecover, false);

  // Plain Crossrace STM32H7 variant -> blocked
  const plain = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  writeAscii(plain, 0x400, 'STM32H743/753/750\0Crossrace\0');
  assert.equal(inspectRadioLinkStm32Flash(plain, CROSSRACE_PRO_TARGET).state, 'foreign-firmware');

  // Conflicting PX4 + Crossrace-Pro -> ambiguous (blocked)
  const conflict = new Uint8Array(CROSSRACE_PRO_TARGET.flashBytes).fill(0xff);
  writeAscii(conflict, 0x400, 'PX4BLv1.18.0g\0Crossrace-Pro\0');
  assert.equal(inspectRadioLinkStm32Flash(conflict, CROSSRACE_PRO_TARGET).state, 'ambiguous');
  assert.equal(inspectRadioLinkStm32Flash(conflict, CROSSRACE_PRO_TARGET).canRecover, false);
});

test('matchRestoredRadioLinkBootloader verifies 1209:5741 / 8836:1717 and rejects conflicting board labels', () => {
  const proBl = {
    path: '/dev/ttyACM0',
    vendorId: '1209',
    productId: '5741',
    serialNumber: '3756335A3236',
    friendlyName: 'Crossrace-Pro-BL',
  };
  const ok = matchRestoredRadioLinkBootloader([proBl], ['1209:5741', '8836:1717'], '3756335A3236', [], 'CrossRace-Pro');
  assert.equal(ok.status, 'detected');

  const genericSerial = { ...proBl, friendlyName: 'USB Serial Device' };
  const okGeneric = matchRestoredRadioLinkBootloader([genericSerial], ['1209:5741', '8836:1717'], '3756335A3236', [], 'CrossRace-Pro');
  assert.equal(okGeneric.status, 'detected');

  const wrongCf = { ...proBl, friendlyName: 'minipix-v2-BL' };
  assert.equal(
    matchRestoredRadioLinkBootloader([wrongCf], ['1209:5741', '8836:1717'], '3756335A3236', [], 'CrossRace-Pro').status,
    'mismatch',
  );

  const wrongMini = { ...proBl, friendlyName: 'Mini-Pix BL', firmwareModel: 'mini-pix' as const };
  assert.equal(
    matchRestoredRadioLinkBootloader([wrongMini], ['1209:5741', '8836:1717'], '3756335A3236', [], 'CrossRace-Pro').status,
    'mismatch',
  );

  const wrongRace = { ...proBl, vendorId: '8836', productId: '1718', friendlyName: 'Crossrace-BL' };
  assert.equal(
    matchRestoredRadioLinkBootloader([wrongRace], ['1209:5741', '8836:1717'], '3756335A3236', [], 'CrossRace-Pro').status,
    'mismatch',
  );

  const second = { ...proBl, path: '/dev/ttyACM1', serialNumber: 'OTHER123' };
  assert.equal(
    matchRestoredRadioLinkBootloader([proBl, second], ['1209:5741', '8836:1717'], 'DFU_NEW', [], 'CrossRace-Pro').status,
    'ambiguous',
  );
});

test('HC32 guided recovery detection accepts the restored bootloader per model and blocks cross-model labels', () => {
  const cfBl = {
    path: '/dev/ttyACM0', serialNumber: 'HC32BL01', vendorId: '1209', productId: '5741',
    friendlyName: 'minipix-v2-BL', firmwareModel: 'CrossFlight' as const,
  };
  const cfApp = { ...cfBl, vendorId: '8836', productId: '1717', friendlyName: 'CrossFlight' };
  const ceApp = { ...cfBl, vendorId: '8836', productId: '1717', friendlyName: 'CrossFlight-CE', firmwareModel: 'CrossFlight-CE' as const };
  const raceBl = { ...cfBl, vendorId: '8836', productId: '1718', friendlyName: 'CrossRace', firmwareModel: 'CrossRace' as const };

  // CrossFlight target: bootloader and generic app identities detected; CE label conflicts.
  assert.equal(matchRestoredRadioLinkBootloader([cfBl], ['1209:5741', '8836:1717'], '', [], 'CrossFlight').status, 'detected');
  assert.equal(matchRestoredRadioLinkBootloader([cfApp], ['1209:5741', '8836:1717'], '', [], 'CrossFlight').status, 'detected');
  assert.equal(matchRestoredRadioLinkBootloader([ceApp], ['1209:5741', '8836:1717'], '', [], 'CrossFlight').status, 'mismatch');

  // CrossFlight-CE target: generic CrossFlight identity is legitimate; CrossRace conflicts.
  assert.equal(matchRestoredRadioLinkBootloader([cfBl], ['1209:5741', '8836:1717'], '', [], 'CrossFlight-CE').status, 'detected');
  assert.equal(matchRestoredRadioLinkBootloader([ceApp], ['1209:5741', '8836:1717'], '', [], 'CrossFlight-CE').status, 'detected');
  assert.equal(
    matchRestoredRadioLinkBootloader([{ ...raceBl, vendorId: '8836', productId: '1717' }], ['1209:5741', '8836:1717'], '', [], 'CrossFlight-CE').status,
    'mismatch',
  );

  // CrossRace target: only its own identity detected; CrossFlight labels conflict.
  assert.equal(matchRestoredRadioLinkBootloader([raceBl], ['1209:5741', '8836:1718'], '', [], 'CrossRace').status, 'detected');
  // 1209:5741 is the shared HC32 bootloader endpoint, so a CrossFlight bootloader there
  // is an explicit cross-model mismatch (not merely "not found yet").
  assert.equal(matchRestoredRadioLinkBootloader([cfBl], ['1209:5741', '8836:1718'], '', [], 'CrossRace').status, 'mismatch');
  assert.equal(
    matchRestoredRadioLinkBootloader([{ ...cfApp, vendorId: '8836', productId: '1718' }], ['1209:5741', '8836:1718'], '', [], 'CrossRace').status,
    'mismatch',
  );

  // Two identical restored bootloaders stay ambiguous — never auto-selected.
  assert.equal(
    matchRestoredRadioLinkBootloader([cfBl, { ...cfBl, path: '/dev/ttyACM1', serialNumber: 'HC32BL02' }], ['1209:5741', '8836:1717'], '', [], 'CrossFlight').status,
    'ambiguous',
  );
});
