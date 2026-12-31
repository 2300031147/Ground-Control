import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectReversibleSupport, evaluateNeutralPosition, autoIdentificationAllowed, reversibleMotorGuidance } from '../src/planning/reversibleMotors.ts';
import { evaluateMotorDirection, summarizeDirectionChecks } from '../src/planning/motorDirection.ts';
import { parseServoOutputs, validateServoOutputs } from '../src/planning/servoConfig.ts';
import {
  availableBatteryIds,
  listBatteryMonitors,
  evaluateBatteryWrites,
  resolveBatterySelection,
} from '../src/planning/multiBattery.ts';
import { detectEscProtocol, escCalibrationGuidance, isEscProcedureBlocked } from '../src/planning/escConfig.ts';

test('reversible: CA_R_REV bitmask, absence is unknown, neutral must be interior', () => {
  const s = detectReversibleSupport({ CA_R_REV: 0b0101 });
  assert.equal(s.status, 'supported');
  assert.deepEqual(s.motorIndexes, [1, 3]);
  assert.equal(detectReversibleSupport({ CA_R_REV: 0 }).status, 'not-supported');
  assert.equal(detectReversibleSupport({}).status, 'unknown');
  assert.equal(detectReversibleSupport({}, { descriptions: { ESC_CFG: 'reversible motors' } }).status, 'unknown');
  assert.equal(evaluateNeutralPosition({ minPulseUs: 1000, maxPulseUs: 2000, neutralPulseUs: 1500 }).usable, true);
  assert.equal(evaluateNeutralPosition({ minPulseUs: 1000, maxPulseUs: 2000, neutralPulseUs: 1000 }).usable, false);
  assert.equal(evaluateNeutralPosition({}).usable, false);
});

test('auto-identification blocked for reversible without neutral and when unknown', () => {
  assert.equal(autoIdentificationAllowed({ reversibleStatus: 'supported', neutralUsable: false, armed: false, operatorAuthorized: true }).allowed, false);
  assert.equal(autoIdentificationAllowed({ reversibleStatus: 'unknown', neutralUsable: true, armed: false, operatorAuthorized: true }).allowed, false);
  assert.equal(autoIdentificationAllowed({ reversibleStatus: 'not-supported', neutralUsable: false, armed: false, operatorAuthorized: true }).allowed, true);
  assert.equal(autoIdentificationAllowed({ reversibleStatus: 'not-supported', neutralUsable: false, armed: true, operatorAuthorized: true }).allowed, false);
  const g = reversibleMotorGuidance({ CA_R_REV: 0b0011, PWM_MAIN_MIN: 1000, PWM_MAIN_MAX: 2000 });
  assert.equal(g.support.status, 'supported');
  assert.deepEqual(g.support.motorIndexes, [1, 2]);
  assert.equal(g.neutral.usable, false);
  assert.equal(g.autoId.allowed, false);
  assert.ok(g.notes.length >= 2);
});

test('motor direction: commanded output alone never infers direction', () => {
  const cmd = evaluateMotorDirection({ expected: 'CW', commanded: 'CW' });
  assert.equal(cmd.measured, null);
  assert.equal(cmd.verdict, 'unknown');
  const tach = evaluateMotorDirection({ expected: 'CCW', tachometerAttached: true, tachometerRpmSigned: -800 });
  assert.equal(tach.measured, 'CCW');
  assert.equal(tach.verdict, 'match');
  const still = evaluateMotorDirection({ expected: 'CCW', tachometerAttached: true, tachometerRpmSigned: 5 });
  assert.equal(still.measured, null);
  const escNoConv = evaluateMotorDirection({ expected: 'CW', escRpmSigned: 900 });
  assert.equal(escNoConv.measured, null);
  const esc = evaluateMotorDirection({ expected: 'CW', escRpmSigned: -900, escSignConvention: 'positive-is-ccw' });
  assert.equal(esc.measured, 'CW');
  assert.equal(esc.verdict, 'match');
  const manual = evaluateMotorDirection({ expected: 'CW', manualConfirmed: 'CCW' });
  assert.equal(manual.verdict, 'mismatch');
  assert.equal(manual.manuallyConfirmed, 'CCW');
  assert.equal(summarizeDirectionChecks([cmd, tach]).allVerified, false);
});

