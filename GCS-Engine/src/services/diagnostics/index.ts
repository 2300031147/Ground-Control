import type { ManagedService, TypedEventBus } from '../../core/index.js';
import type { DiagnosticSeverity, ServiceHealth, VehicleKey } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import type { StorageRepositories } from '../../storage/index.js';
import type { TransportManager } from '../../transport/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export interface DiagnosticFinding {
  code: string;
  vehicleKey: VehicleKey;
  severity: DiagnosticSeverity;
  source: 'firmware' | 'gcs';
  message: string;
  timestampMs: number;
  confidence: 'high' | 'medium' | 'low';
  limitations?: string;
  suggestedInspection?: string;
  evidence: Record<string, unknown>;
}

// Matches the frontend active-fault freshness window. Acknowledgement is a
// display concern; a finding stays active while its evidence is fresh.
export const ACTIVE_STATUS_TEXT_MS = 15_000;

export function firmwareTextFindings(
  vehicleKey: VehicleKey,
  texts: { severity: number; text: string; receivedAtMs: number }[],
  nowMs: number,
): DiagnosticFinding[] {
  const out: DiagnosticFinding[] = [];
  for (const st of texts) {
    if (nowMs - st.receivedAtMs > ACTIVE_STATUS_TEXT_MS) continue;
    if (st.severity <= 4 || /prearm/i.test(st.text)) {
      out.push({
        code: 'FIRMWARE_STATUSTEXT',
        vehicleKey,
        severity: st.severity <= 2 ? 'Critical' : st.severity === 3 ? 'Error' : 'Warning',
        source: 'firmware',
        message: st.text,
        timestampMs: st.receivedAtMs,
        confidence: 'high',
        evidence: { mavSeverity: st.severity },
      });
    }
  }
  return out;
}

