import type { ParsedMavlinkPacket } from '../../protocol/index.js';
import type { VehicleSession } from '../../vehicle/index.js';

const GRAVITY_MS2 = 9.80665;
const RAD_TO_DEG = 180 / Math.PI;

function validOrNull(val: unknown, sentinel?: number): number | null {
  if (val === undefined || val === null) return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  if (sentinel !== undefined && n === sentinel) return null;
  return n;
}

/**
 * Normalizes decoded MAVLink telemetry packets into isolated VehicleStateContainer measurements.
 * Missing fields remain null (never 0); raw, filtered, and estimated values are explicitly tagged.
 */
export function applyTelemetryPacket(session: VehicleSession, pkt: ParsedMavlinkPacket): string | null {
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

    case 'BATTERY_STATUS': {
      const id = Number(f.id ?? 0);
      const rawVolts = Array.isArray(f.voltages) ? (f.voltages as number[]) : [];
      const extra = Array.isArray(f.voltages_ext) ? (f.voltages_ext as number[]) : [];
      const cells = [...rawVolts,...extra].filter((v) => v > 0 && v < 65535).map((v) => v * 1e-3);
      const totalV = cells.length > 0 ? cells.reduce((a, b) => a + b, 0) : null;
      const curRaw = validOrNull(f.current_battery, -1);
      const consumed = validOrNull(f.current_consumed, -1);
      const rem = validOrNull(f.battery_remaining, -1);
      const tempRaw = validOrNull(f.temperature, 32767);
      s.batteries.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: null,
          receivedAtMs: rxAt,
          units: 'V,A,mAh,%,degC',
          quality: 'filtered',
          value: {
            id,
            voltageV: totalV,
            cellVoltagesV: cells,
            currentA: curRaw !== null ? curRaw * 1e-2 : null,
            consumedMah: consumed,
            remainingPct: rem,
            temperatureC: tempRaw !== null ? tempRaw * 1e-2 : null,
            faultBitmask: Number(f.fault_bitmask ?? 0),
          },
        }),
      );
      return `battery.${id}`;
    }

    case 'POWER_STATUS': {
      s.powerStatus = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'V',
        quality: 'raw',
        value: {
          vccV: Number(f.Vcc ?? 0) * 1e-3,
          vservoV: Number(f.Vservo ?? 0) * 1e-3,
          flags: Number(f.flags ?? 0),
        },
      });
      return 'powerStatus';
    }

    case 'ESC_INFO':
    case 'ESC_STATUS': {
      const start=Number(f.index);
      if(!Number.isInteger(start)||start<0||start>60||start%4!==0)return null;
      const info=pkt.msgName==='ESC_INFO';
      const known=s.escInfo.get(0);
      const count=info?Number(f.count):known?.value?.count;
      if(count!==undefined&&(!Number.isInteger(count)||count<1||count>64||count<=start))return null;
      if(info){
        for(const index of s.escInfo.keys())if(index>=count!)s.escInfo.delete(index);
        for(const [index,m] of s.escTelemetry)if(index>=count!&&m.sourceMessage==='ESC_STATUS')s.escTelemetry.delete(index);
      }
      for(let i=0;i<4&&start+i<(count??64);i++){
        const index=start+i;
        const read=(name:string,sentinel?:number)=>validOrNull((f[name] as number[]|undefined)?.[i],sentinel);
        const common={instance:index,sourceMessage:pkt.msgName,sourceTimestampMs:null,receivedAtMs:rxAt,quality:'raw' as const};
        if(info){
          const t=read('temperature',32767);
          s.escInfo.set(index,s.makeMeasurement({...common,units:'flags,count,degC',value:{
            count:count!,failureFlags:read('failure_flags'),errors:read('error_count'),temperatureC:t===null?null:t/100,
          }}));
        }else{
          const rpm=read('rpm'),voltageV=read('voltage'),currentA=read('current');
          if(count===undefined&&!rpm&&!voltageV&&!currentA)continue;
          s.escTelemetry.set(index,s.makeMeasurement({...common,units:'rpm,V,A',value:{
            index,rpm,voltageV,currentA,temperatureC:null,totalCurrentMah:null,
          }}));
        }
      }
      return info?'escInfo':'escTelemetry';
    }
    case 'ESC_TELEMETRY_1_TO_4':
    case 'ESC_TELEMETRY_5_TO_8':
    case 'ESC_TELEMETRY_9_TO_12': {
      const baseIdx = pkt.msgName === 'ESC_TELEMETRY_1_TO_4' ? 0 : pkt.msgName === 'ESC_TELEMETRY_5_TO_8' ? 4 : 8;
      const temps = (f.temperature as number[] | undefined) ?? [];
      const volts = (f.voltage as number[] | undefined) ?? [];
      const currents = (f.current as number[] | undefined) ?? [];
      const totals = (f.totalcurrent as number[] | undefined) ?? [];
      const rpms = (f.rpm as number[] | undefined) ?? [];
      for (let i = 0; i < 4; i++) {
        const escIdx = baseIdx + i;
        s.escTelemetry.set(
          escIdx,
          s.makeMeasurement({
            instance: escIdx,
            sourceMessage: pkt.msgName,
            sourceTimestampMs: null,
            receivedAtMs: rxAt,
            units: 'degC,V,A,mAh,rpm',
            quality: 'raw',
            value: {
              index: escIdx,
              temperatureC: validOrNull(temps[i]),
              voltageV: validOrNull(volts[i]) !== null ? Number(volts[i]) * 1e-2 : null,
              currentA: validOrNull(currents[i]) !== null ? Number(currents[i]) * 1e-2 : null,
              totalCurrentMah: validOrNull(totals[i]),
              rpm: validOrNull(rpms[i]),
            },
          }),
        );
      }
      return 'escTelemetry';
    }

    case 'RPM': {
      s.rpm = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: null,
        receivedAtMs: rxAt,
        units: 'rpm',
        quality: 'raw',
        value: {
          rpm1: Number(f.rpm1 ?? 0),
          rpm2: Number(f.rpm2 ?? 0),
        },
      });
      return 'rpm';
    }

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

    case 'MOUNT_ORIENTATION': {
      s.mountOrientation = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'deg',
        quality: 'filtered',
        value: {
          rollDeg: Number(f.roll ?? 0),
          pitchDeg: Number(f.pitch ?? 0),
          yawDeg: Number(f.yaw ?? 0),
          yawAbsoluteDeg: validOrNull(f.yaw_absolute),
        },
      });
      return 'mountOrientation';
    }

    case 'CAMERA_INFORMATION': {
      const decodeAscii = (arr: unknown): string => {
        if (!Array.isArray(arr)) return '';
        const bytes = Uint8Array.from(arr as number[]);
        const zero = bytes.indexOf(0);
        return new TextDecoder().decode(zero === -1 ? bytes : bytes.subarray(0, zero));
      };
      s.cameraInformation = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'metadata',
        quality: 'raw',
        value: {
          vendorName: decodeAscii(f.vendor_name),
          modelName: decodeAscii(f.model_name),
          firmwareVersion: Number(f.firmware_version ?? 0),
          focalLengthMm: Number(f.focal_length ?? 0),
          resolutionH: Number(f.resolution_h ?? 0),
          resolutionV: Number(f.resolution_v ?? 0),
          flags: Number(f.flags ?? 0),
          definitionUri: String(f.cam_definition_uri ?? ''),
        },
      });
      return 'cameraInformation';
    }

    case 'VIDEO_STREAM_INFORMATION': {
      const id = Number(f.stream_id ?? 0);
      s.videoStreams.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: null,
          receivedAtMs: rxAt,
          units: 'fps,bps,px',
          quality: 'raw',
          value: {
            streamId: id,
            name: String(f.name ?? ''),
            uri: String(f.uri ?? ''),
            framerate: Number(f.framerate ?? 0),
            bitrate: Number(f.bitrate ?? 0),
            resolutionH: Number(f.resolution_h ?? 0),
            resolutionV: Number(f.resolution_v ?? 0),
            encoding: Number(f.encoding ?? 0),
            flags: Number(f.flags ?? 0),
          },
        }),
      );
      return `videoStream.${id}`;
    }

    case 'CAMERA_SETTINGS': {
      s.cameraSettings = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'settings',
        quality: 'raw',
        value: {
          modeId: Number(f.mode_id ?? 0),
          zoomLevel: Number(f.zoomLevel ?? 0),
          focusLevel: Number(f.focusLevel ?? 0),
        },
      });
      return 'cameraSettings';
    }

    case 'CAMERA_CAPTURE_STATUS': {
      s.cameraCaptureStatus = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'ms,MiB',
        quality: 'raw',
        value: {
          imageStatus: Number(f.image_status ?? 0),
          videoStatus: Number(f.video_status ?? 0),
          imageIntervalS: Number(f.image_interval ?? 0),
          recordingTimeMs: Number(f.recording_time_ms ?? 0),
          availableCapacityMib: Number(f.available_capacity ?? 0),
          imageCount: Number(f.image_count ?? 0),
        },
      });
      return 'cameraCaptureStatus';
    }

    case 'STORAGE_INFORMATION': {
      const id = Number(f.storage_id ?? 0);
      s.storageInfo.set(
        id,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: validOrNull(f.time_boot_ms),
          receivedAtMs: rxAt,
          units: 'MiB',
          quality: 'raw',
          value: {
            storageId: id,
            name: String(f.name ?? ''),
            status: Number(f.status ?? 0),
            totalCapacityMib: Number(f.total_capacity ?? 0),
            usedCapacityMib: Number(f.used_capacity ?? 0),
            availableCapacityMib: Number(f.available_capacity ?? 0),
          },
        }),
      );
      return `storage.${id}`;
    }

    case 'GIMBAL_DEVICE_INFORMATION': {
      s.gimbalDeviceInfo = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'rad',
        quality: 'raw',
        value: {
          vendorName: String(f.vendor_name ?? ''),
          modelName: String(f.model_name ?? ''),
          customName: String(f.custom_name ?? ''),
          rollMinRad: Number(f.roll_min ?? 0),
          rollMaxRad: Number(f.roll_max ?? 0),
          pitchMinRad: Number(f.pitch_min ?? 0),
          pitchMaxRad: Number(f.pitch_max ?? 0),
          yawMinRad: Number(f.yaw_min ?? 0),
          yawMaxRad: Number(f.yaw_max ?? 0),
          capFlags: Number(f.cap_flags ?? 0),
        },
      });
      return 'gimbalDeviceInfo';
    }

    case 'GIMBAL_DEVICE_ATTITUDE_STATUS': {
      const qArr = Array.isArray(f.q) ? (f.q as number[]) : [1, 0, 0, 0];
      s.gimbalAttitude = s.makeMeasurement({
        sourceMessage: pkt.msgName,
        sourceTimestampMs: validOrNull(f.time_boot_ms),
        receivedAtMs: rxAt,
        units: 'quat,rad/s',
        quality: 'estimated',
        value: {
          q: [Number(qArr[0] ?? 1), Number(qArr[1] ?? 0), Number(qArr[2] ?? 0), Number(qArr[3] ?? 0)],
          angularVelocityX: Number(f.angular_velocity_x ?? 0),
          angularVelocityY: Number(f.angular_velocity_y ?? 0),
          angularVelocityZ: Number(f.angular_velocity_z ?? 0),
          flags: Number(f.flags ?? 0),
          failureFlags: Number(f.failure_flags ?? 0),
        },
      });
      return 'gimbalAttitude';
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
