import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describeDeviceIdentity,
  devicesSharingSerial,
  matchController,
  topologyKeyOf,
  type IdentifiableDevice,
} from '../src/planning/controllerIdentity.ts';
import { locatePostDfuSerialCandidates } from '../src/planning/betaflightStartup.ts';

const fc = (over: Partial<IdentifiableDevice> & { path: string }): IdentifiableDevice => ({
  serialNumber: 'ABC123',
  vendorId: '0483',
  productId: '5740',
  ...over,
});

test('matchController: unique serial matches across COM/tty port-number changes', () => {
  const match = matchController(
    [fc({ path: 'COM14', locationId: '1-1.2' })],
    { serialNumber: 'ABC123', vendorId: '0483', productId: '5740', locationId: '1-1.9' },
    { mode: 'same-mode' },
  );
  assert.equal(match.state, 'matched');
  if (match.state === 'matched') {
    assert.equal(match.device.path, 'COM14');
    assert.equal(match.method, 'serial');
    assert.equal(match.needsConfirmation, false);
  }
});

test('matchController: duplicate serials are ambiguous unless topology uniquely narrows', () => {
  const twins = [
    fc({ path: '/dev/ttyACM0', locationId: '1-1.2' }),
    fc({ path: '/dev/ttyACM1', locationId: '1-1.3' }),
  ];

  const ambiguous = matchController(twins, { serialNumber: 'ABC123' }, { mode: 'same-mode' });
  assert.equal(ambiguous.state, 'ambiguous');
  assert.equal(ambiguous.needsConfirmation, true);
  if (ambiguous.state === 'ambiguous') assert.equal(ambiguous.candidates.length, 2);

  const narrowed = matchController(twins, { serialNumber: 'ABC123', locationId: '1-1.3' }, { mode: 'same-mode' });
  assert.equal(narrowed.state, 'matched');
  if (narrowed.state === 'matched') {
    assert.equal(narrowed.device.path, '/dev/ttyACM1');
    assert.equal(narrowed.method, 'serial+topology');
  }
});

test('matchController: same-mode never substitutes a different controller', () => {
  const match = matchController(
    [fc({ path: 'COM9', serialNumber: 'OTHER999' })],
    { serialNumber: 'ABC123' },
    { mode: 'same-mode', allowNewDevice: true },
  );
  assert.equal(match.state, 'not-found');
  assert.equal(match.needsConfirmation, true);
});

test('matchController: re-enumeration needs topology evidence or confirmation for a changed serial', () => {
  const baseline = new Set(['BASELINE1']);
  const expected = { serialNumber: 'ABC123' };

  // Single new device with a different serial, no same-port evidence:
  // never auto-accepted on appearance/board ID alone.
  const single = matchController(
    [fc({ path: 'COM3', serialNumber: 'BASELINE1' }), fc({ path: 'COM14', serialNumber: 'NEWVCP1' })],
    expected,
    { mode: 're-enumeration', allowNewDevice: true, baselineSerials: baseline },
  );
  assert.equal(single.state, 'ambiguous');
  assert.equal(single.needsConfirmation, true);
  if (single.state === 'ambiguous') assert.equal(single.candidates[0]?.serialNumber, 'NEWVCP1');

  // Same physical USB port (exact topology) is verified hardware identity.
  const samePort = matchController(
    [fc({ path: 'COM3', serialNumber: 'BASELINE1' }), fc({ path: '/dev/ttyACM5', serialNumber: 'NEWVCP1', locationId: '1-1.3' })],
    { serialNumber: 'ABC123', locationId: '1-1.3' },
    { mode: 're-enumeration', allowNewDevice: true, baselineSerials: baseline },
  );
  assert.equal(samePort.state, 'matched');
  assert.equal(samePort.needsConfirmation, false);
  if (samePort.state === 'matched') assert.equal(samePort.method, 'new-device');

  const several = matchController(
    [fc({ path: 'COM14', serialNumber: 'NEWVCP1' }), fc({ path: 'COM15', serialNumber: 'NEWVCP2' })],
    expected,
    { mode: 're-enumeration', allowNewDevice: true, baselineSerials: baseline },
  );
  assert.equal(several.state, 'ambiguous');
  assert.equal(several.needsConfirmation, true);

  const disallowed = matchController(
    [fc({ path: 'COM14', serialNumber: 'NEWVCP1' })],
    expected,
    { mode: 're-enumeration', allowNewDevice: false, baselineSerials: baseline },
  );
  assert.equal(disallowed.state, 'not-found');
});

