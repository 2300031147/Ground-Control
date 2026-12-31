import { describe, expect, it } from 'vitest';
import { detectLogFormat } from '../../src/services/playback/log-formats.js';

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

describe('detectLogFormat', () => {
  it('detects PX4 ULog magic as ulog/.ulg', () => {
    const data = Uint8Array.from([...ascii('ULog'), 0x01, 0x12, 0x35, 0x01, ...new Array(8).fill(0)]);
    expect(detectLogFormat(data)).toEqual({ format: 'ulog', extension: '.ulg' });
  });

  it('detects MAVLink v1 (FE) and v2 (FD) framing as tlog/.tlog', () => {
    expect(detectLogFormat(bytes(0xfe, 0, 1, 1, 1, 0, 9, 9))).toEqual({
      format: 'tlog',
      extension: '.tlog',
    });
    expect(detectLogFormat(bytes(0xfd, 0, 0, 1, 1, 1, 0, 0, 0, 5, 5))).toEqual({
      format: 'tlog',
      extension: '.tlog',
    });
  });

  it('detects DataFlash FMT/FMTU names as dataflash/.bin', () => {
    expect(detectLogFormat(Uint8Array.from([...ascii('FMT'), 0x00, 1, 2]))).toEqual({
      format: 'dataflash',
      extension: '.bin',
    });
    expect(detectLogFormat(ascii('FMTU...'))).toEqual({
      format: 'dataflash',
      extension: '.bin',
    });
    const framed = Uint8Array.from([
      0xa3, 0x95, 0x80, 0x80, 89, ...ascii('FMT'), 0x00, ...new Array(80).fill(0),
    ]);
    expect(detectLogFormat(framed)).toEqual({ format: 'dataflash', extension: '.bin' });
  });

  it('reports unknown bytes honestly as unknown with a .bin fallback', () => {
    expect(detectLogFormat(bytes(0x00, 0x11, 0x22, 0x33))).toEqual({
      format: 'unknown',
      extension: '.bin',
    });
    expect(detectLogFormat(new Uint8Array(0))).toEqual({
      format: 'unknown',
      extension: '.bin',
    });
    expect(detectLogFormat(ascii('NOPE'))).toEqual({
      format: 'unknown',
      extension: '.bin',
    });
  });
});
