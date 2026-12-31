import type { Fields } from '../contracts.ts';
import { vehicle } from './operations.ts';

// Persistent browser Remote ID broadcast lifecycle (Tasks 083-086, 108).
// Hosted outside React component mount state so closing Settings or switching
// tabs does not silently kill an active broadcast. Strictly respects the
// selected operatorLocationSource ('fixed' never falls back to browser GPS).

export type RemoteIdRegion = 'us' | 'eu' | 'uk' | 'other';
export type OperatorLocationSource = 'gnss' | 'fixed';

export interface FixedOperatorPosition {
  latitude: number;
  longitude: number;
  altitudeGeoM: number;
}

export interface RemoteIdFormInput {
  targetComponent: number;
  operatorId: string;
  uasId?: string;
  idType?: number;
  uaType?: number;
  description?: string;
  categoryEu?: number;
  classEu?: number;
}

export interface RemoteIdStartConfig {
  vehicleKey: string;
  sessionKey?: string;
  region: RemoteIdRegion;
  operatorLocationSource: OperatorLocationSource;
  fixedPosition?: FixedOperatorPosition;
  form: RemoteIdFormInput;
  auth: Fields;
}

export interface RemoteIdPositionFix {
  latitude: number;
  longitude: number;
  altitudeGeoM: number;
  fixMs: number;
}

export interface RemoteIdBroadcastState {
  active: boolean;
  vehicleKey: string | null;
  sessionKey: string | null;
  region: RemoteIdRegion | null;
  operatorLocationSource: OperatorLocationSource | null;
  locationType: 1 | 2 | null;
  transmittedCount: number;
  lastSubmittedAtMs: number | null;
  lastFullSentAtMs: number | null;
  lastError: string | null;
  stopReason: 'operator' | 'session-changed' | 'error' | null;
  /** Always false: submitting to the module does not verify over-air broadcast. */
  broadcastVerified: false;
}

export const REMOTE_ID_REGION_HINTS: Record<RemoteIdRegion, string> = {
  us: 'US configuration: operator ID, aircraft serial/registration ID and operator location are required fields.',
  eu: 'EU configuration: operator registration number (UIN), UAS ID, and category/class fields apply where firmware supports them.',
  uk: 'UK configuration: flyer/operator ID, aircraft registration ID and operator location are required fields.',
  other: 'General configuration: operator ID and operator location are required fields.',
};

export interface RemoteIdValidationResult {
  errors: string[];
  warnings: string[];
}

export function normalizeRemoteIdRegion(value: unknown): RemoteIdRegion {
  if (value === 'us' || value === 'eu' || value === 'uk' || value === 'other') return value;
  return 'other';
}

export function validateFixedPosition(pos?: FixedOperatorPosition): string[] {
  const errors: string[] = [];
  if (!pos) return ['Fixed operator coordinates are required for fixed-coordinate mode.'];
  if (!Number.isFinite(pos.latitude) || Math.abs(pos.latitude) > 90) {
    errors.push('Fixed operator latitude must be between -90 and 90 degrees.');
  }
  if (!Number.isFinite(pos.longitude) || Math.abs(pos.longitude) > 180) {
    errors.push('Fixed operator longitude must be between -180 and 180 degrees.');
  }
  if (!Number.isFinite(pos.altitudeGeoM) || pos.altitudeGeoM <= -1000 || pos.altitudeGeoM > 30000) {
    errors.push('Fixed operator geodetic altitude must be within (-1000, 30000] metres.');
  }
  return errors;
}

