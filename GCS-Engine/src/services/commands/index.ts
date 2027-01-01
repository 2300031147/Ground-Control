import { z } from 'zod';
import type { ManagedService, TypedEventBus } from '../../core/index.js';
import type { CommandMicroservice } from '../../microservices/index.js';
import {
  GcsError,
  type AuthorizationContext,
  type ServiceHealth,
  type VehicleKey,
} from '../../models/index.js';
import type { SecurityManager } from '../../security/index.js';
import type { AuditLogRecord, StorageRepositories } from '../../storage/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';
import { selectFirmwareAdapter } from '../../firmware/index.js';

export type CommandClassification = 'read_only' | 'state_changing' | 'flight_control';

export interface CommandRequest {
  command: number;
  params?: [number?, number?, number?, number?, number?, number?, number?];
  useInt?: boolean;
  frame?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface CommandOutcome {
  txId: string;
  vehicleKey: VehicleKey;
  command: number;
  classification: CommandClassification;
  accepted: boolean;
  resultCode: number;
  resultName: string;
  message: string;
}

const READ_ONLY_COMMANDS = new Set<number>([
  510, // MAV_CMD_GET_MESSAGE_INTERVAL
  512, // MAV_CMD_REQUEST_MESSAGE
  520, // MAV_CMD_REQUEST_AUTOPILOT_CAPABILITIES
  521, // MAV_CMD_REQUEST_CAMERA_INFORMATION
]);

const ALLOWED_STATE_CHANGING_COMMANDS = new Set<number>([
  176, // MAV_CMD_DO_SET_MODE
  241, // MAV_CMD_PREFLIGHT_CALIBRATION
  500, // MAV_CMD_START_RX_PAIR
  245, // MAV_CMD_PREFLIGHT_STORAGE
  246, // MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN
  511, // MAV_CMD_SET_MESSAGE_INTERVAL
  42424, // MAV_CMD_DO_START_MAG_CAL
  42425, // MAV_CMD_DO_ACCEPT_MAG_CAL
  42426, // MAV_CMD_DO_CANCEL_MAG_CAL
  42429, // MAV_CMD_ACCELCAL_VEHICLE_POS
]);

const FLIGHT_CONTROL_COMMANDS = new Set<number>([
  400, // MAV_CMD_COMPONENT_ARM_DISARM
  21, // MAV_CMD_NAV_LAND
  22, // MAV_CMD_NAV_TAKEOFF
  20, // MAV_CMD_NAV_RETURN_TO_LAUNCH
  185, // MAV_CMD_DO_FLIGHTTERMINATION
  192, // MAV_CMD_DO_REPOSITION
  193, // MAV_CMD_DO_PAUSE_CONTINUE
  300, // MAV_CMD_MISSION_START
]);

const CommandRequestSchema = z.object({
  command: z.number().int().min(1).max(65535),
  params: z.array(z.number().finite().optional()).max(7).optional(),
  useInt: z.boolean().optional(),
  frame: z.number().int().min(0).max(255).optional(),
  timeoutMs: z.number().int().min(100).max(30000).optional(),
});

export class CommandService implements ManagedService {
  public readonly name = 'svc-commands';

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly msCommands: CommandMicroservice,
    private readonly security: SecurityManager,
    private readonly repos: StorageRepositories,
    private readonly eventBus: TypedEventBus,
  ) {}

  classifyCommand(command: number, autopilotCode?: number): CommandClassification {
    if (READ_ONLY_COMMANDS.has(command)) return 'read_only';
    if (FLIGHT_CONTROL_COMMANDS.has(command)) return 'flight_control';
    if (ALLOWED_STATE_CHANGING_COMMANDS.has(command)) return 'state_changing';
    if (autopilotCode !== undefined) {
      const adapter = selectFirmwareAdapter(autopilotCode);
      const spec = adapter.getBootloaderUpdateSpec();
      if (spec.supported && spec.command === command) return 'state_changing';
      if (adapter.getCommandSpecs().some((declared) => declared.command === command)) return 'state_changing';
    }
    throw new GcsError('UNSUPPORTED', `Command ${command} is not in the permitted command policy`);
  }

