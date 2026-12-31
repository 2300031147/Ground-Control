import { describe, expect, it } from 'vitest';
import {
  parseFirmwareVersionIdentity,
  canonicalFirmwareVersion,
  exactFirmwareVersion,
  firmwareVersionCompatibleWithLimitedEvidence,
  firmwareVersionMatchLevel,
  firmwareVerificationOutcomeFor,
} from '../../src/services/firmware-flash/firmwareVersion.js';

// Shared corpus: frontend/src/planning/firmwareVersion.ts is a generated
// copy of the same implementation; test/firmwareVersionSync.test.ts in the
// frontend suite enforces byte equality, and the frontend corpus test
// asserts expectations equivalent to these.
describe('parseFirmwareVersionIdentity', () => {
  it.each([
    ['4.7.3', { series: '4.7.3', kind: 'official', exact: '4.7.3' }],
    ['v4.7.3', { series: '4.7.3', kind: 'official', exact: '4.7.3' }],
    ['4.7.3beta1', { series: '4.7.3', kind: 'beta', exact: '4.7.3-beta1', tagNumber: 1 }],
    ['4.7.3-beta10', { series: '4.7.3', kind: 'beta', exact: '4.7.3-beta10', tagNumber: 10 }],
    ['4.7.3-beta.1', { series: '4.7.3', kind: 'beta', exact: '4.7.3-beta1', tagNumber: 1 }],
    ['4.7.3-rc-2', { series: '4.7.3', kind: 'rc', exact: '4.7.3-rc2', tagNumber: 2 }],
    ['4.7.3-official', { series: '4.7.3', kind: 'official', exact: '4.7.3' }],
    ['4.3.7.6', { series: '4.3.7', kind: 'official', exact: '4.3.7.6', build: 6 }],
    ['4.2.3.6', { series: '4.2.3', kind: 'official', exact: '4.2.3.6', build: 6 }],
    ['4.2.0.6-beta1', { series: '4.2.0', kind: 'beta', exact: '4.2.0.6-beta1', build: 6, tagNumber: 1 }],
  ])('parses %s', (raw, expected) => {
    const p = parseFirmwareVersionIdentity(raw)!;
    expect(p.series).toBe(expected.series);
    expect(p.kind).toBe(expected.kind);
    expect(p.exact).toBe(expected.exact);
    expect(p.build).toBe((expected as { build?: number }).build);
    expect(p.tagNumber).toBe((expected as { tagNumber?: number }).tagNumber);
  });

  it('rejects unparseable input', () => {
    expect(parseFirmwareVersionIdentity(undefined)).toBeUndefined();
    expect(parseFirmwareVersionIdentity(null)).toBeUndefined();
    expect(parseFirmwareVersionIdentity('')).toBeUndefined();
    expect(parseFirmwareVersionIdentity('beta')).toBeUndefined();
    expect(parseFirmwareVersionIdentity('4.7')).toBeUndefined();
  });

  it('marks bare series as not explicitly tagged', () => {
    expect(parseFirmwareVersionIdentity('4.7.3')!.explicitTag).toBeUndefined();
    expect(parseFirmwareVersionIdentity('4.7.3-official')!.explicitTag).toBe(true);
    expect(parseFirmwareVersionIdentity('4.7.3-beta1')!.explicitTag).toBe(true);
  });
});

describe('canonical and exact forms', () => {
  it('canonical keeps series+kind and the build component', () => {
    expect(canonicalFirmwareVersion('4.7.3-beta1')).toBe('4.7.3-beta');
    expect(canonicalFirmwareVersion('4.2.0.6-beta1')).toBe('4.2.0.6-beta');
    expect(canonicalFirmwareVersion('4.3.7.6')).toBe('4.3.7.6');
    expect(canonicalFirmwareVersion('4.7.3')).toBe('4.7.3');
    expect(canonicalFirmwareVersion(undefined)).toBeUndefined();
  });
  it('exact keeps the full normalized tag', () => {
    expect(exactFirmwareVersion('4.7.3beta1')).toBe('4.7.3-beta1');
    expect(exactFirmwareVersion('4.7.3-official')).toBe('4.7.3');
  });
});

