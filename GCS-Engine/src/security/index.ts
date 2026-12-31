import { z } from 'zod';
import { GcsError, type AuthorizationContext, type VehicleKey } from '../models/index.js';

export const AuthorizationContextSchema = z.object({
  authorized: z.boolean(),
  actor: z.string().min(1).max(128),
  reason: z.string().max(512).optional(),
});

export const SerialLinkConfigSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  type: z.literal('serial'),
  path: z.string().min(1).max(260),
  baudRate: z.number().int().min(1200).max(4000000),
  dataBits: z.union([z.literal(5), z.literal(6), z.literal(7), z.literal(8)]).optional(),
  stopBits: z.union([z.literal(1), z.literal(2)]).optional(),
  parity: z.enum(['none', 'even', 'odd']).optional(),
  autoReconnect: z.boolean().optional(),
  reconnectIntervalMs: z.number().int().min(100).max(60000).optional(),
  timeoutMs: z.number().int().min(100).max(60000).optional(),
});

export const UdpLinkConfigSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  type: z.literal('udp'),
  mode: z.enum(['client', 'server']),
  localHost: z.string().min(1).max(255).optional(),
  localPort: z.number().int().min(0).max(65535),
  remoteHost: z.string().min(1).max(255).optional(),
  remotePort: z.number().int().min(1).max(65535).optional(),
  autoReconnect: z.boolean().optional(),
  timeoutMs: z.number().int().min(100).max(60000).optional(),
});

export const TcpLinkConfigSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  type: z.literal('tcp'),
  mode: z.enum(['client', 'server']),
  host: z.string().min(1).max(255),
  port: z.number().int().min(0).max(65535),
  autoReconnect: z.boolean().optional(),
  reconnectIntervalMs: z.number().int().min(100).max(60000).optional(),
  timeoutMs: z.number().int().min(100).max(60000).optional(),
});

export const LinkConfigSchema = z.discriminatedUnion('type', [
  SerialLinkConfigSchema,
  UdpLinkConfigSchema,
  TcpLinkConfigSchema,
]);

export interface SecurityPolicy {
  requireExplicitTrustForStateChanges: boolean;
  allowFlightControlCommands: boolean;
  allowBenchOutputs: boolean;
  maxInboundPacketBytes: number;
  maxParserBufferBytes: number;
  maxInboundFramesPerSecPerLink: number;
  requireSignedFramesOnSignedLinks: boolean;
}

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  requireExplicitTrustForStateChanges: false,
  allowFlightControlCommands: false,
  allowBenchOutputs: false,
  maxInboundPacketBytes: 280,
  maxParserBufferBytes: 65536,
  maxInboundFramesPerSecPerLink: 5000,
  requireSignedFramesOnSignedLinks: false,
};

export interface SecurityEvent {
  timestampMs: number;
  category: 'malformed_packet' | 'unauthorized_action' | 'untrusted_vehicle' | 'rate_limit' | 'signing_rejected' | 'validation_failed';
  source: string;
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Isolated security manager for trust, command authorization, signing key storage, and security audit log.
 * Never logs raw signing keys.
 */
export class SecurityManager {
  private readonly policy: SecurityPolicy;
  private readonly benchUntil = new Map<VehicleKey, number>();

  setBenchBusyUntil(key: VehicleKey, until: number) {
    this.benchUntil.set(key, until);
  }

  assertBenchIdle(key: VehicleKey) {
    if ((this.benchUntil.get(key) ?? 0) > Date.now()) throw new GcsError('CONFLICT', 'A bench test is still active');
  }

  private readonly trustedVehicles = new Set<VehicleKey>();
  private readonly linkSigningKeys = new Map<string, Uint8Array>();
  private readonly securityEvents: SecurityEvent[] = [];
  private readonly maxEvents = 1000;

  constructor(policy: Partial<SecurityPolicy> = {}) {
    this.policy = { ...DEFAULT_SECURITY_POLICY, ...policy };
  }

  getPolicy(): SecurityPolicy {
    return { ...this.policy };
  }

  setVehicleTrust(vehicleKey: VehicleKey, trusted: boolean): void {
    if (trusted) {
      this.trustedVehicles.add(vehicleKey);
    } else {
      this.trustedVehicles.delete(vehicleKey);
    }
  }

  isVehicleTrusted(vehicleKey: VehicleKey): boolean {
    return this.trustedVehicles.has(vehicleKey);
  }

  assertAuthorized(auth: AuthorizationContext | undefined, action: string, vehicleKey?: VehicleKey): void {
    const parsed = AuthorizationContextSchema.safeParse(auth);
    if (!parsed.success || !parsed.data.authorized) {
      this.recordEvent('unauthorized_action', action, `Authorization required for ${action}`, { vehicleKey });
      throw new GcsError('UNAUTHORIZED', `Action '${action}' requires explicit authorization`);
    }
    if (vehicleKey && this.policy.requireExplicitTrustForStateChanges && !this.trustedVehicles.has(vehicleKey)) {
      this.recordEvent('untrusted_vehicle', action, `Vehicle ${vehicleKey} is not trusted for ${action}`, {
        actor: parsed.data.actor,
      });
      throw new GcsError('UNAUTHORIZED', `Vehicle '${vehicleKey}' is not marked trusted`);
    }
  }

  setSigningKey(linkId: string, secretKey32: Uint8Array): void {
    if (secretKey32.length !== 32) {
      throw new GcsError('VALIDATION_ERROR', `MAVLink 2 signing key must be 32 bytes, got ${secretKey32.length}`);
    }
    this.linkSigningKeys.set(linkId, new Uint8Array(secretKey32));
  }

  clearSigningKey(linkId: string): void {
    const existing = this.linkSigningKeys.get(linkId);
    if (existing) existing.fill(0);
    this.linkSigningKeys.delete(linkId);
  }

  getSigningKey(linkId: string): Uint8Array | undefined {
    return this.linkSigningKeys.get(linkId);
  }

  hasSigningKey(linkId: string): boolean {
    return this.linkSigningKeys.has(linkId);
  }

  /** Link ids with a configured signing key (never the key material itself). */
  listSigningLinks(): string[] {
    return [...this.linkSigningKeys.keys()];
  }

  recordEvent(
    category: SecurityEvent['category'],
    source: string,
    message: string,
    details?: Record<string, unknown>,
  ): void {
    if (this.securityEvents.length >= this.maxEvents) {
      this.securityEvents.shift();
    }
    this.securityEvents.push({
      timestampMs: Date.now(),
      category,
      source,
      message,
      details,
    });
  }

  getSecurityEvents(limit = 100): SecurityEvent[] {
    return this.securityEvents.slice(-limit);
  }

  dispose(): void {
    for (const key of this.linkSigningKeys.values()) {
      key.fill(0);
    }
    this.linkSigningKeys.clear();
  }
}
