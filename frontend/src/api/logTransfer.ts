import type { Fields, LogEntry } from '../contracts.ts';
import { vehicleRequest } from './gcsClient.ts';
import { normalizeLogExtension, resolveLogExtension } from '../planning/logFormat.ts';

// Log transfers are bound to one verified controller session
// (vehicleKey + firstSeenAtMs). A folder selected for an earlier session of
// the same vehicleKey is never inherited silently by a new session: the
// operator must choose the folder again, and an in-flight job stops as soon
// as the session no longer matches.

export interface LogTransferBinding {
  vehicleKey: string;
  firstSeenAtMs: number;
}

export function transferFileName(
  binding: LogTransferBinding,
  entry: LogEntry,
  extension: string = '.bin',
): string {
  return [
    binding.vehicleKey.replace(/[^a-zA-Z0-9_-]/g, '_'),
    binding.firstSeenAtMs,
    entry.timeUtc,
    entry.id,
    entry.sizeBytes,
  ].join('-') + (normalizeLogExtension(extension) ?? '.bin');
}

export function assertTransferSession(setupVehicle: Fields, binding: LogTransferBinding): void {
  if (setupVehicle.firstSeenAtMs !== binding.firstSeenAtMs)
    throw Error('Controller session changed. Transfer stopped; select the destination folder again.');
}

export async function transferLogs(
  binding: LogTransferBinding,
  folder: FileSystemDirectoryHandle,
  entries: LogEntry[],
  cancelled = () => false,
) {
  const id = binding.vehicleKey;
  let saved = 0;
  for (const entry of entries) {
    if (cancelled()) break;
    const s = await vehicleRequest(id, 'setup');
    assertTransferSession(s.vehicle, binding);
    if (
      s.vehicle.armed !== false ||
      s.vehicle.connectionStatus !== 'connected' ||
      s.vehicle.heartbeatAgeMs > 3000 ||
      s.sessions.some((x: Fields) => x.endedAtMs === null)
    )
      throw Error('Transfer paused. Check controller state.');
    // Download and sniff the actual bytes before naming the file, so the
    // extension reflects the real format. The size/time integrity checks
    // run against the downloaded bytes before anything is written.
    const result = await vehicleRequest(id, 'logs/download?id=' + entry.id);
    const bytes = Uint8Array.fromBase64(result.base64);
    if (bytes.length !== entry.sizeBytes || entry.timeUtc !== result.entry.timeUtc)
      throw Error('Log changed during download');
    const extension = resolveLogExtension(bytes, {
      format: typeof result.format === 'string' ? result.format : undefined,
      extension: typeof result.extension === 'string' ? result.extension : undefined,
    });
    const name = transferFileName(binding, entry, extension);
    try {
      const handle = await folder.getFileHandle(name);
      if ((await handle.getFile()).size === entry.sizeBytes) continue;
      throw Error('Conflicting file. Select a different folder.');
    } catch (e) {
      if (!(e instanceof Error) || e.name !== 'NotFoundError') throw e;
    }
    if (cancelled()) break;
    const file = await folder.getFileHandle(name, { create: true });
    const writer = await file.createWritable();
    await writer.write(bytes);
    await writer.close();
    saved++;
  }
  return saved;
}
