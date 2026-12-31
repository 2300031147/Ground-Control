import { normalizePlan } from './plan-compat.js';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import type { MissionPlan, MissionPlanItem } from './index.js';

const n = z.number().finite();
const lat = n.min(-90).max(90);
const lon = n.min(-180).max(180);
const alt = n.min(-1000).max(50000);
const point = z.tuple([lat,lon]);
const position = z.tuple([lat,lon,alt]);
const byte = n.int().min(0).max(255);
const rallyFrame = z.literal([0, 3, 5, 6, 10, 11]);
const rallyPoint = z.object({coordinate: position, frame: rallyFrame});
const legacyPoint = z.union([
  position.transform(coordinate => ({ coordinate, frame: 3 as const })),
  // Retain files exported by older versions of this station.
  rallyPoint.extend({frame: rallyFrame.default(3)}),
]);
const simple = z.looseObject({
  type: z.literal('SimpleItem'), autoContinue: z.boolean(), command: n.int().min(1).max(65535),
  frame: byte, params: z.tuple([n,n,n,n.nullable(),lat,lon,alt]),
});
const boundary = z.object({ inclusion: z.boolean(), version: z.literal(1).optional() });
const document = z.looseObject({
  fileType: z.literal('Plan'), version: z.literal(1),
  mission: z.looseObject({
    version: z.literal(2), plannedHomePosition: position, firmwareType: byte, vehicleType: byte,
    items: z.array(simple).max(65535),
  }),
  geoFence: z.object({
    version: z.literal(2),
    circles: z.array(boundary.extend({circle: z.object({center: point, radius: n.positive()})})),
    polygons: z.array(boundary.extend({polygon: z.array(point).min(3).max(255)})),
  }),
  rallyPoints: z.discriminatedUnion('version', [
    z.object({version: z.literal(2), points: z.array(legacyPoint)}),
    z.object({version: z.literal(3), points: z.array(rallyPoint)}),
  ]),
});

export function planItem(seq: number, command: number, latDeg: number, lonDeg: number, altM: number): MissionPlanItem {
  return { seq, command, frame: 3, current: false, autocontinue: true, param1: 0, param2: 0, param3: 0,
    param4: null, latDeg, lonDeg, altM };
}

const MISSION_FRAME_COMMANDS = new Set([
  20, 93, 112, 113, 114, 115, 177, 178, 181, 182, 183, 184, 185, 189, 203, 205, 206, 601,
]);

export function importPlan(text: string) {
  const parsed = document.parse(normalizePlan(JSON.parse(text)));
  const { items, ...settings } = parsed.mission;
  const mission: MissionPlan = { type: 'mission', items: items.map((item,seq) => {
    if ((![0,3,5,6,10,11].includes(item.frame) && !(item.frame===2 && MISSION_FRAME_COMMANDS.has(item.command)))) {
      throw new GcsError('UNSUPPORTED','Unsupported coordinate frame or jump reference');
    }
    const [param1,param2,param3,param4,x,y,h] = item.params;
    return { ...planItem(seq,item.command,x,y,h), frame:item.frame, param1,param2,param3,param4,
      autocontinue:item.autoContinue, current:seq === 0 };
  }) };
  const fence: MissionPlan = { type: 'fence', items: [] };
  function add(command: number, xy: [number,number], param1: number) {
    fence.items.push({ ...planItem(fence.items.length,command,...xy,0), frame: 0, param1, param4: 0 });
  }
  for (const {polygon,inclusion} of parsed.geoFence.polygons) {
    for (const xy of polygon) add(inclusion ? 5001 : 5002, xy, polygon.length);
  }
  for (const {circle,inclusion} of parsed.geoFence.circles) add(inclusion ? 5003 : 5004, circle.center, circle.radius);
  const rally: MissionPlan = { type:'rally', items:parsed.rallyPoints.points.map(({coordinate,frame},i) =>
    ({ ...planItem(i,5100,...coordinate), frame, param4:0 })) };
  return { settings, mission, fence, rally };
}

export function exportPlan(bundle: ReturnType<typeof importPlan>) {
  const { settings, mission, fence, rally } = bundle;
  if (mission.type !== 'mission' || fence.type !== 'fence' || rally.type !== 'rally') {
    throw new GcsError('VALIDATION_ERROR','Plan sections are mislabeled');
  }
  const polygons = [], circles = [];
  for (let i=0; i<fence.items.length;) {
    const first = fence.items[i]!;
    const { command, param1 } = first;
    if (command === 5003 || command === 5004) {
      circles.push({ version:1, inclusion:command === 5003, circle:{center:[first.latDeg,first.lonDeg],radius:param1} });
      i++;
    } else {
      if (![5001,5002].includes(command) || !Number.isInteger(param1) || param1 < 3 || param1 > 255) {
        throw new GcsError('UNSUPPORTED','Invalid or unsupported fence geometry');
      }
      const vertices = fence.items.slice(i,i+param1);
      if (vertices.length !== param1 || vertices.some(p => p.command !== command || p.param1 !== param1)) {
        throw new GcsError('VALIDATION_ERROR','Incomplete fence polygon');
      }
      polygons.push({ version:1, inclusion:command === 5001, polygon:vertices.map(p => [p.latDeg,p.lonDeg]) });
      i += param1;
    }
  }
  if (rally.items.some(p => p.command !== 5100 || !rallyFrame.safeParse(p.frame).success)) throw new GcsError('UNSUPPORTED','Invalid rally point');
  const items = mission.items.map((p,i) => ({
    type:'SimpleItem', command:p.command, autoContinue:p.autocontinue, frame:p.frame, doJumpId:i+1,
    Altitude:p.altM, params:[p.command === 177 ? p.param1 + 1 : p.param1,p.param2,p.param3,p.param4,p.latDeg,p.lonDeg,p.altM],
  }));
  const result = JSON.stringify({ fileType:'Plan', groundStation:'GCS-Engine', version:1,
    mission:{ ...settings, version:2, items }, geoFence:{version:2,polygons,circles},
    rallyPoints:{version:3, points:rally.items.map(p => ({ frame:p.frame, coordinate:[p.latDeg,p.lonDeg,p.altM] }))},
  }, null, 2);
  importPlan(result);
  return result;
}
