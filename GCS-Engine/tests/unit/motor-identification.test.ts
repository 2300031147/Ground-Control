import { it, expect } from 'vitest';
import { motorLayout, identifyOutput } from '../../src/api/motor-identification.js';
const ap = {
  FRAME_CLASS: 1,
  FRAME_TYPE: 1,
  SERVO1_FUNCTION: 34,
  SERVO2_FUNCTION: 33,
  SERVO3_FUNCTION: 35,
  SERVO4_FUNCTION: 36,
};
it('maps quad test order separately from output assignment and direction', () => {
  const layout = motorLayout(false, ap);
  expect(layout.map((r) => r.test)).toEqual([1, 3, 4, 2]);
  expect(layout.map((r) => r.channel)).toEqual([2, 1, 3, 4]);
  expect(layout.map((r) => r.direction)).toEqual(['CCW', 'CCW', 'CW', 'CW']);
  expect(() => motorLayout(false, { ...ap, FRAME_TYPE: 99 })).toThrow();
  expect(() => motorLayout(false, { ...ap, SERVO4_FUNCTION: 33 })).toThrow();
});
it('uses signed PX4 KM for design direction, never guesses when absent', () => {
  const params = {
    CA_ROTOR_COUNT: 3,
    PWM_MAIN_FUNC1: 102,
    PWM_MAIN_FUNC2: 103,
    PWM_MAIN_FUNC3: 101,
    CA_ROTOR0_KM: 0.05,
    CA_ROTOR1_KM: -0.05,
  };
  expect(motorLayout(true, params).map((r) => r.direction)).toEqual(['CCW', 'CW', null]);
  expect(() => motorLayout(true, { ...params, CA_R_REV: 1 })).toThrow();
  expect(() => motorLayout(true, { ...params, PWM_AUX_FUNC2: 103 })).toThrow();
});
it('requires an isolated pulse and return, rejects duplicate samples and no response', () => {
  const data = [700, 850, 1200, 1400, 2400, 2600].map((time, i) => ({
    time,
    values: [900, i === 2 || i === 3 ? 1050 : 900],
  }));
  expect(identifyOutput(data, 1000, [3, 1])).toEqual({ channel: 1, idleUs: 900, peakUs: 1050 });
  expect(() => identifyOutput(data.slice(1), 1000, [3, 1])).toThrow();
  expect(() =>
    identifyOutput(
      data.map((d) => ({ ...d, values: [d.values[1]!, d.values[1]!] })),
      1000,
      [1, 2],
    ),
  ).toThrow();
  expect(() =>
    identifyOutput(
      data.map((d) => ({ ...d, values: [900, 900] })),
      1000,
      [1, 2],
    ),
  ).toThrow();
  expect(() => identifyOutput([...data, { time: 1050, values: [1100, 900] }], 1000, [3, 1])).toThrow();
  expect(() => identifyOutput([...data.slice(0, 3), data[2]!, ...data.slice(4)], 1000, [3, 1])).toThrow();
  data[5]!.values[1] = 1050;
  expect(() => identifyOutput(data, 1000, [3, 1])).toThrow(/idle/);
});
it.each([
  [1, 0, '2413', '--++'],
  [1, 3, '1342', '++--'],
  [2, 0, '145263', '+-+--+'],
  [2, 1, '256314', '+-+--+'],
] as const)('checks class %i type %i', (c, t, slots, spin) => {
  const rows = motorLayout(false, {
    ...ap,
    FRAME_CLASS: c,
    FRAME_TYPE: t,
    ...(c === 2 ? { SERVO5_FUNCTION: 37, SERVO6_FUNCTION: 38 } : {}),
  });
  expect(rows.map((r) => r.test).join('')).toBe(slots);
  expect(rows.map((r) => (r.direction === 'CW' ? '+' : '-')).join('')).toBe(spin);
  expect(new Set(rows.map((r) => r.position)).size).toBe(slots.length);
});
it('supports Y6 A/B/F, tri and coax layouts; missing Y6 FRAME_TYPE is rejected', () => {
  const y6 = (type: number) => ({ FRAME_CLASS: 5, FRAME_TYPE: type, SERVO1_FUNCTION: 33, SERVO2_FUNCTION: 34, SERVO3_FUNCTION: 35, SERVO4_FUNCTION: 36, SERVO5_FUNCTION: 37, SERVO6_FUNCTION: 38 });
  expect(motorLayout(false, y6(0)).map((r) => r.test)).toEqual([2, 5, 6, 4, 1, 3]);
  expect(motorLayout(false, y6(0)).map((r) => r.direction)).toEqual(['CCW', 'CW', 'CCW', 'CW', 'CW', 'CCW']);
  expect(motorLayout(false, y6(10)).map((r) => r.test)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(motorLayout(false, y6(10)).map((r) => r.direction)).toEqual(['CW', 'CCW', 'CW', 'CCW', 'CW', 'CCW']);
  const y6fRows = motorLayout(false, y6(11));
  expect(y6fRows.map((r) => r.test)).toEqual([3, 1, 5, 4, 2, 6]);
  expect(y6fRows.map((r) => r.position)).toEqual([
    'Rear top',
    'Front right top',
    'Front left top',
    'Rear bottom',
    'Front right bottom',
    'Front left bottom',
  ]);
  expect(y6fRows.map((r) => r.direction)).toEqual(['CCW', 'CCW', 'CCW', 'CW', 'CW', 'CW']);
  expect(() => motorLayout(false, { ...y6(0), FRAME_TYPE: undefined as unknown as number })).toThrow();

  const tri = { FRAME_CLASS: 7, FRAME_TYPE: 0, SERVO1_FUNCTION: 33, SERVO2_FUNCTION: 34, SERVO4_FUNCTION: 36 };
  const triRows = motorLayout(false, tri);
  expect(triRows.map((r) => [r.motor, r.test, r.direction])).toEqual([[1, 1, null], [2, 4, null], [4, 2, null]]);
  expect(new Set(triRows.map((r) => r.position)).size).toBe(3);
  expect(() => motorLayout(false, { ...tri, FRAME_TYPE: 6 })).toThrow();

  const coax = { FRAME_CLASS: 9, SERVO5_FUNCTION: 37, SERVO6_FUNCTION: 38 };
  const coaxRows = motorLayout(false, coax);
  expect(coaxRows.map((r) => [r.motor, r.channel, r.test, r.direction])).toEqual([[5, 5, 5, 'CCW'], [6, 6, 6, 'CW']]);
  expect(() => motorLayout(false, { ...coax, SERVO1_FUNCTION: 33 })).toThrow();
  expect(() => motorLayout(false, { FRAME_CLASS: 9, SERVO5_FUNCTION: 37 })).toThrow();
});
