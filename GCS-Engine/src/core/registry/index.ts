import { GcsError, type ServiceHealth } from '../../models/index.js';

export interface ManagedService {
  readonly name: string;
  start?(): Promise<void> | void;
  stop?(): Promise<void> | void;
  getHealth?(): ServiceHealth;
}

export interface EngineExtension {
  readonly id: string;
  readonly name: string;
  readonly tier: 'core' | 'extension';
  register(registry: ServiceRegistry): Promise<void> | void;
  dispose?(): Promise<void> | void;
}

export class ServiceRegistry {
  private readonly services = new Map<string, ManagedService>();
  private readonly startOrder: string[] = [];
  private readonly extensions = new Map<string, EngineExtension>();

  register<T extends ManagedService>(service: T, opts?: { replace?: boolean }): T {
    if (this.services.has(service.name) && !opts?.replace) {
      throw new GcsError('CONFLICT', `Service '${service.name}' is already registered`);
    }
    if (!this.services.has(service.name)) {
      this.startOrder.push(service.name);
    }
    this.services.set(service.name, service);
    return service;
  }

  get<T extends ManagedService>(name: string): T {
    const svc = this.services.get(name);
    if (!svc) {
      throw new GcsError('INTERNAL_ERROR', `Service '${name}' not found in registry`);
    }
    return svc as T;
  }

  has(name: string): boolean {
    return this.services.has(name);
  }

  async registerExtension(ext: EngineExtension): Promise<void> {
    if (this.extensions.has(ext.id)) {
      throw new GcsError('CONFLICT', `Extension '${ext.id}' already registered`);
    }
    await ext.register(this);
    this.extensions.set(ext.id, ext);
  }

  async startAll(): Promise<void> {
    for (const name of this.startOrder) {
      const svc = this.services.get(name);
      if (svc?.start) {
        await svc.start();
      }
    }
  }

  async stopAll(): Promise<void> {
    for (const ext of [...this.extensions.values()].reverse()) {
      if (ext.dispose) {
        await ext.dispose();
      }
    }
    for (const name of [...this.startOrder].reverse()) {
      const svc = this.services.get(name);
      if (svc?.stop) {
        await svc.stop();
      }
    }
  }

  getHealthReport(): ServiceHealth[] {
    const now = Date.now();
    return this.startOrder.map((name) => {
      const svc = this.services.get(name)!;
      if (svc.getHealth) return svc.getHealth();
      return {
        name,
        healthy: true,
        status: 'ready',
        lastUpdatedAtMs: now,
      };
    });
  }
}