test('servo validation: duplicates, trim and range errors', () => {
  const outputs = parseServoOutputs({
    SERVO1_FUNCTION: 33, SERVO1_MIN: 1000, SERVO1_MAX: 2000, SERVO1_TRIM: 2500,
    SERVO2_FUNCTION: 33, SERVO2_MIN: 2000, SERVO2_MAX: 1000, SERVO2_TRIM: 1500,
    SERVO3_FUNCTION: 0,
  });
  const issues = validateServoOutputs(outputs);
  assert.ok(issues.some((i) => i.code === 'duplicate-flight-critical-function'));
  assert.ok(issues.some((i) => i.code === 'trim-out-of-range'));
  assert.ok(issues.some((i) => i.code === 'range-invalid'));
  const clean = parseServoOutputs({ SERVO1_FUNCTION: 33, SERVO1_MIN: 1000, SERVO1_MAX: 2000, SERVO1_TRIM: 1500 });
  assert.deepEqual(validateServoOutputs(clean), []);
});

test('multi battery: monitors from present params, writes unsupported when absent', () => {
  const params = {
    BATT_MONITOR: 4, BATT_CAPACITY: 5000, BATT_LOW_VOLT: 14.4,
    BATT2_MONITOR: 8, BATT2_CAPACITY: 3000,
  };
  const monitors = listBatteryMonitors(params);
  assert.equal(monitors.length, 2);
  assert.equal(monitors[0]?.capacityMah, 5000);
  assert.equal(monitors[1]?.index, 2);
  assert.ok(monitors[0]!.missingCalibrationFields.length > 0);
  const writes = evaluateBatteryWrites(monitors[0]!, { BATT_CAPACITY: 6000, BATT_NOPE: 1 }, params);
  assert.equal(writes.find((w) => w.name === 'BATT_CAPACITY')?.allowed, true);
  assert.equal(writes.find((w) => w.name === 'BATT_NOPE')?.allowed, false);
  assert.deepEqual(listBatteryMonitors({}), []);
});

test('multi battery HUD selection picks the remembered battery and falls back safely', () => {
  const readings = {
    0: { voltageV: 16.1, currentA: 10, remainingPct: 80 },
    2: { voltageV: 15.8, currentA: 4, remainingPct: 62 },
  };
  assert.deepEqual(availableBatteryIds(readings), [0, 2]);
  const remembered = resolveBatterySelection(readings, 2);
  assert.equal(remembered.selectedId, 2);
  assert.equal(remembered.measurement?.voltageV, 15.8);
  const missingChoice = resolveBatterySelection(readings, 5);
  assert.equal(missingChoice.selectedId, 0);
  const onlySecondary = resolveBatterySelection({ 2: readings[2] }, null);
  assert.equal(onlySecondary.selectedId, 2);
  assert.deepEqual(resolveBatterySelection({}, 0), { ids: [], selectedId: null, measurement: null });
  assert.deepEqual(resolveBatterySelection(undefined, undefined), { ids: [], selectedId: null, measurement: null });
});

test('esc protocol from MOT_PWM_TYPE values; DShot blocks legacy calibration', () => {
  assert.equal(detectEscProtocol({ MOT_PWM_TYPE: 6 }).protocol, 'dshot');
  assert.equal(detectEscProtocol({ MOT_PWM_TYPE: 0 }).protocol, 'normal-pwm');
  assert.equal(detectEscProtocol({ MOT_PWM_TYPE: 3 }).protocol, 'brushed');
  assert.equal(detectEscProtocol({ DSHOT_CONFIG: 4 }).protocol, 'dshot');
  assert.equal(detectEscProtocol({}).protocol, 'unknown');
  assert.equal(isEscProcedureBlocked('dshot', 'legacy-pwm-endpoint-calibration'), true);
  assert.equal(isEscProcedureBlocked('normal-pwm', 'legacy-pwm-endpoint-calibration'), false);
  assert.equal(escCalibrationGuidance('unknown').legacyPwmCalibration, 'unknown');
});
