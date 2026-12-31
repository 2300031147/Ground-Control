import { describe, expect, it } from 'vitest';
import { importPlan, exportPlan } from '../../src/services/missions/plan-file.js';
import { verifyItems } from '../../src/services/missions/transfer.js';

function basePlan(items: unknown[]) {
  return JSON.stringify({
    fileType: 'Plan',
    version: 1,
    mission: {
      version: 2,
      firmwareType: 3,
      vehicleType: 2,
      plannedHomePosition: [47.4, 8.5, 500],
      items,
    },
    geoFence: { version: 2, polygons: [], circles: [] },
    rallyPoints: { version: 2, points: [] },
  });
}

describe('QGC ComplexItem conversion and frame preservation (Tasks 065-070)', () => {
  it('converts a valid Survey ComplexItem into flat SimpleItem waypoints and remaps jumps', () => {
    const plan = basePlan([
      {
        type: 'ComplexItem',
        complexItemType: 'survey',
        doJumpId: 10,
        polygon: [
          [47.4, 8.5],
          [47.4, 8.501],
          [47.401, 8.501],
          [47.401, 8.5],
        ],
        spacingM: 40,
        headingDeg: 0,
        altitudeM: 50,
      },
      {
        type: 'SimpleItem',
        command: 177,
        frame: 2,
        autoContinue: true,
        doJumpId: 20,
        params: [10, 2, 0, 0, 0, 0, 0],
      },
    ]);
    const bundle = importPlan(plan);
    expect(bundle.mission.items.length).toBeGreaterThan(2);
    expect(bundle.mission.items[0]?.command).toBe(16);
    expect(bundle.mission.items[0]?.frame).toBe(3);
    expect(bundle.mission.items[0]?.altM).toBe(50);
    const jump = bundle.mission.items.at(-1)!;
    expect(jump.command).toBe(177);
    expect(jump.param1).toBe(0);
    expect(jump.frame).toBe(2);
    expect(importPlan(exportPlan(bundle))).toEqual(bundle);
  });

  it('converts a valid corridorScan and structureScan ComplexItem', () => {
    const corridor = importPlan(
      basePlan([
        {
          type: 'ComplexItem',
          complexItemType: 'corridorScan',
          polyline: [
            [47.4, 8.5],
            [47.401, 8.5],
          ],
          CorridorWidth: 30,
          spacing: 15,
          altitude: 40,
        },
      ]),
    );
    expect(corridor.mission.items.length).toBe(4);
    expect(corridor.mission.items.every((it) => it.command === 16 && it.altM === 40)).toBe(true);

    const structure = importPlan(
      basePlan([
        {
          type: 'ComplexItem',
          complexItemType: 'structureScan',
          structurePolygon: [
            [47.4, 8.5],
            [47.4, 8.5005],
            [47.4005, 8.5005],
            [47.4005, 8.5],
          ],
          entranceAlt: 10,
          structureHeight: 20,
          layers: 2,
        },
      ]),
    );
    expect(structure.mission.items.length).toBeGreaterThan(4);
    expect(structure.mission.items[0]?.altM).toBe(10);
    expect(structure.mission.items.at(-1)?.altM).toBe(30);
  });

  it('rejects unsupported or incomplete ComplexItems with actionable messages', () => {
    expect(() =>
      importPlan(basePlan([{ type: 'ComplexItem', complexItemType: 'fwLandingPattern' }])),
    ).toThrow(/Unsupported complex item type "fwLandingPattern"/);

    expect(() =>
      importPlan(basePlan([{ type: 'ComplexItem', complexItemType: 'survey', polygon: [[47.4, 8.5]] }])),
    ).toThrow(/cannot be converted/);

    expect(() =>
      importPlan(
        basePlan([
          {
            type: 'ComplexItem',
            complexItemType: 'structureScan',
            structurePolygon: [
              [47.4, 8.5],
              [47.4, 8.5005],
              [47.4005, 8.5],
            ],
            entranceAlt: 10,
            structureHeight: 20,
            layers: 1.5,
          },
        ]),
      ),
    ).toThrow(/cannot be converted/);
  });

  it('accepts frame 2 for mission-frame DO/CONDITION commands and preserves terrain frames 10/11', () => {
    const plan = basePlan([
      { type: 'SimpleItem', command: 16, frame: 10, autoContinue: true, params: [0, 0, 0, null, 47.4, 8.5, 40] },
      { type: 'SimpleItem', command: 16, frame: 11, autoContinue: true, params: [0, 0, 0, null, 47.41, 8.51, 45] },
      { type: 'SimpleItem', command: 183, frame: 2, autoContinue: true, params: [1, 1500, 0, 0, 0, 0, 0] },
      { type: 'SimpleItem', command: 184, frame: 2, autoContinue: true, params: [1, 1900, 2, 1, 0, 0, 0] },
      { type: 'SimpleItem', command: 181, frame: 2, autoContinue: true, params: [1, 1, 0, 0, 0, 0, 0] },
      { type: 'SimpleItem', command: 182, frame: 2, autoContinue: true, params: [1, 2, 1, 0, 0, 0, 0] },
      { type: 'SimpleItem', command: 112, frame: 2, autoContinue: true, params: [5, 0, 0, 0, 0, 0, 0] },
      { type: 'SimpleItem', command: 114, frame: 2, autoContinue: true, params: [20, 0, 0, 0, 0, 0, 0] },
      { type: 'SimpleItem', command: 115, frame: 2, autoContinue: true, params: [90, 30, 1, 0, 0, 0, 0] },
      { type: 'SimpleItem', command: 601, frame: 2, autoContinue: true, params: [7, 0, 0, 0, 0, 0, 0] },
    ]);
    const bundle = importPlan(plan);
    expect(bundle.mission.items[0]?.frame).toBe(10);
    expect(bundle.mission.items[1]?.frame).toBe(11);
    expect(bundle.mission.items.slice(2).every((it) => it.frame === 2)).toBe(true);
    expect(importPlan(exportPlan(bundle))).toEqual(bundle);

    // Non-positional DO/CONDITION readback tolerates controller-canonicalized frame/xyz.
    const sent = {
      seq: 0, frame: 2, command: 183, current: 0, autocontinue: 1, missionType: 0,
      param1: 1, param2: 1500, param3: 0, param4: 0, x: 0, y: 0, z: 0,
    };
    verifyItems([sent], [{ ...sent, frame: 0, x: 474000000 }], false);
    // CONDITION_CHANGE_ALT (113) still validates target altitude z.
    const altCmd = { ...sent, command: 113, param1: 2, param2: 0, z: 60 };
    expect(() => verifyItems([altCmd], [{ ...altCmd, z: 80 }], false)).toThrow(/altitude/);
  });
});
