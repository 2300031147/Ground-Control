import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  angleDelta,
  bearingDeg,
  cardinalPoint,
  elevationDeg,
  groundDistanceM,
  normalizeBearing,
  panServoUs,
  slantRangeM,
  tiltServoUs,
  trackerAim,
  validLatLon,
} from '../src/planning/trackerAim.ts';

const M_PER_DEG_LAT = 111195; // mean Earth radius 6371008.8 m * π / 180

test('normalizeBearing wraps into [0,360) and rejects non-finite', () => {
  assert.equal(normalizeBearing(370), 10);
  assert.equal(normalizeBearing(-90), 270);
  assert.equal(normalizeBearing(360), 0);
  assert.equal(normalizeBearing(NaN), 0);
});

test('angleDelta takes the short way round', () => {
  assert.equal(angleDelta(10, 350), -20);
  assert.equal(angleDelta(350, 10), 20);
  assert.equal(angleDelta(0, 180), 180);
  assert.equal(angleDelta(181, 1), 180);
  assert.equal(angleDelta(45, 45), 0);
});

test('bearingDeg: cardinal directions on the equator and meridian', () => {
  const here = { lat: 0, lon: 0 };
  assert.equal(bearingDeg(here, { lat: 0, lon: 1 }), 90); // east
  assert.equal(bearingDeg(here, { lat: 0, lon: -1 }), 270); // west
  assert.equal(bearingDeg(here, { lat: 1, lon: 0 }), 0); // north
  assert.equal(bearingDeg(here, { lat: -1, lon: 0 }), 180); // south
  assert.equal(bearingDeg(here, here), 0); // coincident
});

test('groundDistanceM matches the degree spacing of the meridian', () => {
  const d = groundDistanceM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
  assert.ok(Math.abs(d - M_PER_DEG_LAT) < 1, `expected ~${M_PER_DEG_LAT}, got ${d}`);
  const both = groundDistanceM({ lat: 10, lon: 20 }, { lat: 10, lon: 20 });
  assert.equal(both, 0);
});

test('elevationDeg: up is positive, down negative, vertical overhead is 90', () => {
  assert.ok(elevationDeg({ lat: 0, lon: 0, alt: 0 }, { lat: 1, lon: 0, alt: 100 }) > 0);
  assert.ok(elevationDeg({ lat: 0, lon: 0, alt: 100 }, { lat: 1, lon: 0, alt: 0 }) < 0);
  assert.equal(elevationDeg({ lat: 5, lon: 5, alt: 100 }, { lat: 5, lon: 5, alt: 400 }), 90);
  assert.equal(elevationDeg({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), 0);
});

test('slantRangeM combines ground and altitude by Pythagoras', () => {
  const ground = groundDistanceM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
  const slant = slantRangeM({ lat: 0, lon: 0, alt: 0 }, { lat: 1, lon: 0, alt: 500 });
  assert.ok(Math.abs(slant - Math.hypot(ground, 500)) < 1e-6);
});

test('trackerAim: NE target with altitude', () => {
  const aim = trackerAim({ lat: 0, lon: 0, alt: 0 }, { lat: 1, lon: 1, alt: 100 });
  assert.ok(Math.abs(aim.azimuthDeg - 45) < 0.01, `expected ~45, got ${aim.azimuthDeg}`);
  assert.equal(aim.cardinal, 'NE');
  assert.ok(aim.slantRangeM > aim.groundDistanceM);
});

test('cardinalPoint covers all 16 points', () => {
  assert.equal(cardinalPoint(0), 'N');
  assert.equal(cardinalPoint(11.2), 'N'); // sector edge at 11.25
  assert.equal(cardinalPoint(11.3), 'NNE');
  assert.equal(cardinalPoint(90), 'E');
  assert.equal(cardinalPoint(359), 'N');
});

test('panServoUs maps azimuth relative to tracker heading onto 1000-2000 µs', () => {
  // Facing north, target east is +90° of the ±180° span → 1750 µs.
  assert.deepEqual(panServoUs(90, { heading: 0 }), { us: 1750, clamped: false });
  assert.deepEqual(panServoUs(270, { heading: 0 }), { us: 1250, clamped: false });
  assert.deepEqual(panServoUs(0, { heading: 0 }), { us: 1500, clamped: false });
  assert.deepEqual(panServoUs(180, { heading: 0 }), { us: 2000, clamped: false });
  // Tracker heading 350, target 10 → +20° right of centre.
  assert.ok(panServoUs(10, { heading: 350 }).us > 1500);
  // Short way round: target at 170 with heading 350 is +180 (via 360), full right.
  assert.equal(panServoUs(170, { heading: 350 }).us, 2000);
});

test('panServoUs: shortest-way rotation keeps the delta inside servo travel', () => {
  // Tracker facing west, target east: exactly 180° off → endpoint, not saturated.
  assert.deepEqual(panServoUs(90, { heading: 270, clamp: true }), { us: 2000, clamped: false });
  // 135° off centre of a ±180° span.
  assert.deepEqual(panServoUs(45, { heading: 270, clamp: true }), { us: 1875, clamped: false });
});

test('tiltServoUs: −90…+90 domain spans 1000-2000, beyond saturates', () => {
  assert.equal(tiltServoUs(0).us, 1500);
  assert.equal(tiltServoUs(90).us, 2000);
  assert.equal(tiltServoUs(-90).us, 1000);
  assert.equal(tiltServoUs(45).us, 1750);
  assert.deepEqual(tiltServoUs(120, { clamp: true }), { us: 2000, clamped: true });
  assert.deepEqual(tiltServoUs(120), { us: 2000, clamped: false });
  assert.deepEqual(tiltServoUs(-120, { clamp: true }), { us: 1000, clamped: true });
});

test('validLatLon rejects junk telemetry', () => {
  assert.equal(validLatLon({ lat: 0, lon: 0 }), true);
  assert.equal(validLatLon({ lat: 91, lon: 0 }), false);
  assert.equal(validLatLon({ lat: 0, lon: 181 }), false);
  assert.equal(validLatLon({ lat: NaN, lon: 0 }), false);
  assert.equal(validLatLon(null), false);
  assert.equal(validLatLon(undefined), false);
});
