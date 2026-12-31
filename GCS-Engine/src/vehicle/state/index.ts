import type {
  MeasurementFreshness,
  MeasurementQuality,
  MeasurementValidity,
  NormalizedMeasurement,
  VehicleKey,
} from '../../models/index.js';

export interface AttitudeValue {
  rollRad: number;
  pitchRad: number;
  yawRad: number;
  rollDeg: number;
  pitchDeg: number;
  yawDeg: number;
  rollSpeedRadS: number;
  pitchSpeedRadS: number;
  yawSpeedRadS: number;
}

export interface QuaternionValue {
  q1: number;
  q2: number;
  q3: number;
  q4: number;
}

export interface GlobalPositionValue {
  latDeg: number;
  lonDeg: number;
  altMslM: number;
  relativeAltM: number;
  vxMS: number;
  vyMS: number;
  vzMS: number;
  headingDeg: number | null;
}

export interface LocalPositionValue {
  xM: number;
  yM: number;
  zM: number;
  vxMS: number;
  vyMS: number;
  vzMS: number;
}

export interface VfrHudValue {
  airspeedMS: number;
  groundspeedMS: number;
  headingDeg: number;
  throttlePct: number;
  altM: number;
  climbMS: number;
}

export interface GpsValue {
  fixType: number;
  satellitesVisible: number | null;
  latDeg: number;
  lonDeg: number;
  altMslM: number;
  hdop: number | null;
  vdop: number | null;
  groundSpeedMS: number | null;
  cogDeg: number | null;
  hAccM: number | null;
  vAccM: number | null;
  velAccMS: number | null;
  dgpsNumCh: number | null;
  dgpsAgeS: number | null;
}

export interface ImuValue {
  accelMS2: [number, number, number];
  gyroRadS: [number, number, number];
  magGauss: [number, number, number];
  temperatureC: number | null;
  absPressureHpa: number | null;
  diffPressureHpa: number | null;
}

export interface PressureValue {
  absPressureHpa: number;
  diffPressureHpa: number | null;
  temperatureC: number | null;
}

export interface VibrationValue {
  vibrationX: number;
  vibrationY: number;
  vibrationZ: number;
  clipping0: number;
  clipping1: number;
  clipping2: number;
}

export interface EstimatorValue {
  source: 'ardupilot_ekf' | 'px4_estimator';
  flags: number;
  velRatio: number | null;
  posHorizRatio: number | null;
  posVertRatio: number | null;
  magRatio: number | null;
  haglRatio: number | null;
  tasRatio: number | null;
  posHorizAccuracyM: number | null;
  posVertAccuracyM: number | null;
}

export interface BatteryValue {
  id: number;
  voltageV: number | null;
  cellVoltagesV: number[];
  currentA: number | null;
  consumedMah: number | null;
  remainingPct: number | null;
  temperatureC: number | null;
  faultBitmask: number;
}

export interface PowerStatusValue {
  vccV: number;
  vservoV: number;
  flags: number;
}

export interface EscInfoValue {
  count: number;
  failureFlags: number|null;
  errors: number|null;
  temperatureC: number|null;
}
export interface EscChannelValue {
  index: number;
  temperatureC: number | null;
  voltageV: number | null;
  currentA: number | null;
  totalCurrentMah: number | null;
  rpm: number | null;
}

export interface RpmValue {
  rpm1: number;
  rpm2: number;
}

export interface SystemHealthValue {
  sensorsPresent: number;
  sensorsEnabled: number;
  sensorsHealth: number;
  cpuLoadPct: number;
  dropRateCommPct: number;
  errorsComm: number;
}

export interface RadioStatusValue {
  rssi: number;
  remRssi: number;
  txBufPct: number;
  noise: number;
  remNoise: number;
  rxErrors: number;
  fixed: number;
}

export interface RcChannelsValue {
  chancount: number;
  channels: number[];
  rssi: number;
}

export interface StatusTextEntry {
  severity: number;
  text: string;
  receivedAtMs: number;
}

export interface HomePositionValue {
  latDeg: number;
  lonDeg: number;
  altM: number;
}

