import type { ManagedService, TaskScheduler, TypedEventBus } from '../../core/index.js';
import { decodeBaseModeArmed, selectFirmwareAdapter } from '../../firmware/index.js';
import {
  GcsError,
  makeVehicleKey,
  type ServiceHealth,
  type VehicleKey,
} from '../../models/index.js';
import type { MavlinkRouter, ParsedMavlinkPacket } from '../../protocol/index.js';
import type { SecurityManager } from '../../security/index.js';
import { decodeCapabilities } from '../capabilities/index.js';
import { VehicleSession, type VehicleSummary } from '../sessions/index.js';

export class VehicleRegistry implements ManagedService {
  public readonly name = 'vehicle-registry';
  private readonly sessions = new Map<VehicleKey, VehicleSession>();
  private activeVehicleKey: VehicleKey | null = null;
  private unsubPacket: (() => void) | null = null;
  private unsubLink: (() => void) | null = null;

  constructor(
    private readonly router: MavlinkRouter,
    private readonly eventBus: TypedEventBus,
    private readonly scheduler: TaskScheduler,
    private readonly security: SecurityManager,
    private readonly options: {
      staleThresholdMs: number;
      disconnectThresholdMs: number;
      gcsSystemId: number;
    },
  ) {}

  start(): void {
    if (!this.unsubPacket) {
      this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
        this.handlePacket(linkId, packet);
      });
    }
    if (!this.unsubLink) {
      this.unsubLink = this.eventBus.on('LinkDisconnected', ({ linkId, reason }) => {
        const now = Date.now();
        for (const session of this.sessions.values()) {
          if (session.identity.linkId === linkId && session.connectionStatus !== 'disconnected') {
            session.connectionStatus = 'disconnected';
            this.eventBus.emit('VehicleDisconnected', {
              vehicleKey: session.identity.vehicleKey,
              reason: reason ?? 'Link disconnected',
              timestampMs: now,
            });
          }
        }
      });
    }
    this.scheduler.scheduleInterval('vehicle-heartbeat-monitor', 500, () => {
      this.checkHeartbeatTimeouts();
    });
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
    this.unsubLink?.();
    this.unsubLink = null;
    this.scheduler.cancel('vehicle-heartbeat-monitor');
  }

  private handlePacket(linkId: string, packet: ParsedMavlinkPacket): void {
    // Ignore GCS heartbeats or our own system ID echoed back
    if (packet.sysId === 0 || packet.sysId === this.options.gcsSystemId) return;

    const key = makeVehicleKey(linkId, packet.sysId, packet.compId);
    const now = packet.receivedAtMs;

    if (packet.msgName === 'HEARTBEAT') {
      const autopilot = Number(packet.fields.autopilot ?? 0);
      const mavType = Number(packet.fields.type ?? 0);
      const baseMode = Number(packet.fields.base_mode ?? 0);
      const customMode = Number(packet.fields.custom_mode ?? 0);
      const sysStatus = Number(packet.fields.system_status ?? 0);
      const mavVersion = packet.version;

      // Ignore MAV_TYPE_GCS (6) heartbeats from other ground stations
      if (mavType === 6) return;

      let session = this.sessions.get(key);
      const adapter = selectFirmwareAdapter(autopilot);

      if (!session) {
        session = new VehicleSession(
          {
            vehicleKey: key,
            linkId,
            systemId: packet.sysId,
            componentId: packet.compId,
            autopilotCode: autopilot,
            mavType,
            mavlinkVersion: mavVersion,
            adapter,
            trusted: this.security.isVehicleTrusted(key),
            staleThresholdMs: this.options.staleThresholdMs,
            nowMs: now,
          },
          adapter,
        );
        this.sessions.set(key, session);
        const active=this.activeVehicleKey?this.sessions.get(this.activeVehicleKey):undefined;
        if (!active || (packet.compId===1&&autopilot!==8&&
          (active.connectionStatus==='disconnected'||active.identity.componentId!==1||active.identity.autopilotCode===8))) {
          this.activeVehicleKey = key;
        }
        this.updateHeartbeatState(session, baseMode, customMode, sysStatus, now);
        this.eventBus.emit('VehicleDiscovered', {
          vehicleKey: key,
          linkId,
          systemId: packet.sysId,
          componentId: packet.compId,
          autopilot: adapter.displayName,
          vehicleType: String(mavType),
          timestampMs: now,
        });
      } else {
        const wasDisconnected = session.connectionStatus === 'disconnected';
        session.connectionStatus = 'connected';
        if (wasDisconnected || session.identity.autopilotCode !== autopilot) delete session.identity.hardware;
        session.identity.autopilotCode = autopilot;
        session.identity.firmwareFamily = adapter.family;
        session.identity.mavType = mavType;
        session.identity.mavlinkVersion = mavVersion;
        session.adapter = adapter;
        session.lastHeartbeatAtMs = now;
        session.lastPacketAtMs = now;
        this.updateHeartbeatState(session, baseMode, customMode, sysStatus, now);
        if (wasDisconnected) {
          this.eventBus.emit('VehicleDiscovered', {
            vehicleKey: key,
            linkId,
            systemId: packet.sysId,
            componentId: packet.compId,
            autopilot: adapter.displayName,
            vehicleType: String(mavType),
            timestampMs: now,
          });
        }
      }
      return;
    }

    const session = this.sessions.get(key);
    if (!session) return;
    session.lastPacketAtMs = now;

    if (packet.msgName === 'AUTOPILOT_VERSION') {
      const caps = Number(packet.fields.capabilities ?? 0);
      const sw = Number(packet.fields.flight_sw_version ?? 0);
      const boardVersion = Number(packet.fields.board_version ?? 0) >>> 0;
      // ArduPilot publishes APJ_BOARD_ID in the high word. PX4 uses a different encoding.
      const apjBoardId=session.identity.firmwareFamily==='ardupilot' ? boardVersion>>>16 : 0;
      session.identity.hardware={boardVersion,vendorId:Number(packet.fields.vendor_id??0),productId:Number(packet.fields.product_id??0),...(apjBoardId?{apjBoardId}:{})};
      session.identity.capabilities = decodeCapabilities(caps);
      session.identity.firmwareVersion = session.adapter.decodeFirmwareVersion(sw);
      this.eventBus.emit('VehicleStateUpdated', {
        vehicleKey: key,
        fields: ['capabilities', 'firmwareVersion', 'hardware'],
        timestampMs: now,
      });
    }
  }

  private updateHeartbeatState(
    session: VehicleSession,
    baseMode: number,
    customMode: number,
    sysStatus: number,
    nowMs: number,
  ): void {
    const armed = decodeBaseModeArmed(baseMode);
    if (armed && !session.state.armed) {
      session.state.armedSinceMs = nowMs;
    } else if (!armed) {
      session.state.armedSinceMs = null;
    }
    session.state.armed = armed;
    const decodedMode = session.adapter.decodeMode(session.identity.mavType, baseMode, customMode);
    session.state.modeCode = decodedMode.code;
    session.state.modeName = decodedMode.name;
    session.state.systemStatus = sysStatus;
  }

  private checkHeartbeatTimeouts(): void {
    const now = Date.now();
    for (const session of this.sessions.values()) {
      if (session.connectionStatus === 'disconnected') continue;
      const age = now - session.lastHeartbeatAtMs;
      if (age >= this.options.disconnectThresholdMs) {
        session.connectionStatus = 'disconnected';
        this.eventBus.emit('VehicleDisconnected', {
          vehicleKey: session.identity.vehicleKey,
          reason: `Heartbeat timeout (${age}ms)`,
          timestampMs: now,
        });
      } else if (age >= this.options.staleThresholdMs && session.connectionStatus === 'connected') {
        session.connectionStatus = 'stale';
        this.eventBus.emit('TelemetryStale', {
          vehicleKey: session.identity.vehicleKey,
          domain: 'heartbeat',
          ageMs: age,
          timestampMs: now,
        });
      }
    }
  }

  getSession(vehicleKey: VehicleKey): VehicleSession {
    const s = this.sessions.get(vehicleKey);
    if (!s) {
      throw new GcsError('VEHICLE_NOT_FOUND', `Vehicle '${vehicleKey}' not found`);
    }
    return s;
  }

  findSession(vehicleKey: VehicleKey): VehicleSession | undefined {
    return this.sessions.get(vehicleKey);
  }

  listVehicles(): VehicleSummary[] {
    const now = Date.now();
    return [...this.sessions.values()].map((s) => {
      const loss = this.router.getPacketLossEstimate(
        s.identity.linkId,
        s.identity.systemId,
        s.identity.componentId,
      );
      return s.summary({ received: loss.received, lossPct: loss.lossPct }, now);
    });
  }

  getActiveVehicle(): VehicleSummary | null {
    if (!this.activeVehicleKey) return null;
    const s = this.sessions.get(this.activeVehicleKey);
    if (!s) return null;
    const loss = this.router.getPacketLossEstimate(s.identity.linkId, s.identity.systemId, s.identity.componentId);
    return s.summary({ received: loss.received, lossPct: loss.lossPct });
  }

  getActiveVehicleKey(): VehicleKey | null {
    return this.activeVehicleKey;
  }

  setActiveVehicle(vehicleKey: VehicleKey): VehicleSummary {
    const s = this.getSession(vehicleKey);
    this.activeVehicleKey = vehicleKey;
    const loss = this.router.getPacketLossEstimate(s.identity.linkId, s.identity.systemId, s.identity.componentId);
    return s.summary({ received: loss.received, lossPct: loss.lossPct });
  }

  setVehicleTrust(vehicleKey: VehicleKey, trusted: boolean): void {
    const s = this.getSession(vehicleKey);
    s.identity.trusted = trusted;
    this.security.setVehicleTrust(vehicleKey, trusted);
  }

  getHealth(): ServiceHealth {
    const all = this.listVehicles();
    const connected = all.filter((v) => v.connectionStatus === 'connected').length;
    return {
      name: this.name,
      healthy: true,
      status: `${all.length} vehicles (${connected} connected)`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