export function validateRemoteIdFields(input: {
  region: string;
  operatorLocationSource: OperatorLocationSource;
  fixedPosition?: FixedOperatorPosition;
  form: RemoteIdFormInput;
  requireUasId?: boolean;
}): RemoteIdValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const region = normalizeRemoteIdRegion(input.region);
  const operatorId = (input.form.operatorId ?? '').trim();
  const uasId = (input.form.uasId ?? '').trim();

  if (!Number.isInteger(input.form.targetComponent) || input.form.targetComponent < 1 || input.form.targetComponent > 255) {
    errors.push('Target component ID must be an integer between 1 and 255.');
  }
  if (!operatorId || !/^[!-~]{1,20}$/.test(operatorId)) {
    errors.push('Operator ID is required (1-20 printable non-space ASCII characters).');
  }
  if (input.requireUasId && (!uasId || !/^[!-~]{1,20}$/.test(uasId))) {
    errors.push('UAS ID (serial or registration number) is required (1-20 printable non-space ASCII characters).');
  } else if (!uasId && (region === 'us' || region === 'eu' || region === 'uk')) {
    warnings.push(`${region.toUpperCase()} configuration typically requires a UAS ID / serial number on the module.`);
  }
  if (input.form.description && !/^[ -~]{1,23}$/.test(input.form.description)) {
    errors.push('Description must be 1-23 printable ASCII characters.');
  }
  if (input.form.categoryEu !== undefined && (!Number.isInteger(input.form.categoryEu) || input.form.categoryEu < 0 || input.form.categoryEu > 3)) {
    errors.push('EU category must be an integer between 0 and 3.');
  }
  if (input.form.classEu !== undefined && (!Number.isInteger(input.form.classEu) || input.form.classEu < 0 || input.form.classEu > 7)) {
    errors.push('EU class must be an integer between 0 and 7.');
  }
  if (input.region === '' || (input.region !== 'us' && input.region !== 'eu' && input.region !== 'uk' && input.region !== 'other')) {
    warnings.push('No regulatory region selected in Remote ID preferences; configure region for field guidance.');
  }
  if (input.operatorLocationSource === 'fixed') {
    errors.push(...validateFixedPosition(input.fixedPosition));
  }
  if (region === 'eu' && input.form.categoryEu === undefined && input.form.classEu === undefined) {
    warnings.push('EU category/class not specified; backend defaults to 0 unless set by module/firmware.');
  }
  return { errors, warnings };
}

export interface RemoteIdServiceDeps {
  sendFull: (vehicleKey: string, payload: Fields) => Promise<unknown>;
  sendUpdate: (vehicleKey: string, payload: Fields) => Promise<unknown>;
  getCurrentPosition: () => Promise<RemoteIdPositionFix>;
  now?: () => number;
  setTimeoutFn?: (fn: () => void, ms: number) => unknown;
  clearTimeoutFn?: (handle: unknown) => void;
}

const FULL_RESEND_INTERVAL_MS = 30_000;
const UPDATE_INTERVAL_MS = 1_000;
const MAX_GNSS_FIX_AGE_MS = 2_000;

function defaultGetCurrentPosition(): Promise<RemoteIdPositionFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser geolocation is unavailable'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (fix) => {
        if (!Number.isFinite(fix.coords.altitude)) {
          reject(new Error('Fresh ellipsoid altitude is required'));
          return;
        }
        resolve({
          latitude: fix.coords.latitude,
          longitude: fix.coords.longitude,
          altitudeGeoM: fix.coords.altitude!,
          fixMs: Math.floor(fix.timestamp),
        });
      },
      (err) => reject(new Error(err?.message || 'Failed to read browser geolocation')),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 4500 },
    );
  });
}

function initialState(): RemoteIdBroadcastState {
  return {
    active: false,
    vehicleKey: null,
    sessionKey: null,
    region: null,
    operatorLocationSource: null,
    locationType: null,
    transmittedCount: 0,
    lastSubmittedAtMs: null,
    lastFullSentAtMs: null,
    lastError: null,
    stopReason: null,
    broadcastVerified: false,
  };
}

export class RemoteIdBroadcastService {
  private state: RemoteIdBroadcastState = initialState();
  private listeners = new Set<(state: RemoteIdBroadcastState) => void>();
  private config: RemoteIdStartConfig | null = null;
  private timer: unknown = null;
  private runToken = 0;
  private readonly deps: RemoteIdServiceDeps;
  private readonly now: () => number;
  private readonly setTimeoutFn: (fn: () => void, ms: number) => unknown;
  private readonly clearTimeoutFn: (handle: unknown) => void;