export interface MountOrientationValue {
  rollDeg: number;
  pitchDeg: number;
  yawDeg: number;
  yawAbsoluteDeg: number | null;
}

export interface CameraInformationValue {
  vendorName: string;
  modelName: string;
  firmwareVersion: number;
  focalLengthMm: number;
  resolutionH: number;
  resolutionV: number;
  flags: number;
  definitionUri: string;
}

export interface VideoStreamValue {
  streamId: number;
  compId?: number;
  name: string;
  uri: string;
  framerate: number;
  bitrate: number;
  resolutionH: number;
  resolutionV: number;
  encoding: number;
  flags: number;
}

export interface CameraSettingsValue {
  modeId: number;
  zoomLevel: number;
  focusLevel: number;
}

export interface CameraCaptureStatusValue {
  imageStatus: number;
  videoStatus: number;
  imageIntervalS: number;
  recordingTimeMs: number;
  availableCapacityMib: number;
  imageCount: number;
}

export interface StorageInfoValue {
  storageId: number;
  name: string;
  status: number;
  totalCapacityMib: number;
  usedCapacityMib: number;
  availableCapacityMib: number;
}

export interface GimbalDeviceInfoValue {
  vendorName: string;
  modelName: string;
  customName: string;
  rollMinRad: number;
  rollMaxRad: number;
  pitchMinRad: number;
  pitchMaxRad: number;
  yawMinRad: number;
  yawMaxRad: number;
  capFlags: number;
}

export interface GimbalAttitudeValue {
  q: [number, number, number, number];
  angularVelocityX: number;
  angularVelocityY: number;
  angularVelocityZ: number;
  flags: number;
  failureFlags: number;
}

export interface AdsbVehicleValue {
  icaoAddress: number;
  callsign: string;
  latDeg: number;
  lonDeg: number;
  altitudeM: number;
  headingDeg: number;
  horVelocityMS: number;
  verVelocityMS: number;
  squawk: number;
  emitterType: number;
  tslcS: number;
  flags: number;
}

export interface TerrainReportValue {
  latDeg: number;
  lonDeg: number;
  terrainHeightM: number;
  currentHeightM: number;
  spacingM: number;
  pending: number;
  loaded: number;
}

export interface VehicleTelemetrySnapshot {
  vehicleKey: VehicleKey;
  capturedAtMs: number;
  flight: {
    armed: boolean;
    modeCode: number;
    modeName: string;
    systemStatus: number;
    landedState: number | null;
    landedReceivedAtMs?: number;
    flightDurationMs: number;
    distanceFromHomeM: number | null;
    homePosition: NormalizedMeasurement<HomePositionValue>;
    attitude: NormalizedMeasurement<AttitudeValue>;
    quaternion: NormalizedMeasurement<QuaternionValue>;
    globalPosition: NormalizedMeasurement<GlobalPositionValue>;
    localPosition: NormalizedMeasurement<LocalPositionValue>;
    vfrHud: NormalizedMeasurement<VfrHudValue>;
  };
  gps: Record<number, NormalizedMeasurement<GpsValue>>;
  imu: Record<number, NormalizedMeasurement<ImuValue>>;
  pressure: Record<number, NormalizedMeasurement<PressureValue>>;
  vibration: NormalizedMeasurement<VibrationValue>;
  estimator: NormalizedMeasurement<EstimatorValue>;
  batteries: Record<number, NormalizedMeasurement<BatteryValue>>;
  powerStatus: NormalizedMeasurement<PowerStatusValue>;
  escInfo?: Record<number, NormalizedMeasurement<EscInfoValue>>;
  escTelemetry: Record<number, NormalizedMeasurement<EscChannelValue>>;
  rpm: NormalizedMeasurement<RpmValue>;
  systemHealth: NormalizedMeasurement<SystemHealthValue>;
  radioStatus: NormalizedMeasurement<RadioStatusValue>;
  rcChannels: NormalizedMeasurement<RcChannelsValue>;
  mountOrientation: NormalizedMeasurement<MountOrientationValue>;
  cameraInformation: NormalizedMeasurement<CameraInformationValue>;
  cameraInformationByComp?: Record<number, NormalizedMeasurement<CameraInformationValue>>;
  videoStreams: Record<string, NormalizedMeasurement<VideoStreamValue>>;
  cameraSettings: NormalizedMeasurement<CameraSettingsValue>;
  cameraSettingsByComp?: Record<number, NormalizedMeasurement<CameraSettingsValue>>;
  cameraCaptureStatus: NormalizedMeasurement<CameraCaptureStatusValue>;
  cameraCaptureStatusByComp?: Record<number, NormalizedMeasurement<CameraCaptureStatusValue>>;
  storageInfo: Record<number, NormalizedMeasurement<StorageInfoValue>>;
  gimbalDeviceInfo: NormalizedMeasurement<GimbalDeviceInfoValue>;
  gimbalAttitude: NormalizedMeasurement<GimbalAttitudeValue>;
  adsbTraffic: Record<number, NormalizedMeasurement<AdsbVehicleValue>>;
  terrainReport: NormalizedMeasurement<TerrainReportValue>;
  autoTuneAck?: { receivedAtMs:number; result:number; progress:number|null };
  /** Last controller-reported MISSION_CURRENT wire sequence (firmware-specific numbering). */
  missionCurrentSeq?: number;
  missionCurrentReceivedAtMs?: number;
  recentStatusTexts: StatusTextEntry[];
}

