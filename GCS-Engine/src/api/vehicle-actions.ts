import { identificationPlan } from './motor-identification.js';
import { z } from 'zod';
import { GcsError, type AuthorizationContext, type CalibrationType, type VehicleKey } from '../models/index.js';
import type { CommandRequest, MissionPlan } from '../services/index.js';
import type { GcsBackendApi } from './index.js';
import { AuthSchema, CommandBodySchema } from './request-schemas.js';

interface VehicleRequest {
  gcs: GcsBackendApi;
  vKey: VehicleKey;
  method: string;
  subPath: string;
  url: URL;
  readBody(): Promise<Record<string, unknown>>;
}

function response(status: number, body: unknown) {
  return { status, body };
}

// Called after transport authentication. Unmatched requests leave the body untouched.
export async function dispatchVehicleAction({ gcs, vKey, method, subPath, url, readBody }: VehicleRequest) {
  // Commands
  if (method === 'POST' && subPath === 'commands') {
    const parsed = CommandBodySchema.parse(await readBody());
    const auth: AuthorizationContext | undefined = parsed.authorized
      ? { authorized: true, actor: parsed.actor ?? 'local-api' }
      : undefined;
    const out = await gcs.commands.sendCommand(
      vKey,
      { command: parsed.command, params: parsed.params as CommandRequest['params'] },
      auth,
    );
    return response(200, out);
  }

  // Calibration
  if (method === 'GET' && subPath === 'calibration/supported') {
    return response(200, { supported: gcs.calibration.getSupportedCalibrations(vKey) });
  }
  if (method === 'GET' && subPath === 'calibration/sessions') {
    return response(200, { sessions: gcs.calibration.listSessions(vKey) });
  }
  if (method === 'POST' && subPath === 'calibration/start') {
    const body = z
      .object({
        headingDeg: z.number().min(0).lt(360).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        propellersRemoved: z.literal(true).optional(),
        batteryDisconnected: z.literal(true).optional(),
        compassMask: z.number().int().min(0).max(255).optional(),
        reviewCompass: z.boolean().optional(),
        timeoutMs: z.number().int().min(1000).max(900000).optional(),
        type: z.enum([
          'accelerometer',
          'simple_accelerometer',
          'fixed_yaw_compass',
          'esc',
          'gyroscope',
          'compass',
          'level_horizon',
          'radio',
          'barometer',
          'airspeed',
        ]),
        auth: AuthSchema,
      })
      .parse(await readBody());
    const session = await gcs.calibration.startCalibration(vKey, body.type as CalibrationType, body.auth, body);
    return response(200, session);
  }

  // Missions
  if (method === 'GET' && subPath === 'missions') {
    const mType = z.enum(['mission', 'fence', 'rally']).parse(url.searchParams.get('type') ?? 'mission');
    return response(200, { plan: gcs.missions.getCachedMission(vKey, mType) });
  }
  if (method === 'POST' && subPath === 'missions/upload') {
    const body = z.object({ plan: z.unknown(), auth: AuthSchema }).parse(await readBody());
    await gcs.missions.uploadMission(vKey, body.plan as MissionPlan, body.auth);
    return response(200, { uploaded: true, verified: true });
  }
  if (method === 'POST' && subPath === 'missions/download') {
    const body = await readBody();
    const mType = z.enum(['mission', 'fence', 'rally']).parse(body.type ?? 'mission');
    return response(200, { plan: await gcs.missions.downloadMission(vKey, mType) });
  }
  if (method === 'POST' && subPath === 'missions/clear') {
    const body = z
      .object({ type: z.enum(['mission', 'fence', 'rally']).default('mission'), auth: AuthSchema })
      .parse(await readBody());
    await gcs.missions.clearMission(vKey, body.type, body.auth);
    return response(200, { cleared: true });
  }

  // Camera & Gimbal
  if (method === 'POST' && subPath === 'camera/capture') {
    const body = z
      .object({
        intervalS: z.number().min(0).optional(),
        totalImages: z.int().min(1).max(1000).optional(),
        targetCompId: z.int().min(1).max(255).optional(),
        auth: AuthSchema,
      })
      .parse(await readBody());
    return response(
      200,
      await gcs.camera.startImageCapture(vKey, body.auth, {
        intervalS: body.intervalS,
        totalImages: body.totalImages,
        targetCompId: body.targetCompId,
      }),
    );
  }
  if (method === 'POST' && subPath === 'gimbal/pitch-yaw') {
    const body = z
      .object({
        pitchDeg: z.number().min(-90).max(90),
        yawDeg: z.number().min(-180).max(180),
        targetCompId: z.int().min(1).max(255).optional(),
        auth: AuthSchema,
      })
      .parse(await readBody());
    return response(
      200,
      await gcs.camera.setGimbalPitchYaw(vKey, body.pitchDeg, body.yawDeg, body.auth, body.targetCompId),
    );
  }

  if (method === 'POST' && subPath === 'setup/motor-stop') {
    const {auth, id} = z.strictObject({auth:AuthSchema, id:z.uuid().optional()}).parse(await readBody());
    const result = await gcs.flightControl.stopMotorTest(vKey,auth,id);
    return response(result.accepted ? 200 : 409,result);
  }
  if (method === 'POST' && subPath === 'setup/motor-test') {
    const body = z
      .strictObject({
        auth: AuthSchema,
        motor: z.number(),
        revision: z.string().length(64).optional(),
        percent: z.number(),
        durationMs: z.number(),
        propellersRemoved: z.literal(true),
      })
      .parse(await readBody());
    if (gcs.calibration.listSessions(vKey).some((s) => s.endedAtMs === null)) {
      throw new GcsError('CONFLICT', 'Calibration in progress');
    }
    const { auth, revision, ...request } = body;
    if (revision) {
      const plan = identificationPlan(gcs,vKey);
      if (plan.revision !== revision || !plan.rows.some(r=>r.test===request.motor))
        throw new GcsError('CONFLICT','Review motor assignments again');
    }
    const result = await gcs.flightControl.testMotor(vKey, request, auth);
    return response(result.accepted ? 200 : 409, result);
  }
  if (method === 'POST' && subPath === 'setup/esc-next-boot') {
    const body = z
      .strictObject({
        auth: AuthSchema,
        propellersRemoved: z.literal(true),
        confirmNextBoot: z.literal(true),
        mode: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      })
      .parse(await readBody());
    if (gcs.vehicles.getVehicle(vKey).identity.firmwareFamily !== 'ardupilot') {
      throw new GcsError('UNSUPPORTED', 'ESC startup modes require ArduPilot');
    }
    const parameter = await gcs.parameters.scheduleEscCalibration(vKey, body.mode, body.auth, body);
    return response(200, { parameter, rebooted: false, calibrationVerified: false });
  }
  if (method === 'POST' && subPath === 'flight/arm') {
    const body = z
      .object({ arm: z.boolean(), force: z.boolean().optional(), auth: AuthSchema })
      .parse(await readBody());
    return response(200, await gcs.flightControl.armDisarm(vKey, body.arm, body.auth, body.force));
  }
  if (method === 'POST' && subPath === 'flight/mode') {
    const body = z.object({ mode: z.union([z.string(), z.number()]), auth: AuthSchema }).parse(await readBody());
    return response(200, await gcs.flightControl.setFlightMode(vKey, body.mode, body.auth));
  }
  if (method === 'POST' && subPath === 'flight/takeoff') {
    const body = z
      .object({
        altitudeM: z.number(),
        reference: z.enum(['firmware', 'above-launch']).optional(),
        auth: AuthSchema,
      })
      .parse(await readBody());
    return response(200, await gcs.flightControl.takeoff(vKey, body.altitudeM, body.auth, body.reference));
  }
  if (method === 'POST' && subPath === 'flight/land') {
    const body = z.object({ auth: AuthSchema }).parse(await readBody());
    return response(200, await gcs.flightControl.land(vKey, body.auth));
  }
  if (method === 'POST' && subPath === 'flight/rtl') {
    const body = z.object({ auth: AuthSchema }).parse(await readBody());
    return response(200, await gcs.flightControl.returnToLaunch(vKey, body.auth));
  }
  return undefined;
}
