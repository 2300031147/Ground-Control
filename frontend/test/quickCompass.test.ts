import test from 'node:test';
import assert from 'node:assert/strict';
import { compassFix, validPosition } from '../src/planning/quickCompass.ts';
test('quick calibration uses a valid second GPS if the first has no usable position', () => {
  const fix = { fixType: 3, latDeg: 0, lonDeg: 74 };
  assert.equal(compassFix([{ fixType: 3, latDeg: 0, lonDeg: 0 }, fix]), fix);
  assert.equal(compassFix([{ ...fix, fixType: 2 }]), undefined);
});
test('manual position accepts a zero axis but rejects missing or reserved coordinates', () => {
  assert.ok(validPosition('0', '74'));
  for (const args of [
    ['', 74],
    [0, 0],
    [91, 74],
    [10, 181],
  ])
    assert.equal(validPosition(args[0]!, args[1]!), false);
});
import { mapCentre, northCalibration } from '../src/planning/quickCompass.ts';
test('map pan and zoom preserve north calibration coordinates', () => {
  const centre = mapCentre({ lat: 0, lon: 170, zoom: 2, panOffset: { x: -64, y: 64 } });
  assert.deepEqual(centre, { latitude: 21.9430455, longitude: -167.5 });
  assert.deepEqual(northCalibration(centre), { ...centre, headingDeg: 0 });
  assert.equal(northCalibration(null), null);
  assert.equal(northCalibration({ latitude: 0, longitude: 0 }), null);
});
import { installedCompasses } from '../src/planning/quickCompass.ts';
test('ignores unused compass slots even when use flags are set', () => {
  const devices = installedCompasses({
    COMPASS_DEV_ID: { value: 42 },
    COMPASS_PRIO1_ID: { value: 42 },
    COMPASS_EXTERNAL: { value: 0 },
    COMPASS_DEV_ID2: { value: 0 },
    COMPASS_USE2: { value: 1 },
  });
  assert.deepEqual(devices, [{ number: 1, id: 42, mask: 1, primary: true, location: 'Internal', enabled: true }]);
});
import { calibrationMap } from '../src/planning/quickCompass.ts';
test('calibration ignores the default site and retains a deliberately moved map', () => {
  const site = { lat: 21.1702, lon: 72.8311, zoom: 17, panOffset: { x: 0, y: 0 }, defaultSite: true };
  const initial = mapCentre(calibrationMap(site));
  assert.deepEqual(initial, { latitude: 0, longitude: 0 });
  assert.equal(northCalibration(initial), null);
  const moved = { ...site, defaultSite: false, panOffset: { x: 15, y: 20 } };
  assert.deepEqual(mapCentre(calibrationMap(moved)), mapCentre(moved));
});
