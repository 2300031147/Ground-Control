import type { GcsBackendApi } from '../../api/index.js';
import { GcsError, type AuthorizationContext, type VehicleKey } from '../../models/index.js';

/** MAVLink LOG_ERASE (message 121): ArduPilot and PX4 delete all onboard logs on receipt. */
export const ERASE_LOGS_CONFIRMATION = 'ERASE';
const VERIFY_ATTEMPTS = 4;
const VERIFY_DELAY_MS = 250;

export type EraseLogsResult = {
  requested: true;
  erased: boolean;
  remaining: number | null;
  note: string;
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function eraseAutopilotLogs(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  confirm: string,
  auth: AuthorizationContext,
): Promise<EraseLogsResult> {
  if (!auth?.authorized) {
    throw new GcsError('UNAUTHORIZED', 'Erasing onboard logs requires authorization.');
  }
  if (confirm !== ERASE_LOGS_CONFIRMATION) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Type ${ERASE_LOGS_CONFIRMATION} to confirm erasing all onboard logs.`,
    );
  }
  const vehicle = gcs.vehicles.getVehicle(vehicleKey);
  if (!vehicle.identity.trusted || vehicle.connectionStatus !== 'connected' || vehicle.armed) {
    throw new GcsError('UNAUTHORIZED', 'Erasing onboard logs requires a trusted, connected and disarmed vehicle.');
  }
  const family = vehicle.identity.firmwareFamily;
  if (family !== 'ardupilot' && family !== 'px4') {
    throw new GcsError('UNSUPPORTED', 'Erasing onboard logs is supported only for ArduPilot and PX4 controllers.');
  }
  await gcs.vehicles.eraseAutopilotLogs(vehicleKey);
  let remaining: number | null = null;
  for (let attempt = 0; attempt < VERIFY_ATTEMPTS; attempt += 1) {
    await delay(VERIFY_DELAY_MS);
    try {
      const logs = await gcs.vehicles.listAutopilotLogs(vehicleKey);
      remaining = logs.length;
      if (remaining === 0) break;
    } catch {
      // The controller may still be erasing; ask again.
    }
  }
  if (remaining === 0) {
    return { requested: true, erased: true, remaining, note: 'All onboard logs were erased.' };
  }
  if (remaining === null) {
    return {
      requested: true,
      erased: false,
      remaining,
      note: 'Erase request sent, but the controller did not return a log list. Refresh the list to confirm.',
    };
  }
  return {
    requested: true,
    erased: false,
    remaining,
    note: `The controller still lists ${remaining} log(s) after the erase request.`,
  };
}