describe('firmwareVersionMatchLevel', () => {
  it('exact only for identical validated identity', () => {
    expect(firmwareVersionMatchLevel('4.7.3-beta1', '4.7.3-beta1')).toBe('exact');
    expect(firmwareVersionMatchLevel('4.7.3-beta1', undefined, '4.7.3-beta1')).toBe('exact');
  });
  it('numbered prereleases never cross-match', () => {
    expect(firmwareVersionMatchLevel('4.7.3-beta1', '4.7.3-beta10')).toBe('mismatch');
    expect(firmwareVersionMatchLevel('4.7.3-beta10', '4.7.3-beta1')).toBe('mismatch');
  });
  it('kind-only evidence caps at series', () => {
    expect(firmwareVersionMatchLevel('4.7.3-beta1', '4.7.3-beta')).toBe('series');
  });
  it('different series or kind mismatches', () => {
    expect(firmwareVersionMatchLevel('4.7.3', '4.7.4')).toBe('mismatch');
    expect(firmwareVersionMatchLevel('4.7.3-beta1', '4.7.3-rc1')).toBe('mismatch');
    expect(firmwareVersionMatchLevel('4.7.3', '4.7.3-beta1')).toBe('mismatch');
  });
  it('contradictory evidence sources mismatch even when one agrees', () => {
    expect(firmwareVersionMatchLevel('4.7.3-beta1', '4.7.3-beta1', '4.7.3-beta2')).toBe('mismatch');
  });
  it('missing evidence is insufficient', () => {
    expect(firmwareVersionMatchLevel('4.7.3', undefined)).toBe('insufficient');
    expect(firmwareVersionMatchLevel(undefined, '4.7.3')).toBe('insufficient');
    expect(firmwareVersionMatchLevel('4.7.3-beta1', '')).toBe('insufficient');
  });
  it('build component distinguishes legacy RadioLink packages', () => {
    expect(firmwareVersionMatchLevel('4.2.0.6-beta1', '4.2.0.6-beta1')).toBe('exact');
    expect(firmwareVersionMatchLevel('4.2.0.6-beta1', '4.2.0.5-beta1')).toBe('mismatch');
    expect(firmwareVersionMatchLevel('4.3.7.6', '4.3.7')).toBe('series');
    expect(firmwareVersionMatchLevel('4.3.7', '4.3.7.6')).toBe('mismatch');
  });
});

describe('firmwareVersionCompatibleWithLimitedEvidence', () => {
  it('tolerates missing build evidence but not positive differences', () => {
    expect(firmwareVersionCompatibleWithLimitedEvidence('4.3.7.6', '4.3.7')).toBe(true);
    expect(firmwareVersionCompatibleWithLimitedEvidence('4.3.7.6', '4.3.7.5')).toBe(false);
    expect(firmwareVersionCompatibleWithLimitedEvidence('4.3.7.6', '4.3.8')).toBe(false);
    expect(firmwareVersionCompatibleWithLimitedEvidence('4.7.3-beta1', '4.7.3')).toBe(false);
    expect(firmwareVersionCompatibleWithLimitedEvidence('4.7.3-beta1', '4.7.3-beta2')).toBe(false);
  });
});

describe('firmwareVerificationOutcomeFor', () => {
  it('maps verified/matchLevel to canonical outcomes', () => {
    expect(firmwareVerificationOutcomeFor(true, 'exact')).toBe('exact');
    expect(firmwareVerificationOutcomeFor(true, 'series')).toBe('series-only');
    expect(firmwareVerificationOutcomeFor(false, 'mismatch')).toBe('mismatch');
    expect(firmwareVerificationOutcomeFor(false, 'insufficient')).toBe('unavailable');
  });
});
