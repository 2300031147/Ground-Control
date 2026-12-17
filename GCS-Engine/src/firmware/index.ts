import { ArduPilotAdapter } from './ardupilot/index.js';
import { GenericMavlinkAdapter } from './generic/index.js';
import type { FirmwareAdapter } from './interfaces/index.js';
import { PX4Adapter } from './px4/index.js';

export * from './interfaces/index.js';
export * from './ardupilot/index.js';
export * from './px4/index.js';
export * from './generic/index.js';

const ardupilot = new ArduPilotAdapter();
const px4 = new PX4Adapter();
const generic = new GenericMavlinkAdapter();

export function selectFirmwareAdapter(mavAutopilot: number): FirmwareAdapter {
  if (mavAutopilot === 3) return ardupilot; // MAV_AUTOPILOT_ARDUPILOTMEGA
  if (mavAutopilot === 12) return px4; // MAV_AUTOPILOT_PX4
  return generic;
}
