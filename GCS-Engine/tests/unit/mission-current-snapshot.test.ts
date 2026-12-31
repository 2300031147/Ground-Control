import { describe, expect, it } from 'vitest';
import { makeVehicleKey } from '../../src/models/index.js';
import { VehicleStateContainer } from '../../src/vehicle/index.js';

describe('MISSION_CURRENT snapshot plumbing (tasks 054/055)', () => {
  it('omits missionCurrentSeq until the controller reports one', () => {
    const state = new VehicleStateContainer(makeVehicleKey('udp-1', 1, 1), 1, 50);
    const snap = state.snapshot(1000);
    expect(snap.missionCurrentSeq).toBeUndefined();
    expect(snap.missionCurrentReceivedAtMs).toBeUndefined();
  });

  it('exposes the reported wire seq and its reception time', () => {
    const state = new VehicleStateContainer(makeVehicleKey('udp-1', 1, 1), 1, 50);
    state.missionCurrentSeq = 7;
    state.missionCurrentReceivedAtMs = 1234;
    const snap = state.snapshot(2000);
    expect(snap.missionCurrentSeq).toBe(7);
    expect(snap.missionCurrentReceivedAtMs).toBe(1234);
  });
});
