import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { parseInternalFlashDescriptor } from '../src/planning/fpvImage.ts';
import {
  combinedPlan,
  filterCompatibleProfiles,
  fitsProfile,
  type RecoveryProfile,
} from '../src/planning/fpvRecovery.ts';

const PROFILES: RecoveryProfile[] = [
  {
    brand: 'Matek',
    model: 'Matek F405-TE',
    revisions: ['F405-TE (SD)'],
    requiresRevisionConfirm: true,
    cpu: 'STM32F405',
    flashBytes: 1048576,
    firstSector: 16384,
    bytes: 1766083,
    stack: 'inav',
    version: '9.1.0',
    target: 'MATEKF405TE_SD',
    file: 'inav_9.1.0_MATEKF405TE_SD.hex',
    sha256: 'a'.repeat(64),
  },
  {
    brand: 'CubePilot',
    model: 'CubeBlack',
    revisions: ['CubeBlack (board ID 9)'],
    requiresRevisionConfirm: true,
    cpu: 'STM32F427',
    flashBytes: 2097152,
    firstSector: 16384,
    bytes: 2500000,
    stack: 'ardupilot',
    family: 'Copter',
    boardId: 9,
    offset: 16384,
    end: 900000,
    version: '4.7.3',
    target: 'CubeBlack',
    file: 'arducopter_with_bl.hex',
    sha256: 'b'.repeat(64),
    applicationSha256: 'c'.repeat(64),
  },
  {
    brand: 'iFlight',
    model: 'iFlight BLITZ F7 V1.2',
    revisions: ['V1.2'],
    requiresRevisionConfirm: true,
    cpu: 'STM32F722',
    flashBytes: 524288,
    firstSector: 16384,
    bytes: 1123883,
    stack: 'betaflight',
    manufacturer: 'IFRC',
    mcu: 'STM32F722',
    version: '2026.12.2',
    target: 'IFLIGHT_BLITZ_F722',
    file: 'betaflight_2026.12.2_STM32F722_IFLIGHT_BLITZ_F722.hex',
    sha256: 'd'.repeat(64),
  },
  {
    brand: 'Flywoo',
    model: 'Flywoo Goku F745',
    revisions: ['Goku F745'],
    requiresRevisionConfirm: true,
    cpu: 'STM32F745',
    flashBytes: 1048576,
    firstSector: 32768,
    bytes: 1700000,
    stack: 'inav',
    version: '9.1.0',
    target: 'FLYWOOF745',
    file: 'inav_9.1.0_FLYWOOF745.hex',
    sha256: 'e'.repeat(64),
  },
  {
    brand: 'Matek',
    model: 'Matek F765-Wing',
    revisions: ['F765-Wing'],
    requiresRevisionConfirm: true,
    cpu: 'STM32F765',
    flashBytes: 2097152,
    firstSector: 32768,
    bytes: 1800000,
    stack: 'inav',
    version: '9.1.0',
    target: 'MATEKF765',
    file: 'inav_9.1.0_MATEKF765.hex',
    sha256: 'f'.repeat(64),
  },
  {
    brand: 'Holybro',
    model: 'Pixhawk 6C',
    revisions: ['FMUv6C'],
    requiresRevisionConfirm: true,
    cpu: 'STM32H743',
    flashBytes: 2097152,
    firstSector: 131072,
    bytes: 2900000,
    stack: 'ardupilot',
    family: 'Copter',
    boardId: 56,
    offset: 131072,
    end: 1500000,
    version: '4.7.3',
    target: 'Pixhawk6C',
    file: 'arducopter_with_bl.hex',
    sha256: '1'.repeat(64),
    applicationSha256: '2'.repeat(64),
  },
];

