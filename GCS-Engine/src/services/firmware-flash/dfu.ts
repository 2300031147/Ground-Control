import { GcsError } from '../../models/index.js';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new GcsError('VALIDATION_ERROR', message);
}

export interface DfuExtractedRegion {
  alternate: number;
  targetName: string;
  address: number;
  size: number;
  bytes: Buffer;
  crc32: number;
  sha256: string;
}

function parseDfuInternal(data: Buffer, includeBytes: boolean) {
  const end = data.length - 16;
  check(
    end > 0 && data.toString('ascii', end + 8, end + 11) === 'UFD' && data[end + 11] === 16,
    'Invalid DFU suffix',
  );
  check(~crc32(data.subarray(0, -4)) >>> 0 === data.readUInt32LE(end + 12), 'DFU CRC mismatch');
  const hex = (offset: number) =>
    data
      .readUInt16LE(end + offset)
      .toString(16)
      .padStart(4, '0');
  const dfuse = data.toString('ascii', 0, 5) === 'DfuSe';
  const targets: { alternate: number; address: number; size: number }[] = [];
  const extracted: DfuExtractedRegion[] = [];
  if (dfuse) {
    check(end > 11 && data[5] === 1 && data.readUInt32LE(6) === end && data[10]! > 0, 'Invalid DfuSe prefix');
    let pos = 11;
    for (let n = 0; n < data[10]!; n++) {
      check(pos + 274 <= end && data.toString('ascii', pos, pos + 6) === 'Target', 'Invalid DfuSe target');
      const alternate = data[pos + 6]!;
      const named = data[pos + 7] !== 0;
      const targetName = named ? data.toString('ascii', pos + 11, pos + 266).replace(/\0.*$/, '').trim() : '';
      const size = data.readUInt32LE(pos + 266);
      const count = data.readUInt32LE(pos + 270);
      pos += 274;
      const limit = pos + size;
      check(limit <= end && count > 0 && targets.length + count <= 1024, 'Invalid DfuSe element count or size');
      for (let i = 0; i < count; i++) {
        check(pos + 8 <= limit, 'Truncated DfuSe element');
        const address = data.readUInt32LE(pos);
        const bytesLen = data.readUInt32LE(pos + 4);
        pos += 8;
        check(bytesLen > 0 && bytesLen + pos <= limit && address + bytesLen <= 2 ** 32, 'Invalid DFU address or length');
        check(
          !targets.some(
            (t) => t.alternate === alternate && address < t.address + t.size && t.address < address + bytesLen,
          ),
          'Overlapping DFU regions',
        );
        targets.push({ alternate, address, size: bytesLen });
        if (includeBytes) {
          const payload = Buffer.from(data.subarray(pos, pos + bytesLen));
          extracted.push({
            alternate,
            targetName,
            address,
            size: bytesLen,
            bytes: payload,
            crc32: crc32(payload) >>> 0,
            sha256: createHash('sha256').update(payload).digest('hex'),
          });
        }
        pos += bytesLen;
      }
      check(pos === limit, 'DfuSe target size mismatch');
    }
    check(pos === end, 'Unexpected DfuSe trailing data');
  }
  return {
    summary: {
      format: (dfuse ? 'DfuSe' : 'DFU') as 'DfuSe' | 'DFU',
      vendorId: hex(4),
      productId: hex(2),
      deviceVersion: hex(0),
      dfuVersion: hex(6),
      targets,
      crcChecked: true,
      flashAllowed: false,
    },
    regions: extracted,
  };
}

// USB DFU 1.1 appendix B. DFU stores the CRC accumulator before the final complement.
export function inspectDfu(data: Buffer) {
  return parseDfuInternal(data, false).summary;
}

export function extractDfuRegions(data: Buffer) {
  return parseDfuInternal(data, true);
}
