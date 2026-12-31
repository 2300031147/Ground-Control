import { inflateSync } from 'node:zlib';
import { GcsError } from '../../models/index.js';

export function externalImage(doc: Record<string, unknown>) {
  if (!doc.extf_image && !doc.extf_image_size) return;
  const n = doc.extf_image_size;
  if (
    typeof n !== 'number' ||
    !Number.isSafeInteger(n) ||
    n < 0 ||
    n > 16 * 1024 * 1024 ||
    typeof doc.extf_image !== 'string' ||
    !/^[a-zA-Z0-9+/]+={0,2}$/.test(doc.extf_image)
  )
    throw new GcsError('VALIDATION_ERROR', 'External image length or encoding is invalid');
  try {
    const packed = Buffer.from(doc.extf_image, 'base64');
    // rejectGarbageAfterEnd makes the typed zlib call fail on any trailing
    // bytes after the compressed stream — the same whole-input consumption
    // guarantee the previous info-object length check enforced, without
    // casting the (untyped) info result shape.
    const buffer = inflateSync(packed, { maxOutputLength: Math.max(1, n), rejectGarbageAfterEnd: true });
    if (buffer.length !== n) throw Error('length');
    if (n === 0) return;
    if (n % 4 !== 0 || (doc.mav_autopilot !== 3 && doc.magic !== 'APJFWv1'))
      throw Error('Expected a word-aligned ArduPilot extension');
    return buffer;
  } catch {
    throw new GcsError('VALIDATION_ERROR', 'External image is malformed or unsupported');
  }
}

interface BootIO {
  write: (bytes: Uint8Array) => Promise<void>;
  read: (length: number, timeout: number) => Promise<Uint8Array>;
  sync: (timeout?: number) => Promise<void>;
}
export function externalTransfer(bytes: Uint8Array, crc: number, io: BootIO) {
  const lengthCommand = (command: number) => {
    const frame = Buffer.alloc(6);
    frame[0] = command;
    frame.writeUInt32LE(bytes.length, 1);
    frame[5] = 0x20;
    return io.write(frame);
  };
  async function verify() {
    await lengthCommand(0x37);
    const response = await io.read(4, 30000);
    await io.sync();
    return Buffer.from(response).readUInt32LE() === crc;
  }
  async function program() {
    await lengthCommand(0x34);
    await io.sync(3000);
    const until = Date.now() + 180000;
    for (;;) {
      const pct = (await io.read(1, 15000))[0]!;
      if (pct > 100 || Date.now() > until)
        throw new GcsError('PROTOCOL_ERROR', 'Invalid external erase progress');
      if (pct === 100) break;
    }
    await io.sync();
    // Keep each write within a single 256-byte page.
    for (let i = 0; i < bytes.length; i += 128) {
      const block = bytes.subarray(i, i + 128);
      await io.write(Uint8Array.of(0x35, block.length, ...block, 0x20));
      await io.sync(3000);
    }
    if (!(await verify()))
      throw new GcsError('PROTOCOL_ERROR', 'External image CRC mismatch. Keep the bootloader connected.');
  }
  return { verify, program };
}