export class DiagnosticsService implements ManagedService {
  public readonly name = 'svc-diagnostics';
  private readonly latestByVehicle = new Map<VehicleKey, DiagnosticFinding[]>();

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly transport: TransportManager,
    private readonly router: MavlinkRouter,
    private readonly repos: StorageRepositories,
    private readonly eventBus: TypedEventBus,
  ) {}

  getDiagnostics(vehicleKey: VehicleKey): DiagnosticFinding[] {
    return this.evaluateNow(vehicleKey);
  }

  evaluateNow(vehicleKey: VehicleKey): DiagnosticFinding[] {
    const session = this.vehicles.getSession(vehicleKey);
    const now = Date.now();
    const snap = session.state.snapshot(now);
    const findings: DiagnosticFinding[] = [];

    const add = (f: DiagnosticFinding) => {
      findings.push(f);
      if (f.severity === 'Warning' || f.severity === 'Error' || f.severity === 'Critical') {
        this.repos.appendDiagnostic({
          vehicleKey,
          severity: f.severity,
          code: f.code,
          source: f.source,
          message: f.message,
          evidence: f.evidence,
          createdAtMs: f.timestampMs,
        });
        this.eventBus.emit('DiagnosticRaised', {
          vehicleKey,
          severity: f.severity,
          code: f.code,
          source: f.source,
          message: f.message,
          timestampMs: f.timestampMs,
        });
      }
    };

    // 1. Link & Heartbeat health (GCS derived)
    const hbAge = now - session.lastHeartbeatAtMs;
    const loss = this.router.getPacketLossEstimate(
      session.identity.linkId,
      session.identity.systemId,
      session.identity.componentId,
    );
    const linkStats = this.transport.hasLink(session.identity.linkId)
      ? this.transport.getLink(session.identity.linkId).getStats()
      : null;

    if (session.connectionStatus === 'disconnected' || hbAge > 6000) {
      add({
        code: 'LINK_HEARTBEAT_LOST',
        vehicleKey,
        severity: 'Critical',
        source: 'gcs',
        message: `Vehicle heartbeat lost (${hbAge}ms since last heartbeat)`,
        timestampMs: now,
        confidence: 'high',
        suggestedInspection: 'Check telemetry link, power, and vehicle connection',
        evidence: { heartbeatAgeMs: hbAge, connectionStatus: session.connectionStatus },
      });
    } else if (session.connectionStatus === 'stale' || loss.lossPct > 5) {
      add({
        code: 'LINK_DEGRADED',
        vehicleKey,
        severity: 'Warning',
        source: 'gcs',
        message: `Link degraded: heartbeatAge=${hbAge}ms, packetLoss=${loss.lossPct.toFixed(1)}%`,
        timestampMs: now,
        confidence: 'high',
        suggestedInspection: 'Inspect RF RSSI/noise, baud rate, or USB cable integrity',
        evidence: { heartbeatAgeMs: hbAge, packetLossPct: loss.lossPct, crcErrors: linkStats?.crcErrors ?? 0 },
      });
    }

    // 2. Sensor health bitmask (SYS_STATUS)
    if (snap.systemHealth.value) {
      const { sensorsEnabled, sensorsHealth } = snap.systemHealth.value;
      const unhealthyMask = sensorsEnabled & ~sensorsHealth;
      if (unhealthyMask !== 0) {
        add({
          code: 'SENSOR_HEALTH_UNHEALTHY',
          vehicleKey,
          severity: 'Error',
          source: 'firmware',
          message: `Enabled onboard sensors failing health bitmask (0x${unhealthyMask.toString(16)})`,
          timestampMs: now,
          confidence: 'high',
          suggestedInspection: 'Review pre-arm messages, IMU/compass/baro calibration and wiring',
          evidence: { sensorsEnabled, sensorsHealth, unhealthyMask },
        });
      }
    } else {
      add({
        code: 'SYS_STATUS_MISSING',
        vehicleKey,
        severity: 'Unknown',
        source: 'gcs',
        message: 'SYS_STATUS not yet received; onboard sensor health unknown',
        timestampMs: now,
        confidence: 'medium',
        limitations: 'Cannot verify onboard sensor bitmasks without SYS_STATUS',
        evidence: {},
      });
    }

    // 3. GPS readiness
    const gps0 = snap.gps[0];
    if (!gps0 || gps0.validity === 'missing') {
      add({
        code: 'GPS_MISSING',
        vehicleKey,
        severity: 'Warning',
        source: 'gcs',
        message: 'Primary GPS telemetry missing',
        timestampMs: now,
        confidence: 'medium',
        evidence: {},
      });
    } else if (gps0.value && gps0.value.fixType < 3) {
      add({
        code: 'GPS_NO_3D_FIX',
        vehicleKey,
        severity: 'Warning',
        source: 'gcs',
        message: `GPS fixType=${gps0.value.fixType}, satellites=${gps0.value.satellitesVisible ?? 'unknown'}`,
        timestampMs: now,
        confidence: 'high',
        suggestedInspection: 'Ensure clear sky view before outdoor flight',
        evidence: { fixType: gps0.value.fixType, satellites: gps0.value.satellitesVisible },
      });
    }

    // 4. Estimator / EKF health
    if (snap.estimator.value) {
      const est = snap.estimator.value;
      const interp = session.adapter.interpretEstimatorStatus(est.flags, {
        velRatio: est.velRatio,
        posHorizRatio: est.posHorizRatio,
        posVertRatio: est.posVertRatio,
        magRatio: est.magRatio,
      });
      if (!interp.healthy) {
        add({
          code: 'ESTIMATOR_UNHEALTHY',
          vehicleKey,
          severity: 'Error',
          source: 'firmware',
          message: interp.summary,
          timestampMs: now,
          confidence: 'high',
          suggestedInspection: 'Check compass interference, GPS lock, and vibration levels',
          evidence: { flags: est.flags, warnings: interp.warnings },
        });
      }
    }

    // 5. Vibration & Clipping
    if (snap.vibration.value) {
      const vib = snap.vibration.value;
      const maxVib = Math.max(vib.vibrationX, vib.vibrationY, vib.vibrationZ);
      const clips = vib.clipping0 + vib.clipping1 + vib.clipping2;
      if (maxVib > 30 || clips > 0) {
        add({
          code: 'EXCESSIVE_VIBRATION',
          vehicleKey,
          severity: clips > 0 || maxVib > 60 ? 'Critical' : 'Warning',
          source: 'gcs',
          message: `High vibration (${maxVib.toFixed(1)} m/s^2) or IMU clipping (${clips} events)`,
          timestampMs: now,
          confidence: 'high',
          suggestedInspection: 'Inspect propeller balance, motor bearings, and flight controller damping',
          evidence: { ...vib },
        });
      }
    }

    // 6. Multi-IMU consistency check
    const imu0 = snap.imu[0]?.value;
    const imu1 = snap.imu[1]?.value;
    if (imu0 && imu1) {
      const diff = Math.hypot(
        imu0.accelMS2[0] - imu1.accelMS2[0],
        imu0.accelMS2[1] - imu1.accelMS2[1],
        imu0.accelMS2[2] - imu1.accelMS2[2],
      );
      if (diff > 3.0) {
        add({
          code: 'IMU_INCONSISTENCY',
          vehicleKey,
          severity: 'Warning',
          source: 'gcs',
          message: `Accelerometer divergence between IMU0 and IMU1 (${diff.toFixed(2)} m/s^2)`,
          timestampMs: now,
          confidence: 'medium',
          suggestedInspection: 'Verify accelerometer calibration and sensor mounting orientation',
          evidence: { accelDiffMS2: diff },
        });
      }
    }

    // 7. Battery checks
    const bat0 = snap.batteries[0]?.value;
    if (bat0) {
      if (bat0.remainingPct !== null && bat0.remainingPct <= 20) {
        add({
          code: 'BATTERY_LOW',
          vehicleKey,
          severity: bat0.remainingPct <= 10 ? 'Critical' : 'Warning',
          source: 'gcs',
          message: `Battery 0 remaining capacity low: ${bat0.remainingPct}%`,
          timestampMs: now,
          confidence: 'high',
          evidence: { remainingPct: bat0.remainingPct, voltageV: bat0.voltageV },
        });
      }
    }

    // 8. Parameter safety consistency
    const armingCheck = session.parameterCache.get('ARMING_CHECK') ?? session.parameterCache.get('COM_ARM_CHK');
    if (armingCheck && armingCheck.value === 0) {
      add({
        code: 'PREARM_CHECKS_DISABLED',
        vehicleKey,
        severity: 'Critical',
        source: 'gcs',
        message: `Safety-critical parameter ${armingCheck.name} is set to 0 (pre-arm checks disabled)`,
        timestampMs: now,
        confidence: 'high',
        suggestedInspection: `Re-enable ${armingCheck.name} before flight`,
        evidence: { param: armingCheck.name, value: armingCheck.value },
      });
    }

    // 9. Firmware STATUSTEXT / PreArm messages: only fresh messages are
    // active findings. Older entries remain in snapshot history but must not
    // reappear as current faults after their condition has cleared.
    for (const f of firmwareTextFindings(vehicleKey, snap.recentStatusTexts, now)) add(f);

    if (findings.length === 0) {
      findings.push({
        code: 'HEALTH_NOMINAL',
        vehicleKey,
        severity: 'Information',
        source: 'gcs',
        message: 'All evaluated telemetry and health checks nominal',
        timestampMs: now,
        confidence: 'high',
        evidence: { connectionStatus: session.connectionStatus },
      });
    }

    this.latestByVehicle.set(vehicleKey, findings);
    return findings;
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `tracking ${this.latestByVehicle.size} vehicles`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
