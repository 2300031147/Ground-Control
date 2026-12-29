import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGcsEngine, LocalApiServer } from '../GCS-Engine/dist/index.js';

export async function isolatedBackend(t, allowCorsOrigin, fixture) {
  const dir = mkdtempSync(join(tmpdir(), 'gcs-client-test-'));
  const token = randomBytes(24).toString('hex');
  const gcs = createGcsEngine({
    dbPath: join(dir, 'test.sqlite'),
    recordingsDir: join(dir, 'recordings'),
    logLevel: 'silent',
  }, { serialPortFactory: () => {
    if (!fixture) throw Error('No test serial port configured');
    return fixture.port();
  } });
  gcs.connections.listSerialDevices = async () => fixture ? [fixture.device] : [];
  const server = new LocalApiServer(gcs, { authToken: token, port: 0, allowCorsOrigin });
  t.after(async () => {
    await server.stop();
    await gcs.engine.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  await gcs.engine.start();
  gcs.storage
    .getConnection()
    .prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
    .run('usb.discovery', 'false', Date.now());
  return { server, token };
}