test('filterCompatibleProfiles isolates F405, F427, F722, F745, F765, and H743 strictly by flash geometry', () => {
  const f405 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg');
  const f427 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/04*016Kg,01*064Kg,07*128Kg,04*016Kg,01*064Kg,07*128Kg');
  const f722 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/04*016Kg,01*064Kg,03*128Kg');
  const f745 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/04*032Kg,01*128Kg,03*256Kg');
  const f765 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/04*032Kg,01*128Kg,07*256Kg');
  const h743 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/08*128Kg,08*128Kg');

  const blank = { state: 'blank' as const };
  assert.deepEqual(filterCompatibleProfiles(PROFILES, blank, f405.layout, { diagnostic: f405 }).map((p) => p.cpu), ['STM32F405']);
  assert.deepEqual(filterCompatibleProfiles(PROFILES, blank, f427.layout, { diagnostic: f427 }).map((p) => p.cpu), ['STM32F427']);
  assert.deepEqual(filterCompatibleProfiles(PROFILES, blank, f722.layout, { diagnostic: f722 }).map((p) => p.cpu), ['STM32F722']);
  assert.deepEqual(filterCompatibleProfiles(PROFILES, blank, f745.layout, { diagnostic: f745 }).map((p) => p.cpu), ['STM32F745']);
  assert.deepEqual(filterCompatibleProfiles(PROFILES, blank, f765.layout, { diagnostic: f765 }).map((p) => p.cpu), ['STM32F765']);
  assert.deepEqual(filterCompatibleProfiles(PROFILES, blank, h743.layout, { diagnostic: h743 }).map((p) => p.cpu), ['STM32H743']);

  // Protected flash descriptor blocks ALL profiles
  assert.equal(
    fitsProfile(PROFILES[5]!, blank, h743.layout, { ...h743, protectedFlags: ['RDP active'] }),
    false,
  );
  // Blocked inspection state blocks ALL profiles
  assert.equal(
    fitsProfile(PROFILES[0]!, { state: 'blocked', reason: 'Conflict' }, f405.layout, f405),
    false,
  );
  // Brand & stack filters work dynamically
  assert.equal(filterCompatibleProfiles(PROFILES, blank, f405.layout, { brand: 'Holybro' }).length, 0);
  assert.equal(filterCompatibleProfiles(PROFILES, blank, h743.layout, { brand: 'Holybro', stack: 'ardupilot' }).length, 1);
});

test('combinedPlan validates H7 ArduPilot combined image generically without hardcoded board names', () => {
  const h7 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/16*128Kg');
  const offset = 131072;
  const end = 262144;
  const profile: Extract<RecoveryProfile, { stack: 'ardupilot' }> = {
    brand: 'CubePilot',
    model: 'TestH7Board',
    cpu: 'STM32H743',
    flashBytes: 2097152,
    firstSector: 131072,
    bytes: 123456,
    stack: 'ardupilot',
    family: 'Copter',
    boardId: 9999,
    offset,
    end,
    version: '4.7.3',
    target: 'TestH7Target',
    file: 'arducopter_with_bl.hex',
    sha256: '1'.repeat(64),
    applicationSha256: '2'.repeat(64),
  };

  const data = new Uint8Array(2097152).fill(0xff);
  const used = new Uint8Array(2097152);
  used.fill(1, 0, end);
  const view = new DataView(data.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) data[off + i] = s.charCodeAt(i);
  };
  // Bootloader vectors (H7 AXI SRAM)
  view.setUint32(0, 0x24001000, true);
  view.setUint32(4, 0x08000201, true);
  view.setUint32(0x200, 0x47704770, true);
  writeStr(0x400, 'TestH7Target\0');
  // Application vectors (H7 SRAM1)
  view.setUint32(offset, 0x30001000, true);
  view.setUint32(offset + 4, 0x08000000 + offset + 0x201, true);
  view.setUint32(offset + 0x200, 0x47704770, true);
  writeStr(offset + 0x400, 'TestH7Target\0ArduCopter V4.7.3\0');

  const original = new Uint8Array(2097152).fill(0xff);
  const plan = combinedPlan(profile, { state: 'blank' }, h7.layout, original, profile.bytes, { data, used, end });
  assert.equal(plan.image.target, 'TestH7Target');
  assert.equal(plan.sectors.length, 2);

  // Rejects mismatched offset (not aligned to firstSector)
  assert.throws(
    () => combinedPlan({ ...profile, offset: 65536 }, { state: 'blank' }, h7.layout, original, profile.bytes, { data, used, end }),
    /Unexpected combined firmware layout/i,
  );

  // Rejects invalid SRAM pointer on bootloader
  const badSp = data.slice();
  new DataView(badSp.buffer).setUint32(0, 0x10001000, true); // F4 CCMRAM invalid on H7
  assert.throws(
    () => combinedPlan(profile, { state: 'blank' }, h7.layout, original, profile.bytes, { data: badSp, used, end }),
    /Invalid bootloader or application vector/i,
  );
});

test('FpvRecoveryPicker renders blocked state without allowing selection', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { FpvRecoveryPicker } = await server.ssrLoadModule('/src/components/FpvRecoveryPicker.tsx');
  const h7 = parseInternalFlashDescriptor('@Internal Flash /0x08000000/16*128Kg');
  const html = renderToStaticMarkup(
    React.createElement(FpvRecoveryPicker, {
      board: {
        device: {},
        descriptor: '',
        serial: 'ABC12345',
        layout: h7.layout,
        diagnostic: h7,
        inspection: { state: 'blocked', reason: 'Conflicting firmware identifiers.' },
        backup: new Uint8Array(h7.layout.size),
        hash: '0'.repeat(64),
      },
      next: () => {},
      back: () => {},
    }),
  );
  assert.match(html, /Conflicting firmware identifiers/);
  assert.doesNotMatch(html, /Download and review|Erase and recover/);
});
