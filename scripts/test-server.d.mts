import type { TestContext } from 'node:test';

export function isolatedBackend(
  context: TestContext,
  corsOrigin?: string,
  fixture?: import('../GCS-Engine/tests/fixtures/crossflight.ts').CrossFlightFixture,
): Promise<{
  token: string;
  server: {
    start(): Promise<{ host: string; port: number }>;
    stop(): Promise<void>;
  };
}>;
