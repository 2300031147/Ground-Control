import { describe, expect, it } from 'vitest';
import {
  firmwareTargetMatchLevel,
  firmwareTargetMatches,
  independentTargetEvidence,
  isAmbiguousSharedBoardId,
  radioLinkModelConsistent,
} from '../../src/services/firmware-flash/compatibility.js';

// Prompt 11: target comparison is tri-state. A missing name is 'unknown',
// never a vacuous match, and 'unknown' may bind only with independent
// hardware evidence — never on a shared board ID alone.
describe('firmwareTargetMatchLevel', () => {
  it('confirms exact normalized matches', () => {
    expect(firmwareTargetMatchLevel('Pixhawk4', 'pixhawk4')).toBe('match');
    expect(firmwareTargetMatchLevel('Holybro Pixhawk 4', 'Pixhawk4', 'Holybro')).toBe('match');
  });

  it('confirms reviewed aliases only', () => {
    expect(firmwareTargetMatchLevel('Pixhawk4', 'PX4FMUv5')).toBe('match');
    expect(firmwareTargetMatchLevel('Pixhawk6X', 'px4_fmu-v6x')).toBe('match');
    expect(firmwareTargetMatchLevel('CubeOrangePlus', 'CubeOrange+')).toBe('match');
  });

  it('reports similar-but-different models as mismatch, never substring matches', () => {
    expect(firmwareTargetMatchLevel('Pixhawk4', 'Pixhawk4Mini')).toBe('mismatch');
    expect(firmwareTargetMatchLevel('Pixhawk6C', 'Pixhawk6X')).toBe('mismatch');
    expect(firmwareTargetMatchLevel('FMUv5', 'FMUv5x')).toBe('mismatch');
  });

  it('reports any missing name as unknown, not a match', () => {
    expect(firmwareTargetMatchLevel(undefined, 'Pixhawk4')).toBe('unknown');
    expect(firmwareTargetMatchLevel('Pixhawk4', undefined)).toBe('unknown');
    expect(firmwareTargetMatchLevel(undefined, undefined)).toBe('unknown');
    expect(firmwareTargetMatchLevel('', 'Pixhawk4')).toBe('unknown');
    expect(firmwareTargetMatchLevel('  ', 'Pixhawk4')).toBe('unknown');
  });

  it('keeps the boolean helper strict: only confirmed matches are true', () => {
    expect(firmwareTargetMatches('Pixhawk4', 'PX4FMUv5')).toBe(true);
    expect(firmwareTargetMatches(undefined, 'Pixhawk4')).toBe(false);
    expect(firmwareTargetMatches('Pixhawk4', 'Pixhawk4Mini')).toBe(false);
  });
});

describe('radioLinkModelConsistent (Prompt 12)', () => {
  it('confirms identical models', () => {
    expect(radioLinkModelConsistent('CrossFlight', 'CrossFlight')).toBe('match');
    expect(radioLinkModelConsistent('CrossRace-Pro', 'CrossRace-Pro')).toBe('match');
    expect(radioLinkModelConsistent('CrossFlight-CE', 'CrossFlight-CE')).toBe('match');
  });

  it('accepts plain CrossFlight label evidence for recorded CrossFlight-CE (shared rule)', () => {
    expect(radioLinkModelConsistent('CrossFlight-CE', 'CrossFlight')).toBe('match');
  });

  it('rejects cross-model evidence on the shared board ID', () => {
    expect(radioLinkModelConsistent('CrossFlight', 'CrossFlight-CE')).toBe('mismatch');
    expect(radioLinkModelConsistent('CrossRace', 'CrossFlight')).toBe('mismatch');
    expect(radioLinkModelConsistent('CrossFlight', 'CrossRace')).toBe('mismatch');
    expect(radioLinkModelConsistent('CrossRace-Pro', 'CrossRace')).toBe('mismatch');
    expect(radioLinkModelConsistent('CrossRace', 'CrossRace-Pro')).toBe('mismatch');
  });

  it('treats conflict/mini-pix labels as contradictions and absence as unknown', () => {
    expect(radioLinkModelConsistent('CrossFlight', 'conflict')).toBe('mismatch');
    expect(radioLinkModelConsistent('CrossFlight', 'mini-pix')).toBe('mismatch');
    expect(radioLinkModelConsistent('CrossFlight', undefined)).toBe('unknown');
  });
});

describe('independentTargetEvidence', () => {
  it('accepts the image naming its own hardware', () => {
    expect(independentTargetEvidence('Pixhawk4', undefined, 50)).toBe(true);
    expect(independentTargetEvidence('MiniPix', undefined, 9)).toBe(true);
  });

  it('accepts a matching non-shared board ID when neither side names the target', () => {
    expect(independentTargetEvidence(undefined, 140, 140)).toBe(true);
    expect(independentTargetEvidence(undefined, 10, 140)).toBe(false);
    expect(independentTargetEvidence(undefined, undefined, 140)).toBe(false);
  });

  it('never accepts any ambiguous shared board ID as independent evidence (Task 011)', () => {
    for (const sharedId of [3, 9, 50, 143, 1038, 1048, 1054]) {
      expect(isAmbiguousSharedBoardId(sharedId)).toBe(true);
      expect(independentTargetEvidence(undefined, sharedId, sharedId)).toBe(false);
    }
    expect(isAmbiguousSharedBoardId(140)).toBe(false);
    // Image evidence still counts on shared IDs — the name distinguishes.
    expect(independentTargetEvidence('Crossflight', 3, 3)).toBe(true);
    expect(independentTargetEvidence('Pixhawk4', 50, 50)).toBe(true);
  });
});
