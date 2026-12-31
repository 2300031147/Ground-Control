import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyCurve, gamepadSample, type Mapping, type Range } from '../src/planning/gamepad.ts';
import {
  parseJoystickProfiles,
  removeJoystickProfile,
  serializeJoystickProfiles,
  upsertJoystickProfile,
  validateJoystickMapping,
  type JoystickProfile,
} from '../src/planning/joystickProfiles.ts';

const mapping: Mapping = {
  roll: { axis: 0, reverse: false, deadband: 0.05 },
  pitch: { axis: 1, reverse: false, deadband: 0.05 },
  yaw: { axis: 2, reverse: true, deadband: 0.1 },
  throttle: { axis: 3, reverse: false, deadband: 0, curve: 2 },
  deadmanButton: 6,
};
const ranges: Range[] = [
  { min: -1, max: 1, center: 0 },
  { min: -1, max: 1, center: 0 },
  { min: -1, max: 1, center: 0 },
  { min: -1, max: 1, center: -1 },
];

describe('response curves', () => {
  it('defaults to linear and rejects out-of-range exponents', () => {
    assert.equal(applyCurve(0.5, undefined), 0.5);
    assert.equal(applyCurve(0.5, 1), 0.5);
    assert.throws(() => applyCurve(0.5, 0.1), /between 0\.3 and 3/);
    assert.throws(() => applyCurve(0.5, 4), /between 0\.3 and 3/);
  });

  it('applies sign-preserving curvature in gamepadSample', () => {
    const curved: Mapping = { ...mapping, pitch: { ...mapping.pitch, curve: 2 } };
    const pad = {
      connected: true,
      axes: [0, 0.5, 0, -1],
      buttons: Array.from({ length: 8 }, (_, i) => ({ pressed: i === 6 })),
    } as unknown as Parameters<typeof gamepadSample>[0];
    const linear = gamepadSample(pad, mapping, ranges);
    const out = gamepadSample(pad, curved, ranges);
    assert.ok(out.pitch > 0 && out.pitch < linear.pitch, `${out.pitch} < ${linear.pitch}`);
    assert.equal(out.throttle, 0);
  });
});

describe('joystick profiles and conflicts', () => {
  it('flags duplicate axes, bad deadbands, curves and deadman', () => {
    const bad: Mapping = {
      ...mapping,
      pitch: { axis: 0, reverse: false, deadband: 0.5, curve: 9 },
      deadmanButton: -1,
    };
    const errors = validateJoystickMapping(bad);
    assert.ok(errors.some((e) => e.includes('Axis 0')));
    assert.ok(errors.some((e) => e.includes('deadband')));
    assert.ok(errors.some((e) => e.includes('curve')));
    assert.ok(errors.some((e) => e.includes('Deadman')));
    assert.deepEqual(validateJoystickMapping(mapping), []);
  });

  it('round-trips profiles and rejects malformed or conflicting stored ones', () => {
    const profile: JoystickProfile = { name: 'Main', deviceId: 'pad-1', mapping };
    const text = serializeJoystickProfiles([profile]);
    assert.deepEqual(parseJoystickProfiles(text), [profile]);
    assert.deepEqual(parseJoystickProfiles('not json'), []);
    const conflicting = { ...profile, mapping: { ...mapping, roll: { ...mapping.roll, axis: 1 } } };
    assert.deepEqual(parseJoystickProfiles(JSON.stringify([conflicting])), []);
  });

  it('upserts by device+name and validates on save', () => {
    const a: JoystickProfile = { name: 'Main', deviceId: 'pad-1', mapping };
    const b: JoystickProfile = { name: 'Main', deviceId: 'pad-1', mapping: { ...mapping, deadmanButton: 7 } };
    const list = upsertJoystickProfile([a], b);
    assert.equal(list.length, 1);
    assert.equal(list[0]!.mapping.deadmanButton, 7);
    assert.deepEqual(removeJoystickProfile(list, 'pad-1', 'Main'), []);
    assert.throws(
      () => upsertJoystickProfile([], { ...a, mapping: { ...mapping, pitch: { ...mapping.pitch, axis: 0 } } }),
      /distinct axes/,
    );
  });
});

describe('button actions', () => {
  it('validation enforces deadman exclusion and critical confirmation', () => {
    const base = mapping;
    assert.deepEqual(validateJoystickMapping({ ...base, buttons: { 1: { action: 'loiter' } } }), []);
    assert.ok(validateJoystickMapping({ ...base, buttons: { 6: { action: 'loiter' } } }).length > 0);
    assert.ok(validateJoystickMapping({ ...base, buttons: { 1: { action: 'arm' } } }).length > 0);
    assert.deepEqual(validateJoystickMapping({ ...base, buttons: { 1: { action: 'arm', confirmed: true } } }), []);
    assert.ok(validateJoystickMapping({ ...base, buttons: { 1: { action: 'bogus' as never } } }).length > 0);
    // Profiles with invalid button maps are dropped on parse.
    const poisoned = serializeJoystickProfiles([
      { name: 'p', deviceId: 'd', mapping: { ...base, buttons: { 1: { action: 'bogus' as never } } } },
    ]);
    assert.deepEqual(parseJoystickProfiles(poisoned), []);
  });
});