  constructor(deps: RemoteIdServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
    this.setTimeoutFn = deps.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimeoutFn = deps.clearTimeoutFn ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  getState(): RemoteIdBroadcastState {
    return { ...this.state };
  }

  subscribe(listener: (state: RemoteIdBroadcastState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<RemoteIdBroadcastState>): void {
    this.state = { ...this.state, ...patch, broadcastVerified: false };
    const snap = this.getState();
    for (const listener of this.listeners) listener(snap);
  }

  start(config: RemoteIdStartConfig): RemoteIdBroadcastState {
    const validation = validateRemoteIdFields({
      region: config.region,
      operatorLocationSource: config.operatorLocationSource,
      fixedPosition: config.fixedPosition,
      form: config.form,
    });
    if (validation.errors.length) {
      throw new Error(validation.errors[0]!);
    }

    this.cancelTimer();
    const token = ++this.runToken;
    const locationType: 1 | 2 = config.operatorLocationSource === 'fixed' ? 2 : 1;
    this.config = {
      ...config,
      form: { ...config.form },
      fixedPosition: config.fixedPosition ? { ...config.fixedPosition } : undefined,
    };
    this.emit({
      active: true,
      vehicleKey: config.vehicleKey,
      sessionKey: config.sessionKey ?? null,
      region: config.region,
      operatorLocationSource: config.operatorLocationSource,
      locationType,
      transmittedCount: 0,
      lastSubmittedAtMs: null,
      lastFullSentAtMs: null,
      lastError: null,
      stopReason: null,
    });
    void this.tick(token);
    return this.getState();
  }

  stop(reason: 'operator' | 'session-changed' | 'error' = 'operator', errorMessage: string | null = null): RemoteIdBroadcastState {
    this.runToken++;
    this.cancelTimer();
    this.config = null;
    this.emit({
      active: false,
      stopReason: reason,
      lastError: errorMessage,
    });
    return this.getState();
  }

  invalidateForSession(vehicleKey: string | null, sessionKey: string | null = null): boolean {
    if (!this.state.active) return false;
    if (this.state.vehicleKey === vehicleKey && (this.state.sessionKey === null || this.state.sessionKey === sessionKey)) {
      return false;
    }
    this.stop('session-changed', 'Active vehicle/session changed');
    return true;
  }

  private cancelTimer(): void {
    if (this.timer !== null) {
      this.clearTimeoutFn(this.timer);
      this.timer = null;
    }
  }

  private async tick(token: number): Promise<void> {
    const cfg = this.config;
    if (!cfg || token !== this.runToken) return;
    try {
      let fix: RemoteIdPositionFix;
      if (cfg.operatorLocationSource === 'fixed') {
        const fixed = cfg.fixedPosition!;
        fix = {
          latitude: fixed.latitude,
          longitude: fixed.longitude,
          altitudeGeoM: fixed.altitudeGeoM,
          fixMs: Math.floor(this.now()),
        };
      } else {
        fix = await this.deps.getCurrentPosition();
        if (token !== this.runToken) return;
        const nowMs = this.now();
        if (!Number.isFinite(fix.altitudeGeoM) || fix.fixMs > nowMs || nowMs - fix.fixMs > MAX_GNSS_FIX_AGE_MS) {
          throw new Error('Fresh ellipsoid altitude is required');
        }
      }

      const locationType: 1 | 2 = cfg.operatorLocationSource === 'fixed' ? 2 : 1;
      const updatePayload: Fields = {
        latitude: fix.latitude,
        longitude: fix.longitude,
        altitudeGeoM: fix.altitudeGeoM,
        fixMs: Math.floor(fix.fixMs),
        auth: cfg.auth,
        confirmBroadcast: true,
        targetComponent: cfg.form.targetComponent,
      };

      const nowMs = this.now();
      const needFull = this.state.lastFullSentAtMs === null || nowMs - this.state.lastFullSentAtMs > FULL_RESEND_INTERVAL_MS;
      if (needFull) {
        const uasId = cfg.form.uasId?.trim();
        await this.deps.sendFull(cfg.vehicleKey, {
          targetComponent: cfg.form.targetComponent,
          operatorId: cfg.form.operatorId.trim(),
          description: cfg.form.description || undefined,
          ...(uasId
            ? {
                basic: {
                  idType: cfg.form.idType ?? 1,
                  uaType: cfg.form.uaType ?? 2,
                  uasId,
                },
              }
            : {}),
          ...(cfg.form.categoryEu !== undefined ? { categoryEu: cfg.form.categoryEu } : {}),
          ...(cfg.form.classEu !== undefined ? { classEu: cfg.form.classEu } : {}),
          ...updatePayload,
          locationType,
        });
        if (token !== this.runToken) return;
        this.emit({
          transmittedCount: this.state.transmittedCount + 1,
          lastSubmittedAtMs: this.now(),
          lastFullSentAtMs: this.now(),
          lastError: null,
        });
      } else {
        await this.deps.sendUpdate(cfg.vehicleKey, updatePayload);
        if (token !== this.runToken) return;
        this.emit({
          transmittedCount: this.state.transmittedCount + 1,
          lastSubmittedAtMs: this.now(),
          lastError: null,
        });
      }

      if (token !== this.runToken) return;
      this.timer = this.setTimeoutFn(() => {
        void this.tick(token);
      }, UPDATE_INTERVAL_MS);
    } catch (cause) {
      if (token !== this.runToken) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      this.stop('error', message);
    }
  }
}

export const remoteIdService = new RemoteIdBroadcastService({
  sendFull: (vehicleKey, payload) => vehicle(vehicleKey, 'remote-id/send', payload),
  sendUpdate: (vehicleKey, payload) => vehicle(vehicleKey, 'remote-id/update', payload),
  getCurrentPosition: defaultGetCurrentPosition,
});
