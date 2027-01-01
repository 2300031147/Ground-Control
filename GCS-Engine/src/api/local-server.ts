import {createRequire} from 'node:module';
import {PeripheralUpdates,peripheralCatalog} from './peripheral-updates.js';
import {StationRuntime} from './station-runtime.js';
import { listFirmware, fetchFirmware, listUnverifiedPx4OlderTags } from './firmwareCatalog.js';
import { fpvFirmware } from './fpvFirmware.js';
import { fetchRadioLink } from './radiolinkFirmware.js';
import { radioLinkModels } from '../services/firmware-flash/radiolink.js';
import {
  submitBetaflightBuild,
  getBetaflightBuildStatus,
  getBetaflightBuildLog,
  downloadBetaflightBuildHex,
  listBetaflightReleases,
  listBetaflightTargetReleases,
  getBetaflightBuildOptions,
} from './betaflightCloud.js';
import { probeMspStartup } from '../services/firmware-flash/msp-probe.js';
import { compatibilityDashboardSummary } from '../services/firmware-flash/compatibility-dashboard.js';
import { UdpRtcmForwarder } from '../services/rtk/udp-rtcm.js';
import {
  UdpNmeaReceiver,
  selectPositionFix,
  type NmeaFix,
  type PositionSource,
} from '../services/rtk/nmea-udp.js';
import { RemoteIdService } from '../services/flight-control/remote-id-service.js';
import { MavlinkForwarder } from '../services/flight-control/mavlink-forwarding.js';
import { RedundantLinkManager, type FailoverDecision } from '../services/flight-control/redundant-links.js';
import { detectLogFormat, parseDataFlashSummary, parseULogSummary } from '../services/playback/log-formats.js';
import { MavlinkStreamParser } from '../protocol/index.js';
import { radioLinkModelConsistent, usbFirmwareModel } from '../services/firmware-flash/compatibility.js';
import { probeInavStartup } from '../services/firmware-flash/inav-probe.js';
import { mediaDependencyReport } from '../services/camera/dependency-check.js';
import { fetchCameraDefinitionXml } from '../services/camera/camera-definition-service.js';
import { DroneCanSlcanClient } from '../services/firmware-flash/dronecan-transport.js';
import { SikAtTransport } from '../services/firmware-flash/sik-transport.js';
import { buildLogWindowIndex, paginateLogMessages, queryLogWindow } from '../services/playback/log-window.js';
import { createDefaultSerialPort } from '../transport/index.js';
import {
  beginFirmwareInstallSessionSchema,
  effectiveInstallPhase,
  exactFirmwareVersion,
  firmwareVerificationOutcomeFor,
  firmwareVersionMatchLevel,
  isKnownVehicleType,
  type FirmwareVerificationOutcome,
  type FirmwareVerificationReasonCode,
  type FirmwareVersionMatchLevel,
  sessionSerialMatches,
  updateFirmwareInstallSessionSchema,
  vehicleTypeFromMavType,
} from '../services/firmware-flash/install-sessions.js';
import {
  firmwareStackSchema,
  libraryFindCompatibleSchema,
  libraryImportSchema,
  libraryPackageIdSchema,
} from '../services/firmware-library.js';
import { buildParameterMigrationReport } from '../services/parameters/migration.js';
import { resetParametersToDefaults } from '../services/parameters/reset-defaults.js';
import { dispatchVehicleAction } from './vehicle-actions.js';
import { encodeWsTextFrame } from './websocket-frame.js';
import { AuthSchema, ParamSetBodySchema } from './request-schemas.js';
import {px4Catalog} from '../services/parameters/px4-catalog.js';
import {UsbDiscovery} from './usb.js';
import { BrowserUsb } from './browser-usb.js';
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
  type LinkConfig,
  type VehicleKey,
} from '../models/index.js';
import type { GcsBackendApi } from './index.js';

export interface LocalApiServerOptions {
  host?: string; // defaults strictly to 127.0.0.1
  port?: number; // 0 for ephemeral
  authToken: string; // mandatory Bearer token (min 16 chars)
  maxBodyBytes?: number;
  allowCorsOrigin?: string; // optional e.g. 'http://localhost:5173' for local React dev server
}