test('matchController: VID/PID mismatch excludes lookalikes; topology-only identity works without serial', () => {
  const wrongModel = matchController(
    [fc({ path: 'COM9', vendorId: '10c4', productId: 'ea60' })],
    { serialNumber: 'ABC123', vendorId: '0483', productId: '5740' },
    { mode: 're-enumeration', allowNewDevice: true },
  );
  assert.equal(wrongModel.state, 'not-found');

  const byTopology = matchController(
    [fc({ path: 'COM9', locationId: '1-1.2' }), fc({ path: 'COM10', locationId: '1-1.3' })],
    { locationId: '1-1.2' },
    { mode: 'same-mode' },
  );
  assert.equal(byTopology.state, 'matched');
  if (byTopology.state === 'matched') assert.equal(byTopology.method, 'topology');

  const noIdentity = matchController([fc({ path: 'COM9' })], {}, { mode: 'same-mode' });
  assert.equal(noIdentity.state, 'not-found');
  assert.equal(noIdentity.needsConfirmation, true);
});

test('topologyKeyOf, devicesSharingSerial and describeDeviceIdentity', () => {
  assert.equal(topologyKeyOf({ locationId: '1-1.2', pnpId: 'USB\\VID_0483' }), '1-1.2');
  assert.equal(topologyKeyOf({ pnpId: 'USB\\VID_0483&PID_5740\\ABC' }), 'USB\\VID_0483&PID_5740\\ABC');
  assert.equal(topologyKeyOf({}), undefined);

  const devices = [fc({ path: 'COM3' }), fc({ path: 'COM4' }), fc({ path: 'COM5', serialNumber: 'ZZZ' })];
  assert.equal(devicesSharingSerial(devices, 'abc123').length, 2);
  assert.match(describeDeviceIdentity({ ...fc({ path: 'COM3', locationId: '1-1.2' }), friendlyName: 'STM32' }), /COM3 · serial ABC123 · USB 0483:5740 · port 1-1\.2 · STM32/);
});

test('locatePostDfuSerialCandidates uses topology to disambiguate duplicate serials', () => {
  const ctx = {
    dfuSerial: 'ABC123',
    baselinePaths: [] as string[],
    previousPort: '/dev/ttyACM0',
    topologyKey: '1-1.3',
  };
  const found = locatePostDfuSerialCandidates(
    [
      { path: '/dev/ttyACM0', vendorId: '0483', productId: '5740', serialNumber: 'ABC123', locationId: '1-1.2' },
      { path: '/dev/ttyACM1', vendorId: '0483', productId: '5740', serialNumber: 'ABC123', locationId: '1-1.3' },
    ],
    ctx,
  );
  assert.equal(found.state, 'found');
  if (found.state === 'found') assert.equal(found.device.path, '/dev/ttyACM1');

  const ambiguous = locatePostDfuSerialCandidates(
    [
      { path: '/dev/ttyACM0', vendorId: '0483', productId: '5740', serialNumber: 'ABC123', locationId: '1-1.2' },
      { path: '/dev/ttyACM1', vendorId: '0483', productId: '5740', serialNumber: 'ABC123', locationId: '1-1.3' },
    ],
    { ...ctx, topologyKey: undefined },
  );
  assert.equal(ambiguous.state, 'ambiguous');
});
