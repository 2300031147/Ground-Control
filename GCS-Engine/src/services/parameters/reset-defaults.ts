import type { GcsBackendApi } from '../../api/index.js';
import { GcsError, type AuthorizationContext, type VehicleKey } from '../../models/index.js';

/** MAV_CMD_PREFLIGHT_STORAGE with PARAM_RESET_FACTORY_DEFAULT: ArduPilot erases
 *  all parameters; PX4 resets configuration parameters to their defaults. */
export const RESET_PARAMETERS_COMMAND = 245;
export const RESET_PARAMETERS_ACTION = 2;
export const RESET_PARAMETERS_CONFIRMATION = 'RESET';

export type ResetParams = [number, number, number, number, number, number, number];

export function resetDefaultsParams(family: string): ResetParams | null {
  return family === 'ardupilot' || family === 'px4' ? [RESET_PARAMETERS_ACTION, 0, 0, 0, 0, 0, 0] : null;
}

export async function resetParametersToDefaults(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  confirm: string,
  auth: AuthorizationContext,
) {
  if (confirm !== RESET_PARAMETERS_CONFIRMATION) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Type ${RESET_PARAMETERS_CONFIRMATION} to confirm resetting parameters to firmware defaults.`,
    );
  }
  const vehicle = gcs.vehicles.getVehicle(vehicleKey);
  if (!vehicle.identity.trusted || vehicle.connectionStatus !== 'connected' || vehicle.armed) {
    throw new GcsError('UNAUTHORIZED', 'Parameter reset requires a trusted, connected and disarmed vehicle.');
  }
  const params = resetDefaultsParams(vehicle.identity.firmwareFamily);
  if (!params) throw new GcsError('UNSUPPORTED', 'Reset to defaults is supported only for ArduPilot and PX4 controllers.');
  const result = await gcs.commands.sendCommand(
    vehicleKey,
    { command: RESET_PARAMETERS_COMMAND, params, timeoutMs: 5000 },
    auth,
  );
  if (!result.accepted) {
    throw new GcsError('PRECONDITION_FAILED', `Controller refused the parameter reset (${result.resultName}).`);
  }
  return {
    accepted: true,
    resultName: result.resultName,
    rebootRequired: true,
    note: 'Parameters were reset to firmware defaults. Reboot the controller before editing parameters or flying.',
  };
}
