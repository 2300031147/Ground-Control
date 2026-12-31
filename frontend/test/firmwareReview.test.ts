import test from 'node:test';
import assert from 'node:assert/strict';
import { readyForInspection, currentReview, type InspectionReview } from '../src/planning/firmwareReview.ts';
const device = {
  radioAdapter: false,
  path: '/dev/ttyACM0',
  serialNumber: 'A',
  vendorId: '2dae',
  productId: '1016',
};
const ready = {
  device,
  boardId: 11,
  file: { name: 'test.apj', size: 1024 },
  sha256: 'A'.repeat(64),
  secured: true,
  connected: false,
};
test('USB firmware checks exclude radios, active links and invalid packages', () => {
  assert.ok(readyForInspection(ready));
  for (const patch of [
    { boardId: 3 },
    { device: { ...device, vendorId: '8836', productId: '1717' } },
    { device: { ...device, recoveryEligible: false } },
    { device: { ...device, radioAdapter: undefined } },
    { device: { ...device, radioAdapter: true } },
    { device: undefined },
    { connected: true },
    { secured: false },
    { file: { name: 'x.dfu', size: 123 } },
    { boardId: 0 },
    { sha256: 'x' },
  ])
    assert.equal(readyForInspection({ ...ready, ...patch }), false);
});
test('review only applies to the same USB identity before expiration', () => {
  const r: InspectionReview = {
    port: device.path,
    serial: 'A',
    vendorId: device.vendorId,
    productId: device.productId,
    ticket: 't',
    expires: 100,
    boardId: 11,
    boardRev: 3,
    imageSize: 1024,
    flashSize: 2048,
    sha256: 'A'.repeat(64),
  };
  assert.ok(currentReview(r, device, 99));
  assert.equal(currentReview(r, device, 100), false);
  for (const patch of [{ serialNumber: 'B' }, { path: 'other' }, { vendorId: 'abcd' }, { productId: '0000' }])
    assert.equal(currentReview(r, { ...device, ...patch }, 99), false);
});
