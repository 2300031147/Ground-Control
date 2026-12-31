import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateHelicopterSetup } from '../src/planning/helicopterSetup.ts';
import { evaluateSubmarineSetup } from '../src/planning/submarineSetup.ts';
import { evaluateFixedWingSurfaces } from '../src/planning/fixedWingSurfaces.ts';
import { evaluateVtolSetup } from '../src/planning/vtolSetup.ts';

test('helicopter: heli frame + swash + collective checks, options gated on evidence', () => {
  const full = evaluateHelicopterSetup({
    FRAME_CLASS: 6, H_SW_TYPE: 2, H_COL_MIN: 1000, H_COL_MAX: 2000, H_TAIL_TYPE: 1,
    SERVO1_FUNCTION: 31, SERVO2_FUNCTION: 32,
  });
  assert.ok(full.checks.every((c) => c.outcome === 'pass'));
  assert.ok(full.options.every((o) => o.available));
  const empty = evaluateHelicopterSetup({});
  assert.ok(empty.checks.every((c) => c.outcome === 'unknown'));
  assert.ok(empty.options.every((o) => !o.available));
  const bad = evaluateHelicopterSetup({ FRAME_CLASS: 1, H_COL_MIN: 2000, H_COL_MAX: 1000 });
  assert.equal(bad.checks.find((c) => c.id === 'frame-is-helicopter')?.outcome, 'fail');
  assert.equal(bad.checks.find((c) => c.id === 'collective-range-ordered')?.outcome, 'fail');
});

test('submarine: duplicate thruster functions fail, missing evidence unknown', () => {
  const sub = evaluateSubmarineSetup({
    FRAME_TYPE: 1, SERVO1_FUNCTION: 33, SERVO2_FUNCTION: 33, SERVO3_FUNCTION: 34,
    BARO1_DEVID: 1, LEAK1_EN: 1, JOYSTICK_AXIS_X: 1,
  });
  assert.equal(sub.checks.find((c) => c.id === 'thruster-assignments-unique')?.outcome, 'fail');
  assert.deepEqual(sub.thrusterChannels, [1, 2, 3]);
  assert.equal(sub.checks.find((c) => c.id === 'depth-sensing-present')?.outcome, 'pass');
  const empty = evaluateSubmarineSetup({});
  assert.ok(empty.checks.every((c) => c.outcome === 'unknown'));
});

test('fixed wing: surfaces by caller-supplied names, elevon satisfies pitch/roll, travel checks', () => {
  const names = { 4: 'Aileron', 19: 'Elevator', 20: 'Rudder' };
  const fw = evaluateFixedWingSurfaces(
    {
      SERVO1_FUNCTION: 4, SERVO1_MIN: 1000, SERVO1_MAX: 2000, SERVO1_TRIM: 1500,
      SERVO2_FUNCTION: 19, SERVO2_MIN: 1000, SERVO2_MAX: 2000, SERVO2_TRIM: 1500,
      SERVO3_FUNCTION: 20, SERVO3_MIN: 2000, SERVO3_MAX: 1000, SERVO3_TRIM: 1500,
    },
    { functionNames: names },
  );
  assert.equal(fw.surfaces.length, 3);
  assert.ok(fw.issues.some((i) => i.code === 'travel-invalid'));
  assert.ok(!fw.issues.some((i) => i.code === 'no-roll-surface'));
  const elevon = evaluateFixedWingSurfaces(
    { SERVO1_FUNCTION: 77, SERVO1_MIN: 1000, SERVO1_MAX: 2000, SERVO1_TRIM: 1500 },
    { functionNames: { 77: 'ElevonLeft' } },
  );
  assert.ok(!elevon.issues.some((i) => i.code === 'no-pitch-surface'));
  const unnamed = evaluateFixedWingSurfaces({ SERVO1_FUNCTION: 4, SERVO1_MIN: 1000, SERVO1_MAX: 2000, SERVO1_TRIM: 1500 });
  assert.ok(unnamed.issues.some((i) => i.code === 'surface-name-unknown'));
  assert.equal(unnamed.surfaces[0]?.kind, 'other');
});

test('vtol: QuadPlane evidence, transition, allocation and airspeed checks', () => {
  const v = evaluateVtolSetup({ Q_ENABLE: 1, Q_TRANSITION_TIME: 5, TRIM_ARSPD_CM: 1500, CA_ROTOR_COUNT: 4 });
  assert.ok(v.checks.every((c) => c.outcome === 'pass'));
  const empty = evaluateVtolSetup({});
  assert.ok(empty.checks.every((c) => c.outcome === 'unknown'));
  const notVtol = evaluateVtolSetup({ Q_ENABLE: 0, FW_AIRSPD_TRIM: 0 });
  assert.equal(notVtol.checks.find((c) => c.id === 'vtol-evidence-present')?.outcome, 'fail');
  assert.equal(notVtol.checks.find((c) => c.id === 'airspeed-requirement-known')?.outcome, 'fail');
});
