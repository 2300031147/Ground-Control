import { z } from 'zod';
import { GcsError, type VehicleKey } from '../../models/index.js';

/**
 * Backend-managed Remote ID lifecycle (Tasks 083-086, 108).
 *
 * Owns authorized transmission state outside any single settings page:
 * transmission runs only while the operator has consented, the vehicle
 * session is unchanged, and a fresh operator position from the selected
 * source is available. Region configuration is validated here so the
 * saved preference drives required fields consistently; completing the
 * configuration is NOT a claim of regulatory compliance, and messages
 * submitted to the module are never reported as confirmed over-air
 * broadcast (`broadcastVerified` stays false without module evidence).
 */
export type RemoteIdRegion = 'us' | 'eu' | 'uk' | 'other';
export type OperatorLocationSource = 'gnss' | 'fixed';

export interface RemoteIdOperatorPosition {
  latitude: number;
  longitude: number;
  altitudeGeoM: number;
  fixMs: number;
  source: OperatorLocationSource;
}

export interface RemoteIdConfig {
  region: RemoteIdRegion;
  operatorLocationSource: OperatorLocationSource;
  /** Fixed operator coordinates, required when source === 'fixed'. */
  fixedPosition?: { latitude: number; longitude: number; altitudeGeoM: number };
  operatorId: string;
  uasId: string;
  /** ODID BASIC_ID id_type (1=serial, 2=CAA registration) when known. */
  idType?: number;
  /** ODID BASIC_ID ua_type (1..15) when known. */
  uaType?: number;
  /** Optional EU open-category classification (0..3). */
  categoryEu?: number;
  /** Optional EU drone class (0..7). */
  classEu?: number;
  description?: string;
  targetComponent: number;
}

export type RemoteIdState = 'stopped' | 'running' | 'degraded';

const positionSchema = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  altitudeGeoM: z.number().gt(-1000).max(30000),
  fixMs: z.number().int().positive(),
  source: z.enum(['gnss', 'fixed']),
});

const configSchema = z.strictObject({
  region: z.enum(['us', 'eu', 'uk', 'other']),
  operatorLocationSource: z.enum(['gnss', 'fixed']),
  fixedPosition: z
    .strictObject({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      altitudeGeoM: z.number().gt(-1000).max(30000),
    })
    .optional(),
  operatorId: z.string().trim().min(1).max(20),
  uasId: z.string().trim().min(1).max(20),
  idType: z.number().int().min(1).max(2).optional(),
  uaType: z.number().int().min(1).max(15).optional(),
  categoryEu: z.number().int().min(0).max(3).optional(),
  classEu: z.number().int().min(0).max(7).optional(),
  description: z.string().max(23).optional(),
  targetComponent: z.number().int().min(1).max(255),
});

/** Region-driven required fields (Task 085). Software configuration only. */
export function remoteIdRegionFields(region: RemoteIdRegion): string[] {
  switch (region) {
    case 'us':
      return ['operatorId', 'uasId (serial number or CAA registration)', 'operatorLocation'];
    case 'eu':
      return ['operatorId (e-registration UIN)', 'uasId', 'categoryEU', 'classEU', 'operatorLocation collapsed to SYSTEM'];
    case 'uk':
      return ['operatorId (flyer/operator ID)', 'uasId', 'operatorLocation'];
    default:
      return ['operatorId', 'uasId', 'operatorLocation'];
  }
}

export function validateRemoteIdConfig(raw: unknown): RemoteIdConfig {
  const config = configSchema.parse(raw);
  if (config.operatorLocationSource === 'fixed' && !config.fixedPosition)
    throw new GcsError('VALIDATION_ERROR', 'Fixed operator coordinates are required for the fixed location source');
  return config;
}

export interface RemoteIdDiagnostics {
  state: RemoteIdState;
  vehicleKey: VehicleKey | null;
  sessionKey: string | null;
  consented: boolean;
  region: RemoteIdRegion | null;
  operatorLocationSource: OperatorLocationSource | null;
  lastPositionAtMs: number | null;
  positionStale: boolean;
  transmissionsSubmitted: number;
  /** Always false: submission to the module is not over-air confirmation. */
  broadcastVerified: false;
  lastError: string | null;
  degradedReason: string | null;
}

const MAX_POSITION_AGE_MS = 2000;

export class RemoteIdService {
  private config: RemoteIdConfig | null = null;
  private vehicleKey: VehicleKey | null = null;
  private sessionKey: string | null = null;
  private consented = false;
  private state: RemoteIdState = 'stopped';
  private position: RemoteIdOperatorPosition | null = null;
  private transmissionsSubmitted = 0;
  private lastError: string | null = null;
  private degradedReason: string | null = null;

