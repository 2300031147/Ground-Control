import { it, expect } from 'vitest';
import { addHome, removeHome, verifyItems } from '../../src/services/missions/transfer.js';

const first = {
  seq: 0, frame: 3, command: 22, current: 0, autocontinue: 1, missionType: 0,
  param1: 0, param2: 0, param3: 0, param4: NaN, x: 102345678, y: -1200123456, z: 38,
};

it('separates ArduPilot home and remaps executable jump references in both directions', () => {
  const actions = [first, {...first, seq: 1, command: 177, param1: 0, param2: 2}];
  const wire = addHome(actions);
  expect(wire.map(i => [i.seq,i.command,i.param1])).toEqual([[0,16,0],[1,22,0],[2,177,1]]);
  expect(removeHome(wire)).toEqual(actions);
  expect(addHome(removeHome(wire))).toEqual(wire);
  expect(removeHome([])).toEqual([]);
  expect(addHome([])).toEqual([]);
  expect(() => removeHome(actions)).toThrow(/home/);
  expect(() => addHome([{...first, command:177, param1:1}])).toThrow(/Jump/);
});

it('rejects lost or changed actions, accepts equivalent frames and negotiated precision only', () => {
  expect(() => verifyItems([first], [], false)).toThrow(/count/);
  for (const edit of [{command:16},{z:45},{frame:10},{y:first.y+20},{param1:1},{param4:20},{autocontinue:0}])
    expect(() => verifyItems([first], [{...first,...edit}], false)).toThrow(/readback differs/);
  verifyItems([first], [{...first,frame:6,current:1,param4:0}], false);
  const legacy = {...first, y: Math.round(Math.fround(first.y / 1e7) * 1e7)};
  verifyItems([first], [legacy], true);
  expect(() => verifyItems([first], [legacy], false)).toThrow(/longitude/);
});

it('accepts controller-owned fence flags and ArduPilot LAND direction only in context', () => {
  const fence = {...first, command:5003, frame:0, missionType:1};
  verifyItems([fence], [{...fence, autocontinue:0}], false);
  const land = {...first, command:21};
  verifyItems([land], [{...land, param4:1}], false, true);
  expect(() => verifyItems([land], [{...land, param4:1}], false, false)).toThrow(/param4/);
  expect(() => verifyItems([land], [{...land, param4:-1}], false, true)).toThrow(/param4/);
});
