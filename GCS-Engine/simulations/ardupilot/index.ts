import { MockMavlinkVehicle, type MockVehicleOptions } from '../mock-vehicle/mock-mavlink-vehicle.js';

export function createArduPilotSimulator(opts: Partial<MockVehicleOptions> = {}): MockMavlinkVehicle {
  return new MockMavlinkVehicle({
    sysId: opts.sysId ?? 1,
    compId: opts.compId ?? 1,
    firmware: 'ardupilot',
    mavType: opts.mavType ?? 2, // COPTER
    ...opts,
  });
}
