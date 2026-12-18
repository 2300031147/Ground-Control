#!/usr/bin/env node
import crypto from 'node:crypto';
import { createGcsEngine } from './index.js';
import { LocalApiServer } from './local-server.js';

async function main(): Promise<void> {
  const host = process.env.GCS_HOST ?? '127.0.0.1';
  const port = Number(process.env.GCS_PORT ?? 48080);
  const dbPath = process.env.GCS_DB_PATH ?? './data/gcs.sqlite';
  const recordingsDir = process.env.GCS_RECORDINGS_DIR ?? './recordings';
  const allowCorsOrigin = process.env.GCS_CORS_ORIGIN ?? 'http://localhost:5173';
  const allowFlightControl = process.env.GCS_ALLOW_FLIGHT_CONTROL === 'true';

  const authToken = process.env.GCS_API_TOKEN ?? crypto.randomBytes(24).toString('hex');
  const ephemeralToken = !process.env.GCS_API_TOKEN;

  const gcs = createGcsEngine({
    dbPath,
    recordingsDir,
    logLevel: (process.env.GCS_LOG_LEVEL as 'info' | 'debug' | 'warn' | 'error' | 'silent' | undefined) ?? 'info',
    security: {
      allowFlightControlCommands: allowFlightControl,
      allowBenchOutputs: process.env.GCS_ALLOW_BENCH_OUTPUTS === 'true',
    },
  });

  await gcs.engine.start();
  const server = new LocalApiServer(gcs, {
    host,
    port,
    authToken,
    allowCorsOrigin,
  });
  const addr = await server.start();

  console.log(
    JSON.stringify({
      status: 'GCS_BACKEND_RUNNING',
      httpUrl: `http://${addr.host}:${addr.port}`,
      wsUrl: `ws://${addr.host}:${addr.port}/ws`,
      dbPath,
      allowFlightControl,
      allowCorsOrigin,
      authTokenNote: ephemeralToken
        ? `Generated ephemeral token (set GCS_API_TOKEN to override): ${authToken}`
        : 'Using GCS_API_TOKEN from environment',
    }),
  );

  const shutdown = async () => {
    await server.stop();
    await gcs.engine.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
