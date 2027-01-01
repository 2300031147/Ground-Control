import type { GcsBackendApi } from '../../api/index.js';
import { selectFirmwareAdapter } from '../../firmware/index.js';
import { GcsError, type AuthorizationContext, type VehicleKey } from '../../models/index.js';

/** MAV_CMD_DO_GRIPPER (211): handled by ArduPilot (AP_Gripper) and PX4 (payload_deliverer). */
export const GRIPPER_COMMAND = 211;
export const GRIPPER_MAX_INSTANCE = 6;
export const GRIPPER_ACTIONS = { release: 0, grab: 1, hold: 2 } as const;

export type GripperAction = keyof typeof GRIPPER_ACTIONS;

export type GripperResult = {
  accepted: boolean;
  resultName: string;
  note: string;
};

export type GripperParams = [number, number, number, number, number, number, number];

export function gripperParams(instance: number, action: GripperAction): GripperParams {
  return [instance, GRIPPER_ACTIONS[action], 0, 0, 0, 0, 0];
}

export async function sendGripperAction(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  instance: number,
  action: GripperAction,
  auth: AuthorizationContext,
): Promise<GripperResult> {
  if (!Number.isInteger(instance) || instance < 0 || instance > GRIPPER_MAX_INSTANCE) {
    throw new GcsError('VALIDATION_ERROR', `Gripper instance must be an integer from 0 to ${GRIPPER_MAX_INSTANCE}.`);
  }
  if (!(action in GRIPPER_ACTIONS)) {
    throw new GcsError('VALIDATION_ERROR', 'Gripper action must be release, grab or hold.');
  }
  const vehicle = gcs.vehicles.getVehicle(vehicleKey);
  if (!vehicle.identity.trusted || vehicle.connectionStatus !== 'connected') {
    throw new GcsError('UNAUTHORIZED', 'Gripper control requires a trusted, connected vehicle.');
  }
  const supported = selectFirmwareAdapter(vehicle.identity.autopilotCode)
    .getCommandSpecs()
    .some((spec) => spec.command === GRIPPER_COMMAND);
  if (!supported) {
    throw new GcsError('UNSUPPORTED', 'Gripper control is not supported by this firmware adapter.');
  }
  const outcome = await gcs.commands.sendCommand(
    vehicleKey,
    { command: GRIPPER_COMMAND, params: gripperParams(instance, action), timeoutMs: 3000 },
    auth,
  );
  const target = instance === 0 ? 'all grippers' : `gripper ${instance}`;
  return {
    accepted: outcome.accepted,
    resultName: outcome.resultName,
    note: outcome.accepted
      ? `Gripper ${action} accepted for ${target}. Acceptance does not confirm physical movement.`
      : `Gripper ${action} failed for ${target} (${outcome.resultName}).`,
  };
}