  async sendCommand(
    vehicleKey: VehicleKey,
    req: CommandRequest,
    auth?: AuthorizationContext,
  ): Promise<CommandOutcome> {
    const parsed = CommandRequestSchema.safeParse(req);
    if (!parsed.success) {
      throw new GcsError('VALIDATION_ERROR', `Invalid command request: ${parsed.error.message}`);
    }

    const session = this.vehicles.getSession(vehicleKey);
    const classification = this.classifyCommand(req.command, session.identity.autopilotCode);
    const bootloaderUpdate = selectFirmwareAdapter(session.identity.autopilotCode).getBootloaderUpdateSpec();
    const declaredBootloaderUpdate = bootloaderUpdate.supported && bootloaderUpdate.command === req.command;

    if (classification !== 'read_only') {
      if (!(req.command === 400 && req.params?.[0] === 0)) this.security.assertBenchIdle(vehicleKey);
      this.security.assertAuthorized(auth, `command:${req.command}`, vehicleKey);
    }

    if (req.command === 241 && (req.params?.[5] === 1 || req.params?.[6] === 1)) {
      throw new GcsError('UNAUTHORIZED', 'Output calibration is unavailable through generic commands');
    }
    if(req.command===500&&(!session.identity.trusted||req.params?.length!==2||req.params[0]!==0||![0,1,2].includes(req.params[1]??-1)))
      throw new GcsError('UNAUTHORIZED','Select a trusted controller and supported receiver type');
    const declaredCommand = selectFirmwareAdapter(session.identity.autopilotCode)
      .getCommandSpecs()
      .find((spec) => spec.command === req.command);
    if (declaredCommand) {
      const params = req.params ?? [];
      const valid =
        params.length === declaredCommand.paramRanges.length &&
        declaredCommand.paramRanges.every((range, index) => {
          const value = params[index];
          return (
            typeof value === 'number' &&
            Number.isFinite(value) &&
            (range.fractional === true || Number.isInteger(value)) &&
            value >= range.min &&
            value <= range.max
          );
        });
      if (!valid)
        throw new GcsError(
          'VALIDATION_ERROR',
          `${declaredCommand.name} parameter block does not match the adapter-declared ranges`,
        );
      if (
        declaredCommand.requiresTrustedConnection &&
        (!session.identity.trusted || session.connectionStatus !== 'connected')
      )
        throw new GcsError('UNAUTHORIZED', `${declaredCommand.name} requires a trusted, connected vehicle`);
    }
    if (declaredBootloaderUpdate) {
      const params = req.params ?? [];
      const matchesReviewedParams =
        params.length === bootloaderUpdate.params.length &&
        bootloaderUpdate.params.every((value, index) => params[index] === value);
      if (!session.identity.trusted || !matchesReviewedParams)
        throw new GcsError('UNAUTHORIZED', 'Bootloader update requires a trusted controller and the adapter-declared parameter block');
    }
    if ((declaredBootloaderUpdate || [500,241,245,246,42424,42425,42426,42429].includes(req.command)) &&
        (session.connectionStatus !== 'connected' || session.state.armed !== false || Date.now() - session.lastHeartbeatAtMs > 5000)) {
      throw new GcsError('PRECONDITION_FAILED', 'Configuration requires a live disarmed vehicle');
    }
    if (classification === 'flight_control' && !this.security.getPolicy().allowFlightControlCommands) {
      this.security.recordEvent('unauthorized_action', vehicleKey, `Blocked flight control command ${req.command}`);
      this.repos.appendAudit({
        action: `command:${req.command}`,
        vehicleKey,
        actor: auth?.actor ?? 'unknown',
        authorized: false,
        outcome: 'blocked_by_safety_policy',
        details: { command: req.command, classification },
        createdAtMs: Date.now(),
      });
      throw new GcsError('UNAUTHORIZED', `Flight control command ${req.command} is disabled by safety policy`);
    }

    const res = await this.msCommands.execute({
      vehicleKey,
      linkId: session.identity.linkId,
      targetSystem: session.identity.systemId,
      targetComponent: session.identity.componentId,
      command: req.command,
      useInt: req.useInt,
      frame: req.frame,
      params: req.params,
      timeoutMs: req.timeoutMs,
      idempotent: classification === 'read_only',
      signal: req.signal,
    });

    const outcome: CommandOutcome = {
      txId: res.txId,
      vehicleKey,
      command: res.command,
      classification,
      accepted: res.accepted,
      resultCode: res.resultCode,
      resultName: res.resultName,
      message: res.accepted ? `Command ${req.command} accepted` : `Command ${req.command} failed (${res.resultName})`,
    };

    this.repos.appendAudit({
      action: `command:${req.command}`,
      vehicleKey,
      actor: auth?.actor ?? 'read_only',
      authorized: true,
      outcome: res.accepted ? 'accepted' : res.resultName,
      details: { txId: res.txId, resultCode: res.resultCode, classification },
      createdAtMs: Date.now(),
    });

    this.eventBus.emit('CommandResult', {
      txId: res.txId,
      vehicleKey,
      command: res.command,
      resultCode: res.resultCode,
      success: res.accepted,
      message: outcome.message,
      timestampMs: Date.now(),
    });

    return outcome;
  }

  async cancelCommand(vehicleKey: VehicleKey, command: number, auth?: AuthorizationContext): Promise<void> {
    this.security.assertAuthorized(auth, `command_cancel:${command}`, vehicleKey);
    const session = this.vehicles.getSession(vehicleKey);
    await this.msCommands.cancel(session.identity.linkId, session.identity.systemId, session.identity.componentId, command);
  }

  getCommandAuditLog(vehicleKey?: VehicleKey, limit = 100): AuditLogRecord[] {
    return this.repos.getAuditLogs(vehicleKey, limit);
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: 'ready',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
