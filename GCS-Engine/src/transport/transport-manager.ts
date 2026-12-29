import {SerialIdentity} from './serial/identity.js';
import type {ParsedMavlinkPacket} from '../protocol/parser/index.js';
import type { TypedEventBus } from '../core/index.js';
import type { ManagedService } from '../core/index.js';
import {
  GcsError,
  type LinkConfig,
  type LinkConnectionState,
  type LinkStats,
  type ServiceHealth,
} from '../models/index.js';
import { LinkConfigSchema } from '../security/index.js';
import type { SerialDeviceInfo, TransportCallbacks, TransportLink } from './interfaces/index.js';
import { discoverSerialDevices, SerialTransportLink, type SerialPortFactory } from './serial/index.js';
import { TcpTransportLink } from './tcp/index.js';
import { UdpTransportLink } from './udp/index.js';

export type InboundBytesHandler = (linkId: string, data: Uint8Array, receivedAtMs: number) => void;

export class TransportManager implements ManagedService {
  public readonly name = 'transport';
  private readonly links = new Map<string, TransportLink>();
  private readonly byteHandlers = new Set<InboundBytesHandler>();
  private serialPortFactory?: SerialPortFactory;

  constructor(
    private readonly eventBus: TypedEventBus,
    options?: { serialPortFactory?: SerialPortFactory },
  ) {
    this.serialPortFactory = options?.serialPortFactory;
  }

  onInboundData(handler: InboundBytesHandler): () => void {
    this.byteHandlers.add(handler);
    return () => {
      this.byteHandlers.delete(handler);
    };
  }

  async listSerialDevices(): Promise<SerialDeviceInfo[]> {
    return discoverSerialDevices();
  }

  addLink(rawConfig: LinkConfig, serialFactory = this.serialPortFactory): TransportLink {
    const parsed = LinkConfigSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid link config: ${parsed.error.message}`);
    }
    const config = parsed.data;
    if (this.links.has(config.id)) {
      throw new GcsError('CONFLICT', `Link '${config.id}' already exists`);
    }

    const callbacks: TransportCallbacks = {
      onData: (linkId, data, receivedAtMs) => {
        for (const h of this.byteHandlers) {
          try {
            h(linkId, data, receivedAtMs);
          } catch {
            // Isolate data handlers
          }
        }
      },
      onStateChange: (linkId, state, error) => {
        const now = Date.now();
        this.eventBus.emit('LinkStateChanged', { linkId, state, error, timestampMs: now });
        const link = this.links.get(linkId);
        if (!link) return;
        if (state === 'connected') {
          this.eventBus.emit('LinkConnected', { linkId, type: link.type, timestampMs: now });
        } else if (state === 'disconnected') {
          this.eventBus.emit('LinkDisconnected', { linkId, type: link.type, reason: error, timestampMs: now });
        }
      },
    };

    let link: TransportLink;
    if (config.type === 'serial') {
      link = new SerialTransportLink(config, callbacks, serialFactory);
    } else if (config.type === 'udp') {
      link = new UdpTransportLink(config, callbacks);
    } else {
      link = new TcpTransportLink(config, callbacks);
    }

    this.links.set(config.id, link);
    return link;
  }

  getLink(linkId: string): TransportLink {
    const link = this.links.get(linkId);
    if (!link) {
      throw new GcsError('LINK_NOT_FOUND', `Transport link '${linkId}' not found`);
    }
    return link;
  }

  hasLink(linkId: string): boolean {
    return this.links.has(linkId);
  }

  listLinks(): LinkStats[] {
    return [...this.links.values()].map((l) => l.getStats());
  }

  async connect(linkId: string): Promise<void> {
    await this.getLink(linkId).connect();
  }

  async disconnect(linkId: string): Promise<void> {
    const guard=this.autoPorts.get(linkId);
    if(guard)guard.invalid=true;
    await this.getLink(linkId).disconnect();
  }

  async removeLink(linkId: string): Promise<void> {
    const link = this.getLink(linkId);
    await link.disconnect();
    this.links.delete(linkId);this.autoPorts.delete(linkId);
  }

  private readonly autoPorts=new Map<string,SerialIdentity>();
  identityConflict(id:string){return this.autoPorts.get(id)?.conflictingSource??false;}
  identityChanged(id:string){return this.autoPorts.get(id)?.expire(Date.now())??false;}
  acceptPacket(id:string,p:ParsedMavlinkPacket,gcs:number){
    return this.autoPorts.get(id)?.accept(p,gcs)??true;
  }
  serialInUse(path:string){
    return [...this.links.values()].some(l=>l.config.type==='serial'&&l.config.path===path);
  }
  async openUsb(path:string,id:string,baudRate=115200, factory?: SerialPortFactory){
    if(this.serialInUse(path))throw new GcsError('CONFLICT','Serial port already registered');
    const link=this.addLink({id,type:'serial',path,baudRate,autoReconnect:false,timeoutMs:3500}, factory);
    this.autoPorts.set(id,new SerialIdentity());
    await link.connect();
  }

  async send(linkId: string, data: Uint8Array): Promise<void> {
    const guard=this.autoPorts.get(linkId);
    if(guard&&(!guard.confirmed||guard.expire(Date.now())))throw new GcsError('PRECONDITION_FAILED','Waiting for flight controller heartbeat');
    await this.getLink(linkId).send(data);
  }

  recordProtocolMetrics(linkId: string, malformedDelta: number, crcErrorDelta: number): void {
    this.links.get(linkId)?.recordProtocolMetrics(malformedDelta, crcErrorDelta);
  }

  updateLatencyEstimate(linkId: string, latencyMs: number): void {
    this.links.get(linkId)?.updateLatencyEstimate(latencyMs);
  }

  getLinkState(linkId: string): LinkConnectionState {
    return this.getLink(linkId).getState();
  }

  async stop(): Promise<void> {
    await Promise.all([...this.links.values()].map((l) => l.disconnect().catch(() => {})));
  }

  getHealth(): ServiceHealth {
    const all = this.listLinks();
    const errored = all.filter((l) => l.state === 'error').length;
    return {
      name: this.name,
      healthy: errored === 0,
      status: `${all.length} links (${all.filter((l) => l.state === 'connected').length} connected)`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