export function computeHaversineDistanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export class VehicleStateContainer {
  public armed = false;
  public armedSinceMs: number | null = null;
  public modeCode = 0;
  public modeName = 'UNKNOWN';
  public systemStatus = 0;
  public landedState: number | null = null;
  public autoTuneAck: VehicleTelemetrySnapshot['autoTuneAck'];
  public missionCurrentSeq: number | null = null;
  public missionCurrentReceivedAtMs = 0;
  public landedReceivedAtMs=0;

  public homePosition: NormalizedMeasurement<HomePositionValue>;
  public attitude: NormalizedMeasurement<AttitudeValue>;
  public quaternion: NormalizedMeasurement<QuaternionValue>;
  public globalPosition: NormalizedMeasurement<GlobalPositionValue>;
  public localPosition: NormalizedMeasurement<LocalPositionValue>;
  public vfrHud: NormalizedMeasurement<VfrHudValue>;
  public vibration: NormalizedMeasurement<VibrationValue>;
  public estimator: NormalizedMeasurement<EstimatorValue>;
  public powerStatus: NormalizedMeasurement<PowerStatusValue>;
  public rpm: NormalizedMeasurement<RpmValue>;
  public systemHealth: NormalizedMeasurement<SystemHealthValue>;
  public radioStatus: NormalizedMeasurement<RadioStatusValue>;
  public rcChannels: NormalizedMeasurement<RcChannelsValue>;
  public mountOrientation: NormalizedMeasurement<MountOrientationValue>;
  public cameraInformation: NormalizedMeasurement<CameraInformationValue>;
  public cameraSettings: NormalizedMeasurement<CameraSettingsValue>;
  public cameraCaptureStatus: NormalizedMeasurement<CameraCaptureStatusValue>;
  public gimbalDeviceInfo: NormalizedMeasurement<GimbalDeviceInfoValue>;
  public gimbalAttitude: NormalizedMeasurement<GimbalAttitudeValue>;
  public terrainReport: NormalizedMeasurement<TerrainReportValue>;

  public readonly gps = new Map<number, NormalizedMeasurement<GpsValue>>();
  public readonly imu = new Map<number, NormalizedMeasurement<ImuValue>>();
  public readonly pressure = new Map<number, NormalizedMeasurement<PressureValue>>();
  public readonly batteries = new Map<number, NormalizedMeasurement<BatteryValue>>();
  public readonly escInfo = new Map<number, NormalizedMeasurement<EscInfoValue>>();
  public readonly escTelemetry = new Map<number, NormalizedMeasurement<EscChannelValue>>();
  public readonly cameraInformationByComp = new Map<number, NormalizedMeasurement<CameraInformationValue>>();
  public readonly cameraSettingsByComp = new Map<number, NormalizedMeasurement<CameraSettingsValue>>();
  public readonly cameraCaptureStatusByComp = new Map<number, NormalizedMeasurement<CameraCaptureStatusValue>>();
  public readonly videoStreams = new Map<string, NormalizedMeasurement<VideoStreamValue>>();
  public readonly storageInfo = new Map<number, NormalizedMeasurement<StorageInfoValue>>();
  public readonly adsbTraffic = new Map<number, NormalizedMeasurement<AdsbVehicleValue>>();
  public readonly statusTexts: StatusTextEntry[] = [];

  constructor(
    public readonly vehicleKey: VehicleKey,
    public readonly componentId: number,
    private readonly staleThresholdMs = 3000,
  ) {
    this.homePosition = this.missingMeasurement('', 'deg/m', 'estimated');
    this.attitude = this.missingMeasurement('', 'rad', 'estimated');
    this.quaternion = this.missingMeasurement('', 'unit', 'estimated');
    this.globalPosition = this.missingMeasurement('', 'deg/m/m/s', 'estimated');
    this.localPosition = this.missingMeasurement('', 'm/m/s', 'estimated');
    this.vfrHud = this.missingMeasurement('', 'm/s/deg/%', 'filtered');
    this.vibration = this.missingMeasurement('', 'm/s^2', 'filtered');
    this.estimator = this.missingMeasurement('', 'ratio', 'estimated');
    this.powerStatus = this.missingMeasurement('', 'V', 'raw');
    this.rpm = this.missingMeasurement('', 'rpm', 'raw');
    this.systemHealth = this.missingMeasurement('', 'bitmask/%', 'raw');
    this.radioStatus = this.missingMeasurement('', 'dB/count', 'raw');
    this.rcChannels = this.missingMeasurement('', 'us', 'raw');
    this.mountOrientation = this.missingMeasurement('', 'deg', 'filtered');
    this.cameraInformation = this.missingMeasurement('', 'metadata', 'raw');
    this.cameraSettings = this.missingMeasurement('', 'settings', 'raw');
    this.cameraCaptureStatus = this.missingMeasurement('', 'status', 'raw');
    this.gimbalDeviceInfo = this.missingMeasurement('', 'metadata', 'raw');
    this.gimbalAttitude = this.missingMeasurement('', 'quat,rad/s', 'estimated');
    this.terrainReport = this.missingMeasurement('', 'm', 'estimated');
  }

  missingMeasurement<T>(sourceMessage: string, units: string, quality: MeasurementQuality): NormalizedMeasurement<T> {
    return {
      vehicleKey: this.vehicleKey,
      componentId: this.componentId,
      instance: 0,
      sourceMessage,
      sourceTimestampMs: null,
      receivedAtMs: 0,
      units,
      quality,
      validity: 'missing',
      freshness: 'missing',
      value: null,
    };
  }

  makeMeasurement<T>(params: {
    instance?: number;
    sourceMessage: string;
    sourceTimestampMs: number | null;
    receivedAtMs: number;
    units: string;
    quality: MeasurementQuality;
    validity?: MeasurementValidity;
    value: T | null;
  }): NormalizedMeasurement<T> {
    const validity: MeasurementValidity = params.value === null ? 'missing' : (params.validity ?? 'valid');
    const freshness: MeasurementFreshness = validity === 'missing' ? 'missing' : 'current';
    return {
      vehicleKey: this.vehicleKey,
      componentId: this.componentId,
      instance: params.instance ?? 0,
      sourceMessage: params.sourceMessage,
      sourceTimestampMs: params.sourceTimestampMs,
      receivedAtMs: params.receivedAtMs,
      units: params.units,
      quality: params.quality,
      validity,
      freshness,
      value: params.value,
    };
  }

  private withFreshness<T>(m: NormalizedMeasurement<T>, nowMs: number): NormalizedMeasurement<T> {
    if (m.validity === 'missing' || m.receivedAtMs === 0) return m;
    const isStale = nowMs - m.receivedAtMs > this.staleThresholdMs;
    if (!isStale && m.freshness === 'current') return m;
    if (isStale && m.freshness === 'stale') return m;
    return { ...m, freshness: isStale ? 'stale' : 'current' };
  }

  addStatusText(entry: StatusTextEntry): void {
    if (this.statusTexts.length >= 200) this.statusTexts.shift();
    this.statusTexts.push(entry);
  }

  snapshot(nowMs = Date.now()): VehicleTelemetrySnapshot {
    const gPos = this.withFreshness(this.globalPosition, nowMs);
    const home = this.withFreshness(this.homePosition, nowMs);
    let distanceFromHomeM: number | null = null;
    if (gPos.value && home.value) {
      distanceFromHomeM = computeHaversineDistanceM(
        home.value.latDeg,
        home.value.lonDeg,
        gPos.value.latDeg,
        gPos.value.lonDeg,
      );
    }

    const mapRecord = <T>(m: Map<number, NormalizedMeasurement<T>>): Record<number, NormalizedMeasurement<T>> => {
      const out: Record<number, NormalizedMeasurement<T>> = {};
      for (const [k, v] of m.entries()) {
        out[k] = this.withFreshness(v, nowMs);
      }
      return out;
    };
    const mapStringRecord = <T>(m: Map<string, NormalizedMeasurement<T>>): Record<string, NormalizedMeasurement<T>> => {
      const out: Record<string, NormalizedMeasurement<T>> = {};
      for (const [k, v] of m.entries()) {
        out[k] = this.withFreshness(v, nowMs);
      }
      return out;
    };

    return {
      vehicleKey: this.vehicleKey,
      capturedAtMs: nowMs,
      flight: {
        armed: this.armed,
        modeCode: this.modeCode,
        modeName: this.modeName,
        systemStatus: this.systemStatus,
        landedState: this.landedState,
        landedReceivedAtMs: this.landedReceivedAtMs,
        flightDurationMs: this.armed && this.armedSinceMs ? nowMs - this.armedSinceMs : 0,
        distanceFromHomeM,
        homePosition: home,
        attitude: this.withFreshness(this.attitude, nowMs),
        quaternion: this.withFreshness(this.quaternion, nowMs),
        globalPosition: gPos,
        localPosition: this.withFreshness(this.localPosition, nowMs),
        vfrHud: this.withFreshness(this.vfrHud, nowMs),
      },
      gps: mapRecord(this.gps),
      imu: mapRecord(this.imu),
      pressure: mapRecord(this.pressure),
      vibration: this.withFreshness(this.vibration, nowMs),
      estimator: this.withFreshness(this.estimator, nowMs),
      batteries: mapRecord(this.batteries),
      powerStatus: this.withFreshness(this.powerStatus, nowMs),
      escInfo:mapRecord(this.escInfo),
      escTelemetry: mapRecord(this.escTelemetry),
      rpm: this.withFreshness(this.rpm, nowMs),
      systemHealth: this.withFreshness(this.systemHealth, nowMs),
      radioStatus: this.withFreshness(this.radioStatus, nowMs),
      rcChannels: this.withFreshness(this.rcChannels, nowMs),
      mountOrientation: this.withFreshness(this.mountOrientation, nowMs),
      cameraInformation: this.withFreshness(this.cameraInformation, nowMs),
      cameraInformationByComp: mapRecord(this.cameraInformationByComp),
      videoStreams: mapStringRecord(this.videoStreams),
      cameraSettings: this.withFreshness(this.cameraSettings, nowMs),
      cameraSettingsByComp: mapRecord(this.cameraSettingsByComp),
      cameraCaptureStatus: this.withFreshness(this.cameraCaptureStatus, nowMs),
      cameraCaptureStatusByComp: mapRecord(this.cameraCaptureStatusByComp),
      storageInfo: mapRecord(this.storageInfo),
      gimbalDeviceInfo: this.withFreshness(this.gimbalDeviceInfo, nowMs),
      gimbalAttitude: this.withFreshness(this.gimbalAttitude, nowMs),
      adsbTraffic: mapRecord(this.adsbTraffic),
      terrainReport: this.withFreshness(this.terrainReport, nowMs),
      autoTuneAck:this.autoTuneAck,
      ...(this.missionCurrentSeq !== null ? { missionCurrentSeq: this.missionCurrentSeq, missionCurrentReceivedAtMs: this.missionCurrentReceivedAtMs } : {}),
      recentStatusTexts: this.statusTexts.slice(-30),
    };
  }
}
