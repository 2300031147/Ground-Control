import {px4Catalog} from '../services/parameters/px4-catalog.js';
import {UsbDiscovery} from './usb.js';
import { Recovery,inspectPackage } from './recovery.js';
import { buildingWays, px4Stable, stableImage, terrainTile } from './downloads.js';
import { media, source } from './media.js';
import { decodeGga } from '../services/rtk/receiver.js';
import { photoSidecars } from '../services/analytics/geotag.js';
import { profiles } from './profiles.js';
import { previewPattern } from '../services/missions/patterns.js';
import { convertPlan } from './plans.js';
import { previewSetup } from './setup-preview.js';
import { vehicleTools } from './vehicle-tools.js';
import { setupOverview } from './setup.js';
import { catalogFamily,firmwareReference,catalogMatches,fetchCatalog } from '../services/parameters/reference.js';
import { appSettings, previewRadio, previewSettings, vehicleSettings } from './settings.js';
import crypto from 'node:crypto';
import http from 'node:http';
import type stream from 'node:stream';
import { z } from 'zod';
import {
  GcsError,
  type AuthorizationContext,
  type CalibrationType,
  type LinkConfig,
  type VehicleKey,
} from '../models/index.js';
import type { CommandRequest, MissionPlan } from '../services/index.js';
import type { GcsBackendApi } from './index.js';

export interface LocalApiServerOptions {
  host?: string; // defaults strictly to 127.0.0.1
  port?: number; // 0 for ephemeral
  authToken: string; // mandatory Bearer token (min 16 chars)
  maxBodyBytes?: number;
  allowCorsOrigin?: string; // optional e.g. 'http://localhost:5173' for local React dev server
}

const AuthSchema = z.object({
  authorized: z.literal(true),
  actor: z.string().min(1).max(128),
  reason: z.string().max(512).optional(),
});

const ParamSetBodySchema = z.object({
  value: z.number().finite(),
  actor: z.string().min(1).max(128),
  authorized: z.literal(true),
});

const CommandBodySchema = z.object({
  command: z.number().int().min(1).max(65535),
  params: z.array(z.number().finite().optional()).max(7).optional(),
  actor: z.string().min(1).max(128).optional(),
  authorized: z.boolean().optional(),
});

function encodeWsTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function constantTimeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Authenticated local HTTP + RFC 6455 WebSocket API bridge for out-of-process backend consumers
 * (e.g., future React JSX or Electron renderer clients).
 * Defaults to 127.0.0.1 loopback only; rejects unauthenticated requests.
 */
export class LocalApiServer {
  private readonly downloads = new Map<VehicleKey, ReturnType<GcsBackendApi['parameters']['syncParameters']>>();
  private readonly usb:UsbDiscovery;
  private readonly recovery=new Recovery();
  private server: http.Server | null = null;
  private readonly wsClients = new Set<stream.Duplex>();
  private unsubBus: (() => void) | null = null;
  private boundPort: number | null = null;
  private readonly host: string;
  private readonly port: number;
  private readonly maxBodyBytes: number;

  constructor(
    private readonly gcs: GcsBackendApi,
    private readonly options: LocalApiServerOptions,
  ) {
    if (!options.authToken || options.authToken.length < 16) {
      throw new GcsError('VALIDATION_ERROR', 'LocalApiServer requires authToken with length >= 16');
    }
    this.usb=new UsbDiscovery(gcs);
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? 0;
    this.maxBodyBytes = options.maxBodyBytes ?? 524288;
  }

  getBoundPort(): number | null {
    return this.boundPort;
  }

