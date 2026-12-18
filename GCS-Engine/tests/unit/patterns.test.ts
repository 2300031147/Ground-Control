import { decodeGga, validateRtcm } from '../../src/services/rtk/receiver.js';
import { photoSidecars } from '../../src/services/analytics/geotag.js';
import { describe,expect,it } from 'vitest';
import { previewPattern } from '../../src/services/missions/patterns.js';

const square = [[0,0],[0,0.001],[0.001,0.001],[0.001,0]];
describe('offline geometry previews', () => {
  it('alternates survey lines and rejects crossing boundaries', () => {
    const options={kind:'survey',polygon:square,spacingM:40,headingDeg:0,altitudeM:30};
    const result=previewPattern(options);
    expect(result.legs).toHaveLength(3);
    expect(result.horizontalLegDistanceM).toBeCloseTo(333.59,1);
    expect(result.legs[0]![0]![0]).toBeCloseTo(0);
    expect(result.legs[1]![0]![0]).toBeCloseTo(0.001,6);
    expect(()=>previewPattern({...options,polygon:[square[0],square[2],square[1],square[3]]})).toThrow();
  });
  it('creates separate corridor strips, closed perimeter levels and an approach', () => {
    const corridor=previewPattern({kind:'corridor',centerline:square.slice(0,3),widthM:30,spacingM:10,altitudeM:25});
    expect(corridor.vertices).toBe(9);
    const structure=previewPattern({kind:'structure',perimeter:square,bottomM:10,topM:30,layerSpacingM:10});
    expect(structure.legs.map(l=>l[0]![2])).toEqual([10,20,30]);
    expect(structure.legs.every(l=>JSON.stringify(l[0])===JSON.stringify(l.at(-1)))).toBe(true);
    const approach=previewPattern({kind:'landing',touchdown:[0,0],headingDeg:90,approachDistanceM:500,approachHeightM:50});
    expect(approach.legs[0]![0]![1]).toBeLessThan(0);
    expect(approach.legs[0]![1]).toEqual([0,0,0]);
  });
});

it('matches UTC fixes with an explicit clock correction and leaves unmatched images untouched', () => {
  const photos = photoSidecars({
    photos:[{name:'near.jpg',utcMs:80},{name:'late.jpg',utcMs:3000}],
    fixes:[{utcMs:100,latitude:-10.5,longitude:20,altitudeMslM:-2}],offsetMs:20,maxDeltaMs:100,
  });
  expect(photos[0]?.deltaMs).toBe(0);
  expect(photos[0]?.xmp).toContain('10,30.0000000S');
  expect(photos[1]?.matched).toBe(false);
  expect(photos[1]?.xmp).toBeUndefined();
});

it('checks GGA coordinates and rejects corrupted receiver packets', () => {
  const fix = '$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47';
  expect(decodeGga(fix).latitude).toBeCloseTo(48.1173,5);
  expect(decodeGga(fix).altitudeMslM).toBe(545.4);
  expect(()=>decodeGga(fix.replace('545.4','545.5'))).toThrow(/checksum/);
  expect(()=>validateRtcm(Buffer.from('d300023ed0000000','hex'))).toThrow(/checksum/);
});
