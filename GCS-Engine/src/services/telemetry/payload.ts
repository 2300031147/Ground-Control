import type { ParsedMavlinkPacket } from '../../protocol/index.js';
import type { VehicleSession } from '../../vehicle/index.js';
import { validOrNull } from './measurement-values.js';

export function normalizePayload(session: VehicleSession, pkt: ParsedMavlinkPacket): string | null | undefined {
  const s = session.state;
  const f = pkt.fields;
  const rxAt = pkt.receivedAtMs;

  switch (pkt.msgName) {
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
      const m = s.makeMeasurement({
        instance: pkt.compId,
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
      s.cameraInformation = m;
      s.cameraInformationByComp.set(pkt.compId, m);
      return 'cameraInformation';
    }

    case 'VIDEO_STREAM_INFORMATION': {
      const id = Number(f.stream_id ?? 0);
      const key = `${pkt.compId}:${id}`;
      s.videoStreams.set(
        key,
        s.makeMeasurement({
          instance: id,
          sourceMessage: pkt.msgName,
          sourceTimestampMs: null,
          receivedAtMs: rxAt,
          units: 'fps,bps,px',
          quality: 'raw',
          value: {
            streamId: id,
            compId: pkt.compId,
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
      return `videoStream.${key}`;
    }

    case 'CAMERA_SETTINGS': {
      const m = s.makeMeasurement({
        instance: pkt.compId,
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
      s.cameraSettings = m;
      s.cameraSettingsByComp.set(pkt.compId, m);
      return 'cameraSettings';
    }

    case 'CAMERA_CAPTURE_STATUS': {
      const m = s.makeMeasurement({
        instance: pkt.compId,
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
      s.cameraCaptureStatus = m;
      s.cameraCaptureStatusByComp.set(pkt.compId, m);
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
    default:
      return undefined;
  }
}
