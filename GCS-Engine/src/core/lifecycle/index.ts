import type { EngineLifecycleState, EngineStatus, VehicleKey } from '../../models/index.js';
import type { TypedEventBus } from '../events/index.js';
import type { ServiceRegistry } from '../registry/index.js';
import type { TaskScheduler } from '../scheduler/index.js';

export class EngineLifecycle {
  private state: EngineLifecycleState = 'Stopped';
  private startedAtMs: number | null = null;
  private activeVehicleProvider: () => VehicleKey | null = () => null;

  constructor(
    private readonly registry: ServiceRegistry,
    private readonly eventBus: TypedEventBus,
    private readonly scheduler: TaskScheduler,
  ) {}

  setActiveVehicleProvider(fn: () => VehicleKey | null): void {
    this.activeVehicleProvider = fn;
  }

  getState(): EngineLifecycleState {
    return this.state;
  }

  async start(): Promise<void> {
    if (this.state === 'Running' || this.state === 'Starting') return;
    this.state = 'Starting';
    try {
      await this.registry.startAll();
      this.state = 'Running';
      this.startedAtMs = Date.now();
      this.eventBus.emit('EngineStarted', { timestampMs: this.startedAtMs });
    } catch (err) {
      this.state = 'Error';
      throw err;
    }
  }

  async stop(): Promise<void> {
    if (this.state === 'Stopped' || this.state === 'Stopping') return;
    this.state = 'Stopping';
    try {
      this.scheduler.cancelAll();
      await this.registry.stopAll();
      this.state = 'Stopped';
      this.startedAtMs = null;
      this.eventBus.emitSync('EngineStopped', { timestampMs: Date.now() });
    } catch (err) {
      this.state = 'Error';
      throw err;
    }
  }

  getStatus(): EngineStatus {
    return {
      state: this.state,
      startedAtMs: this.startedAtMs,
      uptimeMs: this.startedAtMs ? Date.now() - this.startedAtMs : 0,
      services: this.registry.getHealthReport(),
      activeVehicleKey: this.activeVehicleProvider(),
    };
  }
}
