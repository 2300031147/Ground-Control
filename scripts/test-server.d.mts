import type { TestContext } from 'node:test';

export function isolatedBackend(
  context: TestContext,
  corsOrigin?: string,
): Promise<{
  token: string;
  server: {
    start(): Promise<{ host: string; port: number }>;
    stop(): Promise<void>;
  };
}>;
