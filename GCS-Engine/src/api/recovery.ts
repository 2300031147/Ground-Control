import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError } from '../models/index.js';
import { parseFirmwareImage, type FlashProgress } from '../services/firmware-flash/index.js';

const port = z.string().min(1).max(256);
const review = z.strictObject({
  port,
  boardId: z.int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  base64: z.base64(),
  confirmBench: z.literal(true),
});
const execute = z.strictObject({
  ticket: z.uuid(),
  confirmErase: z.literal(true),
  confirmBackup: z.literal(true),
  auth: z.strictObject({ actor: z.string().trim().min(1), authorized: z.literal(true) }),
});
export class Recovery {
  private pending?: {
    ticket: string;
    expires: number;
    port: string;
    serial: string;
    bytes: Buffer;
    boardId: number;
  };
  private progress?: FlashProgress;
  private busy = false;
  private state = 'idle';
  async handle(g: GcsBackendApi, route: string, body: unknown) {
    if (route === 'GET status') {
      if (this.pending && Date.now() >= this.pending.expires) {
        this.pending = undefined;
        this.state = 'expired';
      }
      return { state: this.state, progress: this.progress, busy: this.busy };
    }
    if (route === 'GET devices') return { devices: await g.connections.listSerialDevices() };
    if (this.busy) throw new GcsError('CONFLICT', 'Recovery already running');
    if (route === 'POST cancel') {
      this.pending = undefined;
      this.state = 'cancelled';
      return { cancelled: true };
    }
    if (route !== 'POST inspect' && route !== 'POST execute') return undefined;
    this.busy = true;
    try {
      const inspect = route === 'POST inspect';
      const b = inspect ? review.parse(body) : undefined;
      const previous = this.pending;
      this.pending = undefined;
      this.progress = undefined;
      if (!inspect) {
        const approval = execute.parse(body);
        if (!previous || approval.ticket !== previous.ticket || Date.now() >= previous.expires)
          throw new GcsError('UNAUTHORIZED', 'Inspect again before erasing');
      }
      const path = b?.port ?? previous!.port;
      const device = (await g.connections.listSerialDevices()).find((d) => d.path === path);
      if (!device?.serialNumber || !device.vendorId || (!inspect && device.serialNumber !== previous!.serial))
        throw new GcsError(
          'PRECONDITION_FAILED',
          'Select a directly connected USB bootloader with a stable serial number',
        );
      if (g.vehicles.listVehicles().some((v) => v.connectionStatus === 'connected'))
        throw new GcsError('PRECONDITION_FAILED', 'Disconnect vehicle links before recovery');
      const bytes = b ? Buffer.from(b.base64, 'base64') : previous!.bytes;
      const digest = createHash('sha256').update(bytes).digest('hex');
      if (b && digest !== b.sha256) throw new GcsError('VALIDATION_ERROR', 'Firmware digest mismatch');
      const image = parseFirmwareImage(bytes);
      this.state = inspect ? 'inspecting' : 'flashing';
      const result = await g.firmwareFlash.flashFirmware({
        portPath: path,
        firmwareBytes: bytes,
        expectedBoardId: b?.boardId ?? previous!.boardId,
        inspectOnly: inspect,
        confirmErase: !inspect,
        onProgress: (p) => (this.progress = p),
      });
      if (!inspect) {
        this.state = 'verified';
        return result;
      }
      const ticket = randomUUID(),
        expires = Date.now() + 60000;
      this.pending = { ticket, expires, port: path, serial: device.serialNumber, bytes, boardId: image.boardId };
      this.state = 'review';
      return {
        ...result,
        ticket,
        expires,
        sha256: digest,
        format: image.format,
        imageSize: image.imageSize,
        description: image.description,
      };
    } catch (e) {
      this.state = 'failed';
      throw e;
    } finally {
      this.busy = false;
    }
  }
}
