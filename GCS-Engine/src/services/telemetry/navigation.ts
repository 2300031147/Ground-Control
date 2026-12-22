import type { ParsedMavlinkPacket } from '../../protocol/index.js';
import type { VehicleSession } from '../../vehicle/index.js';
import { RAD_TO_DEG, validOrNull } from './measurement-values.js';

export function normalizeNavigation(session: VehicleSession, pkt: ParsedMavlinkPacket): string | null | undefined {
  const s = session.state;
  const f = pkt.fields;
  const rxAt = pkt.receivedAtMs;

  switch (pkt.msgName) {
    case 'ATTITUDE': {
      const roll = Number(f.roll ?? 0);
      const pitch = Number(f.pitch ?? 0);
      const yaw = Number(f.yaw ?? 0);
      s.attitude = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'rad',
        quality: 'estimated',
        value: {
          rollRad: roll,
          pitchRad: pitch,
          yawRad: yaw,
          rollDeg: roll * RAD_TO_DEG,
          pitchDeg: pitch * RAD_TO_DEG,
          yawDeg: yaw * RAD_TO_DEG,
          rollSpeedRadS: Number(f.rollspeed ?? 0),
          pitchSpeedRadS: Number(f.pitchspeed ?? 0),
          yawSpeedRadS: Number(f.yawspeed ?? 0),
        },
      });
      return 'attitude';
    }

    case 'ATTITUDE_QUATERNION': {
      s.quaternion = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'unit',
        quality: 'estimated',
        value: {
          q1: Number(f.q1 ?? 1),
          q2: Number(f.q2 ?? 0),
          q3: Number(f.q3 ?? 0),
          q4: Number(f.q4 ?? 0),
        },
      });
      return 'quaternion';
    }

    case 'GLOBAL_POSITION_INT': {
      const hdgRaw = validOrNull(f.hdg, 65535);
      s.globalPosition = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'deg/m/m/s',
        quality: 'estimated',
        value: {
          latDeg: Number(f.lat ?? 0) * 1e-7,
          lonDeg: Number(f.lon ?? 0) * 1e-7,
          altMslM: Number(f.alt ?? 0) * 1e-3,
          relativeAltM: Number(f.relative_alt ?? 0) * 1e-3,
          vxMS: Number(f.vx ?? 0) * 1e-2,
          vyMS: Number(f.vy ?? 0) * 1e-2,
          vzMS: Number(f.vz ?? 0) * 1e-2,
          headingDeg: hdgRaw !== null ? hdgRaw * 1e-2 : null,
        },
      });
      return 'globalPosition';
    }

    case 'LOCAL_POSITION_NED': {
      s.localPosition = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'm/m/s',
        quality: 'estimated',
        value: {
          xM: Number(f.x ?? 0),
          yM: Number(f.y ?? 0),
          zM: Number(f.z ?? 0),
          vxMS: Number(f.vx ?? 0),
          vyMS: Number(f.vy ?? 0),
          vzMS: Number(f.vz ?? 0),
        },
      });
      return 'localPosition';
    }

    case 'VFR_HUD': {
      s.vfrHud = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'm/s/deg/%',
        quality: 'filtered',
        value: {
          airspeedMS: Number(f.airspeed ?? 0),
          groundspeedMS: Number(f.groundspeed ?? 0),
          headingDeg: Number(f.heading ?? 0),
          throttlePct: Number(f.throttle ?? 0),
          altM: Number(f.alt ?? 0),
          climbMS: Number(f.climb ?? 0),
        },
      });
      return 'vfrHud';
    }

    case 'HOME_POSITION': {
      s.homePosition = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_usec) ? Number(f.time_usec) / 1000 : null,
        receivedAtMs: rxAt,
        units: 'deg/m',
        quality: 'estimated',
        value: {
          latDeg: Number(f.latitude ?? 0) * 1e-7,
          lonDeg: Number(f.longitude ?? 0) * 1e-7,
          altM: Number(f.altitude ?? 0) * 1e-3,
        },
      });
      return 'homePosition';
    }

    case 'GPS_RAW_INT':
    case 'GPS2_RAW': {
      const instance = pkt.msgName === 'GPS2_RAW' ? 1 : 0;
      const sat = validOrNull(f.satellites_visible, 255);
      const eph = validOrNull(f.eph, 65535);
      const epv = validOrNull(f.epv, 65535);
      const vel = validOrNull(f.vel, 65535);
      const cog = validOrNull(f.cog, 65535);
      const hAcc = validOrNull(f.h_acc, 0);
      const vAcc = validOrNull(f.v_acc, 0);
      const velAcc = validOrNull(f.vel_acc, 0);
      const timeUsec = validOrNull(f.time_usec);
      s.gps.set(
        instance,
        s.makeMeasurement({
          instance,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: timeUsec !== null ? timeUsec / 1000 : null,
          receivedAtMs: rxAt,
          units: 'deg/m/m/s',
          quality: 'raw',
          value: {
            fixType: Number(f.fix_type ?? 0),
            satellitesVisible: sat,
            latDeg: Number(f.lat ?? 0) * 1e-7,
            lonDeg: Number(f.lon ?? 0) * 1e-7,
            altMslM: Number(f.alt ?? 0) * 1e-3,
            hdop: eph !== null ? eph * 1e-2 : null,
            vdop: epv !== null ? epv * 1e-2 : null,
            groundSpeedMS: vel !== null ? vel * 1e-2 : null,
            cogDeg: cog !== null ? cog * 1e-2 : null,
            hAccM: hAcc !== null ? hAcc * 1e-3 : null,
            vAccM: vAcc !== null ? vAcc * 1e-3 : null,
            velAccMS: velAcc !== null ? velAcc * 1e-3 : null,
            dgpsNumCh: validOrNull(f.dgps_numch),
            dgpsAgeS: validOrNull(f.dgps_age) !== null ? Number(f.dgps_age) * 1e-3 : null,
          },
        }),
      );
      return `gps.${instance}`;
    }
    default:
      return undefined;
  }
}
