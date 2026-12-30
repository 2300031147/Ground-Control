import test from 'node:test';
import assert from 'node:assert/strict';
import { detectTarget, px4Target, vehicleFamily } from '../src/planning/firmwareTargets.ts';
test('resolves a standard Cube target over a radio with no USB model text', () => {
  const result = detectTarget({ hardware: { apjBoardId: 1063 }, mavType: 2 });
  assert.equal(result.target!.name, 'CubeOrangePlus');
  assert.equal(result.family, 'Copter');
  assert.equal(detectTarget({ hardware: { apjBoardId: 140 } }).target!.name, 'CubeOrange');
});
test('shared hardware IDs require a model choice and contradictory IDs block', () => {
  assert.equal(detectTarget({ hardware: { apjBoardId: 9 } }).target, null);
  assert.equal(detectTarget(null, { vendorId: '1209', productId: '5741' }).target, null);
  assert.equal(
    detectTarget({ hardware: { apjBoardId: 140, vendorId: 0x2dae, productId: 0x1058 } }).conflict,
    true,
  );
  assert.equal(detectTarget(null, { vendorId: '2DAE', productId: '1058' }).target!.name, 'CubeOrangePlus');
  assert.equal(detectTarget(null).target, null);
});
test('PX4 identity uses px4BoardId and never ArduPilot catalog evidence', () => {
  const result = detectTarget({ firmwareFamily: 'px4', hardware: { px4BoardId: 50, vendorId: 0x26ac, productId: 0x0032 }, mavType: 2 });
  assert.equal(result.boardId, 50);
  assert.equal(result.target, null);
  assert.deepEqual(result.candidates, []);
  assert.equal(result.family, 'Copter');
  // A PX4 board ID that numerically collides with an ArduPilot board must
  // not resolve to that ArduPilot target.
  const colliding = detectTarget({ firmwareFamily: 'px4', hardware: { px4BoardId: 1063 } });
  assert.equal(colliding.boardId, 1063);
  assert.equal(colliding.target, null);
  // ArduPilot decoding is unchanged.
  assert.equal(detectTarget({ hardware: { apjBoardId: 1063 } }).target!.name, 'CubeOrangePlus');
});
test('PX4 selection requires an exact release asset', () => {
  const images = [{ file: 'cubepilot_cubeorangeplus_default.px4' }];
  assert.equal(px4Target('CubeOrangePlus', images), images[0]!.file);
  assert.equal(px4Target('CubeOrange', images), '');
  assert.equal(vehicleFamily(1), 'Plane');
  assert.equal(vehicleFamily(0), '');
});
test('CrossFlight must never resolve to Mini Pix via the shared board ID', () => {
  const identity = { hardware: { apjBoardId: 3 } };
  for (const device of [
    undefined,
    { vendorId: '8836', productId: '1717' },
    { friendlyName: 'CrossFlight-BL' },
    { vendorId: '1209', productId: '5741', friendlyName: 'ArduPilot minipix-v2-BL' },
  ]) {
    const result = detectTarget(identity, device);
    assert.equal(result.target, null);
    assert.deepEqual(result.candidates, []);
    assert.match(result.restriction!, /CrossFlight/);
  }
  assert.equal(detectTarget(identity, { firmwareModel: 'mini-pix' }).target?.name, 'mini-pix');
});
test('retained radio identity cannot override a different USB board', () => {
  const controller = { hardware: { apjBoardId: 1063, vendorId: 0x2dae, productId: 0x1058 } };
  const changed = detectTarget(controller, { vendorId: '2DAE', productId: '1016' });
  assert.equal(changed.conflict, true);
  assert.equal(changed.target, null);
  assert.equal(detectTarget(controller, { vendorId: '2DAE', productId: '1058' }).target!.name, 'CubeOrangePlus');
});

test('keeps traditional helicopter and airship firmware separate from multicopters', () => {
  assert.equal(vehicleFamily(4), 'Helicopter');
  assert.equal(vehicleFamily(7), 'Blimp');
  assert.equal(vehicleFamily(2), 'Copter');
});
