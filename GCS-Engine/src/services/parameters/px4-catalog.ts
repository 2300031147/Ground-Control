import xz from 'xz-decompress';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';
const schema = z.object({
  version: z.int().positive(),
  parameters: z
    .array(
      z.object({
        name: z
          .string()
          .regex(/^[A-Za-z0-9_{}]+$/)
          .max(48),
        values: z.array(z.object({ value: z.number(), description: z.string() })).optional(),
        bitmask: z.array(z.object({ index: z.int().min(0).max(31), description: z.string() })).optional(),
        min: z.number().optional(),
        max: z.number().optional(),
        shortDesc: z.string().optional(),
        longDesc: z.string().optional(),
        units: z.string().optional(),
        default: z.number().optional(),
        readOnly: z.boolean().optional(),
        rebootRequired: z.boolean().optional(),
        increment: z.number().optional(),
      }),
    )
    .min(1)
    .max(15000),
});
export async function px4Catalog(bytes: Uint8Array) {
  const limit = 10 * 1024 * 1024;
  if (bytes.length > limit) throw new GcsError('VALIDATION_ERROR', 'Metadata exceeds 10 MiB');
  let raw = Buffer.from(bytes);
  if (raw.subarray(0, 6).toString('hex') === 'fd377a585a00') {
    const reader = new xz.XzReadableStream(new Blob([raw]).stream()).getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) throw Error('Metadata exceeds expansion limit');
        chunks.push(value);
      }
      raw = Buffer.concat(chunks);
    } catch {
      await reader.cancel().catch(() => {});
      throw new GcsError('VALIDATION_ERROR', 'Invalid or oversized XZ metadata');
    }
  }
  try {
    return schema.parse(JSON.parse(raw.toString('utf8')));
  } catch {
    throw new GcsError('VALIDATION_ERROR', 'Invalid PX4 parameter metadata');
  }
}
