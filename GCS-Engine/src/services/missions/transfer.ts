import type { MavMissionItem } from '../../microservices/index.js';
import { GcsError } from '../../models/index.js';

// Domain plans contain executable items only. Home is a reserved wire slot on
// ArduPilot missions, never a user waypoint or a fence/rally entry.
function translate(items: MavMissionItem[], delta: 1 | -1): MavMissionItem[] {
  return items.map((item, index) => {
    const jump = item.command === 177;
    const param1 = jump ? item.param1 + delta : item.param1;
    const target = delta === 1 ? item.param1 : param1;
    if (jump && (!Number.isInteger(target) || target < 0 || target >= items.length))
      throw new GcsError('VALIDATION_ERROR', 'Jump must reference an executable mission item');
    return { ...item, seq: index + (delta === 1 ? 1 : 0), param1 };
  });
}

export function addHome(items: MavMissionItem[]): MavMissionItem[] {
  if (!items.length) return [];
  if (items.length >= 65535) throw new GcsError('VALIDATION_ERROR', 'Mission exceeds capacity including home');
  return [
    { seq: 0, command: 16, frame: 0, current: 0, autocontinue: 1,
      param1: 0, param2: 0, param3: 0, param4: 0, x: 0, y: 0, z: 0, missionType: 0 },
    ...translate(items, 1),
  ];
}

export function removeHome(items: MavMissionItem[]): MavMissionItem[] {
  if (!items.length) return [];
  if (items[0]?.seq !== 0 || items[0].command !== 16)
    throw new GcsError('PROTOCOL_ERROR', 'Expected ArduPilot home at sequence zero. Inspect the controller mission.');
  return translate(items.slice(1), -1);
}

function frame(n: number) {
  return n === 5 ? 0 : n === 6 ? 3 : n === 11 ? 10 : n;
}

function close(a: number, b: number, tolerance: number) {
  return Number.isFinite(a) && Number.isFinite(b) &&
    Math.abs(a - b) <= Math.max(tolerance, Math.abs(a) * 1.2e-7);
}

// Compare serialized values. The controller owns the current-item flag and
// may canonicalize frame aliases or omit unused fields of non-positional commands.
export function verifyItems(sent: MavMissionItem[], received: MavMissionItem[], legacy: boolean, ardupilot = false) {
  function mismatch(field: string): never {
    throw new GcsError('PROTOCOL_ERROR', 'Upload acknowledged but readback differs at ' + field +
      '. Download and inspect the plan before use.');
  }
  if (sent.length !== received.length) mismatch('item count (' + sent.length + ' sent, ' + received.length + ' returned)');
  for (const [i, a] of sent.entries()) {
    const b = received[i]!;
    const label = 'item ' + (i + 1) + ', ';
    for (const key of ['seq', 'command', 'missionType'] as const)
      if (a[key] !== b[key]) mismatch(label + key);
    // Auto-continue is meaningful only for executable commands.
    if (a.missionType === 0 && a.autocontinue !== b.autocontinue) mismatch(label + 'autocontinue');
    const position =
      ![20, 93, 112, 114, 115, 177, 178, 181, 182, 183, 184, 185, 206, 601].includes(a.command) &&
      !(a.command === 189 && a.frame === 2);
    if (position) {
      if (frame(a.frame) !== frame(b.frame)) mismatch(label + 'altitude reference');
      for (const key of ['x','y'] as const) {
        // Legacy MISSION_ITEM carries degrees in float32 instead of integer E7.
        const roundTrip = Math.round(Math.fround(a[key] / 1e7) * 1e7);
        if (Math.abs(a[key] - b[key]) > 1 && (!legacy || Math.abs(roundTrip - b[key]) > 1))
          mismatch(label + (key === 'x' ? 'latitude' : 'longitude'));
      }
      if (!close(a.z, b.z, 0.011)) mismatch(label + 'altitude');
    }
    for (const key of ['param1','param2','param3','param4'] as const) {
      // ArduPilot serializes unspecified LAND direction as clockwise (+1).
      if (ardupilot && key === 'param4' && a.command === 21 && b.param4 === 1 &&
          (Number.isNaN(a.param4) || a.param4 === 0)) continue;
      if (key === 'param4' && Number.isNaN(a[key]) && (Number.isNaN(b[key]) || b[key] === 0)) continue;
      if (!close(a[key], b[key], 1e-5)) mismatch(label + key);
    }
  }
}
