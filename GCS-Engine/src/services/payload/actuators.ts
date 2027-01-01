import type { GcsBackendApi } from '../../api/index.js';
import { selectFirmwareAdapter, WINCH_MAX_LENGTH_M, WINCH_MAX_RATE_MS } from '../../firmware/index.js';
import { GcsError, type AuthorizationContext, type VehicleKey } from '../../models/index.js';

/** MAV_CMD_DO_SET_RELAY (181): ArduPilot relays 0-5, state 0 off / 1 on / 2 toggle. */
export const RELAY_COMMAND = 181;
export const RELAY_MAX_INSTANCE = 5;
export const RELAY_STATES = { off: 0, on: 1, toggle: 2 } as const;
export type RelayState = keyof typeof RELAY_STATES;

/** MAV_CMD_DO_SET_SERVO (183): ArduPilot servo channels 1-16, PWM 800-2200 us. */
export const SERVO_COMMAND = 183;
export const SERVO_MIN_CHANNEL = 1;
export const SERVO_MAX_CHANNEL = 16;
export const SERVO_MIN_PWM = 800;
export const SERVO_MAX_PWM = 2200;

/** MAV_CMD_DO_WINCH (42600): ArduPilot winch actions 0 relax / 1 relative length (m) / 2 rate (m/s). */
export const WINCH_COMMAND = 42600;
export const WINCH_ACTIONS = { relax: 0, length: 1, rate: 2 } as const;
export type WinchAction = keyof typeof WINCH_ACTIONS;

/** MAV_CMD_DO_PARACHUTE (208): ArduPilot actions 0 disable / 1 enable / 2 release. */
export const PARACHUTE_COMMAND = 208;
export const PARACHUTE_ACTIONS = { disable: 0, enable: 1, release: 2 } as const;
export type ParachuteAction = keyof typeof PARACHUTE_ACTIONS;

/** MAV_CMD_DO_ENGINE_CONTROL (223) and MAV_CMD_DO_MOUNT_CONFIGURE (204). */
export const ENGINE_COMMAND = 223;
export const MOUNT_CONFIGURE_COMMAND = 204;

export type OutputResult = { accepted: boolean; resultName: string; note: string };

function outputParams(first: number, second: number): [number, number, number, number, number, number, number] {
  return [first, second, 0, 0, 0, 0, 0];
}

function requireSupported(gcs: GcsBackendApi, vehicleKey: VehicleKey, command: number, label: string): void {
  const vehicle = gcs.vehicles.getVehicle(vehicleKey);
  if (!vehicle.identity.trusted || vehicle.connectionStatus !== 'connected') {
    throw new GcsError('UNAUTHORIZED', `${label} requires a trusted, connected vehicle.`);
  }
  const supported = selectFirmwareAdapter(vehicle.identity.autopilotCode)
    .getCommandSpecs()
    .some((spec) => spec.command === command);
  if (!supported) throw new GcsError('UNSUPPORTED', `${label} is not supported by this firmware adapter.`);
}

export async function setRelayOutput(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  instance: number,
  state: RelayState,
  auth: AuthorizationContext,
): Promise<OutputResult> {
  if (!Number.isInteger(instance) || instance < 0 || instance > RELAY_MAX_INSTANCE) {
    throw new GcsError('VALIDATION_ERROR', `Relay instance must be an integer from 0 to ${RELAY_MAX_INSTANCE}.`);
  }
  if (!(state in RELAY_STATES)) {
    throw new GcsError('VALIDATION_ERROR', 'Relay state must be off, on or toggle.');
  }
  requireSupported(gcs, vehicleKey, RELAY_COMMAND, 'Relay control');
  const outcome = await gcs.commands.sendCommand(
    vehicleKey,
    { command: RELAY_COMMAND, params: outputParams(instance, RELAY_STATES[state]), timeoutMs: 3000 },
    auth,
  );
  return {
    accepted: outcome.accepted,
    resultName: outcome.resultName,
    note: outcome.accepted
      ? `Relay ${instance} ${state} accepted.`
      : `Relay ${instance} ${state} failed (${outcome.resultName}).`,
  };
}

export async function setServoOutput(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  channel: number,
  pwm: number,
  auth: AuthorizationContext,
): Promise<OutputResult> {
  if (!Number.isInteger(channel) || channel < SERVO_MIN_CHANNEL || channel > SERVO_MAX_CHANNEL) {
    throw new GcsError('VALIDATION_ERROR', `Servo channel must be an integer from ${SERVO_MIN_CHANNEL} to ${SERVO_MAX_CHANNEL}.`);
  }
  if (!Number.isInteger(pwm) || pwm < SERVO_MIN_PWM || pwm > SERVO_MAX_PWM) {
    throw new GcsError('VALIDATION_ERROR', `Servo PWM must be an integer from ${SERVO_MIN_PWM} to ${SERVO_MAX_PWM} us.`);
  }
  requireSupported(gcs, vehicleKey, SERVO_COMMAND, 'Servo control');
  const outcome = await gcs.commands.sendCommand(
    vehicleKey,
    { command: SERVO_COMMAND, params: outputParams(channel, pwm), timeoutMs: 3000 },
    auth,
  );
  return {
    accepted: outcome.accepted,
    resultName: outcome.resultName,
    note: outcome.accepted ? `Servo ${channel} set to ${pwm} us.` : `Servo ${channel} failed (${outcome.resultName}).`,
  };
}

