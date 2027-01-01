import path from 'node:path';
import os from 'node:os';
import { LiveInputs } from '../services/flight-control/inputs.js';
import { XPlaneHilBridge } from '../services/hil/xplane.js';
import { FirmwareInstallSessionService } from '../services/firmware-flash/install-sessions.js';
import { FirmwareLibraryService } from '../services/firmware-library.js';
import { MessageInspector } from '../services/telemetry/inspector.js';
import { CameraParamService, createCameraParamTransport } from '../services/camera/camera-definition-service.js';
import { fetchCatalog } from '../services/parameters/reference.js';
import { parseParameterXmlCatalog } from '../services/parameters/xml-catalog.js';
import { createHash } from 'node:crypto';
import {
  EngineLifecycle,
  ServiceRegistry,
  TaskScheduler,
  TypedEventBus,
  parseGcsConfig,
  type EngineExtension,
  type EventHandler,
  type GcsConfig,
  type GcsConfigInput,
  type GcsEventEnvelope,
  type GcsEventName,
} from '../core/index.js';
import {
  CommandMicroservice,
  FileTransferMicroservice,
  HeartbeatMicroservice,
  LogTransferMicroservice,
  MissionMicroservice,
  ParameterMicroservice,
  TimesyncMicroservice,
  UlogStreamMicroservice,
  type AutopilotLogInfo,
  type UlogStreamView,
  type ExtParamAckResult,
  type MavftpDirectoryEntry,
  type WireExtParamValue,
} from '../microservices/index.js';
import type {
  AuthorizationContext,
  EngineStatus,
  LinkConfig,
  LinkStats,
  ServiceHealth,
  VehicleKey,
} from '../models/index.js';
import { DialectRegistry, MavlinkRouter, type RawFrameListener } from '../protocol/index.js';
import { SecurityManager, type SecurityEvent } from '../security/index.js';
import {
  AnalyticsService,
  CalibrationService,
  CameraGimbalService,
  CommandService,
  DiagnosticsService,
  FirmwareFlashService,
  FlightControlService,
  MissionDataService,
  PlaybackService,
  RecordingService,
  RtkTerrainService,
  TelemetryService,
  ParameterService,
  VideoStreamService,
  type CalibrationSessionView,
  type CommandOutcome,
  type CommandRequest,
  type DiagnosticFinding,
  type EnrichedParameter,
  type FlightAnalyticsSummary,
  type MissionPlan,
  type MissionPlanType,
  type ParameterDiffEntry,
  type ParameterSyncSummary,
  type PlaybackStatus,
  type RateStatusEntry,
  type StartRecordingOptions,
  type TelemetrySubscriptionOptions,
  type TerrainElevationProvider,
} from '../services/index.js';
import {
  StorageDatabase,
  StorageRepositories,
  type AuditLogRecord,
  type ParameterBackupRecord,
  type ParameterHistoryRecord,
  type RecordingRecord,
} from '../storage/index.js';
import { TransportManager, type SerialDeviceInfo, type SerialPortFactory } from '../transport/index.js';
import { VehicleRegistry, type VehicleSummary, type VehicleTelemetrySnapshot } from '../vehicle/index.js';

export interface EngineService {
  start(): Promise<void>;
  stop(): Promise<void>;
  getStatus(): EngineStatus;
  getHealth(): ServiceHealth[];
  subscribe(
    events: GcsEventName[] | null,
    handler: (envelope: GcsEventEnvelope) => void,
    options?: { capacity?: number; signal?: AbortSignal },
  ): () => void;
  on<K extends GcsEventName>(
    event: K,
    handler: EventHandler<K>,
    options?: { capacity?: number; signal?: AbortSignal },
  ): () => void;
  registerExtension(extension: EngineExtension): Promise<void>;
  getSecurityEvents(limit?: number): SecurityEvent[];
}

export interface ConnectionService {
  serialInUse(path:string):boolean;
  /** Serial device path bound to a link, when the link is a serial link. */
  serialPathForLink(linkId:string):string|undefined;
  openUsb(path:string,id:string,baudRate?:number, factory?: SerialPortFactory):Promise<void>;
  identityConflict(id:string):boolean;
  identityChanged(id:string):boolean;

