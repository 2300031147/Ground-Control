import test from 'node:test';
import assert from 'node:assert/strict';
import { controllers, isLive } from '../src/api/controllers.ts';

function controller(linkId: string, connectionStatus = 'connected') {
  return {
    identity: { linkId, vehicleKey: linkId + ':1:1', componentId: 1, autopilotCode: 3 },
    connectionStatus,
    heartbeatAgeMs: 20,
  };
}

test('same system ID on a new USB link replaces the disconnected session', () => {
  const old = controller('usb-old', 'disconnected');
  const next = controller('usb-new');
  assert.deepEqual(controllers({ vehicles: [old, next], activeVehicleKey: old.identity.vehicleKey }), {
    list: [next],
    key: next.identity.vehicleKey,
  });
});

test('two live links require a selection and preserve an explicit choice', () => {
  const vehicles = [controller('usb-board'), controller('radio')];
  assert.equal(controllers({ vehicles }).key, null);
  const activeVehicleKey = vehicles[1]!.identity.vehicleKey;
  assert.equal(controllers({ vehicles, activeVehicleKey }).key, activeVehicleKey);
  vehicles[1]!.heartbeatAgeMs = 4000;
  assert.equal(isLive(vehicles[1]), false);
  assert.equal(controllers({ vehicles, activeVehicleKey }).key, vehicles[0]!.identity.vehicleKey);
});
