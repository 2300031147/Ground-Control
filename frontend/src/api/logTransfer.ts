import type { LogEntry } from '../contracts.ts';
import { vehicleRequest } from './gcsClient.ts';
export async function transferLogs(
  id: string,
  folder: FileSystemDirectoryHandle,
  entries: LogEntry[],
  cancelled = () => false,
) {
  let saved = 0;
  for (const entry of entries) {
    if (cancelled()) break;
    const s = await vehicleRequest(id, 'setup');
    if (
      s.vehicle.armed !== false ||
      s.vehicle.connectionStatus !== 'connected' ||
      s.vehicle.heartbeatAgeMs > 3000 ||
      s.sessions.some((x) => x.endedAtMs === null)
    )
      throw Error('Transfer paused. Check controller state.');
    const name = [id.replace(/[^a-zA-Z0-9_-]/g, '_'), entry.timeUtc, entry.id, entry.sizeBytes].join('-') + '.bin';
    try {
      const handle = await folder.getFileHandle(name);
      if ((await handle.getFile()).size === entry.sizeBytes) continue;
      throw Error('Conflicting file. Select a different folder.');
    } catch (e) {
      if (!(e instanceof Error) || e.name !== 'NotFoundError') throw e;
    }
    if (cancelled()) break;
    const result = await vehicleRequest(id, 'logs/download?id=' + entry.id);
    const bytes = Uint8Array.fromBase64(result.base64);
    if (bytes.length !== entry.sizeBytes || entry.timeUtc !== result.entry.timeUtc)
      throw Error('Log changed during download');
    if (cancelled()) break;
    const file = await folder.getFileHandle(name, { create: true });
    const writer = await file.createWritable();
    await writer.write(bytes);
    await writer.close();
    saved++;
  }
  return saved;
}