  listSerialDevices(): Promise<SerialDeviceInfo[]>;
  addLink(config: LinkConfig): Promise<LinkStats>;
  connect(linkId: string): Promise<void>;
  disconnect(linkId: string): Promise<void>;
  removeLink(linkId: string): Promise<void>;
  listLinks(): LinkStats[];
  getLinkStats(linkId: string): LinkStats;
  setSigningKey(linkId: string, secretKey32: Uint8Array): void;
  signingStatus(): Array<{ linkId: string; configured: boolean }>;
  clearSigningKey(linkId: string): void;
}

export interface VehicleService {
  listVehicles(): VehicleSummary[];
  getVehicle(vehicleKey: VehicleKey): VehicleSummary;
  getHardwareIds(vehicleKey: VehicleKey): string[];
  getActiveVehicle(): VehicleSummary | null;
  setActiveVehicle(vehicleKey: VehicleKey): VehicleSummary;
  trustVehicle(vehicleKey: VehicleKey, trusted: boolean): void;
  requestAutopilotVersion(vehicleKey: VehicleKey): Promise<void>;
  syncTime(vehicleKey: VehicleKey): Promise<{ rttMs: number; clockOffsetMs: number }>;
  listAutopilotLogs(vehicleKey: VehicleKey): Promise<AutopilotLogInfo[]>;
  eraseAutopilotLogs(vehicleKey: VehicleKey): Promise<void>;
  downloadAutopilotLog(vehicleKey: VehicleKey, logId: number, sizeBytes: number): Promise<Uint8Array>;
  downloadFile(vehicleKey: VehicleKey, remotePath: string): Promise<Uint8Array>;
  uploadFile(vehicleKey: VehicleKey, remotePath: string, data: Uint8Array): Promise<void>;
  listDirectory(vehicleKey: VehicleKey, remotePath: string): Promise<MavftpDirectoryEntry[]>;
  removeFile(vehicleKey: VehicleKey, remotePath: string): Promise<void>;
  createDirectory(vehicleKey: VehicleKey, remotePath: string): Promise<void>;
  removeDirectory(vehicleKey: VehicleKey, remotePath: string): Promise<void>;
  calcFileCrc32(vehicleKey: VehicleKey, remotePath: string): Promise<number>;
  startUlogStream(vehicleKey: VehicleKey): UlogStreamView;
  stopUlogStream(vehicleKey: VehicleKey): UlogStreamView;
  getUlogStream(vehicleKey: VehicleKey): UlogStreamView;
  downloadUlogStream(vehicleKey: VehicleKey): { base64: string; partial: boolean; missingSeqs: number[]; bytes: number };
}

export interface TelemetryServiceApi {
  getSnapshot(vehicleKey: VehicleKey): VehicleTelemetrySnapshot;
  subscribeTelemetry(
    vehicleKey: VehicleKey,
    options: TelemetrySubscriptionOptions,
    handler: (snapshot: VehicleTelemetrySnapshot) => void,
  ): () => void;
  requestRate(vehicleKey: VehicleKey, msgId: number, hz: number, priority?: 'essential' | 'normal'): Promise<RateStatusEntry>;
  getRateStatus(vehicleKey: VehicleKey): RateStatusEntry[];
}

