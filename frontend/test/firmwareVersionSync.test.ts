import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseFirmwareVersionIdentity,
  canonicalFirmwareVersion,
  exactFirmwareVersion,
  firmwareVersionMatchLevel,
  firmwareVersionCompatibleWithLimitedEvidence,
} from '../src/planning/firmwareVersion.ts';
import { firmwareVersionIdentity } from '../src/planning/firmwareUpdate.ts';

function extractBlock(path: string): string {
  const text = readFileSync(new URL(path, import.meta.url), 'utf8');
  const begin = text.indexOf('// FIRMWARE_VERSION_SYNC_BEGIN');
  const end = text.indexOf('// FIRMWARE_VERSION_SYNC_END');
  assert.ok(begin >= 0 && end > begin, path + ' is missing sync markers');
  return text.slice(begin, end).trim();
}

test('frontend firmware version copy is byte-identical to the backend source', () => {
  const backend = extractBlock('../../GCS-Engine/src/services/firmware-flash/firmwareVersion.ts');
  const frontend = extractBlock('../src/planning/firmwareVersion.ts');
  assert.equal(frontend, backend);
});

test('shared corpus parses identically to the backend expectations', () => {
  const cases: [string, string, string, string][] = [
    // raw, series, kind, exact
    ['4.7.3', '4.7.3', 'official', '4.7.3'],
    ['v4.7.3', '4.7.3', 'official', '4.7.3'],
    ['4.7.3beta1', '4.7.3', 'beta', '4.7.3-beta1'],
    ['4.7.3-beta10', '4.7.3', 'beta', '4.7.3-beta10'],
    ['4.7.3-beta.1', '4.7.3', 'beta', '4.7.3-beta1'],
    ['4.7.3-rc-2', '4.7.3', 'rc', '4.7.3-rc2'],
    ['4.7.3-official', '4.7.3', 'official', '4.7.3'],
    ['4.3.7.6', '4.3.7', 'official', '4.3.7.6'],
    ['4.2.0.6-beta1', '4.2.0', 'beta', '4.2.0.6-beta1'],
  ];
  for (const [raw, series, kind, exact] of cases) {
    const p = parseFirmwareVersionIdentity(raw)!;
    assert.equal(p.series, series, raw);
    assert.equal(p.kind, kind, raw);
    assert.equal(p.exact, exact, raw);
  }
  assert.equal(parseFirmwareVersionIdentity('4.2.0.6-beta1')!.build, 6);
  assert.equal(parseFirmwareVersionIdentity('4.2.0.6-beta1')!.tagNumber, 1);
  assert.equal(parseFirmwareVersionIdentity('nope'), undefined);
  assert.equal(canonicalFirmwareVersion('4.2.0.6-beta1'), '4.2.0.6-beta');
  assert.equal(exactFirmwareVersion('4.7.3beta1'), '4.7.3-beta1');
});

test('match levels: numbered prereleases and builds never cross-match', () => {
  assert.equal(firmwareVersionMatchLevel('4.7.3-beta1', '4.7.3-beta10'), 'mismatch');
  assert.equal(firmwareVersionMatchLevel('4.7.3-beta1', '4.7.3-beta'), 'series');
  assert.equal(firmwareVersionMatchLevel('4.2.0.6-beta1', '4.2.0.5-beta1'), 'mismatch');
  assert.equal(firmwareVersionMatchLevel('4.3.7.6', '4.3.7'), 'series');
  assert.equal(firmwareVersionCompatibleWithLimitedEvidence('4.3.7.6', '4.3.7'), true);
  assert.equal(firmwareVersionCompatibleWithLimitedEvidence('4.3.7.6', '4.3.7.5'), false);
});

test('firmwareVersionIdentity delegates to the shared parser', () => {
  assert.deepEqual(firmwareVersionIdentity('4.7.3-beta1'), parseFirmwareVersionIdentity('4.7.3-beta1'));
  assert.equal(firmwareVersionIdentity(undefined), undefined);
});