const engineVersion: string = createRequire(import.meta.url)('../../package.json').version;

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
  private readonly peripherals: PeripheralUpdates;
  get updatingFirmware() {
    return this.peripherals.busy || this.recovery.installing;
  }
  private readonly runtime:StationRuntime;
  private readonly usb:UsbDiscovery;
  private readonly browserUsb: BrowserUsb;
  private readonly recovery:Recovery;
  private readonly udpRtcm: UdpRtcmForwarder;
  private readonly udpNmea: UdpNmeaReceiver;
  private positionSource: PositionSource = 'none';
  private readonly remoteIdLifecycle: RemoteIdService;
  private readonly mavlinkForwarder: MavlinkForwarder;
  private readonly redundantLinks: RedundantLinkManager;
  private server: http.Server | null = null;
  private readonly wsClients = new Set<stream.Duplex>();
  private unsubBus: (() => void) | null = null;
  private unsubForward: (() => void) | null = null;
  private unsubLinks: (() => void) | null = null;
  private readonly linkDecisions = new Map<string, FailoverDecision>();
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
    this.runtime=new StationRuntime(gcs);
    this.usb=new UsbDiscovery(gcs);
    this.browserUsb = new BrowserUsb(gcs, () => this.recovery.active || this.peripherals.busy);
    this.peripherals=new PeripheralUpdates(gcs,this.usb);
    this.recovery=new Recovery(this.usb, gcs.installSessions.usbIdentity);
    this.udpRtcm = new UdpRtcmForwarder({
      injectRtcm: (frame, options) => this.gcs.rtkTerrain.injectRtcm(frame, options),
    });
    this.udpNmea = new UdpNmeaReceiver();
    this.remoteIdLifecycle = new RemoteIdService();
    this.mavlinkForwarder = new MavlinkForwarder();
    this.redundantLinks = new RedundantLinkManager();
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? 0;
    this.maxBodyBytes = options.maxBodyBytes ?? 524288;
  }

  /** Selected external GNSS source for GCS consumers (Task 082). Never falls back silently. */
  private selectedStationPosition(nowMs = Date.now()) {
    const serialFix = this.runtime.status().fix;
    const serial: NmeaFix | null = serialFix
      ? {
          source: 'serial',
          latitude: serialFix.latitude,
          longitude: serialFix.longitude,
          altitudeMslM: serialFix.altitudeMslM,
          quality: serialFix.quality,
          satellites: serialFix.satellites,
          hdop: serialFix.hdop,
          utc: serialFix.utc ?? '',
          receivedAtMs: serialFix.updated,
        }
      : null;
    const udpRaw = this.udpNmea.currentFix(nowMs);
    const udp: NmeaFix | null = udpRaw ? (({ stale: _stale, ...fix }) => fix)(udpRaw) : null;
    return selectPositionFix(this.positionSource, { serial, udp }, nowMs);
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

    server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', `http://${this.host}`);
      if (url.pathname === '/ws/usb') {
        this.browserUsb.upgrade(req, socket, head);
        return;
      }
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

    // Task 088: pump live received frames into the MAVLink forwarder.
    // Read-only: only 'rx' frames are forwarded, and only while at least
    // one authorized destination exists (forward() itself enforces
    // authorization, filtering, loop-token and started-socket checks).
    // Task 089: keep redundant-link health/failover state in sync with
    // live link lifecycle events instead of only polling on GET.
    this.unsubLinks = this.gcs.engine.subscribe(['LinkConnected', 'LinkDisconnected', 'LinkStateChanged'], (env) => {
      try {
        const linkId = (env.payload as { linkId?: string }).linkId;
        if (!linkId) return;
        const vehicle = this.gcs.vehicles.listVehicles().find((v) => v.identity.linkId === linkId);
        if (!vehicle) return;
        const key = vehicle.identity.vehicleKey as VehicleKey;
        if (env.type === 'LinkDisconnected') this.redundantLinks.markDisconnected(linkId);
        else this.redundantLinks.markSeen(linkId, Date.now());
        this.linkDecisions.set(key, this.redundantLinks.evaluateFailover(key));
      } catch { /* identity conflicts surface on the next explicit GET/action */ }
    });

    // Task 089: command-path de-duplication + active-link routing guard.
    this.gcs.flightControl.setRedundantGuard({
      claim: (vehicleKey, commandId) => ({ claimed: this.redundantLinks.claimCommand(vehicleKey, commandId), id: `${commandId}@${Date.now()}` }),
      release: (vehicleKey, commandId) => this.redundantLinks.releaseCommand(vehicleKey, commandId),
      activeLinkId: (vehicleKey) => {
        const active = this.redundantLinks.activeLink(vehicleKey);
        return active?.connected ? active.linkId : null;
      },
    });

    this.unsubForward = this.gcs.subscribeRawFrames((_linkId, direction, rawFrame, _ts, meta) => {
      if (direction !== 'rx') return;
      if (this.mavlinkForwarder.listDestinations().length === 0) return;
      void this.mavlinkForwarder.forward(rawFrame, meta?.msgName ?? '').catch(() => {
        // Per-destination send failures surface in forwarder stats.
      });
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
    this.runtime.autoLog(appSettings(this.gcs).values.telemetry?.record === true);
    return { host: this.host, port: this.boundPort! };
  }

  async stop(): Promise<void> {
    this.unsubLinks?.();
    this.unsubLinks = null;
    this.unsubForward?.();
    this.unsubForward = null;
    this.runtime.stop();
    this.udpRtcm.stop();
    this.udpNmea.stop();
    this.mavlinkForwarder.stopAll();
    this.recovery.endSession();
    await this.browserUsb.stop();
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

  /**
   * Backend-controlled install completion: the server itself gathers fresh
   * evidence (live telemetry on the recorded serial, a backend-run read-only
   * MSP probe, or a serial-bootloader device scan) and only then completes
   * the session. A frontend-asserted status string is never accepted.
   */
  private async verifyInstallStartup(
    sessionId: string,
    port?: string,
    confirm?: { serial: string; operatorConfirmed: true },
  ) {
    const rec = this.gcs.installSessions.assertResumable(sessionId, {});
    const stack = rec.stack.toLowerCase();
    const checks: Record<string, boolean> = {};
    // Exact-build vs release-series verification level, set by the branch
    // that gathered the evidence before calling succeed().
    let matchLevel: FirmwareVersionMatchLevel = 'insufficient';
    const done = (kind: string, outcome: FirmwareVerificationOutcome) =>
      outcome === 'bootloader-verified'
        ? this.gcs.installSessions.completeWithBootloaderVerification(
            sessionId,
            rec.controllerSerial ? { controllerSerial: rec.controllerSerial } : {},
            `bootloader-verified:${kind}-backend`,
          )
        : this.gcs.installSessions.completeWithStartupVerification(
            sessionId,
            rec.controllerSerial ? { controllerSerial: rec.controllerSerial } : {},
            `startup-verified:${kind}-backend:${matchLevel}`,
          );
    // Structured verification contract (Prompt 3): every outcome carries a
    // canonical FirmwareVerificationOutcome + reason code alongside the
    // legacy verified/kind/detail fields, so all frontend workflows share
    // identical semantics. Defaults derive from the version match level;
    // call sites pass explicit codes where the cause is known.
    const succeed = (
      kind: string,
      detail: string,
      outcomeOverride?: FirmwareVerificationOutcome,
      reasonCodeOverride?: FirmwareVerificationReasonCode,
    ) => {
      const outcome = outcomeOverride ?? firmwareVerificationOutcomeFor(true, matchLevel);
      const reasonCode: FirmwareVerificationReasonCode = reasonCodeOverride ??
        (outcome === 'exact' ? 'confirmed-exact'
          : outcome === 'bootloader-verified' ? 'bootloader-verified'
          : 'confirmed-series-only');
      return { verified: true, outcome, reasonCode, kind, detail, checks, matchLevel, confirmedSerials: this.gcs.installSessions.serialIdentitiesFor(sessionId), completion: done(kind, outcome) };
    };
    const fail = (
      kind: string,
      detail: string,
      reasonCode?: FirmwareVerificationReasonCode,
      outcome?: FirmwareVerificationOutcome,
    ) => {
      const resolvedOutcome = outcome ?? firmwareVerificationOutcomeFor(false, matchLevel);
      const resolvedReason: FirmwareVerificationReasonCode = reasonCode ??
        (resolvedOutcome === 'mismatch' ? 'version-mismatch' : 'insufficient-evidence');
      return { verified: false, outcome: resolvedOutcome, reasonCode: resolvedReason, kind, detail, checks, matchLevel, confirmedSerials: this.gcs.installSessions.serialIdentitiesFor(sessionId), completion: null };
    };
    // Programming must have completed successfully (restart-requested phase
    // with its completion timestamp) before any startup evidence is
    // accepted. Legacy sessions without the timestamp stay unconfirmed.
    // After a GCS restart the session may be marked 'interrupted' with the
    // reached phase preserved in interruptedFromPhase: judge by the
    // EFFECTIVE phase so a restart-requested install can still complete
    // verification, while interrupted programming still cannot.
    const effectivePhase = effectiveInstallPhase(rec);
    if (effectivePhase !== 'restart-requested' || rec.flashVerifiedAtMs === null) {
      const gateKind = rec.kind === 'dfu-bootloader' ? 'serial-bootloader'
        : stack === 'betaflight' || stack === 'inav' ? 'msp' : 'telemetry';
      return fail(
        gateKind,
        `No completed flash-verification phase is recorded (phase: ${rec.phase}, effective phase: ${effectivePhase}, programming-completion timestamp: ${rec.flashVerifiedAtMs ?? 'missing'}); startup verification requires successful programming followed by fresh telemetry or MSP evidence.`,
        'programming-incomplete', 'unavailable',
      );
    }
    const devices = await this.gcs.connections.listSerialDevices().catch(() => []);
    const serialForPath = (p: string | undefined) =>
      p ? devices.find((d) => d.path === p)?.serialNumber : undefined;
    // Shared version identity (install-sessions parser — the same one used
    // at package inspection and session creation): exact vs series level,
    // with a different numbered prerelease reported as 'mismatch'. MSP
    // FC_VERSION carries only the series, so build-info evidence naming
    // the expected numbered prerelease counts as exact there.
    const expectedVersion = exactFirmwareVersion(rec.firmwareVersion);
    const versionMatchLevelFor = (reported?: string | null, buildInfo?: string | null) =>
      firmwareVersionMatchLevel(rec.firmwareVersion, reported, buildInfo);

    if (stack === 'betaflight' || stack === 'inav') {
      const kind = 'msp';
      if (!port) return fail(kind, 'A serial port is required for backend MSP verification.', 'insufficient-evidence', 'unavailable');
      checks.portDevice = true;
      // Incomplete recorded identity can never confirm startup: serial,
      // exact firmware version and hardware target are all required.
      // The serial may match either recorded USB identity (bootloader-mode
      // or application-mode).
      if (!rec.controllerSerial && !rec.applicationSerial) {
        return fail(kind, 'Session recorded no controller serial; MSP evidence cannot be bound to this install.', 'identity-unavailable', 'unavailable');
      }
      if (!expectedVersion || !rec.target) {
        return fail(kind, 'Session firmware identity is incomplete (recorded firmware version and hardware target are required); startup remains unconfirmed.', 'expectation-unknown', 'unavailable');
      }
      checks.serialMatchesSession = sessionSerialMatches(rec, serialForPath(port));
      if (!checks.serialMatchesSession) {
        // Changed-serial resolution: only an explicit operator confirmation
        // naming THIS port's serial may bind the new identity.
        const portSerial = serialForPath(port);
        if (confirm && portSerial && !sessionSerialMatches(rec, portSerial) &&
            portSerial.toLowerCase() === confirm.serial.trim().toLowerCase()) {
          checks.serialMatchesSession = true;
          checks.serialConfirmedByOperator = true;
        } else {
          return fail(kind, `Port ${port} does not belong to the recorded controller serial.`, 'serial-mismatch', 'mismatch');
        }
      }
      if (stack === 'betaflight') {
        let probe: Awaited<ReturnType<typeof probeMspStartup>>;
        try {
          probe = await probeMspStartup({
            port,
            expectedVariant: 'BTFL',
            ...(rec.firmwareVersion && /^\d+\.\d+\.\d+$/.test(rec.firmwareVersion) ? { expectedVersion: rec.firmwareVersion } : {}),
            ...(rec.target && /^[A-Z0-9][A-Z0-9_-]{2,63}$/i.test(rec.target) ? { expectedTarget: rec.target } : {}),
          });
        } catch (e) {
          return fail(kind, `MSP probe on ${port} failed: ${e instanceof Error ? e.message : String(e)}`, 'probe-timeout', 'timeout');
        }
        checks.responded = probe.responded;
        checks.variantMatches = probe.variant === 'BTFL';
        matchLevel = versionMatchLevelFor(probe.version, probe.buildInfo);
        checks.versionMatches = matchLevel === 'exact' || matchLevel === 'series';
        checks.versionExact = matchLevel === 'exact';
        const reportedTargets = [probe.targetName, probe.boardName].filter((t) => t?.trim());
        checks.targetMatches = reportedTargets
          .some((t) => t!.toUpperCase() === rec.target!.toUpperCase());
        // Tri-state target outcome: a probe reporting neither target nor
        // board name is 'unknown', not a mismatch — startup stays
        // unconfirmed (fail-closed) but is reported as insufficient
        // evidence rather than a contradicted target.
        checks.targetKnown = reportedTargets.length > 0;
        if (!probe.responded) {
          return fail(kind, `No MSP response on ${port} within the probe timeout; startup remains unconfirmed.`, 'probe-timeout', 'timeout');
        }
        if (!checks.variantMatches || !checks.versionMatches || !checks.targetMatches) {
          if (checks.variantMatches && checks.versionMatches && !checks.targetKnown) {
            return fail(kind, `MSP probe on ${port} reported no hardware target or board name; the recorded target '${rec.target}' cannot be confirmed or contradicted, so startup remains unconfirmed.`, 'insufficient-evidence', 'unavailable');
          }
          const reason: FirmwareVerificationReasonCode = !checks.variantMatches
            ? 'family-mismatch'
            : !checks.targetMatches ? 'target-mismatch' : 'version-mismatch';
          return fail(kind, `MSP identity does not fully match the recorded firmware (variant=${checks.variantMatches}, version=${checks.versionMatches}, target=${checks.targetMatches}); startup remains unconfirmed.`, matchLevel === 'mismatch' ? 'version-mismatch' : reason, 'mismatch');
        }
        if (probe.status !== 'confirmed') {
          return fail(kind, `MSP probe did not confirm the expected firmware (${probe.status}${probe.mismatchReason ? `: ${probe.mismatchReason}` : ''}).`,
            probe.status === 'mismatch' ? 'target-mismatch' : 'insufficient-evidence', probe.status === 'mismatch' ? 'mismatch' : 'unavailable');
        }
        this.gcs.installSessions.noteApplicationSerial(sessionId, serialForPath(port));
        return succeed(kind, `MSP confirmed ${probe.variant} ${probe.version ?? ''} on ${port}.`);
      }
      let probe: Awaited<ReturnType<typeof probeInavStartup>>;
      try {
        probe = await probeInavStartup({
          port,
          ...(rec.firmwareVersion && /^\d+\.\d+\.\d+$/.test(rec.firmwareVersion) ? { expectedVersion: rec.firmwareVersion } : {}),
          ...(rec.target ? { expectedTarget: rec.target } : {}),
          ...(rec.boardId && /^[A-Za-z0-9]{4}$/.test(rec.boardId) ? { expectedBoardId: rec.boardId } : {}),
        });
      } catch (e) {
        return fail(kind, `INAV MSP probe on ${port} failed: ${e instanceof Error ? e.message : String(e)}`, 'probe-timeout', 'timeout');
      }
      checks.responded = probe.responded;
      checks.firmwareConfirmed = probe.firmware.status === 'confirmed';
      matchLevel = versionMatchLevelFor(probe.firmware.version, probe.firmware.buildInfo);
      checks.versionMatches = matchLevel === 'exact' || matchLevel === 'series';
      checks.versionExact = matchLevel === 'exact';
      checks.boardMatches = rec.boardId
        ? !!probe.firmware.boardId && probe.firmware.boardId.toUpperCase() === rec.boardId.toUpperCase()
        : true;
      const reportedTargets = [probe.firmware.targetName, probe.firmware.boardName].filter((t) => t?.trim());
      checks.targetMatches = reportedTargets
        .some((t) => t!.toUpperCase() === rec.target!.toUpperCase());
      checks.targetKnown = reportedTargets.length > 0;
      if (!probe.responded) {
        return fail(kind, `No MSP response on ${port} within the probe timeout; startup remains unconfirmed.`, 'probe-timeout', 'timeout');
      }
      if (!checks.versionMatches || !checks.boardMatches || !checks.targetMatches) {
        // Unknown target evidence (probe reported no target/board name)
        // is insufficient evidence, not a contradicted target — but
        // startup still cannot confirm without it (fail-closed).
        if (checks.versionMatches && checks.boardMatches && !checks.targetKnown) {
          return fail(kind, `INAV MSP probe on ${port} reported no hardware target or board name; the recorded target '${rec.target}' cannot be confirmed or contradicted, so startup remains unconfirmed.`, 'insufficient-evidence', 'unavailable');
        }
        const reason: FirmwareVerificationReasonCode = !checks.boardMatches
          ? 'board-mismatch'
          : !checks.targetMatches ? 'target-mismatch' : 'version-mismatch';
        return fail(kind, `INAV MSP identity does not fully match the recorded firmware (version=${checks.versionMatches}, board=${checks.boardMatches}, target=${checks.targetMatches}); startup remains unconfirmed.`, matchLevel === 'mismatch' ? 'version-mismatch' : reason, 'mismatch');
      }
      if (probe.firmware.status !== 'confirmed') {
        return fail(kind, `INAV MSP probe did not confirm the expected firmware (${probe.firmware.status}${probe.firmware.mismatchReason ? `: ${probe.firmware.mismatchReason}` : ''}).`,
          probe.firmware.status === 'mismatch' ? 'target-mismatch' : 'insufficient-evidence', probe.firmware.status === 'mismatch' ? 'mismatch' : 'unavailable');
      }
      const sensorNote = probe.sensorHealth?.state && probe.sensorHealth.state !== 'healthy'
        ? ` Sensor health: ${probe.sensorHealth.state} (reported separately; firmware verified).`
        : '';
      this.gcs.installSessions.noteApplicationSerial(sessionId, serialForPath(port));
      return succeed(kind, `INAV MSP confirmed ${probe.firmware.version ?? ''} on ${port}.${sensorNote}`);
    }

    if (rec.kind === 'dfu-bootloader') {
      // Bootloader RECOVERY verification only: the restored serial bootloader
      // must answer a live sync/info probe on the uniquely identified device
      // and report the recorded board ID. Mere USB reappearance is never
      // enough, and application DFU sessions never take this branch — they
      // require telemetry/MSP startup evidence below.
      const kind = 'serial-bootloader';
      const matches = devices.filter((d) => sessionSerialMatches(rec, d.serialNumber));
      checks.devicePresent = matches.length === 1;
      let device = matches[0];
      if (!device) {
        // Verified replacement serial (Prompt 7): only an explicit
        // operator confirmation naming a serial that uniquely identifies
        // exactly one present device — while NO recorded identity matches
        // any present device — may substitute. The fresh identify()
        // probe + recorded board check below still decide, and success
        // persists the replacement against this session (serialAliases).
        const confirmed = confirm && matches.length === 0
          ? devices.filter((d) => !!d.serialNumber && !sessionSerialMatches(rec, d.serialNumber) &&
              d.serialNumber.toLowerCase() === confirm.serial.trim().toLowerCase())
          : [];
        if (confirmed.length === 1) {
          device = confirmed[0]!;
          checks.devicePresent = true;
          checks.serialConfirmedByOperator = true;
        } else {
          return fail(kind, 'No uniquely identified restored-bootloader device with the recorded serial is present. If the USB serial changed during recovery, confirm the new serial explicitly to bind it.', 'identity-unavailable', 'unavailable');
        }
      }
      if (this.gcs.connections.serialInUse(device.path)) {
        return fail(kind, 'The device port is held by a telemetry link, so no bootloader probe can be made.', 'identity-unavailable', 'unavailable');
      }
      try {
        const info = await this.gcs.firmwareFlash.identify(device.path);
        checks.bootloaderResponded = true;
        checks.boardMatches = rec.boardId ? info.boardId === Number(rec.boardId) : false;
        if (!checks.boardMatches) {
          return fail(kind, `Restored bootloader reports board ID ${info.boardId}, expected ${rec.boardId ?? 'recorded board'}.`, 'board-mismatch', 'mismatch');
        }
        // Prompt 8 separation: this probe evidences bootloader
        // responsiveness, board identity and reported protocol revision
        // ONLY. It does not read back image contents and carries no
        // firmware version — never report an exact version match from it.
        checks.protocolRevisionReported = info.blRev !== undefined;
        checks.imageVerified = false;
        checks.versionMatches = false;
        checks.versionExact = false;
        this.gcs.installSessions.noteApplicationSerial(sessionId, device.serialNumber);
        return succeed(kind, `Restored bootloader answered on ${device.path}: board ${info.boardId}, rev ${info.boardRev}, bootloader protocol rev ${info.blRev ?? 'unknown'}, flash ${info.flashSize} bytes. Bootloader responsiveness and board identity verified; image contents and exact firmware version are not checked by this probe.${checks.serialConfirmedByOperator ? ' Operator-confirmed replacement serial bound to this session.' : ''}`, 'bootloader-verified', 'bootloader-verified');
      } catch (e) {
        checks.bootloaderResponded = false;
        return fail(kind, `Bootloader probe failed: ${e instanceof Error ? e.message : String(e)}`, 'probe-timeout', 'timeout');
      }
    }

    // MAVLink stacks: fresh telemetry from the exact recorded controller.
    const kind = 'telemetry';
    const vehicles = this.gcs.vehicles.listVehicles();
    const liveSerialOf = (linkId: string) => {
      try {
        return serialForPath(this.gcs.connections.serialPathForLink(linkId));
      } catch {
        return undefined;
      }
    };
    if (!rec.controllerSerial && !rec.applicationSerial) {
      return fail(kind, 'Session recorded no controller serial; live telemetry cannot be bound to this install.', 'identity-unavailable', 'unavailable');
    }
    const candidates = vehicles.filter((v) => sessionSerialMatches(rec, liveSerialOf(v.identity.linkId)));
    checks.liveVehicleOnRecordedSerial = candidates.length === 1;
    let vehicle = candidates[0]!;
    if (candidates.length !== 1) {
      // Changed-serial resolution via topology/operator confirmation: the
      // operator-confirmed serial must uniquely identify one live vehicle
      // while NO recorded identity matches any live vehicle.
      const confirmed = confirm && candidates.length === 0
        ? vehicles.filter((v) => {
            const s = liveSerialOf(v.identity.linkId);
            return !!s && !sessionSerialMatches(rec, s) &&
              s.toLowerCase() === confirm.serial.trim().toLowerCase();
          })
        : [];
      if (confirmed.length === 1) {
        vehicle = confirmed[0]!;
        checks.serialConfirmedByOperator = true;
      } else {
        return fail(kind, 'No live telemetry vehicle is bound to the recorded controller serial. If the USB serial changed across reboot, confirm the new serial explicitly to bind it.', 'telemetry-unavailable', 'unavailable');
      }
    }
    checks.connected = vehicle.connectionStatus === 'connected' && vehicle.heartbeatAgeMs < 20000;
    // Fresh post-reboot telemetry only: the vehicle session must have
    // first appeared AFTER programming completed (flashVerifiedAtMs,
    // stamped when the session entered restart-requested; presence is
    // guaranteed by the programming-phase gate above).
    const freshThreshold = rec.flashVerifiedAtMs!;
    checks.freshSession = vehicle.firstSeenAtMs >= freshThreshold;
    const family = vehicle.identity.firmwareFamily?.toLowerCase();
    checks.familyMatches = stack === 'radiolink'
      ? family === 'radiolink' || family === 'ardupilot'
      : family === stack;
    // Firmware version is required: a session that recorded no version
    // can never be confirmed by telemetry alone. The match level
    // distinguishes exact-build from release-series evidence.
    matchLevel = versionMatchLevelFor(vehicle.identity.firmwareVersion?.formatted);
    checks.versionMatches = matchLevel === 'exact' || matchLevel === 'series';
    checks.versionExact = matchLevel === 'exact';
    // Vehicle type: when the session recorded a known vehicle type
    // (Copter/Plane/Rover/...), live MAV_TYPE must confirm that same type.
    // Unknown recorded values ('PX4' family labels) are not compared.
    const recordedVehicleType = isKnownVehicleType(rec.vehicleType) ? rec.vehicleType!.trim().toLowerCase().replace(/[\s_-]+/g, '') : undefined;
    const reportedVehicleType = vehicleTypeFromMavType(vehicle.identity.mavType)?.toLowerCase().replace(/[\s_-]+/g, '');
    checks.vehicleTypeMatches = recordedVehicleType === undefined
      ? true
      : reportedVehicleType !== undefined && reportedVehicleType === recordedVehicleType;
    const expectedBoard = rec.boardId ? Number(rec.boardId) : undefined;
    const reportedBoard = vehicle.identity.hardware?.apjBoardId;
    const reportedPx4Board = vehicle.identity.hardware?.px4BoardId;
    // ArduPilot telemetry reports the APJ board ID and PX4 telemetry
    // reports its PX4 board ID (decoded by the registry from the genuine
    // USB-PID board_version via the reviewed mapping; absent when the USB
    // identity is ambiguous or unreviewed) — both are REQUIRED to match
    // the recorded board (consistent with the frontend DFU requirement).
    // RadioLink telemetry may not carry one; there the board is validated
    // whenever it is reported.
    checks.boardMatches = stack === 'ardupilot'
      ? expectedBoard !== undefined && reportedBoard === expectedBoard
      : stack === 'px4'
        ? expectedBoard !== undefined && reportedPx4Board === expectedBoard
        : expectedBoard === undefined || reportedBoard === undefined || reportedBoard === expectedBoard;
    // RadioLink model (Prompt 12): when the session recorded the validated
    // model, the reconnected controller's USB identity must be consistent
    // with it — board ID 3 and the ArduPilot family alone cannot tell
    // CrossFlight from CrossRace. No USB model evidence is unavailable
    // (fail-closed), a contradicting label is a model mismatch. Sessions
    // recorded before the model field existed keep the legacy behaviour.
    const recordedRadioLinkModel = rec.radioLinkModel ?? undefined;
    const liveSerial = liveSerialOf(vehicle.identity.linkId);
    const liveDevice = recordedRadioLinkModel && liveSerial
      ? devices.find((d) => d.serialNumber?.toLowerCase() === liveSerial.toLowerCase())
      : undefined;
    const liveUsbModel = liveDevice ? usbFirmwareModel(liveDevice) : undefined;
    const radioLinkModelLevel = recordedRadioLinkModel
      ? radioLinkModelConsistent(recordedRadioLinkModel, liveUsbModel)
      : 'match';
    checks.radioLinkModelMatches = radioLinkModelLevel === 'match';
    if (!checks.connected || !checks.freshSession || !checks.familyMatches || !checks.versionMatches || !checks.boardMatches || !checks.vehicleTypeMatches || !checks.radioLinkModelMatches) {
      // Priority-ordered cause: stale/absent fresh telemetry is a timeout,
      // contradictory identity is a mismatch, missing board evidence is
      // unavailable, and a pure version-level failure falls back to the
      // match-level derivation (mismatch vs insufficient-evidence).
      let reasonCode: FirmwareVerificationReasonCode | undefined;
      let outcome: FirmwareVerificationOutcome | undefined;
      if (!checks.connected || !checks.freshSession) { reasonCode = 'telemetry-stale'; outcome = 'timeout'; }
      else if (!checks.familyMatches) { reasonCode = 'family-mismatch'; outcome = 'mismatch'; }
      else if (!checks.vehicleTypeMatches) { reasonCode = 'vehicle-type-mismatch'; outcome = 'mismatch'; }
      else if (!checks.boardMatches) {
        if (expectedBoard !== undefined && (reportedBoard === undefined && reportedPx4Board === undefined)) {
          reasonCode = 'identity-unavailable'; outcome = 'unavailable';
        } else { reasonCode = 'board-mismatch'; outcome = 'mismatch'; }
      }
      else if (!checks.radioLinkModelMatches) {
        if (radioLinkModelLevel === 'unknown') { reasonCode = 'identity-unavailable'; outcome = 'unavailable'; }
        else { reasonCode = 'model-mismatch'; outcome = 'mismatch'; }
      }
      return fail(kind, `Live telemetry does not yet confirm the installed firmware (connected=${checks.connected}, fresh=${checks.freshSession}, family=${checks.familyMatches}, version=${checks.versionMatches}, board=${checks.boardMatches}, vehicleType=${checks.vehicleTypeMatches}, radioLinkModel=${checks.radioLinkModelMatches}).`, reasonCode, outcome);
    }
    this.gcs.installSessions.noteApplicationSerial(sessionId, liveSerialOf(vehicle.identity.linkId));
    return succeed(
      kind,
      `Telemetry confirmed ${family} ${vehicle.identity.firmwareVersion?.formatted ?? ''} on serial ${liveSerialOf(vehicle.identity.linkId) ?? rec.controllerSerial} (${matchLevel} version match).`,
    );
  }

  private async recoveryRequest(method:string,p:string,body:unknown){
    const exclusive=method==='POST'&&/\/(inspect|execute|probe)$/.test(p);
    if(exclusive)await this.usb.suspend();
    try{
      if(this.peripherals.busy && method==='POST')throw new GcsError('CONFLICT','Finish peripheral maintenance first');
      return await this.recovery.handle(this.gcs,method+' '+p.slice('/api/recovery/'.length),body);
    }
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

      if(method==='GET' && p==='/api/peripherals/status'){
        this.sendJson(res,200,this.peripherals.status());return;
      }
      if(method==='GET' && p==='/api/peripherals/models'){
        this.sendJson(res,200,{models:await peripheralCatalog()});return;
      }
      if(method==='POST' && ['/api/peripherals/review','/api/peripherals/install'].includes(p)){
        const body=await this.readJsonBody(req);
        if(this.recovery.active || this.browserUsb.active)throw new GcsError('CONFLICT','Finish USB recovery or disconnect browser USB first');
        this.sendJson(res,200,await this.peripherals.run(p.endsWith('/install'),body));return;
      }
      if(this.peripherals.busy && method==='POST' && p.startsWith('/api/recovery/'))
        throw new GcsError('CONFLICT','Finish peripheral maintenance first');
      if(method==="POST"&&p==="/api/buildings"){this.sendJson(res,200,await buildingWays(await this.readJsonBody(req)));return;}
      if(method==='POST'&&(p==='/api/firmware/catalog'||p==='/api/firmware/package')){
        const query = await this.readJsonBody(req);
        this.sendJson(res,200,p.endsWith('/catalog')?await listFirmware(query):await fetchFirmware(query));return;
      }
      if (method === 'POST' && (p === '/api/firmware/fpv/catalog' || p === '/api/firmware/fpv/package')) {
        this.sendJson(res, 200, await fpvFirmware(await this.readJsonBody(req), p.endsWith('/package')));
        return;
      }
      if (method === 'POST' && p === '/api/firmware/fpv/msp-probe') {
        if (this.recovery.exclusive || this.peripherals.busy)
          throw new GcsError('CONFLICT', 'Finish active firmware operation before probing MSP.');
        this.sendJson(res, 200, await probeMspStartup(await this.readJsonBody(req)));
        return;
      }
      if (method === 'POST' && p === '/api/firmware/fpv/inav-probe') {
        if (this.recovery.exclusive || this.peripherals.busy)
          throw new GcsError('CONFLICT', 'Finish active firmware operation before probing MSP.');
        this.sendJson(res, 200, await probeInavStartup(await this.readJsonBody(req)));
        return;
      }
      // Persistent firmware-install recovery sessions (Prompt 12). Beginning a session
      // is required before erase so an interrupted install survives an app restart;
      // nothing here ever resumes or replays a flash automatically.
      if (method === 'POST' && p === '/api/firmware/install-sessions') {
        const input = beginFirmwareInstallSessionSchema.parse(await this.readJsonBody(req));
        this.sendJson(res, 201, this.gcs.installSessions.begin(input));
        return;
      }
      if (method === 'GET' && p === '/api/firmware/install-sessions') {
        // First scan after a restart marks every active-phase leftover from
        // the previous process interrupted; later scans only age stale ones.
        this.gcs.installSessions.detectInterruptedOnFirstScan();
        this.gcs.installSessions.detectInterrupted();
        // Recovery list only: currently-running installations (active
        // phase, recently touched) are not interrupted sessions.
        this.sendJson(res, 200, { sessions: this.gcs.installSessions.listInterrupted() });
        return;
      }
      if (method === 'POST' && p === '/api/firmware/install-sessions/phase') {
        const body = z.strictObject({
          sessionId: z.uuid(),
          phase: updateFirmwareInstallSessionSchema.shape.phase,
          verificationStatus: updateFirmwareInstallSessionSchema.shape.verificationStatus,
          lastError: updateFirmwareInstallSessionSchema.shape.lastError,
          bootRequested: updateFirmwareInstallSessionSchema.shape.bootRequested,
          bootAcknowledged: updateFirmwareInstallSessionSchema.shape.bootAcknowledged,
          rebootOutcome: updateFirmwareInstallSessionSchema.shape.rebootOutcome,
          bootError: updateFirmwareInstallSessionSchema.shape.bootError,
        }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.installSessions.setPhase(body.sessionId, body.phase ?? 'prepared', {
          ...(body.verificationStatus ? { verificationStatus: body.verificationStatus } : {}),
          ...(body.lastError ? { lastError: body.lastError } : {}),
          ...(body.bootRequested !== undefined ? { bootRequested: body.bootRequested } : {}),
          ...(body.bootAcknowledged !== undefined ? { bootAcknowledged: body.bootAcknowledged } : {}),
          ...(body.rebootOutcome !== undefined ? { rebootOutcome: body.rebootOutcome } : {}),
          ...(body.bootError !== undefined ? { bootError: body.bootError } : {}),
        }));
        return;
      }
      if (method === 'POST' && p === '/api/firmware/install-sessions/complete') {
        // Retired: a frontend-asserted status string is never proof of
        // startup. Completion requires backend verification (below).
        throw new GcsError(
          'VALIDATION_ERROR',
          'Direct install completion is retired; use install-sessions/verify-complete so the backend gathers fresh startup evidence.',
        );
      }
      if (method === 'POST' && p === '/api/firmware/install-sessions/fail') {
        const body = z.strictObject({
          sessionId: z.uuid(), error: z.string().max(2048), beforeErase: z.boolean(),
        }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.installSessions.fail(body.sessionId, body.error, body.beforeErase));
        return;
      }
      if (method === 'POST' && p === '/api/firmware/install-sessions/resume-guidance') {
        const body = z.strictObject({
          sessionId: z.uuid(),
          controllerSerial: z.string().max(128).optional(),
          boardId: z.union([z.string().max(64), z.number().int().positive()]).optional(),
          radioLinkModel: z.enum(radioLinkModels).optional(),
        }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.installSessions.resumeGuidance(body.sessionId, {
          ...(body.controllerSerial ? { controllerSerial: body.controllerSerial } : {}),
          ...(body.boardId !== undefined ? { boardId: body.boardId } : {}),
          ...(body.radioLinkModel ? { radioLinkModel: body.radioLinkModel } : {}),
        }));
        return;
      }
      // Guided interrupted-install recovery: assess the reconnected
      // controller against the recorded session, complete only on startup
      // verification of the intended controller, or dismiss the record
      // (explicitly unverified) after operator inspection. Nothing here
      // resumes erase/programming or erases automatically.
      if (method === 'POST' && p === '/api/firmware/install-sessions/assess') {
        const body = z.strictObject({
          sessionId: z.uuid(),
          controllerSerial: z.string().max(128).optional(),
          boardId: z.union([z.string().max(64), z.number().int().positive()]).optional(),
          operatorConfirmedSerial: z.literal(true).optional(),
          radioLinkModel: z.enum(radioLinkModels).optional(),
        }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.installSessions.assessRecovery(body.sessionId, {
          ...(body.controllerSerial ? { controllerSerial: body.controllerSerial } : {}),
          ...(body.boardId !== undefined ? { boardId: body.boardId } : {}),
          ...(body.operatorConfirmedSerial ? { operatorConfirmedSerial: true } : {}),
          ...(body.radioLinkModel ? { radioLinkModel: body.radioLinkModel } : {}),
        }));
        return;
      }
      // Canonical backend verification. Legacy complete-verified callers are
      // accepted but their asserted status/serial fields are ignored: fresh
      // backend evidence decides.
      if (method === 'POST' && (p === '/api/firmware/install-sessions/verify-complete' || p === '/api/firmware/install-sessions/complete-verified')) {
        const body = z.strictObject({
          sessionId: z.uuid(),
          port: z.string().min(1).max(256).optional(),
          controllerSerial: z.string().max(128).optional(),
          boardId: z.union([z.string().max(64), z.number().int().positive()]).optional(),
          verificationStatus: z.string().max(256).optional(),
          // Operator-confirmed changed USB identity: only accepted when the
          // presented serial uniquely matches one live device/vehicle and
          // no recorded identity matches anything.
          confirmApplicationSerial: z.string().trim().min(1).max(128).optional(),
          operatorConfirmedSerial: z.literal(true).optional(),
        }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, await this.verifyInstallStartup(
          body.sessionId,
          body.port,
          body.confirmApplicationSerial && body.operatorConfirmedSerial === true
            ? { serial: body.confirmApplicationSerial, operatorConfirmed: true as const }
            : undefined,
        ));
        return;
      }
      if (method === 'POST' && p === '/api/firmware/install-sessions/dismiss') {
        const body = z.strictObject({
          sessionId: z.uuid(),
          controllerSerial: z.string().max(128).optional(),
          boardId: z.union([z.string().max(64), z.number().int().positive()]).optional(),
          note: z.string().max(2048).optional(),
        }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.gcs.installSessions.dismiss(body.sessionId, {
          ...(body.controllerSerial ? { controllerSerial: body.controllerSerial } : {}),
          ...(body.boardId !== undefined ? { boardId: body.boardId } : {}),
        }, body.note));
        return;
      }
      // Offline firmware library (Prompt 14): import/list/verify/remove plus
      // download-to-library reusing the existing verified fetchers, and a
      // verify-before-use package endpoint for installs.
      if (p === '/api/firmware/library' || p.startsWith('/api/firmware/library/')) {
        const library = this.gcs.firmwareLibrary;
        const sub = p.slice('/api/firmware/library'.length);
        if (method === 'GET' && sub === '') {
          const filter = {
            ...(url.searchParams.get('stack') ? { stack: firmwareStackSchema.parse(url.searchParams.get('stack')) } : {}),
            ...(url.searchParams.get('target') ? { target: url.searchParams.get('target')! } : {}),
          };
          this.sendJson(res, 200, await library.list(filter));
          return;
        }
        if (method === 'GET' && sub === '/grouped') {
          this.sendJson(res, 200, { groups: await library.groupedByTarget() });
          return;
        }
        if (method === 'GET' && sub === '/usage') {
          this.sendJson(res, 200, await library.usage());
          return;
        }
        if (method === 'GET' && sub === '/compatible') {
          const boardIdParam = url.searchParams.get('boardId');
          const input = libraryFindCompatibleSchema.parse({
            stack: url.searchParams.get('stack') ?? undefined,
            target: url.searchParams.get('target') ?? undefined,
            manufacturer: url.searchParams.get('manufacturer') ?? undefined,
            ...(boardIdParam ? { boardId: Number(boardIdParam) } : {}),
            hardwareRevision: url.searchParams.get('hardwareRevision') ?? undefined,
            vehicleType: url.searchParams.get('vehicleType') ?? undefined,
            mcu: url.searchParams.get('mcu') ?? undefined,
          });
          this.sendJson(res, 200, { packages: await library.findCompatible(input) });
          return;
        }
        if (method === 'POST' && sub === '/import') {
          const input = libraryImportSchema.parse(await this.readJsonBody(req, 48 * 1024 * 1024));
          this.sendJson(res, 201, await library.importBase64(input));
          return;
        }
        if (method === 'POST' && sub === '/download') {
          const body = await this.readJsonBody(req);
          const stack = (body as { stack?: unknown }).stack;
          if (stack === 'betaflight' || stack === 'inav') {
            // Optional library metadata (boardId/revision/vehicle/MCU) is
            // dispatcher-side here: fpvFirmware's strict asset schema only
            // accepts {stack, target, sha256}, so forward just those fields
            // (recovery requests pass through untouched).
            const providerBody = body && typeof body === 'object' && 'recovery' in body
              ? body
              : { stack, target: (body as { target?: unknown }).target, sha256: (body as { sha256?: unknown }).sha256 };
            const pkg = await fpvFirmware(providerBody, true) as { version: string; target: string; file: string; sha256: string; base64: string; mcu?: string };
            const repo = stack === 'betaflight' ? 'betaflight/betaflight' : 'iNavFlight/inav';
            const meta = body as { boardId?: number; hardwareRevision?: string; vehicleType?: string; mcu?: string; manufacturer?: string };
            this.sendJson(res, 201, await library.importBase64({
              stack, target: pkg.target, version: pkg.version, fileName: pkg.file,
              base64: pkg.base64, sha256: pkg.sha256,
              ...(meta.boardId !== undefined ? { boardId: meta.boardId } : {}),
              ...(meta.hardwareRevision !== undefined ? { hardwareRevision: meta.hardwareRevision } : {}),
              ...(meta.vehicleType !== undefined ? { vehicleType: meta.vehicleType } : {}),
              ...(pkg.mcu ?? meta.mcu ? { mcu: pkg.mcu ?? meta.mcu } : {}),
              ...(meta.manufacturer ? { manufacturer: meta.manufacturer } : {}),
              sourceUrl: `https://github.com/${repo}/releases/download/${pkg.version}/${pkg.file}`,
            }));
            return;
          }
          if (stack === 'ardupilot') {
            const { board, version } = body as { board: string; version?: string };
            if (!version) throw new GcsError('VALIDATION_ERROR', 'ArduPilot library download requires an explicit version');
            // `stack` is a dispatcher-only field here: stableImage's strict
            // schema ({version?, family, board, boardId}) would reject it.
            // Forward only the provider fields, explicitly allowlisted.
            const { family, boardId } = body as { family?: string; boardId?: number };
            const img = await stableImage({
              family, board, boardId, version,
            }) as { url: string; sha256: string; base64: string; version?: string };
            this.sendJson(res, 201, await library.importBase64({
              stack: 'ardupilot', target: board, version: img.version ?? version, boardId,
              ...(family ? { vehicleType: family } : {}),
              fileName: `${board}.apj`, base64: img.base64, sha256: img.sha256, sourceUrl: img.url,
            }));
            return;
          }
          if (stack === 'px4') {
            const { file, release, sha256, boardId } = body as {
              file?: string; release?: string; sha256?: string; boardId?: number;
            };
            if (!file || !release) throw new GcsError('VALIDATION_ERROR', 'PX4 library download requires file and release');
            // Dispatcher-only `stack` removed for the same reason as above:
            // px4Stable's strict union accepts only its provider fields.
            const img = await px4Stable({
              file, release, boardId, ...(sha256 ? { sha256 } : {}),
            }) as { url: string; sha256: string; base64: string };
            this.sendJson(res, 201, await library.importBase64({
              stack: 'px4', target: file.replace(/_default\.px4$/i, '').replace(/\.px4$/i, ''),
              version: release.replace(/^v/, ''), boardId, fileName: file,
              base64: img.base64, sha256: img.sha256, sourceUrl: img.url,
            }));
            return;
          }
          if (stack === 'radiolink') {
            // Official pinned RadioLink APJ via the reviewed catalog (SHA-256 checked
            // against radiolink-releases.json by fetchRadioLink before bytes return).
            const pkg = await fetchRadioLink(body) as {
              model: string; family: string; version: string; sha256: string; base64: string;
            };
            const slug: Record<string, string> = {
              CrossFlight: 'crossflight', 'CrossFlight-CE': 'crossflightce',
              CrossRace: 'crossrace', 'CrossRace-Pro': 'crossracepro',
            };
            this.sendJson(res, 201, await library.importBase64({
              stack: 'radiolink', manufacturer: 'RadioLink', target: pkg.model, version: pkg.version, boardId: 3,
              vehicleType: pkg.family,
              fileName: `${pkg.model}-${pkg.family}.apj`, base64: pkg.base64, sha256: pkg.sha256,
              ...(slug[pkg.model] ? { sourceUrl: `https://www.radiolink.com/${slug[pkg.model]}_firmware` } : {}),
            }));
            return;
          }
          throw new GcsError('UNSUPPORTED', 'Download-to-library is available for betaflight, inav, ardupilot, px4 and radiolink packages; use the import endpoint for local files.');
        }
        if (method === 'POST' && sub === '/verify') {
          const { packageId } = libraryPackageIdSchema.parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await library.verify(packageId));
          return;
        }
        if (method === 'POST' && sub === '/remove') {
          const { packageId } = libraryPackageIdSchema.parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await library.remove(packageId));
          return;
        }
        if (method === 'POST' && sub === '/package') {
          const { packageId } = libraryPackageIdSchema.parse(await this.readJsonBody(req));
          const bytes = await library.getVerifiedBytes(packageId);
          const record = await library.list().then((l) => l.packages.find((pk) => pk.packageId === packageId) ?? null);
          this.sendJson(res, 200, { package: record, base64: bytes.toString('base64') });
          return;
        }
        if (method === 'POST' && sub === '/scan') {
          this.sendJson(res, 200, await library.scan());
          return;
        }
        throw new GcsError('VALIDATION_ERROR', 'Unknown firmware library route');
      }
      if (method === 'POST' && p.startsWith('/api/firmware/betaflight-cloud/')) {
        const body = await this.readJsonBody(req);
        const sub = p.slice('/api/firmware/betaflight-cloud/'.length);
        if (sub === 'releases') {
          this.sendJson(res, 200, await listBetaflightReleases());
          return;
        }
        if (sub === 'target-releases') {
          this.sendJson(res, 200, await listBetaflightTargetReleases(body));
          return;
        }
        if (sub === 'options') {
          this.sendJson(res, 200, await getBetaflightBuildOptions(body));
          return;
        }
        if (sub === 'submit') {
          this.sendJson(res, 201, await submitBetaflightBuild(body));
          return;
        }
        if (sub === 'status') {
          this.sendJson(res, 200, await getBetaflightBuildStatus(body));
          return;
        }
        if (sub === 'log') {
          this.sendJson(res, 200, await getBetaflightBuildLog(body));
          return;
        }
        if (sub === 'hex') {
          const hex = await downloadBetaflightBuildHex({ buildKey: (body as { buildKey?: unknown }).buildKey }) as {
            buildKey: string; bytes: number; sha256: string; base64: string; integrity: string;
          };
          // Cache the built package in the offline firmware library when the
          // caller identifies it; the library re-verifies bytes before use.
          const { target, release, manufacturer, boardId, hardwareRevision, mcu } = body as {
            target?: string; release?: string; manufacturer?: string;
            boardId?: number; hardwareRevision?: string; mcu?: string;
          };
          let libraryPackage: unknown;
          if (typeof target === 'string' && target && typeof release === 'string' && release) {
            try {
              libraryPackage = await this.gcs.firmwareLibrary.importBytes({
                stack: 'betaflight',
                target: target.toUpperCase(),
                manufacturer: typeof manufacturer === 'string' && manufacturer ? manufacturer : undefined,
                version: release,
                ...(typeof boardId === 'number' ? { boardId } : {}),
                ...(typeof hardwareRevision === 'string' && hardwareRevision ? { hardwareRevision } : {}),
                ...(typeof mcu === 'string' && mcu ? { mcu } : {}),
                fileName: `${target.toUpperCase()}-${release}-cloudbuild.hex`,
                bytes: Buffer.from(hex.base64, 'base64'),
                sha256: hex.sha256,
                sourceUrl: 'https://build.betaflight.com/',
              });
            } catch {
              libraryPackage = undefined; // e.g. RC version naming the library rejects; HEX still returned.
            }
          }
          this.sendJson(res, 200, { ...hex, ...(libraryPackage ? { libraryPackage } : {}) });
          return;
        }
      }
      if (method === 'GET' && p === '/api/firmware/px4/legacy-tags') {
        this.sendJson(res, 200, { tags: await listUnverifiedPx4OlderTags() });
        return;
      }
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
      if (method === 'GET' && p === '/api/video/dependencies') {
        this.sendJson(res, 200, await mediaDependencyReport());
        return;
      }
      if (method === 'POST' && p === '/api/video/camera-definition/fetch') {
        const body = z.strictObject({
          uri: z.string().min(1).max(2048),
          allowPrivateHosts: z.boolean().optional(),
        }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, await fetchCameraDefinitionXml(body.uri, {
          ...(body.allowPrivateHosts !== undefined ? { allowPrivateHosts: body.allowPrivateHosts } : {}),
        }));
        return;
      }
      if (method === 'POST' && p === '/api/camera/params/list') {
        const body = z.strictObject({
          vehicleKey: z.string().min(1).max(256),
          targetCompId: z.number().int().min(1).max(255),
          timeoutMs: z.number().int().min(100).max(10000).optional(),
        }).parse(await this.readJsonBody(req));
        const session = this.gcs.vehicles.getVehicle(body.vehicleKey as VehicleKey);
        const svc = this.gcs.cameraParams(session.identity.linkId);
        this.sendJson(res, 200, await svc.listParams(session.identity.systemId, body.targetCompId, {
          ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
        }));
        return;
      }
      if (method === 'POST' && p === '/api/camera/params/read') {
        const body = z.strictObject({
          vehicleKey: z.string().min(1).max(256),
          targetCompId: z.number().int().min(1).max(255),
          paramId: z.string().min(1).max(16).optional(),
          paramIndex: z.number().int().min(0).max(65535).optional(),
          timeoutMs: z.number().int().min(100).max(10000).optional(),
        }).parse(await this.readJsonBody(req));
        if (!body.paramId && body.paramIndex === undefined) {
          throw new GcsError('VALIDATION_ERROR', 'Provide paramId or paramIndex');
        }
        const session = this.gcs.vehicles.getVehicle(body.vehicleKey as VehicleKey);
        const svc = this.gcs.cameraParams(session.identity.linkId);
        this.sendJson(res, 200, await svc.readParam(
          session.identity.systemId,
          body.targetCompId,
          body.paramId ? { paramId: body.paramId } : { paramIndex: body.paramIndex! },
          { ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}) },
        ));
        return;
      }
      if (method === 'POST' && p === '/api/camera/params/set') {
        const body = z.strictObject({
          vehicleKey: z.string().min(1).max(256),
          targetCompId: z.number().int().min(1).max(255),
          paramId: z.string().min(1).max(16),
          paramValue: z.string().max(128),
          paramType: z.number().int().min(1).max(11).optional(),
          verifyReadback: z.boolean().optional(),
          timeoutMs: z.number().int().min(100).max(10000).optional(),
          auth: AuthSchema,
        }).parse(await this.readJsonBody(req));
        if (!body.auth.authorized) {
          throw new GcsError('UNAUTHORIZED', 'Camera parameter writes require authorization');
        }
        const session = this.gcs.vehicles.getVehicle(body.vehicleKey as VehicleKey);
        const svc = this.gcs.cameraParams(session.identity.linkId);
        this.sendJson(res, 200, await svc.setParam(
          session.identity.systemId,
          body.targetCompId,
          {
            paramId: body.paramId,
            paramValue: body.paramValue,
            ...(body.paramType !== undefined ? { paramType: body.paramType } : {}),
          },
          {
            ...(body.verifyReadback !== undefined ? { verifyReadback: body.verifyReadback } : {}),
            ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
          },
        ));
        return;
      }
      if (method === 'POST' && p === '/api/dronecan/slcan/discover') {
        const body = z.strictObject({
          port: z.string().min(1).max(256),
          baudRate: z.number().int().min(9600).max(3000000).optional(),
          bitrateCode: z.enum(['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']).optional(),
          nodeIds: z.array(z.number().int().min(1).max(127)).min(1).max(32),
          timeoutMs: z.number().int().min(100).max(5000).optional(),
        }).parse(await this.readJsonBody(req));
        if (this.gcs.connections.serialInUse(body.port)) {
          throw new GcsError('CONFLICT', `Serial port '${body.port}' is held by an active telemetry link.`);
        }
        const sp = createDefaultSerialPort({ id: 'dronecan-slcan', type: 'serial', path: body.port, baudRate: body.baudRate ?? 115200 });
        const client = new DroneCanSlcanClient(sp, { bitrateCode: body.bitrateCode ?? 'S8' });
        try {
          await client.open();
          const nodes = [];
          const errors: Array<{ nodeId: number; error: string }> = [];
          for (const nodeId of body.nodeIds) {
            try {
              nodes.push(await client.requestNodeInfo(nodeId, body.timeoutMs ?? 1000));
            } catch (err) {
              errors.push({ nodeId, error: err instanceof Error ? err.message : String(err) });
            }
          }
          this.sendJson(res, 200, { nodes, statuses: client.listNodeStatuses(), errors });
        } finally {
          await client.close().catch(() => undefined);
        }
        return;
      }
      if (method === 'POST' && p === '/api/dronecan/slcan/param-read') {
        const body = z.strictObject({
          port: z.string().min(1).max(256),
          baudRate: z.number().int().min(9600).max(3000000).optional(),
          bitrateCode: z.enum(['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']).optional(),
          nodeId: z.number().int().min(1).max(127),
          index: z.number().int().min(0).max(8191).optional(),
          name: z.string().min(1).max(92).optional(),
          timeoutMs: z.number().int().min(100).max(5000).optional(),
        }).parse(await this.readJsonBody(req));
        if (this.gcs.connections.serialInUse(body.port)) {
          throw new GcsError('CONFLICT', `Serial port '${body.port}' is held by an active telemetry link.`);
        }
        const sp = createDefaultSerialPort({ id: 'dronecan-slcan', type: 'serial', path: body.port, baudRate: body.baudRate ?? 115200 });
        const client = new DroneCanSlcanClient(sp, { bitrateCode: body.bitrateCode ?? 'S8' });
        try {
          await client.open();
          this.sendJson(res, 200, await client.readParam({
            nodeId: body.nodeId,
            ...(body.index !== undefined ? { index: body.index } : {}),
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
          }));
        } finally {
          await client.close().catch(() => undefined);
        }
        return;
      }
      if (method === 'POST' && p === '/api/dronecan/slcan/param-write') {
        const body = z.strictObject({
          port: z.string().min(1).max(256),
          baudRate: z.number().int().min(9600).max(3000000).optional(),
          bitrateCode: z.enum(['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']).optional(),
          nodeId: z.number().int().min(1).max(127),
          index: z.number().int().min(0).max(8191).optional(),
          name: z.string().min(1).max(92).optional(),
          value: z.union([
            z.strictObject({ type: z.literal('integer'), value: z.number().int() }),
            z.strictObject({ type: z.literal('real'), value: z.number().finite() }),
            z.strictObject({ type: z.literal('boolean'), value: z.boolean() }),
            z.strictObject({ type: z.literal('string'), value: z.string() }),
          ]),
          auth: AuthSchema,
          timeoutMs: z.number().int().min(100).max(5000).optional(),
        }).parse(await this.readJsonBody(req));
        if (!body.auth.authorized) throw new GcsError('UNAUTHORIZED', 'DroneCAN parameter write requires authorization');
        if (this.gcs.connections.serialInUse(body.port)) {
          throw new GcsError('CONFLICT', `Serial port '${body.port}' is held by an active telemetry link.`);
        }
        const sp = createDefaultSerialPort({ id: 'dronecan-slcan', type: 'serial', path: body.port, baudRate: body.baudRate ?? 115200 });
        const client = new DroneCanSlcanClient(sp, { bitrateCode: body.bitrateCode ?? 'S8' });
        try {
          await client.open();
          this.sendJson(res, 200, await client.writeParam({
            nodeId: body.nodeId,
            ...(body.index !== undefined ? { index: body.index } : {}),
            ...(body.name !== undefined ? { name: body.name } : {}),
            value: body.value,
            authorized: true,
            ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
          }));
        } finally {
          await client.close().catch(() => undefined);
        }
        return;
      }
      if (method === 'POST' && p === '/api/sik/radio/read') {
        const body = z.strictObject({
          port: z.string().min(1).max(256),
          baudRate: z.number().int().min(1200).max(921600).optional(),
        }).parse(await this.readJsonBody(req));
        if (this.gcs.connections.serialInUse(body.port)) {
          throw new GcsError('CONFLICT', `Serial port '${body.port}' is held by an active telemetry link.`);
        }
        const sp = createDefaultSerialPort({ id: 'sik-at', type: 'serial', path: body.port, baudRate: body.baudRate ?? 57600 });
        const transport = new SikAtTransport(sp);
        try {
          this.sendJson(res, 200, await transport.readRadioConfig());
        } finally {
          await transport.close().catch(() => undefined);
        }
        return;
      }
      if (method === 'POST' && p === '/api/sik/radio/read-remote') {
        const body = z.strictObject({
          port: z.string().min(1).max(256),
          baudRate: z.number().int().min(1200).max(921600).optional(),
        }).parse(await this.readJsonBody(req));
        if (this.gcs.connections.serialInUse(body.port)) {
          throw new GcsError('CONFLICT', `Serial port '${body.port}' is held by an active telemetry link.`);
        }
        const sp = createDefaultSerialPort({ id: 'sik-rt', type: 'serial', path: body.port, baudRate: body.baudRate ?? 57600 });
        const transport = new SikAtTransport(sp);
        try {
          this.sendJson(res, 200, await transport.readRemoteRadioConfig());
        } finally {
          await transport.close().catch(() => undefined);
        }
        return;
      }
      if (method === 'POST' && p === '/api/sik/radio/apply') {
        const sikSettingsSchema = z.strictObject({
          netId: z.number().int().min(0).max(499),
          airRateBps: z.number().int().positive(),
          dutyCyclePct: z.number().min(10).max(100),
          mavlink: z.boolean(),
          serialBaud: z.number().int().positive(),
          serialFlowControl: z.enum(['none', 'rtscts']),
          eccEnabled: z.boolean(),
          manchester: z.boolean(),
        });
        const body = z.strictObject({
          port: z.string().min(1).max(256),
          baudRate: z.number().int().min(1200).max(921600).optional(),
          current: sikSettingsSchema,
          next: sikSettingsSchema,
          remote: sikSettingsSchema.partial(),
          operatorConfirmed: z.literal(true),
          rebootAfterSave: z.boolean().optional(),
          auth: AuthSchema,
        }).parse(await this.readJsonBody(req));
        if (!body.auth.authorized) throw new GcsError('UNAUTHORIZED', 'SiK radio configuration write requires authorization');
        if (this.gcs.connections.serialInUse(body.port)) {
          throw new GcsError('CONFLICT', `Serial port '${body.port}' is held by an active telemetry link.`);
        }
        const sp = createDefaultSerialPort({ id: 'sik-at', type: 'serial', path: body.port, baudRate: body.baudRate ?? 57600 });
        const transport = new SikAtTransport(sp);
        try {
          this.sendJson(res, 200, await transport.applyRadioConfig(body.current, body.next, {
            remote: body.remote,
            operatorConfirmed: true,
            ...(body.rebootAfterSave !== undefined ? { reboot: body.rebootAfterSave } : {}),
          }));
        } finally {
          await transport.close().catch(() => undefined);
        }
        return;
      }
      if(method==='POST'&&p==='/api/video/preview'){
        const {uri}=source.parse(await this.readJsonBody(req));
        const proc=this.gcs.videoStreams.preview(uri);
        this.applyCorsHeaders(res);
        // Advertise the actual backend pipeline so the frontend can apply a
        // buffering profile honestly (task 095); unknown when not ffmpeg UDP/RTSP.
        const pipeline = /^udp:/i.test(uri) ? 'ffmpeg-udp' : /^rtsp:/i.test(uri) ? 'ffmpeg-rtsp' : 'ffmpeg-mjpeg';
        res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Video-Pipeline':pipeline});
        res.on('close',()=>proc.kill('SIGKILL'));
        proc.once('error',()=>res.destroy());
        proc.stdout.pipe(res);return;
      }
      if(method==='POST'&&p==='/api/video/stream'){
        const {uri}=source.parse(await this.readJsonBody(req));
        const codec=await this.gcs.videoStreams.codecForRemux(uri);
        this.applyCorsHeaders(res);
        if(!codec){
          this.sendJson(res,409,{error:'NOT_REMUXABLE',message:'Stream is not H.264; use the MJPEG preview pipeline.'});
          return;
        }
        const proc=this.gcs.videoStreams.remuxPreview(uri);
        res.writeHead(200,{'Content-Type':'video/mp4','Cache-Control':'no-store','X-Video-Codec':codec});
        res.on('close',()=>proc.kill('SIGKILL'));
        proc.once('error',()=>res.destroy());
        proc.stdout.pipe(res);return;
      }
      if ((this.recovery.exclusive || this.peripherals.busy) && method==='POST' &&
          (p==='/api/station-runtime'||p==='/api/links'||/^\/api\/links\/[^/]+\/connect$/.test(p)||p.startsWith('/api/usb'))) {
        throw new GcsError('CONFLICT','Finish or cancel firmware setup before changing links.');
      }
      if (p === '/api/usb/browser' && method === 'POST') {
        z.strictObject({}).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.browserUsb.authorize(req.headers.origin));
        return;
      }
      if (p === '/api/usb/scan' && method === 'POST') {
        z.strictObject({}).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, await this.usb.rescan());
        return;
      }
      if(p==='/api/usb/scan-controller'&&method==='POST'){
        const {id}=z.strictObject({id:z.string().uuid()}).parse(await this.readJsonBody(req));
        this.sendJson(res,200,await this.usb.scanController(id));return;
      }
      if(p==='/api/usb/switch'&&method==='POST'){
        const {linkId}=z.strictObject({linkId:z.string().min(1)}).parse(await this.readJsonBody(req));
        this.sendJson(res,200,await this.usb.switchController(linkId));return;
      }
      if(p==='/api/usb'&&(method==='GET'||method==='POST')){
        const settings=method==='POST'?z.strictObject({enabled:z.boolean(),radios:z.boolean().optional()}).parse(await this.readJsonBody(req)):null;
        this.sendJson(res,200,settings?await this.usb.configure(settings.enabled,settings.radios):this.usb.status());return;
      }
      if (p === '/api/station-runtime' && (method==='GET'||method==='POST')) {
        this.sendJson(res,200,method==='GET'?this.runtime.status():await this.runtime.action(await this.readJsonBody(req)));
        return;
      }
      if (p === '/api/settings' && (method === 'GET' || method === 'POST')) {
        const patch = method === 'POST' ? await this.readJsonBody(req) : undefined;
        const settings=appSettings(this.gcs, patch);
        if(patch?.telemetry)this.runtime.autoLog(settings.values.telemetry?.record===true);
        this.sendJson(res,200,{...settings,appliedToRuntime:!!patch?.telemetry});
        return;
      }

      if (this.browserUsb.active && method === 'POST' && /^\/api\/recovery\/(begin|probe|inspect|execute|fpv-begin)$/.test(p))
        throw new GcsError('CONFLICT', 'Disconnect browser USB and use a native USB connection for firmware.');
      if (/^\/api\/(maps|video|recovery)(\/|$)/.test(p)) {
        const body=method==='POST'?await this.readJsonBody(req,
          p==='/api/recovery/inspect'||p==='/api/recovery/bootloader-inspect'||p==='/api/maps/import'?this.options.maxBodyBytes??12*1024*1024:this.maxBodyBytes):undefined;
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
        this.sendJson(res, 200, {...this.gcs.engine.getStatus(), engineVersion});
        return;
      }
      if (method === 'GET' && p === '/api/controls/status') {
        this.sendJson(res, 200, this.gcs.flightControl.controlStatus());
        return;
      }
      if (method === 'GET' && p === '/api/security/events') {
        this.sendJson(res, 200, { events: this.gcs.engine.getSecurityEvents() });
        return;
      }
      if (method === 'GET' && p === '/api/firmware/compatibility') {
        this.sendJson(res, 200, compatibilityDashboardSummary());
        return;
      }
      if (method === 'GET' && p === '/api/rtcm/udp/stats') {
        this.sendJson(res, 200, { ...this.udpRtcm.stats(), filterWarnings: this.udpRtcm.filterWarnings() });
        return;
      }
      if (method === 'POST' && p === '/api/rtcm/udp/start') {
        const body = z.strictObject({
          port: z.number().int().min(1).max(65535),
          address: z.string().optional(),
          vehicleKey: z.string().min(1),
          allowedMessageTypes: z.array(z.number().int().min(1).max(4095)).optional(),
          confirm: z.literal(true),
        }).parse(await this.readJsonBody(req));
        await this.udpRtcm.start({ port: body.port, address: body.address, vehicleKey: body.vehicleKey as VehicleKey, allowedMessageTypes: body.allowedMessageTypes });
        this.sendJson(res, 200, this.udpRtcm.stats());
        return;
      }
      if (method === 'POST' && p === '/api/rtcm/udp/filter') {
        const body = z.strictObject({ allowedMessageTypes: z.array(z.number().int().min(1).max(4095)) }).parse(await this.readJsonBody(req));
        this.udpRtcm.setAllowedMessageTypes(body.allowedMessageTypes);
        this.sendJson(res, 200, { ...this.udpRtcm.stats(), filterWarnings: this.udpRtcm.filterWarnings() });
        return;
      }
      if (method === 'POST' && p === '/api/rtcm/udp/stop') {
        this.udpRtcm.stop();
        this.sendJson(res, 200, this.udpRtcm.stats());
        return;
      }
      if ((method === 'GET' || method === 'POST') && p === '/api/hil/xplane/stats') {
        this.sendJson(res, 200, this.gcs.xplaneHil.stats());
        return;
      }
      if (method === 'POST' && p === '/api/hil/xplane/start') {
        const body = z.strictObject({
          listenPort: z.number().int().min(1024).max(65535),
          listenAddress: z.string().optional(),
          linkId: z.string().min(1),
          sysId: z.number().int().min(1).max(255),
          compId: z.number().int().min(1).max(255).optional(),
          maxDatagramsPerSecond: z.number().int().min(1).max(2000).optional(),
          confirm: z.literal(true),
        }).parse(await this.readJsonBody(req));
        await this.gcs.xplaneHil.start(body);
        this.sendJson(res, 200, this.gcs.xplaneHil.stats());
        return;
      }
      if (method === 'POST' && p === '/api/hil/xplane/stop') {
        this.gcs.xplaneHil.stop();
        this.sendJson(res, 200, this.gcs.xplaneHil.stats());
        return;
      }
      if (method === 'GET' && p === '/api/nmea/udp/status') {
        this.sendJson(res, 200, { fix: this.udpNmea.currentFix(), stats: this.udpNmea.stats() });
        return;
      }
      if (method === 'POST' && p === '/api/nmea/udp/start') {
        const body = z.strictObject({ port: z.number().int().min(1).max(65535), address: z.string().optional(), confirm: z.literal(true) }).parse(await this.readJsonBody(req));
        await this.udpNmea.start(body.port, body.address);
        this.sendJson(res, 200, { running: true });
        return;
      }
      if (method === 'POST' && p === '/api/nmea/udp/stop') {
        this.udpNmea.stop();
        this.sendJson(res, 200, { running: false });
        return;
      }
      if (method === 'GET' && p === '/api/station/position') {
        this.sendJson(res, 200, this.selectedStationPosition());
        return;
      }
      if (method === 'POST' && p === '/api/station/position-source') {
        const body = z
          .strictObject({ source: z.enum(['serial', 'udp', 'none']) })
          .parse(await this.readJsonBody(req));
        this.positionSource = body.source;
        this.sendJson(res, 200, this.selectedStationPosition());
        return;
      }
      if (method === 'GET' && p === '/api/remote-id/lifecycle') {
        this.sendJson(res, 200, this.remoteIdLifecycle.diagnostics());
        return;
      }
      if (method === 'POST' && p === '/api/remote-id/lifecycle/start') {
        const body = z.strictObject({
          vehicleKey: z.string().min(1),
          config: z.record(z.string(), z.unknown()),
          operatorConsent: z.literal(true),
        }).parse(await this.readJsonBody(req));
        const vehicle = this.gcs.vehicles.listVehicles().find((v) => v.identity.vehicleKey === body.vehicleKey);
        if (!vehicle) throw new GcsError('PRECONDITION_FAILED', 'Vehicle not found for Remote ID lifecycle');
        const diagnostics = this.remoteIdLifecycle.start({
          vehicleKey: body.vehicleKey as VehicleKey,
          sessionKey: `${body.vehicleKey}:${vehicle.firstSeenAtMs}`,
          config: body.config,
          operatorConsent: true,
        });
        this.sendJson(res, 200, diagnostics);
        return;
      }
      if (method === 'POST' && p === '/api/remote-id/lifecycle/position') {
        const body = z.strictObject({ position: z.record(z.string(), z.unknown()) }).parse(await this.readJsonBody(req));
        this.sendJson(res, 200, this.remoteIdLifecycle.updatePosition(body.position));
        return;
      }
      if (method === 'POST' && p === '/api/remote-id/lifecycle/transmit') {
        const body = z.strictObject({ auth: z.unknown() }).parse(await this.readJsonBody(req));
        const diag = this.remoteIdLifecycle.diagnostics();
        if (!diag.vehicleKey) throw new GcsError('PRECONDITION_FAILED', 'Remote ID lifecycle is not running');
        const diagVehicleKey = diag.vehicleKey;
        const vehicle = this.gcs.vehicles.listVehicles().find((v) => v.identity.vehicleKey === diagVehicleKey);
        if (!vehicle) {
          this.remoteIdLifecycle.stop();
          throw new GcsError('PRECONDITION_FAILED', 'Remote ID target vehicle disconnected');
        }
        const liveSessionKey = `${diagVehicleKey}:${vehicle.firstSeenAtMs}`;
        if (!this.remoteIdLifecycle.invalidateForSession(diagVehicleKey, liveSessionKey)) {
          throw new GcsError('CONFLICT', 'Remote ID target controller session changed; restart lifecycle with consent');
        }
        const result = await this.remoteIdLifecycle.transmit(async (config, position) => {
          await this.gcs.inputs.remoteId(diagVehicleKey, {
            auth: body.auth,
            confirmBroadcast: true,
            targetComponent: config.targetComponent,
            operatorId: config.operatorId,
            description: config.description,
            locationType: position.source === 'fixed' ? 2 : 1,
            latitude: position.latitude,
            longitude: position.longitude,
            altitudeGeoM: position.altitudeGeoM,
            fixMs: position.fixMs,
            ...(config.idType !== undefined && config.uaType !== undefined
              ? { basic: { idType: config.idType, uaType: config.uaType, uasId: config.uasId } }
              : {}),
            ...(config.categoryEu !== undefined ? { categoryEu: config.categoryEu } : {}),
            ...(config.classEu !== undefined ? { classEu: config.classEu } : {}),
          });
        });
        this.sendJson(res, 200, { ...result, diagnostics: this.remoteIdLifecycle.diagnostics() });
        return;
      }
      if (method === 'POST' && p === '/api/remote-id/lifecycle/stop') {
        this.sendJson(res, 200, this.remoteIdLifecycle.stop());
        return;
      }
      if (method === 'GET' && p === '/api/mavlink-forwarding') {
        this.sendJson(res, 200, { destinations: this.mavlinkForwarder.listDestinations(), stats: this.mavlinkForwarder.stats() });
        return;
      }
      if (method === 'POST' && p === '/api/mavlink-forwarding/destination') {
        const body = z.strictObject({
          id: z.string().min(1).max(64),
          host: z.string().min(1).max(255),
          port: z.number().int().min(1).max(65535),
          messageFilter: z.array(z.string()).optional(),
          confirm: z.literal(true),
        }).parse(await this.readJsonBody(req));
        const dest = this.mavlinkForwarder.addDestination({ id: body.id, host: body.host, port: body.port, authorized: true, messageFilter: body.messageFilter ?? [] });
        this.sendJson(res, 200, { destination: dest, stats: this.mavlinkForwarder.stats() });
        return;
      }
      if (method === 'POST' && p === '/api/mavlink-forwarding/control') {
        const body = z.strictObject({ id: z.string().min(1), action: z.enum(['start', 'stop', 'remove']) }).parse(await this.readJsonBody(req));
        if (body.action === 'start') this.mavlinkForwarder.startDestination(body.id);
        else if (body.action === 'stop') this.mavlinkForwarder.stopDestination(body.id);
        else this.mavlinkForwarder.removeDestination(body.id);
        this.sendJson(res, 200, { destinations: this.mavlinkForwarder.listDestinations(), stats: this.mavlinkForwarder.stats() });
        return;
      }
      if (method === 'GET' && p === '/api/links/redundant') {
        const vehicles = this.gcs.vehicles.listVehicles();
        const links = this.gcs.connections.listLinks();
        const byVehicle = new Map<string, ReturnType<typeof this.redundantLinks.linksFor>>();
        for (const v of vehicles) {
          const key = v.identity.vehicleKey as VehicleKey;
          const uidHex = this.gcs.vehicles.getHardwareIds(key).join(':');
          // Only group links under a verified unique hardware UID; never collide
          // two identical boards that merely share vendorId/productId/sysId.
          const identity = uidHex ? `uid:${uidHex}` : `unverified:${key}`;
          for (const l of links.filter((x) => x.linkId === v.identity.linkId)) {
            this.redundantLinks.upsert({
              linkId: l.linkId,
              kind: l.type === 'serial' ? 'serial' : l.type === 'tcp' ? 'tcp' : 'udp',
              vehicleKey: key,
              controllerIdentity: identity,
              connected: l.state === 'connected',
              lastSeenMs: l.lastActivityAtMs ?? 0,
              latencyMs: l.estimatedLatencyMs,
              packetLossPct: null,
              preference: 0,
            });
          }
          byVehicle.set(key, this.redundantLinks.linksFor(key));
        }
        // Group by verified controller identity too: links of one physical
        // controller across transports are reported together without ever
        // merging their vehicle sessions (task 089).
        const byController = new Map<string, ReturnType<typeof this.redundantLinks.linksFor>>();
        for (const vehicleLinks of byVehicle.values()) {
          for (const l of vehicleLinks) {
            const group = byController.get(l.controllerIdentity) ?? [];
            if (!group.some((x) => x.linkId === l.linkId)) group.push(l);
            byController.set(l.controllerIdentity, group);
          }
        }
        this.sendJson(res, 200, {
          vehicles: [...byVehicle.entries()].map(([vehicleKey, vehicleLinks]) => ({
            vehicleKey,
            links: vehicleLinks,
            active: this.redundantLinks.activeLink(vehicleKey as VehicleKey),
            preferred: this.redundantLinks.selectPreferred(vehicleKey as VehicleKey),
            failoverCandidates: this.redundantLinks.findFailoverCandidates(vehicleKey as VehicleKey),
            decision: this.linkDecisions.get(vehicleKey) ?? null,
          })),
          controllers: [...byController.entries()].map(([controllerIdentity, links]) => ({ controllerIdentity, links })),
          physicalControllers: [...this.redundantLinks.groupByPhysicalController().entries()].map(([controllerIdentity, links]) => ({ controllerIdentity, links })),
        });
        return;
      }
      if (method === 'GET' && p === '/api/links/physical-controllers') {
        const grouped = this.redundantLinks.groupByPhysicalController();
        this.sendJson(res, 200, {
          controllers: [...grouped.entries()].map(([controllerIdentity, links]) => ({ controllerIdentity, links })),
        });
        return;
      }
      if (method === 'POST' && p === '/api/links/redundant/action') {
        const body = z.strictObject({
          vehicleKey: z.string().min(1).max(256),
          action: z.enum(['evaluate', 'select']),
          linkId: z.string().min(1).max(128).optional(),
        }).parse(await this.readJsonBody(req));
        const key = body.vehicleKey as VehicleKey;
        if (body.action === 'select') {
          if (!body.linkId) throw new GcsError('VALIDATION_ERROR', 'linkId is required for select');
          const active = this.redundantLinks.setActive(key, body.linkId);
          const decision: FailoverDecision = { outcome: 'failover', activeLinkId: active.linkId, previousLinkId: this.linkDecisions.get(key)?.activeLinkId ?? null, reason: 'Operator-selected active link' };
          this.linkDecisions.set(key, decision);
          this.sendJson(res, 200, { decision, active });
        } else {
          const decision = this.redundantLinks.evaluateFailover(key);
          this.linkDecisions.set(key, decision);
          this.sendJson(res, 200, { decision, active: this.redundantLinks.activeLink(key) });
        }
        return;
      }
      if (method === 'POST' && p === '/api/logs/window') {
        const body = z.strictObject({
          samples: z.array(z.record(z.string(), z.unknown())).max(250_000),
          format: z.string().optional(),
          timeField: z.string().optional(),
          timestampUnit: z.enum(['us', 'ms', 'unknown']).optional(),
          startTime: z.number().finite().optional(),
          endTime: z.number().finite().optional(),
          messageType: z.string().optional(),
          fields: z.array(z.string().min(1)).max(32).optional(),
          maxBuckets: z.number().int().min(1).max(2000).optional(),
        }).parse(await this.readJsonBody(req, 48 * 1024 * 1024));
        const index = buildLogWindowIndex(body.samples, {
          ...(body.format ? { format: body.format } : {}),
          ...(body.timeField ? { timeField: body.timeField } : {}),
          ...(body.timestampUnit ? { timestampUnit: body.timestampUnit } : {}),
        });
        const window = body.fields?.length
          ? queryLogWindow(body.samples, {
              fields: body.fields,
              ...(body.format ? { format: body.format } : {}),
              ...(body.timeField ? { timeField: body.timeField } : {}),
              ...(body.timestampUnit ? { timestampUnit: body.timestampUnit } : {}),
              ...(body.startTime !== undefined ? { startTime: body.startTime } : {}),
              ...(body.endTime !== undefined ? { endTime: body.endTime } : {}),
              ...(body.messageType ? { messageType: body.messageType } : {}),
              ...(body.maxBuckets !== undefined ? { maxBuckets: body.maxBuckets } : {}),
            })
          : null;
        this.sendJson(res, 200, { index, window });
        return;
      }
      if (method === 'POST' && p === '/api/logs/messages') {
        const body = z.strictObject({
          samples: z.array(z.record(z.string(), z.unknown())).max(250_000),
          format: z.string().optional(),
          timeField: z.string().optional(),
          timestampUnit: z.enum(['us', 'ms', 'unknown']).optional(),
          offset: z.number().int().min(0).optional(),
          limit: z.number().int().min(1).max(500).optional(),
          messageType: z.string().optional(),
          startTime: z.number().finite().optional(),
          endTime: z.number().finite().optional(),
        }).parse(await this.readJsonBody(req, 48 * 1024 * 1024));
        this.sendJson(res, 200, paginateLogMessages(body.samples, {
          ...(body.format ? { format: body.format } : {}),
          ...(body.timeField ? { timeField: body.timeField } : {}),
          ...(body.timestampUnit ? { timestampUnit: body.timestampUnit } : {}),
          ...(body.offset !== undefined ? { offset: body.offset } : {}),
          ...(body.limit !== undefined ? { limit: body.limit } : {}),
          ...(body.messageType ? { messageType: body.messageType } : {}),
          ...(body.startTime !== undefined ? { startTime: body.startTime } : {}),
          ...(body.endTime !== undefined ? { endTime: body.endTime } : {}),
        }));
        return;
      }
      if (method === 'POST' && p === '/api/logs/parse-local') {
        // Task 099: parse a locally selected log file (no controller
        // needed) with the same backend parsers as onboard downloads.
        const MAX_RAW_BYTES = 32 * 1024 * 1024;
        const body = z.strictObject({
          base64: z.string().min(1),
          limit: z.coerce.number().int().min(1).max(10000).optional(),
        }).parse(await this.readJsonBody(req, 48 * 1024 * 1024));
        const canonical = body.base64.replace(/\s/g, '');
        const raw = Buffer.from(canonical, 'base64');
        if (raw.length === 0) throw new GcsError('VALIDATION_ERROR', 'Empty log data');
        if (raw.length > MAX_RAW_BYTES) throw new GcsError('VALIDATION_ERROR', 'Log exceeds the 32 MiB local-parse cap');
        if (raw.toString('base64').replace(/=+$/, '') !== canonical.replace(/=+$/, ''))
          throw new GcsError('VALIDATION_ERROR', 'Invalid base64 payload');
        const limit = body.limit ?? 2000;
        const detected = detectLogFormat(raw);
        if (detected.format === 'ulog') {
          const summary = parseULogSummary(raw, { includeSamples: true, maxSamples: limit });
          if (!summary) throw new GcsError('UNSUPPORTED', 'Unrecognized binary log format');
          this.sendJson(res, 200, { format: 'ulog', extension: detected.extension, summary });
          return;
        }
        if (detected.format === 'dataflash') {
          const summary = parseDataFlashSummary(raw, { includeRecords: true, maxRecords: limit });
          if (!summary.formatCount) throw new GcsError('UNSUPPORTED', 'Unrecognized binary log format');
          this.sendJson(res, 200, { format: 'dataflash', extension: detected.extension, summary });
          return;
        }
        // TLog: either plain concatenated frames (detected above) or the
        // recorded form with an 8-byte big-endian microsecond timestamp
        // before each frame (as written by PlaybackService recordings).
        const parser = new MavlinkStreamParser(this.gcs.dialects);
        const samples: Array<{ messageName: string; fields: Record<string, unknown> }> = [];
        let packetCount = 0;
        if (detected.format === 'tlog') {
          const { packets } = parser.feed('local-parse', raw, 0);
          packetCount = packets.length;
          for (const pkt of packets.slice(0, limit))
            samples.push({ messageName: pkt.msgName, fields: { ...pkt.fields, timestamp: pkt.receivedAtMs } });
        } else if (raw.length > 9 && (raw[8] === 0xfe || raw[8] === 0xfd)) {
          let pos = 0;
          while (pos + 8 <= raw.length && samples.length < limit) {
            const tsMs = Number(raw.readBigUInt64BE(pos) / 1000n);
            pos += 8;
            if (pos >= raw.length) break;
            const stx = raw[pos]!;
            let frameLen = 0;
            if (stx === 0xfe && pos + 8 <= raw.length) frameLen = 6 + raw[pos + 1]! + 2;
            else if (stx === 0xfd && pos + 12 <= raw.length) frameLen = 10 + raw[pos + 1]! + 2 + ((raw[pos + 2]! & 0x01) !== 0 ? 13 : 0);
            else break;
            if (pos + frameLen > raw.length) break;
            const frame = raw.subarray(pos, pos + frameLen);
            pos += frameLen;
            const { packets } = parser.feed('local-parse', frame, tsMs);
            packetCount += packets.length;
            for (const pkt of packets) {
              if (samples.length >= limit) break;
              samples.push({ messageName: pkt.msgName, fields: { ...pkt.fields, timestamp: tsMs } });
            }
          }
          if (packetCount === 0) throw new GcsError('UNSUPPORTED', 'Unrecognized binary log format');
          this.sendJson(res, 200, { format: 'tlog', extension: '.tlog', summary: { samples, packetCount } });
          return;
        }
        if (detected.format === 'tlog') {
          this.sendJson(res, 200, { format: 'tlog', extension: detected.extension, summary: { samples, packetCount } });
          return;
        }
        throw new GcsError('UNSUPPORTED', 'Unrecognized binary log format');
      }
      if (method === 'POST' && p === '/api/logs/flight-review-upload') {
        // Task 097: consent-gated PX4 Flight Review upload via the backend
        // (browser uploads would hit CORS). Nothing is sent unless the caller
        // explicitly confirms consent + privacy acknowledgement; the local
        // file is never modified. Defaults to the official Flight Review
        // upload endpoint and can be overridden via
        // AEROVHYN_FLIGHT_REVIEW_UPLOAD_URL.
        const MAX_RAW_BYTES = 64 * 1024 * 1024;
        const body = z.strictObject({
          base64: z.string().min(1),
          fileName: z.string().min(1).max(255),
          consent: z.boolean(),
          privacyAcknowledged: z.boolean(),
          description: z.string().max(1000).optional(),
          email: z.string().max(255).optional(),
          type: z.enum(['personal', 'flightreport']).optional(),
          allowForAnalysis: z.boolean().optional(),
          obfuscation: z.boolean().optional(),
          source: z.string().max(64).optional(),
          public: z.boolean().optional(),
          auth: z.strictObject({ actor: z.string().min(1), authorized: z.boolean() }),
        }).parse(await this.readJsonBody(req, 96 * 1024 * 1024));
        if (!body.auth.authorized) throw new GcsError('UNAUTHORIZED', 'Flight Review upload requires an authorized operator');
        if (!body.consent) throw new GcsError('VALIDATION_ERROR', 'Flight Review upload requires explicit consent');
        if (!body.privacyAcknowledged)
          throw new GcsError('VALIDATION_ERROR', 'Flight Review upload requires privacy acknowledgement');
        const canonical = body.base64.replace(/\s/g, '');
        const raw = Buffer.from(canonical, 'base64');
        if (raw.length === 0) throw new GcsError('VALIDATION_ERROR', 'Empty log data');
        if (raw.length > MAX_RAW_BYTES) throw new GcsError('VALIDATION_ERROR', 'Log exceeds the 64 MiB Flight Review upload cap');
        if (raw.toString('base64').replace(/=+$/, '') !== canonical.replace(/=+$/, ''))
          throw new GcsError('VALIDATION_ERROR', 'Invalid base64 payload');
        const detected = detectLogFormat(raw);
        if (detected.format !== 'ulog')
          throw new GcsError('UNSUPPORTED', `Flight Review accepts PX4 ULog files; detected format is ${detected.format}`);
        const safeName = body.fileName.replace(/.*[/\\]/, '') || 'flight.ulg';
        const endpoint =
          process.env.AEROVHYN_FLIGHT_REVIEW_UPLOAD_URL ?? 'https://review.px4.io/upload';
        const form = new FormData();
        form.append('filearg', new Blob([raw], { type: 'application/octet-stream' }), safeName);
        if (body.description !== undefined) form.append('description', body.description);
        if (body.email !== undefined) form.append('email', body.email);
        if (body.type !== undefined) form.append('type', body.type);
        form.append('allowForAnalysis', body.allowForAnalysis ? 'true' : 'false');
        form.append('obfuscation', body.obfuscation ? 'true' : 'false');
        form.append('public', body.public ? 'true' : 'false');
        form.append('source', body.source ?? 'aerovhyn-gcs');
        let upstream: Response;
        try {
          upstream = await fetch(endpoint, { method: 'POST', body: form, redirect: 'manual', signal: AbortSignal.timeout(120_000) });
        } catch (err) {
          throw new GcsError('TRANSPORT_ERROR', `Flight Review upload request failed: ${err instanceof Error ? err.message : String(err)}`);
        }
        const locationHeader = upstream.headers.get('location');
        const resolvedLocation = locationHeader ? (() => {
          try { return new URL(locationHeader, endpoint).toString(); } catch { return null; }
        })() : null;
        const text = (await upstream.text()).slice(0, 1_000_000);
        const candidates = [
          ...(resolvedLocation ? [resolvedLocation] : []),
          ...(upstream.url && upstream.url !== endpoint ? [upstream.url] : []),
          ...[...text.matchAll(/https?:\/\/[^\s"'<>\\)]+/g)].map((m) => m[0].replace(/[.,;]+$/, '')),
        ];
        const endpointHost = new URL(endpoint).host;
        const resultUrl =
          candidates.find((u) => {
            try { return new URL(u).host === endpointHost && /\/plot_app\b/i.test(u); } catch { return false; }
          }) ??
          candidates.find((u) => /^https:\/\/(?:review|logs|flightreview)\.px4\.io(?:\/|$)/i.test(u)) ??
          (candidates.length === 1 ? candidates[0]! : null);
        const isRedirectOk = upstream.status >= 300 && upstream.status < 400 && !!resolvedLocation;
        this.sendJson(res, 200, {
          state: upstream.ok || isRedirectOk ? (resultUrl ? 'processing' : 'uploaded') : 'failed',
          httpStatus: upstream.status,
          resultUrl,
          candidateUrls: [...new Set(candidates)].slice(0, 10),
          endpointHost,
        });
        return;
      }
      if (method === 'GET' && p === '/api/security/signing') {
        this.sendJson(res, 200, { links: this.gcs.connections.signingStatus() });
        return;
      }
      if (method === 'POST' && p === '/api/security/signing') {
        const body = z.strictObject({
          linkId: z.string().min(1).max(128),
          confirm: z.literal(true),
          keyBase64: z.base64().optional(),
          clear: z.boolean().optional(),
        }).parse(await this.readJsonBody(req));
        if (body.clear) {
          if (body.keyBase64) throw new GcsError('VALIDATION_ERROR', 'Provide either a key or a clear request, not both');
          this.gcs.connections.clearSigningKey(body.linkId);
        } else {
          if (!body.keyBase64) throw new GcsError('VALIDATION_ERROR', 'A 32-byte signing key (base64) is required');
          const key = Buffer.from(body.keyBase64, 'base64');
          if (key.length !== 32) throw new GcsError('VALIDATION_ERROR', 'MAVLink 2 signing key must be 32 bytes');
          this.gcs.connections.setSigningKey(body.linkId, key);
          key.fill(0);
        }
        this.sendJson(res, 200, { links: this.gcs.connections.signingStatus() });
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
          vehicles: this.gcs.vehicles.listVehicles().map((v) => {
            const uid = this.gcs.vehicles.getHardwareIds(v.identity.vehicleKey).join(':');
            return uid ? { ...v, hardwareUid: uid } : v;
          }),
        });
        return;
      }

      const vSub = /^\/api\/vehicles\/([^/]+)\/(.+)$/.exec(p);
      if (vSub) {
        const vKey = decodeURIComponent(vSub[1]!) as VehicleKey;
        const subPath = vSub[2]!;
        const result = await vehicleTools(this.gcs, vKey, method, subPath, url.searchParams, () => this.readJsonBody(req));
        if (result !== undefined) {
          this.sendJson(res, 200, subPath==='traffic' && method==='GET'
            ? { ...result, externalSbs:this.runtime.status().traffic } : result);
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
          const snapshot = this.gcs.telemetry.getSnapshot(vKey);
          // The telemetry state container has no parameter collection; attach
          // the synchronized parameter values so consumers (orbit, preflight
          // failsafe checks, config-change invalidation) receive them.
          const parameters = this.gcs.parameters.parameterValues(vKey);
          this.sendJson(res, 200, { ...snapshot, parameters });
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
        if (method === 'POST' && subPath === 'parameters/reset-defaults') {
          const body = z.strictObject({ auth: AuthSchema, confirm: z.string().max(16) }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await resetParametersToDefaults(this.gcs, vKey, body.confirm, body.auth));
          return;
        }
        if (method === 'GET' && subPath === 'parameters/backups') {
          const deviceSerial = url.searchParams.get('deviceSerial');
          this.sendJson(res, 200, {
            backups: deviceSerial
              ? this.gcs.parameters.listBackupsForDevice(deviceSerial)
              : this.gcs.parameters.listBackups(vKey),
          });
          return;
        }
        if (method === 'POST' && subPath === 'parameters/backup') {
          const body = await this.readJsonBody(req);
          const label = typeof body.label === 'string' ? body.label : 'snapshot';
          const deviceSerial = typeof body.deviceSerial === 'string' && body.deviceSerial ? body.deviceSerial : undefined;
          this.sendJson(res, 201, this.gcs.parameters.createBackup(vKey, label, deviceSerial ? { deviceSerial } : undefined));
          return;
        }
        if (method === 'POST' && subPath === 'parameters/backup-install-session') {
          const body = z.object({
            backupId: z.string().min(1),
            installSessionId: z.uuid(),
            auth: AuthSchema,
          }).parse(await this.readJsonBody(req));
          this.gcs.parameters.attachBackupInstallSession(body.auth, vKey, body.backupId, body.installSessionId);
          this.sendJson(res, 200, { attached: true, backupId: body.backupId, installSessionId: body.installSessionId });
          return;
        }
        if (method === 'POST' && subPath === 'parameters/restore') {
          const body = z.object({
            backupId: z.string().min(1),
            auth: AuthSchema,
            deviceSerial: z.string().max(128).optional(),
            installSessionId: z.uuid().optional(),
          }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.parameters.restoreBackup(vKey, body.backupId, body.auth, body.deviceSerial, body.installSessionId));
          return;
        }
        if (method === 'POST' && subPath === 'parameters/restore-preview') {
          const body = z.strictObject({
            backupId: z.string().min(1),
            includeCategories: z.array(z.enum(['identity', 'calibration', 'actuator', 'safety', 'general'])).optional(),
            deviceSerial: z.string().max(128).optional(),
            installSessionId: z.uuid().optional(),
          }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.parameters.previewRestore(vKey, body.backupId, {
            ...(body.includeCategories ? { includeCategories: body.includeCategories } : {}),
            ...(body.deviceSerial ? { deviceSerial: body.deviceSerial } : {}),
            ...(body.installSessionId ? { installSessionId: body.installSessionId } : {}),
          }));
          return;
        }
        if (method === 'POST' && subPath === 'parameters/restore-apply') {
          const body = z.strictObject({
            backupId: z.string().min(1),
            selectedNames: z.array(z.string().regex(/^[A-Za-z0-9_]{1,64}$/)).max(5000).optional(),
            revision: z.string().regex(/^[a-f0-9]{64}$/i),
            includeCategories: z.array(z.enum(['identity', 'calibration', 'actuator', 'safety', 'general'])).optional(),
            deviceSerial: z.string().max(128).optional(),
            installSessionId: z.uuid().optional(),
            auth: AuthSchema,
          }).parse(await this.readJsonBody(req));
          this.sendJson(res, 200, await this.gcs.parameters.applyRestore(
            vKey, body.backupId, body.selectedNames, body.revision, body.auth,
            {
              ...(body.includeCategories ? { includeCategories: body.includeCategories } : {}),
              ...(body.deviceSerial ? { deviceSerial: body.deviceSerial } : {}),
              ...(body.installSessionId ? { installSessionId: body.installSessionId } : {}),
            },
          ));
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
        if (method === 'POST' && subPath === 'parameters/migration') {
          this.sendJson(
            res,
            200,
            buildParameterMigrationReport(this.gcs, vKey, await this.readJsonBody(req, 4 * 1024 * 1024)),
          );
          return;
        }
        if (method === 'GET' && subPath === 'parameters/metadata') {
          this.sendJson(res, 200, await this.gcs.parameters.retrieveMetadata(vKey));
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

        const actionResult = await dispatchVehicleAction({
          gcs: this.gcs, vKey, method, subPath, url,
          readBody: () => this.readJsonBody(req),
        });
        if (actionResult) {
          this.sendJson(res, actionResult.status, actionResult.body);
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
        const stopped = this.gcs.recording.stopRecording(typeof body.recordingId === 'string' ? body.recordingId : undefined);
        this.runtime.recordingStopped(stopped.recordingId);
        this.sendJson(res, 200, stopped);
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
        this.sendJson(res, status, {
          error: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        });
        return;
      }
      this.sendJson(res, 400, { error: 'BAD_REQUEST', message: err instanceof Error ? err.message : String(err) });
    }
  }
}