export interface ParameterServiceApi {
  scheduleEscCalibration: ParameterService['scheduleEscCalibration'];
  refreshParameter: ParameterService['refreshParameter'];
  exportFile: ParameterService['exportFile'];
  previewFile: ParameterService['previewFile'];
  applyFile: ParameterService['applyFile'];
  syncParameters(vehicleKey: VehicleKey, options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<ParameterSyncSummary>;
  listParameters(vehicleKey: VehicleKey): EnrichedParameter[];
  parameterValues(vehicleKey: VehicleKey): Record<string, number>;
  getParameter(vehicleKey: VehicleKey, name: string): EnrichedParameter | null;
  setParameter(vehicleKey: VehicleKey, name: string, value: number, auth: AuthorizationContext): Promise<EnrichedParameter>;
  createBackup(vehicleKey: VehicleKey, label?: string, opts?: { deviceSerial?: string }): ParameterBackupRecord;
  listBackups(vehicleKey?: VehicleKey): Array<Omit<ParameterBackupRecord, 'params'>>;
  listBackupsForDevice(deviceSerial: string): Array<Omit<ParameterBackupRecord, 'params'>>;
  compareParameters(a: { vehicleKey?: VehicleKey; backupId?: string }, b: { vehicleKey?: VehicleKey; backupId?: string }): ParameterDiffEntry[];
  restoreBackup(vehicleKey: VehicleKey, backupId: string, auth: AuthorizationContext, deviceSerial?: string, installSessionId?: string): Promise<{ restored: string[]; skippedReadOnly: string[]; skippedExcluded: string[]; failed: Array<{ name: string; error: string }> }>;
  attachBackupInstallSession(auth: AuthorizationContext, vehicleKey: VehicleKey, backupId: string, installSessionId: string): void;
  previewRestore: ParameterService['previewRestore'];
  applyRestore: ParameterService['applyRestore'];
  getHistory(vehicleKey: VehicleKey, paramName?: string): ParameterHistoryRecord[];
  syncExtendedParameters(vehicleKey: VehicleKey): Promise<{ totalExpected: number; complete: boolean; params: WireExtParamValue[] }>;
  setExtendedParameter(vehicleKey: VehicleKey, name: string, value: string, auth: AuthorizationContext, wireType?: number): Promise<ExtParamAckResult>;
  loadComponentMetadataFromMavftp(vehicleKey: VehicleKey, mftpUriOrPath: string): Promise<number>;
  loadComponentMetadataBytes(vehicleKey: VehicleKey, rawJsonOrGzip: Uint8Array): number;
  loadParameterXmlCatalog(vehicleKey: VehicleKey, xmlText: string): number;
  retrieveMetadata(vehicleKey: VehicleKey): ReturnType<ParameterService['retrieveMetadata']>;
}

export interface CalibrationServiceApi {
  listSessions: CalibrationService['listSessions'];
  getSupportedCalibrations(vehicleKey: VehicleKey): ReturnType<CalibrationService['getSupportedCalibrations']>;
  startCalibration: CalibrationService['startCalibration'];
  confirmOperatorAction(sessionId: string, action?: string): Promise<CalibrationSessionView>;
  cancelCalibration(sessionId: string): Promise<CalibrationSessionView>;
  getCalibrationSession(sessionId: string): CalibrationSessionView;
}

export interface CommandServiceApi {
  sendCommand(vehicleKey: VehicleKey, req: CommandRequest, auth?: AuthorizationContext): Promise<CommandOutcome>;
  cancelCommand(vehicleKey: VehicleKey, command: number, auth: AuthorizationContext): Promise<void>;
  getCommandAuditLog(vehicleKey?: VehicleKey, limit?: number): AuditLogRecord[];
}

export interface DiagnosticsServiceApi {
  getDiagnostics(vehicleKey: VehicleKey): DiagnosticFinding[];
  evaluateNow(vehicleKey: VehicleKey): DiagnosticFinding[];
}

export interface RecordingServiceApi {
  startRecording(options?: StartRecordingOptions): RecordingRecord;
  stopRecording(recordingId?: string): RecordingRecord;
  listRecordings(): RecordingRecord[];
}

export interface PlaybackServiceApi {
  openRecording(recordingId: string): PlaybackStatus;
  play(): PlaybackStatus;
  pause(): PlaybackStatus;
  seek(offsetMs: number): PlaybackStatus;
  setSpeed(rate: number): PlaybackStatus;
  stepAll(): VehicleTelemetrySnapshot | null;
  position(): unknown;
  getStatus(): PlaybackStatus;
  close(): void;
  exportCsv(recordingId: string, outPath: string): { count: number; outPath: string };
  exportJson(recordingId: string, outPath: string): { count: number; outPath: string };
  onFrame: PlaybackService['onFrame'];
}

export interface MissionDataServiceApi {
  checkLanding(key: VehicleKey, plan: MissionPlan): string | null;
  getCachedMission(vehicleKey: VehicleKey, type?: MissionPlanType): MissionPlan | null;
  validatePlan(plan: MissionPlan): void;
  uploadMission(vehicleKey: VehicleKey, plan: MissionPlan, auth: AuthorizationContext): Promise<void>;
  downloadMission(vehicleKey: VehicleKey, type?: MissionPlanType): Promise<MissionPlan>;
  clearMission(vehicleKey: VehicleKey, type: MissionPlanType, auth: AuthorizationContext): Promise<void>;
  exportJson(plan: MissionPlan): string;
  importJson(jsonText: string): MissionPlan;
  exportWpl(plan: MissionPlan): string;
  importWpl(wplText: string, type?: MissionPlanType, firstRow?: 'home' | 'action'): MissionPlan;
}

export interface GcsBackendApi {
  readonly config: GcsConfig;
  readonly engine: EngineService;
  readonly connections: ConnectionService;
  readonly vehicles: VehicleService;
  readonly inspector: Pick<MessageInspector, 'tuning' | 'snapshot' | 'clear'>;
  readonly telemetry: TelemetryServiceApi;
  readonly parameters: ParameterServiceApi;
  readonly calibration: CalibrationServiceApi;
  readonly commands: CommandServiceApi;
  readonly diagnostics: DiagnosticsServiceApi;
  readonly recording: RecordingServiceApi;
  readonly playback: PlaybackServiceApi;
  readonly missions: MissionDataServiceApi;
  readonly flightControl: FlightControlService;
  readonly inputs: LiveInputs;
  readonly camera: CameraGimbalService;
  cameraParams(linkId: string): CameraParamService;
  readonly videoStreams: VideoStreamService;
  readonly firmwareFlash: FirmwareFlashService;
  readonly installSessions: FirmwareInstallSessionService;
  readonly firmwareLibrary: FirmwareLibraryService;
  readonly rtkTerrain: {
    injectRtcm(rtcmBytes: Uint8Array, options?: { linkId?: string; vehicleKey?: VehicleKey }): Promise<number>;
    setElevationProvider(provider: TerrainElevationProvider | null): void;
  };
  readonly xplaneHil: {
    start(config: { listenPort: number; listenAddress?: string; linkId: string; sysId: number; compId?: number; maxDatagramsPerSecond?: number }): Promise<void>;
    stop(): void;
    stats(): { datagrams: number; forwarded: number; skippedNoPosition: number; rateLimited: number; malformed: number; running: boolean; lastForwardMs: number | null; ageMs: number | null };
  };
  readonly analytics: { summarizeVehicle(vehicleKey: VehicleKey): FlightAnalyticsSummary };
  readonly subscribeRawFrames: (listener: RawFrameListener) => () => void;
  readonly dialects: DialectRegistry;
  readonly storage: StorageDatabase;
}

export function createGcsEngine(
  inputConfig: GcsConfigInput = {},
  deps?: { serialPortFactory?: SerialPortFactory; approveMotor?: ConstructorParameters<typeof FlightControlService>[6] },
): GcsBackendApi {
  const config = parseGcsConfig(inputConfig);
  const eventBus = new TypedEventBus(config.eventQueueCapacity);
  const scheduler = new TaskScheduler();
  const registry = new ServiceRegistry();
  const security = new SecurityManager(config.security);
  const dialects = new DialectRegistry();

  const storage = registry.register(new StorageDatabase(config.dbPath, config.storageBatchFlushMs));
  const repos = new StorageRepositories(storage);

  // Persistent firmware-install recovery sessions (survive app restarts; never auto-resumed).
  const installSessions = new FirmwareInstallSessionService(repos);
  try {
    installSessions.detectInterrupted();
  } catch {
    // Storage may not be started yet; detection reruns harmlessly on demand via the API.
  }
  // Offline firmware library files live beside the database (or GCS_FIRMWARE_LIBRARY_DIR).
  const firmwareLibraryDir = process.env.GCS_FIRMWARE_LIBRARY_DIR
    ?? (config.dbPath === ':memory:'
      ? path.join(os.tmpdir(), 'aerovhyn-firmware-library-memory')
      : path.join(path.dirname(path.resolve(config.dbPath)), 'firmware-library'));
  const firmwareLibrary = new FirmwareLibraryService(repos, firmwareLibraryDir);
  void firmwareLibrary.scan().catch(() => undefined);

  const transport = registry.register(new TransportManager(eventBus, { serialPortFactory: deps?.serialPortFactory }));
  const router = registry.register(
    new MavlinkRouter(transport, dialects, security, config.gcsSystemId, config.gcsComponentId),
  );

  const inspector = registry.register(new MessageInspector(router, eventBus));
  const msHeartbeat = registry.register(
    new HeartbeatMicroservice(transport, router, eventBus, scheduler, config.heartbeatIntervalMs),
  );
  const msCommands = registry.register(new CommandMicroservice(router, eventBus));
  const msParams = registry.register(new ParameterMicroservice(router, eventBus));
  const msMissions = registry.register(new MissionMicroservice(router, eventBus));
  const msTimesync = registry.register(new TimesyncMicroservice(router, transport));
  const msFiles = registry.register(new FileTransferMicroservice(router));
  const msLogs = registry.register(new LogTransferMicroservice(router));

  const vehicles = registry.register(
    new VehicleRegistry(router, eventBus, scheduler, security, {
      staleThresholdMs: config.telemetryStaleMs,
      disconnectThresholdMs: config.vehicleDisconnectMs,
      gcsSystemId: config.gcsSystemId,
    }),
  );

  const msUlogStream = registry.register(new UlogStreamMicroservice(router, vehicles));

  const telemetry = registry.register(
    new TelemetryService(router, vehicles, eventBus, scheduler, {
      isSerial: id => transport.getLink(id).type === 'serial',
      requestVersion: (id,sys,comp) => msHeartbeat.requestAutopilotVersion(id,sys,comp),
      maxLinkBandwidthBps: config.maxLinkBandwidthBps,
      staleThresholdMs: config.telemetryStaleMs,
    }),
  );
  const parameters = registry.register(new ParameterService(
    vehicles,
    msParams,
    security,
    repos,
    msFiles,
    async (vehicleKey) => {
      try {
        const linkId = vehicles.getSession(vehicleKey).identity.linkId;
        const config = transport.getLink(linkId).config;
        // Non-serial links have no backend USB identity to establish.
        if (config.type !== 'serial') return null;
        const devices = await transport.listSerialDevices();
        // Serial link with no resolvable device serial: undefined (unresolved).
        return devices.find((d) => d.path === config.path)?.serialNumber;
      } catch {
        return undefined;
      }
    },
    // Task 045/046: default exact-release metadata loader backed by official
    // ArduPilot versioned XML catalogs (never substitutes nearby releases).
    async (detected) => {
      if (detected.family !== 'ardupilot') return null;
      if (!['Copter', 'Plane', 'Rover', 'Sub'].includes(detected.vehicle)) return null;
      // fetchCatalog requires bare major.minor.patch; only allow official releases (never substitute prereleases).
      const match = /^(\d{1,2}\.\d{1,2}\.\d{1,2})(?:-official)?$/.exec(detected.version.trim());
      if (!match) return null;
      const bareVersion = match[1]!;
      const { xml, source } = await fetchCatalog(
        bareVersion,
        detected.vehicle as 'Copter' | 'Plane' | 'Rover' | 'Sub',
      );
      const parsed = parseParameterXmlCatalog(xml);
      return {
        id: source,
        family: 'ardupilot',
        vehicle: detected.vehicle,
        version: detected.version,
        source: 'official-download',
        sha256: createHash('sha256').update(xml).digest('hex'),
        loadedAtMs: Date.now(),
        parameterCount: parsed.length,
      };
    },
  ));
  const calibration = registry.register(
    new CalibrationService(vehicles, router, msCommands, security, repos, eventBus),
  );
  const commands = registry.register(new CommandService(vehicles, msCommands, security, repos, eventBus));
  const diagnostics = registry.register(new DiagnosticsService(vehicles, transport, router, repos, eventBus));
  const recording = registry.register(
    new RecordingService(router, vehicles, repos, eventBus, config.recordingsDir),
  );
  const playback = registry.register(new PlaybackService(repos));
  const missions = registry.register(new MissionDataService(vehicles, msMissions, security));
  const flightControl = registry.register(
    new FlightControlService(vehicles, router, msCommands, security, repos, eventBus, deps?.approveMotor),
  );
  const camera = registry.register(new CameraGimbalService(vehicles, router, msCommands, security));
  const videoStreams = registry.register(new VideoStreamService(config.recordingsDir));
  const firmwareFlash = registry.register(new FirmwareFlashService(deps?.serialPortFactory));
  const rtkTerrain = registry.register(new RtkTerrainService(router, transport, vehicles));
  const xplaneHil = new XPlaneHilBridge({
    warn: (message) => console.warn(message),
    send: (linkId, msgName, fields) => router.sendMessage(linkId, msgName, fields),
  });
  registry.register(xplaneHil);
  const inputs = registry.register(new LiveInputs(vehicles,router,security,(vehicleKey,data)=>rtkTerrain.injectRtcm(data,{vehicleKey})));
  const analytics = registry.register(new AnalyticsService(vehicles));

  // Persist vehicle discoveries/updates asynchronously
  eventBus.on('VehicleDiscovered', ({ vehicleKey, linkId, systemId, componentId, autopilot, vehicleType, timestampMs }) => {
    const sess = vehicles.findSession(vehicleKey);
    repos.upsertVehicle({
      vehicleKey,
      linkId,
      systemId,
      componentId,
      autopilot,
      vehicleType,
      firmwareVersion: sess?.identity.firmwareVersion?.formatted ?? null,
      trusted: sess?.identity.trusted ?? false,
      firstSeenMs: sess?.firstSeenAtMs ?? timestampMs,
      lastSeenMs: timestampMs,
    });
  });

  const lifecycle = new EngineLifecycle(registry, eventBus, scheduler);
  lifecycle.setActiveVehicleProvider(() => vehicles.getActiveVehicleKey());

  const engineApi: EngineService = {
    start: () => lifecycle.start(),
    stop: async () => {
      await lifecycle.stop();
      security.dispose();
      eventBus.clearAll();
    },
    getStatus: () => lifecycle.getStatus(),
    getHealth: () => registry.getHealthReport(),
    subscribe: (events, handler, options) => eventBus.subscribe(events, handler, options),
    on: (event, handler, options) => eventBus.on(event, handler, options),
    registerExtension: (ext) => registry.registerExtension(ext),
    getSecurityEvents: (limit) => security.getSecurityEvents(limit),
  };

  const persistSigningKeys = () => {
    try {
      const entries: Record<string, string> = {};
      for (const linkId of security.listSigningLinks()) {
        const key = security.getSigningKey(linkId);
        if (key && key.length === 32) entries[linkId] = Buffer.from(key).toString('base64');
      }
      storage.getConnection()
        .prepare('INSERT OR REPLACE INTO app_settings(key,value_json,updated_at_ms) VALUES(?,?,?)')
        .run('security.signing_keys.v1', JSON.stringify(entries), Date.now());
    } catch {
      // Storage may not be started yet (e.g. before engine.start() in tests).
    }
  };
  try {
    const row = storage.getConnection()
      .prepare('SELECT value_json FROM app_settings WHERE key=?')
      .get('security.signing_keys.v1') as { value_json?: string } | undefined;
    if (row?.value_json) {
      const entries = JSON.parse(row.value_json) as Record<string, string>;
      for (const [linkId, b64] of Object.entries(entries)) {
        const key = Buffer.from(b64, 'base64');
        if (key.length === 32) security.setSigningKey(linkId, key);
        key.fill(0);
      }
    }
  } catch {
    // Ignore on uninitialized storage.
  }

  const connectionsApi: ConnectionService = {
    serialInUse:path=>transport.serialInUse(path),
    serialPathForLink:(id)=>{ const c=transport.getLink(id).config; return c.type==='serial' ? c.path : undefined; },
    openUsb:(path,id,baud,factory)=>transport.openUsb(path,id,baud,factory),
    identityConflict:id=>transport.identityConflict(id),
    identityChanged:id=>transport.identityChanged(id),

    listSerialDevices: () => transport.listSerialDevices(),
    addLink: async (cfg) => transport.addLink(cfg).getStats(),
    connect: (id) => transport.connect(id),
    disconnect: (id) => transport.disconnect(id),
    removeLink: (id) => transport.removeLink(id),
    listLinks: () => transport.listLinks(),
    getLinkStats: (id) => transport.getLink(id).getStats(),
    setSigningKey: (id, key) => { security.setSigningKey(id, key); persistSigningKeys(); },
    signingStatus: () => security.listSigningLinks().map((linkId) => ({ linkId, configured: true })),
    clearSigningKey: (id) => { security.clearSigningKey(id); persistSigningKeys(); },
  };

  const vehiclesApi: VehicleService = {
    listVehicles: () => vehicles.listVehicles(),
    getVehicle: (key) => {
      const s = vehicles.getSession(key);
      const loss = router.getPacketLossEstimate(s.identity.linkId, s.identity.systemId, s.identity.componentId);
      return s.summary({ received: loss.received, lossPct: loss.lossPct });
    },
    getHardwareIds: (key) => [...vehicles.getSession(key).hardwareIds.values()].filter(Boolean).sort(),
    getActiveVehicle: () => vehicles.getActiveVehicle(),
    setActiveVehicle: (key) => vehicles.setActiveVehicle(key),
    trustVehicle: (key, trusted) => vehicles.setVehicleTrust(key, trusted),
    requestAutopilotVersion: async (key) => {
      const s = vehicles.getSession(key);
      await msHeartbeat.requestAutopilotVersion(s.identity.linkId, s.identity.systemId, s.identity.componentId);
    },
    syncTime: async (key) => {
      const s = vehicles.getSession(key);
      return msTimesync.sync(key, s.identity.linkId, s.identity.systemId, s.identity.componentId);
    },
    listAutopilotLogs: async (key) => {
      const s = vehicles.getSession(key);
      return msLogs.listLogs({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
      });
    },
    eraseAutopilotLogs: async (key) => {
      const s = vehicles.getSession(key);
      await msLogs.eraseLogs({
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
      });
    },
    downloadAutopilotLog: async (key, logId, sizeBytes) => {
      const s = vehicles.getSession(key);
      return msLogs.downloadLog({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        logId,
        sizeBytes,
      });
    },
    startUlogStream: (key) => msUlogStream.startSession(key),
    stopUlogStream: (key) => msUlogStream.stopSession(key),
    getUlogStream: (key) => msUlogStream.getSession(key),
    downloadUlogStream: (key) => msUlogStream.downloadSession(key),
    downloadFile: async (key, remotePath) => {
      const s = vehicles.getSession(key);
      return msFiles.downloadFile({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        remotePath,
      });
    },
    uploadFile: async (key, remotePath, data) => {
      const s = vehicles.getSession(key);
      return msFiles.uploadFile({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        remotePath,
        data,
      });
    },
    listDirectory: async (key, remotePath) => {
      const s = vehicles.getSession(key);
      return msFiles.listDirectory({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        remotePath,
      });
    },
    removeFile: async (key, remotePath) => {
      const s = vehicles.getSession(key);
      return msFiles.removeFile({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        remotePath,
      });
    },
    createDirectory: async (key, remotePath) => {
      const s = vehicles.getSession(key);
      return msFiles.createDirectory({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        remotePath,
      });
    },
    removeDirectory: async (key, remotePath) => {
      const s = vehicles.getSession(key);
      return msFiles.removeDirectory({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        remotePath,
      });
    },
    calcFileCrc32: async (key, remotePath) => {
      const s = vehicles.getSession(key);
      return msFiles.calcFileCrc32({
        vehicleKey: key,
        linkId: s.identity.linkId,
        targetSystem: s.identity.systemId,
        targetComponent: s.identity.componentId,
        remotePath,
      });
    },
  };

  return {
    config,
    subscribeRawFrames: (listener) => router.onRawFrame(listener),
    engine: engineApi,
    connections: connectionsApi,
    vehicles: vehiclesApi,
    inspector,
    telemetry,
    parameters,
    calibration,
    commands,
    diagnostics,
    recording,
    playback,
    missions,
    flightControl,
    inputs,
    camera,
    cameraParams: (linkId) => new CameraParamService(createCameraParamTransport(router, linkId)),
    videoStreams,
    firmwareFlash,
    installSessions,
    firmwareLibrary,
    rtkTerrain,
    xplaneHil: {
      start: (config) => xplaneHil.begin(config),
      stop: () => xplaneHil.stop(),
      stats: () => xplaneHil.stats(),
    },
    analytics,
    dialects,
    storage,
  };
}

export * from './local-server.js';