export async function setWinchOutput(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  action: WinchAction,
  lengthM: number,
  rateMs: number,
  auth: AuthorizationContext,
): Promise<OutputResult> {
  if (!(action in WINCH_ACTIONS)) {
    throw new GcsError('VALIDATION_ERROR', 'Winch action must be relax, length or rate.');
  }
  if (!Number.isFinite(lengthM) || Math.abs(lengthM) > WINCH_MAX_LENGTH_M) {
    throw new GcsError('VALIDATION_ERROR', `Winch length must be between -${WINCH_MAX_LENGTH_M} and ${WINCH_MAX_LENGTH_M} m.`);
  }
  if (!Number.isFinite(rateMs) || Math.abs(rateMs) > WINCH_MAX_RATE_MS) {
    throw new GcsError('VALIDATION_ERROR', `Winch rate must be between -${WINCH_MAX_RATE_MS} and ${WINCH_MAX_RATE_MS} m/s.`);
  }
  requireSupported(gcs, vehicleKey, WINCH_COMMAND, 'Winch control');
  const outcome = await gcs.commands.sendCommand(
    vehicleKey,
    {
      command: WINCH_COMMAND,
      params: [
        0,
        WINCH_ACTIONS[action],
        action === 'length' ? lengthM : 0,
        action === 'rate' ? rateMs : 0,
        0,
        0,
        0,
      ],
      timeoutMs: 3000,
    },
    auth,
  );
  return {
    accepted: outcome.accepted,
    resultName: outcome.resultName,
    note: outcome.accepted ? `Winch ${action} accepted.` : `Winch ${action} failed (${outcome.resultName}).`,
  };
}

export async function setParachuteAction(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  action: ParachuteAction,
  confirm: string | undefined,
  auth: AuthorizationContext,
): Promise<OutputResult> {
  if (!(action in PARACHUTE_ACTIONS)) {
    throw new GcsError('VALIDATION_ERROR', 'Parachute action must be enable, disable or release.');
  }
  if (action === 'release' && confirm !== 'RELEASE') {
    throw new GcsError('VALIDATION_ERROR', 'Parachute release requires typing RELEASE to confirm.');
  }
  requireSupported(gcs, vehicleKey, PARACHUTE_COMMAND, 'Parachute control');
  const outcome = await gcs.commands.sendCommand(
    vehicleKey,
    {
      command: PARACHUTE_COMMAND,
      params: [PARACHUTE_ACTIONS[action], 0, 0, 0, 0, 0, 0],
      timeoutMs: 3000,
    },
    auth,
  );
  return {
    accepted: outcome.accepted,
    resultName: outcome.resultName,
    note: outcome.accepted ? `Parachute ${action} accepted.` : `Parachute ${action} failed (${outcome.resultName}).`,
  };
}

export async function setEngineAction(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  start: boolean,
  coldStart: boolean,
  allowWhileDisarmed: boolean,
  auth: AuthorizationContext,
): Promise<OutputResult> {
  requireSupported(gcs, vehicleKey, ENGINE_COMMAND, 'Engine control');
  const outcome = await gcs.commands.sendCommand(
    vehicleKey,
    {
      command: ENGINE_COMMAND,
      // MAV_CMD_DO_ENGINE_CONTROL: param1 start/stop, param2 cold start (choke), param3 action altitude (0 = now),
      // param4 = 1 allows a single start while disarmed even if ICE_OPTIONS bit 3 forbids it.
      params: [start ? 1 : 0, coldStart ? 1 : 0, 0, allowWhileDisarmed ? 1 : 0, 0, 0, 0],
      timeoutMs: 3000,
    },
    auth,
  );
  const verb = start ? 'start' : 'stop';
  return {
    accepted: outcome.accepted,
    resultName: outcome.resultName,
    note: outcome.accepted ? `Engine ${verb} accepted.` : `Engine ${verb} failed (${outcome.resultName}).`,
  };
}

export async function setMountConfiguration(
  gcs: GcsBackendApi,
  vehicleKey: VehicleKey,
  mode: number,
  stabilizeRoll: boolean,
  stabilizePitch: boolean,
  stabilizeYaw: boolean,
  auth: AuthorizationContext,
): Promise<OutputResult> {
  if (!Number.isInteger(mode) || mode < 0 || mode > 7) {
    throw new GcsError('VALIDATION_ERROR', 'Mount mode must be an integer from 0 to 7.');
  }
  requireSupported(gcs, vehicleKey, MOUNT_CONFIGURE_COMMAND, 'Mount configure');
  const outcome = await gcs.commands.sendCommand(
    vehicleKey,
    {
      command: MOUNT_CONFIGURE_COMMAND,
      params: [mode, stabilizeRoll ? 1 : 0, stabilizePitch ? 1 : 0, stabilizeYaw ? 1 : 0, 0, 0, 0],
      timeoutMs: 3000,
    },
    auth,
  );
  return {
    accepted: outcome.accepted,
    resultName: outcome.resultName,
    note: outcome.accepted ? `Mount mode ${mode} accepted.` : `Mount mode ${mode} failed (${outcome.resultName}).`,
  };
}
