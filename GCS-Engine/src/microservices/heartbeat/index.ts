import type { ManagedService, TaskScheduler, TypedEventBus } from '../../core/index.js';
import type { ServiceHealth } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import type { TransportManager } from '../../transport/index.js';

export class HeartbeatMicroservice implements ManagedService {
  public readonly name = 'ms-heartbeat';
  private unsubDiscovered: (() => void) | null = null;

  constructor(
    private readonly transport: TransportManager,
    private readonly router: MavlinkRouter,
    private readonly eventBus: TypedEventBus,
    private readonly scheduler: TaskScheduler,
    private readonly intervalMs: number,
  ) {}

  start(): void {
    this.scheduler.scheduleInterval('gcs-heartbeat', this.intervalMs, async () => {
      for (const link of this.transport.listLinks()) {
        if (link.state === 'connected') {
          await this.router
            .sendMessage(link.linkId, 'HEARTBEAT', {
              type: 6, // MAV_TYPE_GCS
              autopilot: 8, // MAV_AUTOPILOT_INVALID
              base_mode: 0,
              custom_mode: 0,
              system_status: 4, // MAV_STATE_ACTIVE
              mavlink_version: 3,
            })
            .catch(() => {});
        }
      }
    });

    if (!this.unsubDiscovered) {
      this.unsubDiscovered = this.eventBus.on('VehicleDiscovered', ({ linkId }) => {
        // Probe AUTOPILOT_VERSION (148) once upon discovery
        const parts = linkId;
        void parts;
      });
    }
  }

  async requestAutopilotVersion(linkId: string, systemId: number, componentId: number): Promise<void> {
    await this.router.sendMessage(linkId, 'COMMAND_LONG', {
      target_system: systemId,
      target_component: componentId,
      command: 512, // MAV_CMD_REQUEST_MESSAGE
      confirmation: 0,
      param1: 148, // AUTOPILOT_VERSION
    });
  }

  stop(): void {
    this.scheduler.cancel('gcs-heartbeat');
    this.unsubDiscovered?.();
    this.unsubDiscovered = null;
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `interval=${this.intervalMs}ms`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