  start(input: {
    vehicleKey: VehicleKey;
    sessionKey: string;
    config: unknown;
    operatorConsent: boolean;
  }): RemoteIdDiagnostics {
    if (!input.operatorConsent)
      throw new GcsError('UNAUTHORIZED', 'Remote ID transmission requires explicit operator consent');
    if (this.state === 'running' && this.vehicleKey !== input.vehicleKey)
      throw new GcsError('PRECONDITION_FAILED', 'Stop Remote ID transmission for the current vehicle first');
    this.config = validateRemoteIdConfig(input.config);
    this.vehicleKey = input.vehicleKey;
    this.sessionKey = input.sessionKey;
    this.consented = true;
    this.state = 'running';
    this.degradedReason = null;
    this.lastError = null;
    return this.diagnostics();
  }

  stop(): RemoteIdDiagnostics {
    this.state = 'stopped';
    this.consented = false;
    this.degradedReason = null;
    return this.diagnostics();
  }

  /** Feed a fresh operator position from the selected source (Task 084). */
  updatePosition(raw: unknown, nowMs = Date.now()): RemoteIdOperatorPosition {
    const position = positionSchema.parse(raw);
    if (!this.config) throw new GcsError('PRECONDITION_FAILED', 'Remote ID is not configured');
    if (position.source !== this.config.operatorLocationSource)
      throw new GcsError(
        'VALIDATION_ERROR',
        `Position source ${position.source} does not match configured source ${this.config.operatorLocationSource}`,
      );
    if (position.source === 'fixed') {
      const fixed = this.config.fixedPosition!;
      if (
        position.latitude !== fixed.latitude ||
        position.longitude !== fixed.longitude ||
        position.altitudeGeoM !== fixed.altitudeGeoM
      )
        throw new GcsError('VALIDATION_ERROR', 'Fixed source position must equal the configured fixed coordinates');
    }
    if (position.fixMs > nowMs || nowMs - position.fixMs > MAX_POSITION_AGE_MS)
      throw new GcsError('VALIDATION_ERROR', 'Operator position is not fresh');
    this.position = position;
    if (this.state === 'degraded') {
      this.state = 'running';
      this.degradedReason = null;
    }
    return position;
  }

  /** Record one transmission submission via the injected transport path. */
  async transmit(
    send: (config: RemoteIdConfig, position: RemoteIdOperatorPosition) => Promise<void>,
    nowMs = Date.now(),
  ): Promise<{ transmitted: true; broadcastVerified: false }> {
    if (this.state === 'stopped' || !this.consented || !this.config)
      throw new GcsError('PRECONDITION_FAILED', 'Remote ID transmission is not running with operator consent');
    if (!this.position) throw new GcsError('PRECONDITION_FAILED', 'No fresh operator position available');
    if (this.position.fixMs > nowMs || nowMs - this.position.fixMs > MAX_POSITION_AGE_MS) {
      this.state = 'degraded';
      this.degradedReason = 'Operator position went stale';
      throw new GcsError('PRECONDITION_FAILED', 'Operator position is stale; transmission paused');
    }
    try {
      await send(this.config, this.position);
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      this.state = 'degraded';
      this.degradedReason = 'Remote ID module submission failed';
      throw e;
    }
    this.transmissionsSubmitted++;
    return { transmitted: true, broadcastVerified: false };
  }

  /** Invalidate on controller/session change or source loss (Tasks 083/113). */
  invalidateForSession(vehicleKey: VehicleKey, sessionKey: string): boolean {
    if (this.state === 'stopped') return false;
    if (this.vehicleKey === vehicleKey && this.sessionKey === sessionKey) return false;
    this.stop();
    this.position = null;
    return true;
  }

  diagnostics(nowMs = Date.now()): RemoteIdDiagnostics {
    const stale = this.position === null || nowMs - this.position.fixMs > MAX_POSITION_AGE_MS;
    return {
      state: this.state,
      vehicleKey: this.vehicleKey,
      sessionKey: this.sessionKey,
      consented: this.consented,
      region: this.config?.region ?? null,
      operatorLocationSource: this.config?.operatorLocationSource ?? null,
      lastPositionAtMs: this.position?.fixMs ?? null,
      positionStale: stale,
      transmissionsSubmitted: this.transmissionsSubmitted,
      broadcastVerified: false,
      lastError: this.lastError,
      degradedReason: this.degradedReason,
    };
  }
}
