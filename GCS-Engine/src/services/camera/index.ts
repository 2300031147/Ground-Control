import type { ManagedService } from '../../core/index.js';
import type { CommandMicroservice, CommandMicroserviceResult } from '../../microservices/index.js';
import type { AuthorizationContext, ServiceHealth, VehicleKey } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import type { SecurityManager } from '../../security/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export class CameraGimbalService implements ManagedService {
  public readonly name = 'svc-camera-gimbal';

  constructor(
    private readonly vehicles: VehicleRegistry,
    private readonly router: MavlinkRouter,
    private readonly msCommands: CommandMicroservice,
    private readonly security: SecurityManager,
  ) {}

  async requestCameraInformation(vehicleKey: VehicleKey, targetCompId?: number): Promise<CommandMicroserviceResult> {
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: targetCompId ?? s.identity.componentId,
      command: 512, // MAV_CMD_REQUEST_MESSAGE
      params: [259], // CAMERA_INFORMATION
      idempotent: true,
    });
  }

  async requestVideoStreamInformation(vehicleKey: VehicleKey, streamId = 0, targetCompId?: number): Promise<CommandMicroserviceResult> {
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: targetCompId ?? s.identity.componentId,
      command: 512,
      params: [269, streamId], // VIDEO_STREAM_INFORMATION
      idempotent: true,
    });
  }

  async requestStorageInformation(vehicleKey: VehicleKey, storageId = 0, targetCompId?: number): Promise<CommandMicroserviceResult> {
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: targetCompId ?? s.identity.componentId,
      command: 512,
      params: [261, storageId], // STORAGE_INFORMATION
      idempotent: true,
    });
  }

  async requestGimbalInformation(vehicleKey: VehicleKey, targetCompId?: number): Promise<CommandMicroserviceResult> {
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: targetCompId ?? s.identity.componentId,
      command: 512,
      params: [283], // GIMBAL_DEVICE_INFORMATION
      idempotent: true,
    });
  }

  async setLens(vehicleKey: VehicleKey, auth: AuthorizationContext,
    setting: 'zoom'|'focus'|'autofocus', percent: number, targetCompId?: number) {
    this.security.assertAuthorized(auth,'camera:set_lens',vehicleKey);
    const s = this.vehicles.getSession(vehicleKey);
    if(!Number.isFinite(percent)||percent<0||percent>100)throw new RangeError('Lens range must be 0 to 100 percent');
    const component=targetCompId??s.identity.componentId;
    return this.msCommands.execute({
      vehicleKey,linkId:s.identity.linkId,targetSystem:s.identity.systemId,targetComponent:component,
      command:setting==='zoom'?531:532,
      params:[setting==='autofocus'?4:2,setting==='autofocus'?0:percent,component>=7?component:0],
    });
  }

  async startImageCapture(
    vehicleKey: VehicleKey,
    auth: AuthorizationContext,
    opts?: { intervalS?: number; totalImages?: number; targetCompId?: number },
  ): Promise<CommandMicroserviceResult> {
    this.security.assertAuthorized(auth, 'camera:start_image_capture', vehicleKey);
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: opts?.targetCompId ?? s.identity.componentId,
      command: 2000, // MAV_CMD_IMAGE_START_CAPTURE
      params: [0, opts?.intervalS ?? 0, opts?.totalImages ?? 1, 1],
    });
  }

  async stopImageCapture(
    vehicleKey: VehicleKey,
    auth: AuthorizationContext,
    targetCompId?: number,
  ): Promise<CommandMicroserviceResult> {
    this.security.assertAuthorized(auth, 'camera:stop_image_capture', vehicleKey);
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: targetCompId ?? s.identity.componentId,
      command: 2001, // MAV_CMD_IMAGE_STOP_CAPTURE
    });
  }

  async startVideoCapture(
    vehicleKey: VehicleKey,
    auth: AuthorizationContext,
    opts?: { streamId?: number; statusFreqHz?: number; targetCompId?: number },
  ): Promise<CommandMicroserviceResult> {
    this.security.assertAuthorized(auth, 'camera:start_video_capture', vehicleKey);
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: opts?.targetCompId ?? s.identity.componentId,
      command: 2500, // MAV_CMD_VIDEO_START_CAPTURE
      params: [opts?.streamId ?? 0, opts?.statusFreqHz ?? 1],
    });
  }

  async stopVideoCapture(
    vehicleKey: VehicleKey,
    auth: AuthorizationContext,
    streamId = 0,
    targetCompId?: number,
  ): Promise<CommandMicroserviceResult> {
    this.security.assertAuthorized(auth, 'camera:stop_video_capture', vehicleKey);
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: targetCompId ?? s.identity.componentId,
      command: 2501, // MAV_CMD_VIDEO_STOP_CAPTURE
      params: [streamId],
    });
  }

  async setGimbalPitchYaw(
    vehicleKey: VehicleKey,
    pitchDeg: number,
    yawDeg: number,
    auth: AuthorizationContext,
    targetCompId?: number,
  ): Promise<CommandMicroserviceResult> {
    this.security.assertAuthorized(auth, 'gimbal:set_pitch_yaw', vehicleKey);
    const s = this.vehicles.getSession(vehicleKey);
    return this.msCommands.execute({
      vehicleKey,
      linkId: s.identity.linkId,
      targetSystem: s.identity.systemId,
      targetComponent: targetCompId ?? s.identity.componentId,
      command: 1000, // MAV_CMD_DO_GIMBAL_MANAGER_PITCHYAW
      params: [pitchDeg, yawDeg, Number.NaN, Number.NaN, 0, 0, 0],
    });
  }

  async sendGimbalAttitudeQuaternion(
    vehicleKey: VehicleKey,
    q: [number, number, number, number],
    auth: AuthorizationContext,
    gimbalDeviceId = 0,
  ): Promise<void> {
    this.security.assertAuthorized(auth, 'gimbal:set_attitude', vehicleKey);
    const s = this.vehicles.getSession(vehicleKey);
    await this.router.sendMessage(s.identity.linkId, 'GIMBAL_MANAGER_SET_ATTITUDE', {
      target_system: s.identity.systemId,
      target_component: s.identity.componentId,
      flags: 0,
      gimbal_device_id: gimbalDeviceId,
      q,
      angular_velocity_x: Number.NaN,
      angular_velocity_y: Number.NaN,
      angular_velocity_z: Number.NaN,
    });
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
