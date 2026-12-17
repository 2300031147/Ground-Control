import { MockMavlinkVehicle, type MockVehicleOptions } from '../mock-vehicle/mock-mavlink-vehicle.js';

export function createPx4Simulator(opts: Partial<MockVehicleOptions> = {}): MockMavlinkVehicle {
  return new MockMavlinkVehicle({
    sysId: opts.sysId ?? 1,
    compId: opts.compId ?? 1,
    firmware: 'px4',
    mavType: opts.mavType ?? 2,
    ...opts,
  });
}
