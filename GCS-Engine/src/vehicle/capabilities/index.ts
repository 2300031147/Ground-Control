export interface VehicleCapabilities {
  rawMask: number;
  missionFloat: boolean;
  paramFloat: boolean;
  missionInt: boolean;
  commandInt: boolean;
  paramUnion: boolean;
  ftp: boolean;
  setAttitudeTarget: boolean;
  setPositionTargetLocalNed: boolean;
  setPositionTargetGlobalInt: boolean;
  terrain: boolean;
  setActuatorTarget: boolean;
  flightTermination: boolean;
  compassCalibration: boolean;
  mavlink2: boolean;
  missionFence: boolean;
  missionRally: boolean;
  flightInformation: boolean;
}

export function decodeCapabilities(mask: number): VehicleCapabilities {
  return {
    rawMask: mask,
    missionFloat: (mask & 1) !== 0,
    paramFloat: (mask & 2) !== 0,
    missionInt: (mask & 4) !== 0,
    commandInt: (mask & 8) !== 0,
    paramUnion: (mask & 16) !== 0,
    ftp: (mask & 32) !== 0,
    setAttitudeTarget: (mask & 64) !== 0,
    setPositionTargetLocalNed: (mask & 128) !== 0,
    setPositionTargetGlobalInt: (mask & 256) !== 0,
    terrain: (mask & 512) !== 0,
    setActuatorTarget: (mask & 1024) !== 0,
    flightTermination: (mask & 2048) !== 0,
    compassCalibration: (mask & 4096) !== 0,
    mavlink2: (mask & 8192) !== 0,
    missionFence: (mask & 16384) !== 0,
    missionRally: (mask & 32768) !== 0,
    flightInformation: (mask & 65536) !== 0,
  };
}