  private checkBearer(req: http.IncomingMessage): boolean {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return constantTimeEquals(authHeader.slice(7).trim(), this.options.authToken);
    }
    return false;
  }

  async start(): Promise<{ host: string; port: number }> {
    if (this.server) {
      return { host: this.host, port: this.boundPort ?? this.port };
    }

    const server = http.createServer((req, res) => {
      void this.handleHttp(req, res);
    });

    server.on('upgrade', (req, socket) => {
      const url = new URL(req.url ?? '/', `http://${this.host}`);
      const tokenParam = url.searchParams.get('token');
      const authorized =
        this.checkBearer(req) || (tokenParam !== null && constantTimeEquals(tokenParam, this.options.authToken));
      if (!authorized || url.pathname !== '/ws') {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (typeof key !== 'string') {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const accept = crypto
        .createHash('sha1')
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');

      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          '',
          '',
        ].join('\r\n'),
      );

      this.wsClients.add(socket);
      socket.on('close', () => this.wsClients.delete(socket));
      socket.on('error', () => this.wsClients.delete(socket));
    });

    this.unsubBus = this.gcs.engine.subscribe(null, (env) => {
      if (this.wsClients.size === 0) return;
      const frame = encodeWsTextFrame(JSON.stringify(env));
      for (const sock of this.wsClients) {
        if (!sock.destroyed) sock.write(frame);
      }
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.port, this.host, () => {
        this.server = server;
        const addr = server.address();
        this.boundPort = typeof addr === 'object' && addr ? addr.port : this.port;
        resolve();
      });
    });

    this.usb.start();
    return { host: this.host, port: this.boundPort! };
  }

  async stop(): Promise<void> {
    await this.usb.stop();
    this.gcs.inputs.stop();
    this.unsubBus?.();
    this.unsubBus = null;
    for (const sock of this.wsClients) sock.destroy();
    this.wsClients.clear();
    if (this.server) {
      const srv = this.server;
      this.server = null;
      this.boundPort = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }

  private async readJsonBody(req: http.IncomingMessage, limit = this.maxBodyBytes): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > limit) {
        throw new GcsError('VALIDATION_ERROR', `Request body exceeds ${limit} bytes`);
      }
      chunks.push(buf);
    }
    if (chunks.length === 0) return {};
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new GcsError('VALIDATION_ERROR', 'Expected JSON object body');
    }
    return parsed as Record<string, unknown>;
  }

  private applyCorsHeaders(res: http.ServerResponse): void {
    if (this.options.allowCorsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', this.options.allowCorsOrigin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    }
  }

  private sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    this.applyCorsHeaders(res);
    const payload = JSON.stringify(body, (_, value) => typeof value === 'bigint' ? value.toString() : value);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(payload);
  }

  private async recoveryRequest(method:string,p:string,body:unknown){
    const exclusive=method==='POST'&&/\/(inspect|execute)$/.test(p);
    if(exclusive)await this.usb.suspend();
    try{return await this.recovery.handle(this.gcs,method+' '+p.slice('/api/recovery/'.length),body)}
    finally{if(exclusive)this.usb.resume()}
  }
  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method === 'OPTIONS') {
      this.applyCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (!this.checkBearer(req)) {
      this.sendJson(res, 401, { error: 'UNAUTHORIZED', message: 'Valid Bearer token required' });
      return;
    }

    try {
      const method = req.method ?? 'GET';
      const url = new URL(req.url ?? '/', `http://${this.host}`);
      const p = url.pathname;

      if(method==="POST"&&p==="/api/buildings"){this.sendJson(res,200,await buildingWays(await this.readJsonBody(req)));return;}
      if(method==='POST'&&p==='/api/firmware/inspect'){
        this.sendJson(res,200,inspectPackage(await this.readJsonBody(req,this.options.maxBodyBytes??12*1024*1024)));return;
      }
      if(method==='POST'&&p==='/api/firmware/px4'){
        this.sendJson(res,200,await px4Stable(await this.readJsonBody(req)));return;
      }
      if(method==='POST'&&(p==='/api/elevation'||p==='/api/firmware/stable')){
        const body=await this.readJsonBody(req);
        this.sendJson(res,200,await (p==='/api/elevation'?terrainTile(body):stableImage(body)));return;
      }
      if(method==='POST'&&p==='/api/video/preview'){
        const {uri}=source.parse(await this.readJsonBody(req));
        const proc=this.gcs.videoStreams.preview(uri);
        this.applyCorsHeaders(res);
        res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store'});
        res.on('close',()=>proc.kill('SIGKILL'));
        proc.once('error',()=>res.destroy());
        proc.stdout.pipe(res);return;
      }
      if(p==='/api/usb/switch'&&method==='POST'){
        const {linkId}=z.strictObject({linkId:z.string().min(1)}).parse(await this.readJsonBody(req));
        this.sendJson(res,200,await this.usb.switchController(linkId));return;
      }
      if(p==='/api/usb'&&(method==='GET'||method==='POST')){
        const settings=method==='POST'?z.strictObject({enabled:z.boolean(),radios:z.boolean().optional()}).parse(await this.readJsonBody(req)):null;
        this.sendJson(res,200,settings?await this.usb.configure(settings.enabled,settings.radios):this.usb.status());return;
      }
      if (p === '/api/settings' && (method === 'GET' || method === 'POST')) {
        const patch = method === 'POST' ? await this.readJsonBody(req) : undefined;
        this.sendJson(res, 200, appSettings(this.gcs, patch));
        return;
      }

      if (/^\/api\/(maps|video|recovery)(\/|$)/.test(p)) {
        const body=method==='POST'?await this.readJsonBody(req,
          p==='/api/recovery/inspect'||p==='/api/maps/import'?this.options.maxBodyBytes??12*1024*1024:this.maxBodyBytes):undefined;
        const result=p.startsWith('/api/recovery/')?
          await this.recoveryRequest(method,p,body):
          await media(this.gcs,method+' '+p.slice(5),body);
        if(result!==undefined){this.sendJson(res,200,result);return;}
      }

      if (p.startsWith('/api/profiles')) {
        const result = await profiles(this.gcs, method, p, () => this.readJsonBody(req));
        if (result !== undefined) {
          this.sendJson(res, 200, result);
          return;
        }
      }

      // Engine & Discovery
      if (method === 'GET' && p === '/api/health') {
        this.sendJson(res, 200, this.gcs.engine.getStatus());
        return;
      }
      if (method === 'GET' && p === '/api/security/events') {
        this.sendJson(res, 200, { events: this.gcs.engine.getSecurityEvents() });
        return;
      }
      if (method === 'GET' && p === '/api/serial-devices') {
        this.sendJson(res, 200, { devices: await this.gcs.connections.listSerialDevices() });
        return;
      }

      // Links
      if (method === 'GET' && p === '/api/links') {
        this.sendJson(res, 200, { links: this.gcs.connections.listLinks() });
        return;
      }
      if (method === 'POST' && p === '/api/links') {
        const body = (await this.readJsonBody(req)) as unknown as LinkConfig & { autoConnect?: boolean };
        const stats = await this.gcs.connections.addLink(body);
        if (body.autoConnect) {
          await this.gcs.connections.connect(body.id);
        }
        this.sendJson(res, 201, { link: this.gcs.connections.getLinkStats(stats.linkId) });
        return;
      }

      const linkAction = /^\/api\/links\/([^/]+)\/(connect|disconnect|stats)$/.exec(p);
      if (linkAction) {
        const linkId = decodeURIComponent(linkAction[1]!);
        const action = linkAction[2]!;
        if (method === 'POST' && action === 'connect') {
          await this.gcs.connections.connect(linkId);this.usb.manual(linkId,true);
          this.sendJson(res, 200, { link: this.gcs.connections.getLinkStats(linkId) });
          return;
        }
        if (method === 'POST' && action === 'disconnect') {
          this.usb.manual(linkId);
          await this.gcs.connections.disconnect(linkId);
          this.sendJson(res, 200, { link: this.gcs.connections.getLinkStats(linkId) });
          return;
        }
        if (method === 'GET' && action === 'stats') {
          this.sendJson(res, 200, { link: this.gcs.connections.getLinkStats(linkId) });
          return;
        }
      }

      const linkDel = /^\/api\/links\/([^/]+)$/.exec(p);
      if (linkDel && method === 'DELETE') {
        this.usb.manual(decodeURIComponent(linkDel[1]!));await this.gcs.connections.removeLink(decodeURIComponent(linkDel[1]!));
        this.sendJson(res, 200, { removed: true });
        return;
      }

      if (method === 'POST' && p === '/api/gnss/parse') {
        const body = z.strictObject({sentence:z.string().max(256)}).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, decodeGga(body.sentence));
        return;
      }
      if (method === 'POST' && p === '/api/analysis/geotag') {
        const body = await this.readJsonBody(req, this.options.maxBodyBytes ?? 12 * 1024 * 1024);
        this.sendJson(res, 200, { photos: photoSidecars(body) });
        return;
      }
      if (method === 'POST' && p === '/api/plans/pattern') {
        this.sendJson(res, 200, previewPattern(await this.readJsonBody(req)));
        return;
      }
      if (method === 'POST' && (p === '/api/plans/import' || p === '/api/plans/export')) {
        const body = await this.readJsonBody(req, this.options.maxBodyBytes ?? 8 * 1024 * 1024);
        this.sendJson(res, 200, convertPlan(this.gcs.missions, p.endsWith('/import') ? 'import' : 'export', body));
        return;
      }

      // Vehicles
      if (method === 'GET' && p === '/api/vehicles') {
        this.sendJson(res, 200, {
          activeVehicleKey: this.gcs.vehicles.getActiveVehicle()?.identity.vehicleKey ?? null,
          vehicles: this.gcs.vehicles.listVehicles(),
        });
        return;
      }

      const vSub = /^\/api\/vehicles\/([^/]+)\/(.+)$/.exec(p);
      if (vSub) {
        const vKey = decodeURIComponent(vSub[1]!) as VehicleKey;
        const subPath = vSub[2]!;
        const result = await vehicleTools(this.gcs, vKey, method, subPath, url.searchParams, () => this.readJsonBody(req));
        if (result !== undefined) {
          this.sendJson(res, 200, result);
          return;
        }

        if (method === 'POST' && subPath === 'select') {
          this.sendJson(res, 200, { vehicle: this.gcs.vehicles.setActiveVehicle(vKey) });
          return;
        }
        if (method === 'POST' && subPath === 'trust') {
          const body = await this.readJsonBody(req);
          const trusted = z.boolean().parse(body.trusted);
          this.gcs.vehicles.trustVehicle(vKey, trusted);
          this.sendJson(res, 200, { vehicle: this.gcs.vehicles.getVehicle(vKey) });
          return;
        }
        if (method === 'POST' && subPath === 'sync-time') {
          this.sendJson(res, 200, await this.gcs.vehicles.syncTime(vKey));
          return;
        }
        if (method === 'GET' && subPath === 'logs') {
          this.sendJson(res, 200, { logs: await this.gcs.vehicles.listAutopilotLogs(vKey) });
          return;
        }
        if (method === 'GET' && subPath === 'telemetry') {
          this.sendJson(res, 200, this.gcs.telemetry.getSnapshot(vKey));
          return;
        }
        if (method === 'GET' && subPath === 'telemetry/rates') {
          this.sendJson(res, 200, { rates: this.gcs.telemetry.getRateStatus(vKey) });
          return;
        }
        if (method === 'POST' && subPath === 'telemetry/rate') {
          const body = z
            .object({
              msgId: z.number().int().min(0),
              hz: z.number().min(0).max(50),
              priority: z.enum(['essential', 'normal']).optional(),
            })
            .parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.telemetry.requestRate(vKey, body.msgId, body.hz, body.priority));
          return;
        }

        // Parameters
        if (method === 'POST' && subPath === 'setup/preview') {
          this.sendJson(res, 200, previewSetup(this.gcs, vKey, await this.readJsonBody(req)));
          return;
        }
        if (method === 'GET' && subPath === 'setup') {
          this.sendJson(res, 200, setupOverview(this.gcs, vKey));
          return;
        }
        if (method === 'POST' && subPath === 'settings/preview') {
          const { values } = z.strictObject({
            values: z.record(z.string().regex(/^[A-Za-z0-9_]{1,16}$/), z.union([z.number().finite(), z.literal('default')])),
          }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, previewSettings(this.gcs, vKey, values));
          return;
        }
        if (method === 'POST' && subPath === 'calibration/radio/preview') {
          const body = z.strictObject({
            sessionId: z.string().uuid(),
            channels: z.array(z.strictObject({
              channel: z.number().int().min(1).max(18), trim: z.number().int().optional(),
            })).min(1).max(18),
          }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, previewRadio(this.gcs, vKey, body.sessionId, body.channels));
          return;
        }
        if (method === 'GET' && subPath === 'settings') {
          this.sendJson(res, 200, vehicleSettings(this.gcs, vKey, url.searchParams.get('q') ?? ''));
          return;
        }
        if (method === 'GET' && subPath === 'parameters') {
          this.sendJson(res, 200, { parameters: this.gcs.parameters.listParameters(vKey) });
          return;
        }
        if (method === 'POST' && subPath === 'parameters/sync') {
          // Concurrent tabs must not restart the same radio transfer.
          let download = this.downloads.get(vKey);
          if (!download) {
            download = this.gcs.parameters.syncParameters(vKey, { timeoutMs: 120000 })
              .finally(() => this.downloads.delete(vKey));
            this.downloads.set(vKey, download);
          }
          this.sendJson(res, 200, await download);
          return;
        }
        if (method === 'GET' && subPath === 'parameters/backups') {
          this.sendJson(res, 200, { backups: this.gcs.parameters.listBackups(vKey) });
          return;
        }
        if (method === 'POST' && subPath === 'parameters/backup') {
          const body = await this.readJsonBody(req);
          const label = typeof body.label === 'string' ? body.label : 'snapshot';
          this.sendJson(res, 201, this.gcs.parameters.createBackup(vKey, label));
          return;
        }
        if (method === 'POST' && subPath === 'parameters/restore') {
          const body = z.object({ backupId: z.string().min(1), auth: AuthSchema }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.parameters.restoreBackup(vKey, body.backupId, body.auth));
          return;
        }
        if (method === 'GET' && subPath === 'parameters/history') {
          this.sendJson(res, 200, { history: this.gcs.parameters.getHistory(vKey) });
          return;
        }
        if (method === 'GET' && subPath === 'parameters/export') {
          this.sendJson(res, 200, { text: this.gcs.parameters.exportFile(vKey) });
          return;
        }
        if (method === 'GET' && subPath === 'parameters/compare') {
          const backupId = url.searchParams.get('backupId');
          if (!backupId || !this.gcs.parameters.listBackups(vKey).some(b => b.backupId === backupId)) {
            throw new GcsError('VALIDATION_ERROR', 'Select a backup for this vehicle');
          }
          this.sendJson(res, 200, { changes: this.gcs.parameters.compareParameters({ backupId }, { vehicleKey: vKey }) });
          return;
        }
        if (method === 'POST' && subPath === 'parameters/refresh') {
          const { name } = z.strictObject({ name: z.string() }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.parameters.refreshParameter(vKey, name));
          return;
        }
        if(method==='POST'&&subPath==='parameters/matching-catalog'){
          const {firstSeenAtMs}=z.strictObject({auth:AuthSchema,firstSeenAtMs:z.number()}).parse(await this.readJsonBody(req));
          const target=()=>{
            const v=this.gcs.vehicles.getVehicle(vKey);
            const version=v.identity.firmwareVersion;
            if(v.firstSeenAtMs!==firstSeenAtMs||v.connectionStatus!=='connected'||v.armed!==false||
              !v.identity.trusted||v.identity.firmwareFamily!=='ardupilot'||version?.releaseType!=='official')
              throw new GcsError('PRECONDITION_FAILED','Connect a trusted disarmed controller with an official ArduPilot release');
            return {release:[version.major,version.minor,version.patch].join('.'),family:catalogFamily(v.identity.mavType)};
          };
          const {release,family}=target();
          const {xml}=await fetchCatalog(release,family);
          const current=target();
          if(release!==current.release||family!==current.family)throw new GcsError('PRECONDITION_FAILED','Firmware changed during download');
          const loaded=this.gcs.parameters.loadParameterXmlCatalog(vKey,xml);
          this.sendJson(res,200,{release,family,loaded});return;
        }
        if (method === 'POST' && subPath === 'parameters/reference') {
          const { release } = z.strictObject({ release: z.string() }).parse(await this.readJsonBody(req));
          const { identity } = this.gcs.vehicles.getVehicle(vKey);
          if (identity.firmwareFamily !== 'ardupilot') {
            throw new GcsError('UNSUPPORTED', 'The versioned reference is for ArduPilot');
          }
          const reference = await firmwareReference(release,this.gcs.parameters.listParameters(vKey),catalogFamily(identity.mavType));
          this.sendJson(res, 200, { ...reference, connectedVersion: identity.firmwareVersion?.formatted ?? null });
          return;
        }
        if(method==='POST'&&subPath==='parameters/component-json'){
          const body=z.union([
            z.strictObject({json:z.string().min(1),auth:AuthSchema}),
            z.strictObject({base64:z.base64(),auth:AuthSchema}),
            z.strictObject({onboard:z.literal(true),firstSeenAtMs:z.number(),auth:AuthSchema})
          ]).parse(await this.readJsonBody(req,this.options.maxBodyBytes??12*1024*1024));
          const v=this.gcs.vehicles.getVehicle(vKey);
          const checkSession=()=>{
            const current=this.gcs.vehicles.getVehicle(vKey);
            if(current.identity.firmwareFamily!=='px4'||current.armed!==false||current.connectionStatus!=='connected'||
              current.firstSeenAtMs!==v.firstSeenAtMs||('onboard' in body&&(!current.identity.trusted||body.firstSeenAtMs!==v.firstSeenAtMs)))
              throw new GcsError('PRECONDITION_FAILED','Review the disarmed PX4 controller and trust it for onboard transfer');
          };
          checkSession();
          const bytes='onboard' in body?await this.gcs.vehicles.downloadFile(vKey,'/etc/extras/parameters.json.xz'):
            'json' in body?Buffer.from(body.json):Buffer.from(body.base64,'base64');
          const doc=await px4Catalog(bytes);
          checkSession();
          const names=new Set(this.gcs.parameters.listParameters(vKey).map(p=>p.name));
          const matched=doc.parameters.filter(p=>names.has(p.name)).length;
          if(!matched)throw new GcsError('VALIDATION_ERROR','No parameters match the current snapshot');
          this.sendJson(res,200,{matched,loaded:this.gcs.parameters.loadComponentMetadataBytes(vKey,Buffer.from(JSON.stringify(doc)))});return;
        }
        if (method === 'POST' && subPath === 'parameters/catalog') {
          const body = z.strictObject({ xml: z.string().min(1), auth: AuthSchema }).parse(
            await this.readJsonBody(req, this.options.maxBodyBytes ?? 12 * 1024 * 1024));
          const tag = /git tag (?:Copter|Plane|Rover|ArduSub)-(\d+\.\d+\.\d+)/.exec(body.xml);
          const {identity}=this.gcs.vehicles.getVehicle(vKey);
          const version=identity.firmwareVersion;
          if(tag&&(!version||identity.firmwareFamily!=='ardupilot'||version.releaseType!=='official'||
            !catalogMatches(body.xml,catalogFamily(identity.mavType),[version.major,version.minor,version.patch].join('.'))))
            throw new GcsError('VALIDATION_ERROR','Firmware release mismatch. Use the display-only reference.');
          const loaded = this.gcs.parameters.loadParameterXmlCatalog(vKey, body.xml);
          this.sendJson(res, 200, { loaded });
          return;
        }
        if (method === 'POST' && subPath === 'parameters/preview') {
          const body = z.strictObject({ text: z.string().min(1) }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, this.gcs.parameters.previewFile(vKey, body.text));
          return;
        }
        if (method === 'POST' && subPath === 'parameters/apply') {
          const body = z.strictObject({
            text: z.string().min(1), revision: z.string().length(64), auth: AuthSchema,
          }).parse(await this.readJsonBody(req));
          const result = await this.gcs.parameters.applyFile(vKey, body.text, body.revision, body.auth);
          this.sendJson(res, result.complete ? 200 : 409, result);
          return;
        }
        if (method === 'POST' && subPath === 'parameters/extended/sync') {
          this.sendJson(res, 200, await this.gcs.parameters.syncExtendedParameters(vKey));
          return;
        }
        if (method === 'POST' && subPath === 'parameters/extended/set') {
          const body = z.strictObject({
            name: z.string().regex(/^[A-Za-z0-9_]{1,16}$/),
            value: z.string().refine(v => !v.includes('\0') && Buffer.byteLength(v) <= 128),
            auth: AuthSchema,
          }).parse(await this.readJsonBody(req));
          const result = await this.gcs.parameters.setExtendedParameter(vKey, body.name, body.value, body.auth);
          this.sendJson(res, result.accepted ? 200 : 409, result);
          return;
        }
        if (method === 'GET' && subPath.startsWith('parameters/')) {
          const name = decodeURIComponent(subPath.slice('parameters/'.length));
          const parameter = this.gcs.parameters.getParameter(vKey, name);
          this.sendJson(res, parameter ? 200 : 404, parameter ?? { error: 'UNKNOWN_PARAMETER' });
          return;
        }
        if (method === 'POST' && subPath.startsWith('parameters/')) {
          const name = decodeURIComponent(subPath.slice('parameters/'.length));
          const body = ParamSetBodySchema.parse(await this.readJsonBody(req));
          const updated = await this.gcs.parameters.setParameter(vKey, name, body.value, {
            authorized: true,
            actor: body.actor,
          });
          this.sendJson(res, 200, updated);
          return;
        }

        // Diagnostics
        if (method === 'GET' && subPath === 'diagnostics') {
          this.sendJson(res, 200, { diagnostics: this.gcs.diagnostics.evaluateNow(vKey) });
          return;
        }

        // Commands
        if (method === 'POST' && subPath === 'commands') {
          const parsed = CommandBodySchema.parse(await this.readJsonBody(req));
          const auth: AuthorizationContext | undefined = parsed.authorized
            ? { authorized: true, actor: parsed.actor ?? 'local-api' }
            : undefined;
          const out = await this.gcs.commands.sendCommand(
            vKey,
            { command: parsed.command, params: parsed.params as CommandRequest['params'] },
            auth,
          );
          this.sendJson(res, 200, out);
          return;
        }

        // Calibration
        if (method === 'GET' && subPath === 'calibration/supported') {
          this.sendJson(res, 200, { supported: this.gcs.calibration.getSupportedCalibrations(vKey) });
          return;
        }
        if (method === 'GET' && subPath === 'calibration/sessions') {
          this.sendJson(res, 200, { sessions: this.gcs.calibration.listSessions(vKey) });
          return;
        }
        if (method === 'POST' && subPath === 'calibration/start') {
          const body = z
            .object({
              headingDeg: z.number().min(0).lt(360).optional(),
              latitude: z.number().min(-90).max(90).optional(),
              longitude: z.number().min(-180).max(180).optional(),
              propellersRemoved: z.literal(true).optional(),
              batteryDisconnected: z.literal(true).optional(),
              compassMask: z.number().int().min(0).max(255).optional(),
              reviewCompass: z.boolean().optional(),
              timeoutMs: z.number().int().min(1000).max(900000).optional(),
              type: z.enum(['accelerometer', 'simple_accelerometer', 'fixed_yaw_compass', 'esc', 'gyroscope', 'compass', 'level_horizon', 'radio', 'barometer', 'airspeed']),
              auth: AuthSchema,
            })
            .parse(await this.readJsonBody(req));
          const session = await this.gcs.calibration.startCalibration(vKey, body.type as CalibrationType, body.auth, body);
          this.sendJson(res, 200, session);
          return;
        }

        // Missions
        if (method === 'GET' && subPath === 'missions') {
          const mType = z.enum(['mission','fence','rally']).parse(url.searchParams.get('type') ?? 'mission');
          this.sendJson(res, 200, { plan: this.gcs.missions.getCachedMission(vKey, mType) });
          return;
        }
        if (method === 'POST' && subPath === 'missions/upload') {
          const body = z
            .object({ plan: z.unknown(), auth: AuthSchema })
            .parse(await this.readJsonBody(req));
          await this.gcs.missions.uploadMission(vKey, body.plan as MissionPlan, body.auth);
          this.sendJson(res, 200, { uploaded: true });
          return;
        }
        if (method === 'POST' && subPath === 'missions/download') {
          const body = await this.readJsonBody(req);
          const mType = z.enum(['mission','fence','rally']).parse(body.type ?? 'mission');
          this.sendJson(res, 200, { plan: await this.gcs.missions.downloadMission(vKey, mType) });
          return;
        }
        if (method === 'POST' && subPath === 'missions/clear') {
          const body = z
            .object({ type: z.enum(['mission', 'fence', 'rally']).default('mission'), auth: AuthSchema })
            .parse(await this.readJsonBody(req));
          await this.gcs.missions.clearMission(vKey, body.type, body.auth);
          this.sendJson(res, 200, { cleared: true });
          return;
        }

        // Camera & Gimbal
        if (method === 'POST' && subPath === 'camera/capture') {
          const body = z
            .object({ intervalS: z.number().min(0).optional(), totalImages: z.int().min(1).max(1000).optional(), targetCompId:z.int().min(1).max(255).optional(), auth: AuthSchema })
            .parse(await this.readJsonBody(req));
          this.sendJson(
            res,
            200,
            await this.gcs.camera.startImageCapture(vKey, body.auth, {
              intervalS: body.intervalS,
              totalImages: body.totalImages,
              targetCompId: body.targetCompId,
            }),
          );
          return;
        }
        if (method === 'POST' && subPath === 'gimbal/pitch-yaw') {
          const body = z
            .object({ pitchDeg: z.number().min(-90).max(90), yawDeg: z.number().min(-180).max(180), targetCompId:z.int().min(1).max(255).optional(), auth: AuthSchema })
            .parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.camera.setGimbalPitchYaw(vKey, body.pitchDeg, body.yawDeg, body.auth, body.targetCompId));
          return;
        }

        // Flight Control (still gated by allowFlightControlCommands)
        if (method === 'POST' && subPath === 'setup/motor-test') {
          const body = z.strictObject({
            auth: AuthSchema, motor: z.number(), percent: z.number(), durationMs: z.number(), propellersRemoved: z.literal(true),
          }).parse(await this.readJsonBody(req));
          if (this.gcs.calibration.listSessions(vKey).some(s => s.endedAtMs === null)) {
            throw new GcsError('CONFLICT', 'Calibration in progress');
          }
          const { auth, ...request } = body;
          const result = await this.gcs.flightControl.testMotor(vKey, request, auth);
          this.sendJson(res, result.accepted ? 200 : 409, result);
          return;
        }
        if (method === 'POST' && subPath === 'setup/esc-next-boot') {
          const body = z.strictObject({
            auth: AuthSchema, propellersRemoved: z.literal(true), confirmNextBoot: z.literal(true),
            mode: z.union([z.literal(1), z.literal(2), z.literal(3)]),
          }).parse(await this.readJsonBody(req));
          if (this.gcs.vehicles.getVehicle(vKey).identity.firmwareFamily !== 'ardupilot') {
            throw new GcsError('UNSUPPORTED', 'ESC startup modes require ArduPilot');
          }
          const parameter = await this.gcs.parameters.scheduleEscCalibration(vKey, body.mode, body.auth, body);
          this.sendJson(res, 200, { parameter, rebooted: false, calibrationVerified: false });
          return;
        }
        if (method === 'POST' && subPath === 'flight/arm') {
          const body = z.object({ arm: z.boolean(), force: z.boolean().optional(), auth: AuthSchema }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.flightControl.armDisarm(vKey, body.arm, body.auth, body.force));
          return;
        }
        if (method === 'POST' && subPath === 'flight/mode') {
          const body = z.object({ mode: z.union([z.string(), z.number()]), auth: AuthSchema }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.flightControl.setFlightMode(vKey, body.mode, body.auth));
          return;
        }
        if (method === 'POST' && subPath === 'flight/takeoff') {
          const body = z.object({ altitudeM: z.number(), reference:z.enum(['firmware','above-launch']).optional(), auth: AuthSchema }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.flightControl.takeoff(vKey, body.altitudeM, body.auth, body.reference));
          return;
        }
        if (method === 'POST' && subPath === 'flight/land') {
          const body = z.object({ auth: AuthSchema }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.flightControl.land(vKey, body.auth));
          return;
        }
        if (method === 'POST' && subPath === 'flight/rtl') {
          const body = z.object({ auth: AuthSchema }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.flightControl.returnToLaunch(vKey, body.auth));
          return;
        }
      }

      // Calibration session actions
      const calMatch = /^\/api\/calibration\/([^/]+)(?:\/(confirm|cancel))?$/.exec(p);
      if (calMatch) {
        const sessionId = decodeURIComponent(calMatch[1]!);
        const action = calMatch[2];
        if (method === 'GET' && !action) {
          this.sendJson(res, 200, this.gcs.calibration.getCalibrationSession(sessionId));
          return;
        }
        if (method === 'POST' && action === 'confirm') {
          const body = await this.readJsonBody(req);
          this.sendJson(
            res,
            200,
            await this.gcs.calibration.confirmOperatorAction(
              sessionId,
              typeof body.action === 'string' ? body.action : undefined,
            ),
          );
          return;
        }
        if (method === 'POST' && action === 'cancel') {
          this.sendJson(res, 200, await this.gcs.calibration.cancelCalibration(sessionId));
          return;
        }
      }

      // Recording & Playback
      if (method === 'GET' && p === '/api/recordings') {
        this.sendJson(res, 200, { recordings: this.gcs.recording.listRecordings() });
        return;
      }
      if (method === 'POST' && p === '/api/recordings/start') {
        const body = await this.readJsonBody(req);
        this.sendJson(
          res,
          201,
          this.gcs.recording.startRecording({
            vehicleKey: typeof body.vehicleKey === 'string' ? (body.vehicleKey as VehicleKey) : undefined,
            linkId: typeof body.linkId === 'string' ? body.linkId : undefined,
            fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
            notes: typeof body.notes === 'string' ? body.notes : undefined,
          }),
        );
        return;
      }
      if (method === 'POST' && p === '/api/recordings/stop') {
        const body = await this.readJsonBody(req);
        this.sendJson(
          res,
          200,
          this.gcs.recording.stopRecording(typeof body.recordingId === 'string' ? body.recordingId : undefined),
        );
        return;
      }
      if (method === 'GET' && p === '/api/playback/status') {
        this.sendJson(res, 200, {...this.gcs.playback.getStatus(),position:this.gcs.playback.position()});
        return;
      }
      if (method === 'POST' && p === '/api/playback/open') {
        const body = z.object({ recordingId: z.string().min(1) }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.playback.openRecording(body.recordingId));
        return;
      }
      if (method === 'POST' && p === '/api/playback/play') {
        this.sendJson(res, 200, this.gcs.playback.play());
        return;
      }
      if (method === 'POST' && p === '/api/playback/pause') {
        this.sendJson(res, 200, this.gcs.playback.pause());
        return;
      }
      if (method === 'POST' && p === '/api/playback/seek') {
        const body = z.object({ offsetMs: z.number().min(0) }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.playback.seek(body.offsetMs));
        return;
      }
      if (method === 'POST' && p === '/api/playback/speed') {
        const body = z.object({ rate: z.number().positive() }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.playback.setSpeed(body.rate));
        return;
      }

      this.sendJson(res, 404, { error: 'NOT_FOUND', message: `No route for ${method} ${p}` });
    } catch (err) {
      if (err instanceof GcsError) {
        const status =
          err.code === 'UNAUTHORIZED'
            ? 403
            : err.code === 'VEHICLE_NOT_FOUND' || err.code === 'LINK_NOT_FOUND'
              ? 404
              : err.code === 'CONFLICT'
                ? 409
                : 400;
        this.sendJson(res, status, { error: err.code, message: err.message });
        return;
      }
      this.sendJson(res, 400, { error: 'BAD_REQUEST', message: err instanceof Error ? err.message : String(err) });
    }
  }
}
