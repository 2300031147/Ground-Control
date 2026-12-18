import { z } from 'zod';
import type { SecurityPolicy } from '../../security/index.js';

export const GcsConfigSchema = z.object({
  gcsSystemId: z.number().int().min(1).max(255).default(255),
  gcsComponentId: z.number().int().min(1).max(255).default(190),
  dbPath: z.string().min(1).default(':memory:'),
  recordingsDir: z.string().min(1).default('./recordings'),
  logLevel: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  heartbeatIntervalMs: z.number().int().min(100).max(5000).default(1000),
  telemetryStaleMs: z.number().int().min(500).max(60000).default(3000),
  vehicleDisconnectMs: z.number().int().min(1000).max(120000).default(6000),
  eventQueueCapacity: z.number().int().min(64).max(100000).default(4096),
  storageBatchFlushMs: z.number().int().min(20).max(5000).default(100),
  maxLinkBandwidthBps: z.number().int().min(1024).max(100_000_000).default(57600),
  security: z
    .object({
      requireExplicitTrustForStateChanges: z.boolean().optional(),
      allowFlightControlCommands: z.boolean().optional(),
      allowBenchOutputs: z.boolean().optional(),
      maxInboundPacketBytes: z.number().int().min(64).max(512).optional(),
      maxParserBufferBytes: z.number().int().min(1024).max(1048576).optional(),
      maxInboundFramesPerSecPerLink: z.number().int().min(10).max(200000).optional(),
      requireSignedFramesOnSignedLinks: z.boolean().optional(),
    })
    .optional(),
});

export type GcsConfigInput = z.input<typeof GcsConfigSchema>;
export type GcsConfig = z.output<typeof GcsConfigSchema> & { security?: Partial<SecurityPolicy> };

export function parseGcsConfig(input: GcsConfigInput = {}): GcsConfig {
  return GcsConfigSchema.parse(input) as GcsConfig;
}
