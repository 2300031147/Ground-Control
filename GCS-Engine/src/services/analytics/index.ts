import type { ManagedService } from '../../core/index.js';
import type { ServiceHealth, VehicleKey } from '../../models/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export interface FlightAnalyticsSummary {
  vehicleKey: VehicleKey;
  armed: boolean;
  flightDurationMs: number;
  distanceFromHomeM: number | null;
  batteryRemainingPct: number | null;
  maxVibrationMS2: number | null;
}

/**
 * Extensible analytics service illustrating commercial extension boundary:
 * strictly read-only over vehicle state; never blocks or alters essential flight/telemetry paths.
 */
export class AnalyticsService implements ManagedService {
  public readonly name = 'svc-analytics';

  constructor(private readonly vehicles: VehicleRegistry) {}

  summarizeVehicle(vehicleKey: VehicleKey): FlightAnalyticsSummary {
    const snap = this.vehicles.getSession(vehicleKey).state.snapshot();
    const vib = snap.vibration.value;
    const maxVibrationMS2 = vib ? Math.max(vib.vibrationX, vib.vibrationY, vib.vibrationZ) : null;
    const bat = snap.batteries[0]?.value ?? null;
    return {
      vehicleKey,
      armed: snap.flight.armed,
      flightDurationMs: snap.flight.flightDurationMs,
      distanceFromHomeM: snap.flight.distanceFromHomeM,
      batteryRemainingPct: bat?.remainingPct ?? null,
      maxVibrationMS2,
    };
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
