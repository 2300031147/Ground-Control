import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CMD, getCommandMeta, isSupportedCommand, isOpaqueCommand, commandAvailability,
  validateMissionCommand, preserveMissionItem,
} from '../src/planning/missionCommands.ts';
import type { MissionItem } from '../src/planning/mission.ts';

const ctx = { firmwareFamily: 'ardupilot' as const, vehicleKind: 'copter' as const };
const wp = (over: Partial<MissionItem> = {}): MissionItem => ({
  command: 16, latDeg: 47.4, lonDeg: 8.5, altM: 50, frame: 3, param1: 0, param2: 5, param3: 0, param4: 90, ...over,
});

test('metadata table carries correct MAV_CMD ids and params', () => {
  assert.equal(getCommandMeta(16)?.name, 'NAV_WAYPOINT');
  assert.equal(getCommandMeta(CMD.CONDITION_DISTANCE)?.name, 'CONDITION_DISTANCE');
  assert.equal(getCommandMeta(113)?.name, 'CONDITION_CHANGE_ALT');
  assert.equal(getCommandMeta(CMD.DO_REPEAT_RELAY)?.id, 182);
  assert.equal(getCommandMeta(185)?.name, 'DO_FLIGHTTERMINATION');
  assert.ok(getCommandMeta(16)?.params.some((p) => p.index === 2 && p.unit === 'm'));
  assert.ok(getCommandMeta(CMD.DO_JUMP)?.params.some((p) => p.name.includes('Repeat')));
});

test('availability gates by firmware family and vehicle kind', () => {
  assert.equal(commandAvailability(CMD.DO_SET_RELAY, ctx).available, true);
  assert.equal(commandAvailability(CMD.DO_SET_RELAY, { firmwareFamily: 'px4', vehicleKind: 'copter' }).available, false);
  assert.equal(commandAvailability(CMD.NAV_VTOL_TAKEOFF, { firmwareFamily: 'px4', vehicleKind: 'copter' }).available, false);
  assert.equal(commandAvailability(CMD.NAV_VTOL_TAKEOFF, { firmwareFamily: 'px4', vehicleKind: 'vtol' }).available, true);
  assert.equal(commandAvailability(9999, ctx).available, false);
  // unknown context never falsely blocks a known command
  assert.equal(commandAvailability(CMD.DO_SET_RELAY, { firmwareFamily: 'unknown', vehicleKind: 'unknown' }).available, true);
});

test('valid waypoint passes; bad location and params fail', () => {
  assert.deepEqual(validateMissionCommand(wp(), ctx), { errors: [], warnings: [] });
  assert.ok(validateMissionCommand(wp({ latDeg: 999 }), ctx).errors.some((e) => e.code === 'invalid-latitude'));
  assert.ok(validateMissionCommand(wp({ altM: NaN }), ctx).errors.some((e) => e.code === 'invalid-altitude'));
  assert.ok(validateMissionCommand(wp({ param2: -1 }), ctx).errors.some((e) => e.code === 'param-below-min'));
  assert.ok(validateMissionCommand({ command: NaN } as MissionItem, ctx).errors.some((e) => e.code === 'missing-command'));
});

test('DO_SET_SERVO and DO_REPEAT_SERVO detect flight-critical output conflicts', () => {
  const servo: MissionItem = { command: 183, param1: 4, param2: 1500, latDeg: 0, lonDeg: 0, altM: 10 };
  const critical = { ...ctx, params: { SERVO4_FUNCTION: 33 } };
  assert.ok(validateMissionCommand(servo, critical).errors.some((e) => e.code === 'servo-flight-critical'));
  const px4Critical = { firmwareFamily: 'px4' as const, vehicleKind: 'copter' as const, params: { PWM_MAIN_FUNC1: 101 } };
  assert.ok(
    validateMissionCommand({ ...servo, param1: 1 }, px4Critical).errors.some((e) => e.code === 'servo-flight-critical'),
  );
  const safe = { ...ctx, params: { SERVO4_FUNCTION: 10 } };
  assert.ok(validateMissionCommand(servo, safe).warnings.some((e) => e.code === 'servo-override'));
  assert.ok(
    validateMissionCommand({ ...servo, command: 184 }, { ...ctx, params: {} }).warnings.some(
      (e) => e.code === 'servo-assignment-unknown',
    ),
  );
});

test('required params and loiter radius are enforced', () => {
  const turns = validateMissionCommand({ command: 18, latDeg: 0, lonDeg: 0, altM: 10, param3: 20 }, ctx);
  assert.ok(turns.errors.some((e) => e.code === 'param-required'));
  const zeroR = validateMissionCommand({ command: 17, latDeg: 0, lonDeg: 0, altM: 10, param3: 0 }, ctx);
  assert.ok(zeroR.errors.some((e) => e.code === 'radius-zero'));
  const frac = validateMissionCommand({ command: 18, latDeg: 0, lonDeg: 0, altM: 10, param1: 1.5, param3: 20 }, ctx);
  assert.ok(frac.errors.some((e) => e.code === 'param-not-integer'));
});

