export type VehicleKey = `${string}:${number}:${number}`;

export function makeVehicleKey(linkId: string, systemId: number, componentId: number): VehicleKey {
  return `${linkId}:${systemId}:${componentId}`;
}

export function parseVehicleKey(key: VehicleKey): { linkId: string; systemId: number; componentId: number } {
  const lastColon = key.lastIndexOf(':');
  const secondLastColon = key.lastIndexOf(':', lastColon - 1);
  if (lastColon <= 0 || secondLastColon <= 0) {
    throw new Error(`Invalid VehicleKey: ${key}`);
  }
  return {
    linkId: key.slice(0, secondLastColon),
    systemId: Number(key.slice(secondLastColon + 1, lastColon)),
    componentId: Number(key.slice(lastColon + 1)),
  };
}

export interface AuthorizationContext {
  authorized: boolean;
  actor: string;
  reason?: string;
}

export type EngineLifecycleState = 'Stopped' | 'Starting' | 'Running' | 'Stopping' | 'Error';

export interface ServiceHealth {
  name: string;
  healthy: boolean;
  status: string;
  lastUpdatedAtMs: number;
  details?: Record<string, unknown>;
}

export interface EngineStatus {
  state: EngineLifecycleState;
  startedAtMs: number | null;
  uptimeMs: number;
  services: ServiceHealth[];
  activeVehicleKey: VehicleKey | null;
}

export type TransportType = 'serial' | 'udp' | 'tcp';
export type LinkConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface SerialLinkConfig {
  id: string;
  type: 'serial';
  path: string;
  baudRate: number;
  dataBits?: 5 | 6 | 7 | 8;
  stopBits?: 1 | 2;
  parity?: 'none' | 'even' | 'odd';
  autoReconnect?: boolean;
  reconnectIntervalMs?: number;
  timeoutMs?: number;
}

export interface UdpLinkConfig {
  id: string;
  type: 'udp';
  mode: 'client' | 'server';
  localHost?: string;
  localPort: number;
  remoteHost?: string;
  remotePort?: number;
  autoReconnect?: boolean;
  timeoutMs?: number;
}

export interface TcpLinkConfig {
  id: string;
  type: 'tcp';
  mode: 'client' | 'server';
  host: string;
  port: number;
  autoReconnect?: boolean;
  reconnectIntervalMs?: number;
  timeoutMs?: number;
}

export type LinkConfig = SerialLinkConfig | UdpLinkConfig | TcpLinkConfig;

export interface LinkStats {
  linkId: string;
  type: TransportType;
  state: LinkConnectionState;
  bytesReceived: number;
  bytesSent: number;
  packetsReceived: number;
  packetsSent: number;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  malformedFrames: number;
  crcErrors: number;
  reconnectCount: number;
  lastActivityAtMs: number | null;
  estimatedLatencyMs: number | null;
  lastError: string | null;
}

export type MeasurementQuality = 'raw' | 'filtered' | 'estimated';
export type MeasurementValidity = 'valid' | 'invalid' | 'missing';
export type MeasurementFreshness = 'current' | 'stale' | 'missing';

export interface NormalizedMeasurement<T> {
  vehicleKey: VehicleKey;
  componentId: number;
  instance: number;
  sourceMessage: string;
  sourceTimestampMs: number | null;
  receivedAtMs: number;
  units: string;
  quality: MeasurementQuality;
  validity: MeasurementValidity;
  freshness: MeasurementFreshness;
  value: T | null;
}

export type FirmwareFamily = 'ardupilot' | 'px4' | 'generic';

export type CalibrationType =
  | 'accelerometer'
  | 'simple_accelerometer'
  | 'fixed_yaw_compass'
  | 'esc'
  | 'gyroscope'
  | 'compass'
  | 'compassmot'
  | 'level_horizon'
  | 'radio'
  | 'barometer'
  | 'airspeed';

export type CalibrationState =
  | 'Idle'
  | 'PreconditionChecking'
  | 'Starting'
  | 'WaitingForFirmwareResponse'
  | 'WaitingForOperatorConfirmation'
  | 'InProgress'
  | 'AwaitingVerification'
  | 'Completed'
  | 'Failed'
  | 'Cancelled'
  | 'Unsupported';

export type DiagnosticSeverity = 'Information' | 'Warning' | 'Error' | 'Critical' | 'Unknown';
