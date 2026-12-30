import type { FirmwareAdapter, FirmwareVersionInfo } from '../../firmware/index.js';
import type { FirmwareFamily, VehicleKey } from '../../models/index.js';
import type { VehicleCapabilities } from '../capabilities/index.js';
import { VehicleStateContainer } from '../state/index.js';

export type VehicleConnectionStatus = 'discovered' | 'connected' | 'stale' | 'disconnected';

export interface VehicleIdentity {
  vehicleKey: VehicleKey;
  linkId: string;
  systemId: number;
  componentId: number;
  autopilotCode: number;
  firmwareFamily: FirmwareFamily;
  mavType: number;
  mavlinkVersion: number;
  firmwareVersion: FirmwareVersionInfo | null;
  hardware?: {boardVersion:number;vendorId:number;productId:number;apjBoardId?:number;px4BoardId?:number};
  capabilities: VehicleCapabilities | null;
  trusted: boolean;
}

export interface VehicleSummary {
  identity: VehicleIdentity;
  connectionStatus: VehicleConnectionStatus;
  firstSeenAtMs: number;
  lastHeartbeatAtMs: number;
  heartbeatAgeMs: number;
  armed: boolean;
  modeName: string;
  modeCode: number;
  packetLossPct: number;
  rxPackets: number;
}

export interface CachedParameter {
  name: string;
  value: number;
  wireType: number;
  index: number;
  count: number;
  updatedAtMs: number;
}

export class VehicleSession {
  public readonly identity: VehicleIdentity;
  public readonly state: VehicleStateContainer;
  public readonly lifetime = new AbortController();
  public readonly hardwareIds = new Map<number, string>();
  public readonly parameterCache = new Map<string, CachedParameter>();
  public parameterCountExpected: number | null = null;
  public connectionStatus: VehicleConnectionStatus = 'connected';
  public readonly firstSeenAtMs: number;
  public lastHeartbeatAtMs: number;
  public lastPacketAtMs: number;
  public versionProbed = false;
  public px4MissionLoad: { count: number; earliestReportAtMs: number; ready: boolean } | null = null;

  constructor(
    params: {
      vehicleKey: VehicleKey;
      linkId: string;
      systemId: number;
      componentId: number;
      autopilotCode: number;
      mavType: number;
      mavlinkVersion: number;
      adapter: FirmwareAdapter;
      trusted: boolean;
      staleThresholdMs: number;
      nowMs: number;
    },
    public adapter: FirmwareAdapter,
  ) {
    this.identity = {
      vehicleKey: params.vehicleKey,
      linkId: params.linkId,
      systemId: params.systemId,
      componentId: params.componentId,
      autopilotCode: params.autopilotCode,
      firmwareFamily: adapter.family,
      mavType: params.mavType,
      mavlinkVersion: params.mavlinkVersion,
      firmwareVersion: null,
      capabilities: null,
      trusted: params.trusted,
    };
    this.state = new VehicleStateContainer(params.vehicleKey, params.componentId, params.staleThresholdMs);
    this.firstSeenAtMs = params.nowMs;
    this.lastHeartbeatAtMs = params.nowMs;
    this.lastPacketAtMs = params.nowMs;
  }

  summary(packetLoss: { received: number; lossPct: number }, nowMs = Date.now()): VehicleSummary {
    return {
      identity: { ...this.identity },
      connectionStatus: this.connectionStatus,
      firstSeenAtMs: this.firstSeenAtMs,
      lastHeartbeatAtMs: this.lastHeartbeatAtMs,
      heartbeatAgeMs: Math.max(0, nowMs - this.lastHeartbeatAtMs),
      armed: this.state.armed,
      modeName: this.state.modeName,
      modeCode: this.state.modeCode,
      packetLossPct: packetLoss.lossPct,
      rxPackets: packetLoss.received,
    };
  }
}
