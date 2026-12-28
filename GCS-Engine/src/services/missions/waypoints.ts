import { GcsError } from '../../models/index.js';
import type { MissionPlan } from './index.js';

// Conservative limits observed on ArduPilot Copter, Plane and Rover. Never
// coerce a requested value to zero after the operator has reviewed it.
export function validateWaypointFields(plan: MissionPlan, mavType: number) {
  if (plan.type !== 'mission') return;
  const plane = [1, 19, 20, 21, 22, 23, 24].includes(mavType);
  const surfaceOrCopter = [2, 3, 4, 10, 11, 13, 14, 15, 29, 35].includes(mavType);
  if (!plane && !surfaceOrCopter) return;
  for (const p of plan.items) {
    if (p.command !== 16) continue;
    const errors: string[] = [];
    if (p.param4 != null && p.param4 !== 0) errors.push('use automatic waypoint heading');
    if (plane && p.param1 !== 0) errors.push('remove waypoint hold on Plane');
    if (!plane && (!Number.isInteger(p.param1) || p.param1 < 0 || p.param1 > 65535))
      errors.push('use a whole number of hold seconds from 0 to 65535');
    if (!plane && p.param2 !== 0) errors.push('remove the per-waypoint acceptance radius');
    if (errors.length)
      throw new GcsError(
        'VALIDATION_ERROR',
        'Waypoint ' + (p.seq + 1) + ' — ' + errors.join(', ') + '. Mission unchanged.',
      );
  }
}
