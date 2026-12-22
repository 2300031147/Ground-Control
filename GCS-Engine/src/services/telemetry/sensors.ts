import type { ParsedMavlinkPacket } from '../../protocol/index.js';
import type { VehicleSession } from '../../vehicle/index.js';
import { GRAVITY_MS2, validOrNull } from './measurement-values.js';

export function normalizeSensors(session: VehicleSession, pkt: ParsedMavlinkPacket): string | null | undefined {
  const s = session.state;
  const f = pkt.fields;
  const rxAt = pkt.receivedAtMs;

  switch (pkt.msgName) {
    case 'RAW_IMU': {
      const id = Number(f.id ?? 0);
      const tempRaw = validOrNull(f.temperature, 0);
      s.imu.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: validOrNull(f.time_usec) ? Number(f.time_usec) / 1000 : null,
          receivedAtMs: rxAt,
          units: 'raw_counts',
          quality: 'raw',
          value: {
            accelMS2: [Number(f.xacc ?? 0), Number(f.yacc ?? 0), Number(f.zacc ?? 0)],
            gyroRadS: [Number(f.xgyro ?? 0), Number(f.ygyro ?? 0), Number(f.zgyro ?? 0)],
            magGauss: [Number(f.xmag ?? 0), Number(f.ymag ?? 0), Number(f.zmag ?? 0)],
            temperatureC: tempRaw !== null ? tempRaw * 1e-2 : null,
            absPressureHpa: null,
            diffPressureHpa: null,
          },
        }),
      );
      return `imu.${id}`;
    }

    case 'SCALED_IMU':
    case 'SCALED_IMU2':
    case 'SCALED_IMU3': {
      const id = pkt.msgName === 'SCALED_IMU' ? 0 : pkt.msgName === 'SCALED_IMU2' ? 1 : 2;
      const tempRaw = validOrNull(f.temperature, 0);
      s.imu.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: validOrNull(f.time_boot_ms),
          receivedAtMs: rxAt,
          units: 'm/s^2,rad/s,gauss',
          quality: 'filtered',
          value: {
            accelMS2: [
              (Number(f.xacc ?? 0) * GRAVITY_MS2) / 1000,
              (Number(f.yacc ?? 0) * GRAVITY_MS2) / 1000,
              (Number(f.zacc ?? 0) * GRAVITY_MS2) / 1000,
            ],
            gyroRadS: [
              Number(f.xgyro ?? 0) * 1e-3,
              Number(f.ygyro ?? 0) * 1e-3,
              Number(f.zgyro ?? 0) * 1e-3,
            ],
            magGauss: [
              Number(f.xmag ?? 0) * 1e-3,
              Number(f.ymag ?? 0) * 1e-3,
              Number(f.zmag ?? 0) * 1e-3,
            ],
            temperatureC: tempRaw !== null ? tempRaw * 1e-2 : null,
            absPressureHpa: null,
            diffPressureHpa: null,
          },
        }),
      );
      return `imu.${id}`;
    }

    case 'HIGHRES_IMU': {
      const id = Number(f.id ?? 0);
      const timeUsec = validOrNull(f.time_usec);
      s.imu.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: timeUsec !== null ? timeUsec / 1000 : null,
          receivedAtMs: rxAt,
          units: 'm/s^2,rad/s,gauss,hPa,degC',
          quality: 'filtered',
          value: {
            accelMS2: [Number(f.xacc ?? 0), Number(f.yacc ?? 0), Number(f.zacc ?? 0)],
            gyroRadS: [Number(f.xgyro ?? 0), Number(f.ygyro ?? 0), Number(f.zgyro ?? 0)],
            magGauss: [Number(f.xmag ?? 0), Number(f.ymag ?? 0), Number(f.zmag ?? 0)],
            temperatureC: validOrNull(f.temperature),
            absPressureHpa: validOrNull(f.abs_pressure),
            diffPressureHpa: validOrNull(f.diff_pressure),
          },
        }),
      );
      return `imu.${id}`;
    }

    case 'SCALED_PRESSURE':
    case 'SCALED_PRESSURE2':
    case 'SCALED_PRESSURE3': {
      const id = pkt.msgName === 'SCALED_PRESSURE' ? 0 : pkt.msgName === 'SCALED_PRESSURE2' ? 1 : 2;
      const tempRaw = validOrNull(f.temperature);
      s.pressure.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: validOrNull(f.time_boot_ms),
          receivedAtMs: rxAt,
          units: 'hPa,degC',
          quality: 'filtered',
          value: {
            absPressureHpa: Number(f.press_abs ?? 0),
            diffPressureHpa: validOrNull(f.press_diff),
            temperatureC: tempRaw !== null ? tempRaw * 1e-2 : null,
          },
        }),
      );
      return `pressure.${id}`;
    }

    case 'VIBRATION': {
      const timeUsec = validOrNull(f.time_usec);
      s.vibration = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: timeUsec !== null ? timeUsec / 1000 : null,
        receivedAtMs: rxAt,
        units: 'm/s^2,clips',
        quality: 'filtered',
        value: {
          vibrationX: Number(f.vibration_x ?? 0),
          vibrationY: Number(f.vibration_y ?? 0),
          vibrationZ: Number(f.vibration_z ?? 0),
          clipping0: Number(f.clipping_0 ?? 0),
          clipping1: Number(f.clipping_1 ?? 0),
          clipping2: Number(f.clipping_2 ?? 0),
        },
      });
      return 'vibration';
    }

    case 'EKF_STATUS_REPORT': {
      s.estimator = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'variance_ratio',
        quality: 'estimated',
        value: {
          source: 'ardupilot_ekf',
          flags: Number(f.flags ?? 0),
          velRatio: validOrNull(f.velocity_variance),
          posHorizRatio: validOrNull(f.pos_horiz_variance),
          posVertRatio: validOrNull(f.pos_vert_variance),
          magRatio: validOrNull(f.compass_variance),
          haglRatio: validOrNull(f.terrain_alt_variance),
          tasRatio: validOrNull(f.airspeed_variance),
          posHorizAccuracyM: null,
          posVertAccuracyM: null,
        },
      });
      return 'estimator';
    }

    case 'ESTIMATOR_STATUS': {
      const timeUsec = validOrNull(f.time_usec);
      s.estimator = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: timeUsec !== null ? timeUsec / 1000 : null,
        receivedAtMs: rxAt,
        units: 'ratio,m',
        quality: 'estimated',
        value: {
          source: 'px4_estimator',
          flags: Number(f.flags ?? 0),
          velRatio: validOrNull(f.vel_ratio),
          posHorizRatio: validOrNull(f.pos_horiz_ratio),
          posVertRatio: validOrNull(f.pos_vert_ratio),
          magRatio: validOrNull(f.mag_ratio),
          haglRatio: validOrNull(f.hagl_ratio),
          tasRatio: validOrNull(f.tas_ratio),
          posHorizAccuracyM: validOrNull(f.pos_horiz_accuracy),
          posVertAccuracyM: validOrNull(f.pos_vert_accuracy),
        },
      });
      return 'estimator';
    }
    default:
      return undefined;
  }
}