test('infinite jump and flight termination warn, DO_JUMP repeat range enforced', () => {
  const inf = validateMissionCommand({ command: 177, latDeg: 0, lonDeg: 0, param1: 2, param2: -1 }, ctx);
  assert.equal(inf.errors.length, 0);
  assert.ok(inf.warnings.some((w) => w.code === 'infinite-jump'));
  const bad = validateMissionCommand({ command: 177, latDeg: 0, lonDeg: 0, param1: 2, param2: -5 }, ctx);
  assert.ok(bad.errors.some((e) => e.code === 'param-below-min'));
  const term = validateMissionCommand({ command: 185, latDeg: 0, lonDeg: 0, param1: 1 }, ctx);
  assert.ok(term.warnings.some((w) => w.code === 'dangerous'));
});

test('unsupported commands are opaque and round-trip verbatim', () => {
  assert.equal(isSupportedCommand(4242), false);
  assert.equal(isOpaqueCommand(4242), true);
  assert.equal(isOpaqueCommand(16), false);
  const item: MissionItem = { command: 4242, latDeg: 1, lonDeg: 2, altM: 3, param1: 7, vendorField: { nested: [1, 2] } };
  const v = validateMissionCommand(item, ctx);
  assert.equal(v.errors.length, 0);
  assert.ok(v.warnings.some((w) => w.code === 'unsupported-opaque'));
  const copy = preserveMissionItem(item);
  assert.deepEqual(copy, item);
  assert.notEqual(copy, item);
  (copy as unknown as { vendorField: { nested: number[] } }).vendorField.nested.push(3);
  assert.deepEqual((item as unknown as { vendorField: { nested: number[] } }).vendorField.nested, [1, 2]);
});

test('location-free commands do not demand coordinates', () => {
  const r = validateMissionCommand({ command: 20, latDeg: 0, lonDeg: 0 }, ctx);
  assert.deepEqual(r.errors, []);
  const delay = validateMissionCommand({ command: 112, latDeg: 0, lonDeg: 0, param1: 5 }, ctx);
  assert.deepEqual(delay.errors, []);
});

// --- missionConditional (covered here; no separate owned test file) ---
import {
  validateConditionalItem, validateConditionalPlacement, buildExecutionSteps,
  summarizeBlocking, withConditionDelay, isBlockingCommand,
} from '../src/planning/missionConditional.ts';

test('conditional items validate their own params', () => {
  assert.deepEqual(validateConditionalItem({ command: 112, latDeg: 0, lonDeg: 0, param1: 5 }).errors, []);
  assert.ok(validateConditionalItem({ command: 112, latDeg: 0, lonDeg: 0, param1: -1 }).errors.length);
  assert.ok(validateConditionalItem({ command: 112, latDeg: 0, lonDeg: 0 }).errors.some((e) => e.code === 'param-required'));
  assert.ok(validateConditionalItem({ command: 114, latDeg: 0, lonDeg: 0, param1: -3 }).errors.length);
  assert.ok(validateConditionalItem({ command: 115, latDeg: 0, lonDeg: 0 }).errors.some((e) => e.code === 'param-required'));
  assert.ok(validateConditionalItem({ command: 115, latDeg: 0, lonDeg: 0, param1: 90, param2: -1 }).errors.length);
  assert.ok(validateConditionalItem({ command: 113, latDeg: 0, lonDeg: 0, param1: 2 }).warnings.some((w) => w.code === 'missing-target-alt'));
  assert.ok(validateConditionalItem({ command: 16, latDeg: 0, lonDeg: 0 }).warnings.some((w) => w.code === 'not-conditional'));
  assert.equal(isBlockingCommand(114), true);
  assert.equal(isBlockingCommand(16), false);
});

test('conditional placement warns before any navigation item', () => {
  const early = validateConditionalPlacement([{ command: 114, latDeg: 0, lonDeg: 0, param1: 10 }]);
  assert.equal(early.length, 1);
  assert.equal(validateConditionalPlacement([wp(), { command: 114, latDeg: 0, lonDeg: 0, param1: 10 }]).length, 0);
  assert.equal(validateConditionalPlacement([{ command: 112, latDeg: 0, lonDeg: 0, param1: 1 }]).length, 0);
});

test('execution steps mark blocking semantics and delays summarize', () => {
  const items: MissionItem[] = [wp(), { command: 112, latDeg: 0, lonDeg: 0, param1: 30 }, wp(), { command: 114, latDeg: 0, lonDeg: 0, param1: 500 }, { command: 93, latDeg: 0, lonDeg: 0, param1: 10 }];
  const steps = buildExecutionSteps(items);
  assert.deepEqual(steps.map((x) => x.blocking), [false, true, false, true, true]);
  assert.equal(steps[1]?.label, 'CONDITION_DELAY — wait 30 s');
  assert.equal(steps[1]?.kind, 'blocking-condition');
  const sum = summarizeBlocking(items);
  assert.equal(sum.totalDelayS, 40);
  assert.deepEqual(sum.distanceGatesM, [500]);
  assert.deepEqual(sum.blockingIndices, [1, 3, 4]);
  assert.throws(() => withConditionDelay({ command: 16, latDeg: 0, lonDeg: 0 }, 5), /only be edited/);
  assert.throws(() => withConditionDelay({ command: 112, latDeg: 0, lonDeg: 0 }, -1), />= 0/);
  assert.equal(withConditionDelay({ command: 112, latDeg: 0, lonDeg: 0, param1: 1 }, 9).param1, 9);
});
