import { it, expect } from 'vitest';
import { aircraftSettings } from '../../src/api/aircraft-settings.js';
it('resolves installed legacy fields in SI units and prefers their replacements', () => {
  const p = { Q_ENABLE: 1, LIM_ROLL_CD: 4500, TRIM_ARSPD_CM: 1250, Q_WP_SPEED: 600 };
  const a = aircraftSettings('ardupilot', 1, p);
  expect(a.aircraft).toBe('vtol');
  expect(a.fields.bankLimitDeg?.value).toBe(45);
  expect(a.fields.trimAirspeedMps?.value).toBe(12.5);
  expect(a.fields.hoverCruiseMps?.value).toBe(6);
  expect(aircraftSettings('ardupilot', 1, { ...p, AIRSPEED_CRUISE: 14 }).fields.trimAirspeedMps?.parameter).toBe(
    'AIRSPEED_CRUISE',
  );
});
it('limits configuration to relevant aircraft and present fields', () => {
  const p = { VT_B_DEC_MSS: 2, FW_LND_ANG: 5, MPC_LAND_SPEED: 0.8 };
  expect(Object.keys(aircraftSettings('px4', 1, p).fields)).toEqual(['approachAngleDeg']);
  expect(Object.keys(aircraftSettings('px4', 2, p).fields)).toEqual(['touchdownSpeedMps']);
  expect(aircraftSettings('px4', 22, p).fields.transitionDecelMps2?.value).toBe(2);
  expect(() => aircraftSettings('unknown', 1, p)).toThrow();
});
