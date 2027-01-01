import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { recoveryImages, type SupportedDfuCpu } from '../../src/services/firmware-flash/dfu-recovery.js';
import { externalImage } from '../../src/services/firmware-flash/external.js';
import { createHash } from 'node:crypto';
import { GcsError } from '../../src/models/index.js';
import { MAX_SD_CARD_IMAGE_BYTES, SDCARD_FIRMWARE_PATH, parseAbinImage } from '../../src/services/firmware-flash/sdcard-firmware.js';

const SUPPORTED_CPUS: readonly SupportedDfuCpu[] = [
  'STM32F405', 'STM32F411', 'STM32F427', 'STM32F469', 'STM32F722', 'STM32F745', 'STM32F765', 'STM32F767',
  'STM32F777', 'STM32H743', 'STM32H747', 'STM32H753', 'STM32H757',
];

describe('recoveryImages typed profile invariants', () => {
  it('only carries reviewed DFU CPUs and complete stack-specific fields', () => {
    expect(recoveryImages.length).toBeGreaterThan(0);
    for (const entry of recoveryImages) {
      expect(SUPPORTED_CPUS).toContain(entry.cpu);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.bytes).toBeGreaterThan(0);
      expect(entry.flashBytes).toBeGreaterThan(0);
      expect(entry.firstSector).toBeGreaterThan(0);
      expect(entry.file).toBeTruthy();
      if (entry.stack === 'betaflight') {
        expect(entry.mcu).toBeTruthy();
        expect(entry.manufacturer).toHaveLength(4);
      }
      if (entry.stack === 'ardupilot') {
        expect(entry.boardId).toBeGreaterThan(0);
        expect(entry.offset).toBeGreaterThan(0);
        expect(entry.end).toBeGreaterThan(entry.offset ?? 0);
        expect(entry.applicationSha256).toMatch(/^[0-9a-f]{64}$/);
        expect(['Copter', 'Plane', 'Rover']).toContain(entry.family);
      }
    }
  });
});

describe('externalImage strict inflate validation', () => {
  const payload = Buffer.alloc(8, 0x5a);
  const packed = deflateSync(payload);
  const doc = {
    extf_image: packed.toString('base64'),
    extf_image_size: payload.length,
    mav_autopilot: 3,
    magic: 'APJFWv1',
  };

  it('accepts a clean word-aligned extension image', () => {
    expect(externalImage(doc)).toEqual(payload);
  });

  it('rejects trailing garbage after the compressed stream', () => {
    const dirty = Buffer.concat([packed, Buffer.from('GARBAGE')]);
    let thrown: unknown;
    try {
      externalImage({ ...doc, extf_image: dirty.toString('base64') });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(GcsError);
    expect((thrown as GcsError).message).toMatch(/malformed or unsupported/);
  });

  it('rejects declared-size mismatches and malformed encodings', () => {
    expect(() => externalImage({ ...doc, extf_image_size: 256 })).toThrow(/malformed or unsupported/);
    expect(() => externalImage({ ...doc, extf_image_size: '8' })).toThrow(/invalid/);
    expect(() => externalImage({ ...doc, extf_image: 'not base64!!' })).toThrow(/invalid/);
    expect(() => externalImage({ ...doc, extf_image_size: 17_000_000 })).toThrow(/invalid/);
  });

  it('returns undefined for a correctly empty extension', () => {
    const empty = {
      extf_image: deflateSync(Buffer.alloc(0)).toString('base64'),
      extf_image_size: 0,
      mav_autopilot: 3,
      magic: 'APJFWv1',
    };
    expect(externalImage(empty)).toBeUndefined();
  });

  it('requires APJ identity for non-MAVLink-autopilot documents', () => {
    expect(() => externalImage({ ...doc, mav_autopilot: 8, magic: 'OTHER' })).toThrow(/malformed or unsupported/);
  });
});

const abinMd5 = (bytes: Uint8Array) => createHash('md5').update(bytes).digest('hex');
const makeAbin = (body: Buffer, opts: { md5?: string; gitVersion?: string } = {}) =>
  Buffer.concat([Buffer.from(`git version: ${opts.gitVersion ?? 'abc1234'}\nMD5: ${opts.md5 ?? abinMd5(body)}\n--\n`), body]);

describe('ArduPilot .abin SD-card image validation', () => {
  it('uses the bootloader fixed SD-card file name', () => {
    expect(SDCARD_FIRMWARE_PATH).toBe('/ardupilot.abin');
  });

  it('accepts a digest-verified image and reports its metadata', () => {
    const body = Buffer.from([1, 2, 3, 4, 5]);
    const data = makeAbin(body, { gitVersion: 'deadbeef' });
    expect(parseAbinImage(data)).toEqual({
      md5: abinMd5(body),
      gitVersion: 'deadbeef',
      bodyBytes: 5,
      totalBytes: data.length,
    });
  });

  it('normalizes an uppercase digest and treats an empty git version as unknown', () => {
    const body = Buffer.from('firmware');
    const parsed = parseAbinImage(makeAbin(body, { md5: abinMd5(body).toUpperCase(), gitVersion: '' }));
    expect(parsed.md5).toBe(abinMd5(body));
    expect(parsed.gitVersion).toBeNull();
  });

  it('rejects corrupt, headerless, truncated and oversized images', () => {
    const body = Buffer.from('firmware');
    expect(() => parseAbinImage(makeAbin(body, { md5: '0'.repeat(32) }))).toThrow(/MD5 does not match/);
    expect(() => parseAbinImage(Buffer.concat([Buffer.from('git version: abc1234\n--\n'), body]))).toThrow(/no valid MD5 digest/);
    expect(() => parseAbinImage(Buffer.concat([Buffer.from(`MD5: ${abinMd5(body)}\n`), body]))).toThrow(/header terminator/);
    expect(() => parseAbinImage(Buffer.from(`MD5: ${'a'.repeat(32)}\n--\n`))).toThrow(/no firmware body/);
    expect(() => parseAbinImage(new Uint8Array(0))).toThrow(/empty/);
    expect(() => parseAbinImage(new Uint8Array(MAX_SD_CARD_IMAGE_BYTES + 1))).toThrow(/12 MiB/);
  });

  it('rejects a terminator beyond the scanned header window', () => {
    const body = Buffer.from('firmware');
    const padding = 'comment: ' + 'x'.repeat(4100) + '\n';
    const data = Buffer.concat([Buffer.from(`${padding}MD5: ${abinMd5(body)}\n--\n`), body]);
    expect(() => parseAbinImage(data)).toThrow(/header terminator/);
  });
});
