import type { ParsedMavlinkPacket } from '../../protocol/index.js';
import type { VehicleSession } from '../../vehicle/index.js';
import { normalizeNavigation } from './navigation.js';
import { normalizeSensors } from './sensors.js';
import { normalizePower } from './power.js';
import { normalizePayload } from './payload.js';
import { validOrNull } from './measurement-values.js';

/**
 * Normalizes decoded MAVLink telemetry packets into isolated VehicleStateContainer measurements.
 * Missing fields remain null (never 0); raw, filtered, and estimated values are explicitly tagged.
 */
export function applyTelemetryPacket(session: VehicleSession, pkt: ParsedMavlinkPacket): string | null {
  // Only undefined means unhandled. A null result rejects a recognized packet.
  const navigation = normalizeNavigation(session, pkt);
  if (navigation !== undefined) return navigation;
  const sensors = normalizeSensors(session, pkt);
  if (sensors !== undefined) return sensors;
  const power = normalizePower(session, pkt);
  if (power !== undefined) return power;
  const payload = normalizePayload(session, pkt);
  if (payload !== undefined) return payload;

  const s = session.state;
  const f = pkt.fields;
  const rxAt = pkt.receivedAtMs;

  switch (pkt.msgName) {
    case 'SYS_STATUS': {
      s.systemHealth = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'bitmask,%',
        quality: 'raw',
        value: {
          sensorsPresent: Number(f.onboard_control_sensors_present ?? 0),
          sensorsEnabled: Number(f.onboard_control_sensors_enabled ?? 0),
          sensorsHealth: Number(f.onboard_control_sensors_health ?? 0),
          cpuLoadPct: Number(f.load ?? 0) * 0.1,
          dropRateCommPct: Number(f.drop_rate_comm ?? 0) * 0.01,
          errorsComm: Number(f.errors_comm ?? 0),
        },
      });
      return 'systemHealth';
    }

    case 'EXTENDED_SYS_STATE': {
      s.landedState = validOrNull(f.landed_state);
      s.landedReceivedAtMs=rxAt;
      return 'extendedSysState';
    }

    case 'RADIO_STATUS': {
      s.radioStatus = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'raw',
        quality: 'raw',
        value: {
          rssi: Number(f.rssi ?? 0),
          remRssi: Number(f.remrssi ?? 0),
          txBufPct: Number(f.txbuf ?? 0),
          noise: Number(f.noise ?? 0),
          remNoise: Number(f.remnoise ?? 0),
          rxErrors: Number(f.rxerrors ?? 0),
          fixed: Number(f.fixed ?? 0),
        },
      });
      return 'radioStatus';
    }

    case 'RC_CHANNELS': {
      const count = Math.min(18, Math.max(0, Number(f.chancount ?? 0)));
      const channels: number[] = [];
      for (let i = 1; i <= count; i++) {
        channels.push(Number(f[`chan${i}_raw`] ?? 0));
      }
      s.rcChannels = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'us',
        quality: 'raw',
        value: {
          chancount: count,
          channels,
          rssi: Number(f.rssi ?? 255),
        },
      });
      return 'rcChannels';
    }

    case 'ADSB_VEHICLE': {
      const icao = Number(f.ICAO_address ?? 0);
      s.adsbTraffic.set(
        icao,
        s.makeMeasurement({
          instance: icao,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: null,
          receivedAtMs: rxAt,
          units: 'deg,m,m/s',
          quality: 'raw',
          value: {
            icaoAddress: icao,
            callsign: String(f.callsign ?? '').trim(),
            latDeg: Number(f.lat ?? 0) * 1e-7,
            lonDeg: Number(f.lon ?? 0) * 1e-7,
            altitudeM: Number(f.altitude ?? 0) * 1e-3,
            headingDeg: Number(f.heading ?? 0) * 1e-2,
            horVelocityMS: Number(f.hor_velocity ?? 0) * 1e-2,
            verVelocityMS: Number(f.ver_velocity ?? 0) * 1e-2,
            squawk: Number(f.squawk ?? 0),
            emitterType: Number(f.emitter_type ?? 0),
            tslcS: Number(f.tslc ?? 0),
            flags: Number(f.flags ?? 0),
          },
        }),
      );
      return `adsb.${icao}`;
    }

    case 'TERRAIN_REPORT': {
      s.terrainReport = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'deg,m',
        quality: 'estimated',
        value: {
          latDeg: Number(f.lat ?? 0) * 1e-7,
          lonDeg: Number(f.lon ?? 0) * 1e-7,
          terrainHeightM: Number(f.terrain_height ?? 0),
          currentHeightM: Number(f.current_height ?? 0),
          spacingM: Number(f.spacing ?? 0),
          pending: Number(f.pending ?? 0),
          loaded: Number(f.loaded ?? 0),
        },
      });
      return 'terrainReport';
    }

    case 'COMMAND_ACK': {
      if (Number(f.command) !== 212 || pkt.compId !== 1) return null;
      const result = Number(f.result);
      const pct = Number(f.progress);
      if (!Number.isInteger(result) || (s.autoTuneAck && rxAt < s.autoTuneAck.receivedAtMs)) return null;
      s.autoTuneAck = {receivedAtMs:rxAt,result,
        progress:result===5 && pkt.payload.length >= 4 && Number.isInteger(pct) && pct>=0 && pct<=100 ? pct : null};
      return 'autoTuneAck';
    }
    case 'STATUSTEXT': {
      s.addStatusText({
        severity: Number(f.severity ?? 6),
        text: String(f.text ?? ''),
        receivedAtMs: rxAt,
      });
      return 'statusText';
    }

    default:
      return null;
  }
}
