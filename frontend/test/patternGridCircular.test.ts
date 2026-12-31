import test from 'node:test';
import assert from 'node:assert/strict';
import { computePatternGrid } from '../src/planning/patternGrid.ts';

const base = {
  altitudeM: 60, spacingM: 20, headingDeg: 0, widthM: 100, bottomM: 0,
  turnaroundM: 0, triggerM: 0, structureOffsetM: 10, crossGrid: false, rotateEntry: 0,
};

test('circular shape builds a closed ring around the first point', () => {
  const overlay = computePatternGrid({ shape: 'circular', points: [[47.4, 8.5]], ...base });
  assert.ok(overlay);
  assert.equal(overlay.kind, 'circular');
  assert.equal(overlay.error, undefined);
  assert.equal(overlay.legs.length, 1);
  assert.ok(overlay.legs[0]!.length >= 10);
  assert.equal(overlay.vertices, overlay.legs[0]!.length);
  assert.ok(Math.abs(overlay.totalDistanceM - 2 * Math.PI * 100) < 1);
  for (const [lat, lon, alt] of overlay.legs[0]!) {
    assert.ok(Math.abs(lat - 47.4) < 0.002 && Math.abs(lon - 8.5) < 0.003);
    assert.equal(alt, 60);
  }
});

test('circular shape without points reports an actionable error', () => {
  const overlay = computePatternGrid({ shape: 'circular', points: [], ...base });
  assert.ok(overlay);
  assert.match(overlay.error ?? '', /centre point/);
  assert.equal(overlay.legs.length, 0);
});

test('circular direction option reverses point order (ccw vs default cw)', () => {
  const cw = computePatternGrid({ shape: 'circular', points: [[47.4, 8.5]], ...base });
  const ccw = computePatternGrid({ shape: 'circular', points: [[47.4, 8.5]], ...base, direction: 'ccw' });
  assert.ok(cw && ccw);
  const cwLeg = cw.legs[0]!;
  const ccwLeg = ccw.legs[0]!;
  assert.equal(ccwLeg.length, cwLeg.length);
  // Same circle, opposite traversal: from the shared start point, cw heads one
  // way around and ccw the other, so the second point mirrors in longitude.
  const cwSecond = cwLeg[1]!;
  const ccwSecond = ccwLeg[1]!;
  assert.ok(cwSecond[1] !== ccwSecond[1]);
  assert.ok(Math.abs((cwSecond[1] - 8.5) + (ccwSecond[1] - 8.5)) < 1e-9);
  assert.ok(Math.abs(cwSecond[0] - ccwSecond[0]) < 1e-9);
});
