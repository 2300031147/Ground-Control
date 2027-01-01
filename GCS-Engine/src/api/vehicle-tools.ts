import {aircraftProfile} from './aircraft-settings.js';
import { getPersistedTuneRun, tuneReview } from './tune-review.js';
import {identificationPlan,identifyMotor} from './motor-identification.js';
import {radioStep,motorPlan} from './commissioning.js';
import { devices,captureAxes } from '../services/flight-control/linux-stick.js';
import { evidence } from './evidence.js';
import { validateRtcm } from '../services/rtk/receiver.js';
import { z } from 'zod';
import { GcsError, type VehicleKey } from '../models/index.js';
import { selectFirmwareAdapter } from '../firmware/index.js';
import { detectLogFormat, parseDataFlashSummary, parseULogSummary } from '../services/index.js';
import {
  MAX_SD_CARD_IMAGE_BYTES, SDCARD_FIRMWARE_FLASHED_NAME, SDCARD_FIRMWARE_PATH, SDCARD_FIRMWARE_STAGING_NAMES, parseAbinImage,
} from '../services/firmware-flash/sdcard-firmware.js';
import type { GcsBackendApi } from './index.js';
import { eraseAutopilotLogs } from '../services/logs/erase.js';
import { GRIPPER_MAX_INSTANCE, sendGripperAction } from '../services/payload/gripper.js';
import { RELAY_MAX_INSTANCE, SERVO_MAX_CHANNEL, SERVO_MAX_PWM, SERVO_MIN_CHANNEL, SERVO_MIN_PWM, setEngineAction, setMountConfiguration, setParachuteAction, setRelayOutput, setServoOutput, setWinchOutput } from '../services/payload/actuators.js';
import { WINCH_MAX_LENGTH_M, WINCH_MAX_RATE_MS } from '../firmware/index.js';

const auth = z.object({ authorized: z.literal(true), actor: z.string().trim().min(1).max(128) });
const path = z.string().min(1).refine(s => s.startsWith('/') && !s.includes('\\') &&
  !/[\x00-\x1f]/.test(s) && !s.split('/').includes('..') && Buffer.byteLength(s) < 239, 'Invalid vehicle path');
const byte = z.number().int().min(0).max(255);
const seq = z.number().int().min(0).max(65535);
const camera = z.strictObject({ auth, streamId: byte.optional(), targetCompId: byte.min(1).optional() });
const transferLocks = new WeakMap<GcsBackendApi, Set<VehicleKey>>();

async function transfer<T>(gcs: GcsBackendApi, key: VehicleKey, fn: () => Promise<T>) {
  const active = transferLocks.get(gcs) ?? new Set<VehicleKey>();
  transferLocks.set(gcs, active);
  if (active.has(key)) throw new GcsError('CONFLICT', 'Another transfer is active');
  active.add(key);
  try { return await fn(); } finally { active.delete(key); }
}

export async function vehicleTools(g: GcsBackendApi, k: VehicleKey, method: string, route: string,
  query: URLSearchParams, readBody: () => Promise<unknown>): Promise<unknown> {
  const v = g.vehicles;
  switch (method + ' ' + route) {
    case 'GET tuning/status': return { run: getPersistedTuneRun(g, k) };
    case 'POST tuning/start':
    case 'POST tuning/poll':
    case 'POST tuning/verify':
    case 'POST tuning/accept': {
      const body=await readBody();
      return transfer(g,k,()=>{
        if(g.calibration.listSessions(k).some(c=>c.endedAtMs===null))throw new GcsError('CONFLICT','Calibration active');
        return tuneReview(g,k,route.split('/')[1]!,body);
      });
    }
    case 'POST ulog-stream/start': {
      z.strictObject({ auth }).parse(await readBody());
      return v.startUlogStream(k);
    }
    case 'POST ulog-stream/stop': {
      z.strictObject({ auth }).parse(await readBody());
      return v.stopUlogStream(k);
    }
    case 'GET ulog-stream/status': return v.getUlogStream(k);
    case 'GET ulog-stream/download': return v.downloadUlogStream(k);
    case 'GET setup/aircraft': return aircraftProfile(g,k);
    case 'POST setup/aircraft/preview': return aircraftProfile(g,k,await readBody());
    case 'GET landing/config': return {
      limits:Object.fromEntries(["FW_T_SINK_MAX","TECS_SINK_MAX","FW_LND_FL_TIME","FW_LND_FLALT","LAND_FLARE_SEC","LAND_FLARE_ALT","Q_OPTIONS","Q_FW_LND_APR_RAD","WP_LOITER_RAD","Q_TRANS_DECEL","VT_B_DEC_MSS","FW_AIRSPD_TRIM","AIRSPEED_CRUISE","TRIM_ARSPD_CM","WP_RADIUS","NAV_ACC_RAD","VT_B_TRANS_DUR","MPC_XY_CRUISE"].map(n=>[n,g.parameters.getParameter(k,n)?.value??null])),
      quadPlane:g.parameters.getParameter(k,'Q_ENABLE')?.value===1,
      rtlAutoland:g.parameters.getParameter(k,'RTL_AUTOLAND')?.value??null,
    };
    case 'POST landing/preview': return {report:g.missions.checkLanding(k,await readBody() as import('../services/missions/index.js').MissionPlan)};
    case 'POST console/session': return g.inputs.terminal(k,await readBody());
    case 'POST console/status': return g.inputs.px4Status(k,await readBody());
    case 'POST calibration/radio/step': {const body=await readBody();return transfer(g,k,()=>radioStep(g,k,body));}
    case 'GET setup/motor-identification': return identificationPlan(g,k);
    case 'POST setup/motor-identification': {const body=await readBody();return transfer(g,k,()=>identifyMotor(g,k,body));}
    case 'POST setup/motor-map': return motorPlan(g,k,await readBody());
    case 'POST calibration/readback': return evidence(g,k,await readBody());
    case 'GET joystick': return {devices:devices(),...g.inputs.stickStatus(k)};
    case 'POST joystick/calibrate':
      if(g.inputs.stickStatus(k).state!=='stopped'||g.vehicles.getVehicle(k).armed!==false)throw new GcsError('PRECONDITION_FAILED','Disarm and stop joystick input before calibration');
      return transfer(g,k,async()=>captureAxes(await readBody()));
    case 'POST joystick/start': return g.inputs.startStick(k,await readBody());
    case 'POST joystick/stop': return g.inputs.stopStick(k);
    case 'POST joystick': return g.inputs.joystick(k,await readBody());
    case 'POST remote-id/send': return g.inputs.remoteId(k,await readBody());
    case 'POST ntrip/gga': return g.inputs.updateGga(k,await readBody());
    case 'POST remote-id/update': return g.inputs.updateRemoteId(k,await readBody());
    case 'POST ntrip/start': return g.inputs.startCaster(k,await readBody());
    case 'POST ntrip/stop': return g.inputs.stopCaster(k);
    case 'GET ntrip': return g.inputs.status(k);
    case 'GET traffic': {
      const snap = g.telemetry.getSnapshot(k);
      return { capturedAtMs:snap.capturedAtMs, traffic:Object.values(snap.adsbTraffic) };
    }
    case 'GET remote-id': {
      const { identity } = v.getVehicle(k);
      const messages = g.inspector.snapshot(k,Date.now(),true).filter(m => m.name.startsWith('OPEN_DRONE_ID_'));
      const armMsg = messages.find((m) => m.name === 'OPEN_DRONE_ID_ARM_STATUS');
      const moduleHealth = armMsg
        ? {
            status: armMsg.fields.status ?? null,
            error: typeof armMsg.fields.error === 'string' ? armMsg.fields.error : null,
            ageMs: armMsg.ageMs,
          }
        : null;
      return { systemId:identity.systemId, componentId:identity.componentId, messages, moduleHealth };
    }
    case 'POST rtcm': {
      const b = z.strictObject({auth, base64:z.base64().max(960)}).parse(await readBody());
      const vehicle = v.getVehicle(k);
      if (!vehicle.identity.trusted || vehicle.connectionStatus !== 'connected') throw new GcsError('UNAUTHORIZED','Trust a connected receiver first');
      const frame = Buffer.from(b.base64,'base64');
      const messageType = validateRtcm(frame);
      const frames = await g.rtkTerrain.injectRtcm(frame,{ vehicleKey:k });
      return { messageType, frames, linkId:vehicle.identity.linkId };
    }
    case 'GET tuning': v.getVehicle(k);return {rows:g.inspector.tuning(k)};
    case 'GET inspector':
      v.getVehicle(k);
      return { messages: g.inspector.snapshot(k) };
    case 'DELETE inspector':
      g.inspector.clear(k);
      return { cleared: true };
    case 'GET analytics': return g.analytics.summarizeVehicle(k);
    case 'GET commands/history': return { history: g.commands.getCommandAuditLog(k, 200) };
    case 'POST version':
      await v.requestAutopilotVersion(k);
      return { requested: true };
    case 'POST logs/erase': {
      const { auth: authContext, confirm } = z.strictObject({ auth, confirm: z.string().max(16) }).parse(await readBody());
      return transfer(g,k,() => eraseAutopilotLogs(g,k,confirm,authContext));
    }
    case 'POST payload/gripper': {
      const { auth: authContext, instance, action } = z.strictObject({
        auth,
        instance: z.number().int().min(0).max(GRIPPER_MAX_INSTANCE),
        action: z.enum(['release', 'grab', 'hold']),
      }).parse(await readBody());
      return sendGripperAction(g, k, instance, action, authContext);
    }
    case 'POST actuators/relay': {
      const { auth: authContext, instance, state } = z.strictObject({
        auth,
        instance: z.number().int().min(0).max(RELAY_MAX_INSTANCE),
        state: z.enum(['off', 'on', 'toggle']),
      }).parse(await readBody());
      return setRelayOutput(g, k, instance, state, authContext);
    }
    case 'POST actuators/servo': {
      const { auth: authContext, instance, pwm } = z.strictObject({
        auth,
        instance: z.number().int().min(SERVO_MIN_CHANNEL).max(SERVO_MAX_CHANNEL),
        pwm: z.number().int().min(SERVO_MIN_PWM).max(SERVO_MAX_PWM),
      }).parse(await readBody());
      return setServoOutput(g, k, instance, pwm, authContext);
    }
    case 'POST actuators/winch': {
      const { auth: authContext, action, lengthM, rateMs } = z.strictObject({
        auth,
        action: z.enum(['relax', 'length', 'rate']),
        lengthM: z.number().min(-WINCH_MAX_LENGTH_M).max(WINCH_MAX_LENGTH_M),
        rateMs: z.number().min(-WINCH_MAX_RATE_MS).max(WINCH_MAX_RATE_MS),
      }).parse(await readBody());
      return setWinchOutput(g, k, action, lengthM, rateMs, authContext);
    }
    case 'POST safety/parachute': {
      const { auth: authContext, action, confirm } = z.strictObject({
        auth,
        action: z.enum(['enable', 'disable', 'release']),
        confirm: z.string().optional(),
      }).parse(await readBody());
      return setParachuteAction(g, k, action, confirm, authContext);
    }
    case 'POST actuators/engine': {
      const { auth: authContext, start, coldStart, allowWhileDisarmed } = z.strictObject({
        auth,
        start: z.boolean(),
        coldStart: z.boolean().default(false),
        allowWhileDisarmed: z.boolean().default(false),
      }).parse(await readBody());
      return setEngineAction(g, k, start, coldStart, allowWhileDisarmed, authContext);
    }
    case 'POST actuators/mount': {
      const { auth: authContext, mode, stabilizeRoll, stabilizePitch, stabilizeYaw } = z.strictObject({
        auth,
        mode: z.number().int().min(0).max(7),
        stabilizeRoll: z.boolean().default(false),
        stabilizePitch: z.boolean().default(false),
        stabilizeYaw: z.boolean().default(false),
      }).parse(await readBody());
      return setMountConfiguration(g, k, mode, stabilizeRoll, stabilizePitch, stabilizeYaw, authContext);
    }
    case 'GET logs/samples':
    case 'GET logs/download':
    case 'GET logs/summary': {
      const id = z.string().regex(/^\d{1,5}$/).transform(Number).pipe(seq).parse(query.get('id'));
      return transfer(g,k,async () => {
        const entry = (await v.listAutopilotLogs(k)).find(l => l.id === id);
        if (!entry) throw new GcsError('VALIDATION_ERROR', 'Unknown log ID');
        const data = await v.downloadAutopilotLog(k,id,entry.sizeBytes);
        if (route === 'logs/download') {
          const detected = detectLogFormat(data);
          return { entry, base64: Buffer.from(data).toString('base64'), format: detected.format, extension: detected.extension };
        }
        const samples = route === 'logs/samples';
        const limit = z.coerce.number().int().min(1).max(10000).parse(query.get('limit') ?? 1000);
        const ulog = parseULogSummary(data,{includeSamples:samples,maxSamples:limit});
        if (ulog) return { entry, format: 'ulog', summary: ulog };
        const summary = parseDataFlashSummary(data,{includeRecords:samples,maxRecords:limit});
        if (!summary.formatCount) throw new GcsError('UNSUPPORTED','Unrecognized binary log format');
        return { entry, format: 'dataflash', summary };
      });
    }
    case 'GET files':
    case 'GET files/download':
    case 'GET files/crc': {
      const file = path.parse(query.get('path'));
      return transfer(g,k,async () => {
        if (route === 'files') return { entries: await v.listDirectory(k,file) };
        if (route === 'files/crc') return { crc32: await v.calcFileCrc32(k,file) };
        return { base64: Buffer.from(await v.downloadFile(k,file)).toString('base64') };
      });
    }
    case 'POST files/upload':
    case 'POST files/mkdir':
    case 'POST files/remove':
    case 'POST files/rmdir': {
      const schema = z.strictObject({ auth, path: path.refine(p => p !== '/' && !p.split('/').slice(1).some(s => !s || s === '.')) });
      const raw = await readBody();
      const b = route === 'files/upload' ? schema.extend({ base64: z.base64().min(4) }).parse(raw) : schema.parse(raw);
      const vehicle = v.getVehicle(k);
      if (!vehicle.identity.trusted || vehicle.armed || vehicle.connectionStatus !== 'connected' || vehicle.heartbeatAgeMs > 3000) {
        throw new GcsError('UNAUTHORIZED','Vehicle file changes require a trusted, connected and disarmed vehicle');
      }
      return transfer(g,k,async () => {
        if ('base64' in b && typeof b.base64 === 'string') {
          const data = Buffer.from(b.base64, 'base64');
          await v.uploadFile(k,b.path,data);
          if (!data.equals(await v.downloadFile(k,b.path))) throw new GcsError('PROTOCOL_ERROR','Upload readback mismatch');
          return { verified: true, bytes: data.length };
        }
        if (route === 'files/mkdir') await v.createDirectory(k,b.path);
        else if (route === 'files/remove') await v.removeFile(k,b.path);
        else if (route === 'files/rmdir') await v.removeDirectory(k,b.path);
        return { complete: true };
      });
    }
    case 'POST files/sdcard-firmware': {
      const b = z.strictObject({
        auth,
        imageBase64: z.base64().min(64).max(Math.ceil(MAX_SD_CARD_IMAGE_BYTES / 3) * 4),
      }).parse(await readBody());
      const vehicle = v.getVehicle(k);
      if (!vehicle.identity.trusted || vehicle.armed || vehicle.connectionStatus !== 'connected' || vehicle.heartbeatAgeMs > 3000) {
        throw new GcsError('UNAUTHORIZED','Vehicle file changes require a trusted, connected and disarmed vehicle');
      }
      const adapter = selectFirmwareAdapter(vehicle.identity.autopilotCode);
      if (adapter.family !== 'ardupilot') {
        throw new GcsError('UNSUPPORTED', 'SD-card firmware install needs an ArduPilot controller; use the USB flows for other firmware families.');
      }
      return transfer(g,k,async () => {
        const data = Buffer.from(b.imageBase64, 'base64');
        const image = parseAbinImage(data);
        const names = new Set((await v.listDirectory(k,'/')).map(e => e.name));
        const pending = SDCARD_FIRMWARE_STAGING_NAMES.filter(n => names.has(n));
        if (pending.length) {
          throw new GcsError('CONFLICT', `An earlier SD-card image is still pending (${pending.join(', ')}). Power-cycle the controller so its bootloader flashes it, or delete the file in Vehicle files first.`);
        }
        await v.uploadFile(k, SDCARD_FIRMWARE_PATH, data);
        if (!data.equals(await v.downloadFile(k, SDCARD_FIRMWARE_PATH))) throw new GcsError('PROTOCOL_ERROR','Upload readback mismatch');
        return {
          path: SDCARD_FIRMWARE_PATH,
          uploaded: true,
          readbackVerified: true,
          bytes: data.length,
          md5: image.md5,
          ...(image.gitVersion ? { gitVersion: image.gitVersion } : {}),
          previousFlashMarker: names.has(SDCARD_FIRMWARE_FLASHED_NAME),
          note: 'Power-cycle the controller (or send Reboot autopilot in Vehicle Lab). Its bootloader verifies and flashes /ardupilot.abin on the next boot, then renames it to /ardupilot-flashed.abin.',
        };
      });
    }
    case 'POST camera/lens': {
      const b=z.strictObject({auth,setting:z.enum(['zoom','focus','autofocus']),percent:z.number().min(0).max(100),targetCompId:byte.min(1).optional()}).parse(await readBody());
      const v=g.vehicles.getVehicle(k);
      if(v.connectionStatus!=='connected'||v.heartbeatAgeMs>3000)throw new GcsError('PRECONDITION_FAILED','Camera link stale');
      return g.camera.setLens(k,b.auth,b.setting,b.percent,b.targetCompId);
    }
    case 'POST camera/request': {
      const b = z.strictObject({ info: z.enum(['camera','gimbal','storage','video']), index: byte.default(0),
        targetCompId: byte.min(1).optional() }).parse(await readBody());
      if (b.info === 'gimbal') return g.camera.requestGimbalInformation(k,b.targetCompId);
      if (b.info === 'storage') return g.camera.requestStorageInformation(k,b.index,b.targetCompId);
      if (b.info === 'video') return g.camera.requestVideoStreamInformation(k,b.index,b.targetCompId);
      return g.camera.requestCameraInformation(k,b.targetCompId);
    }
    case 'POST camera/stop':
    case 'POST camera/video/start':
    case 'POST camera/video/stop': {
      const b = camera.parse(await readBody());
      if (route === 'camera/stop') return g.camera.stopImageCapture(k,b.auth,b.targetCompId);
      if (route === 'camera/video/start') return g.camera.startVideoCapture(k,b.auth,b);
      return g.camera.stopVideoCapture(k,b.auth,b.streamId,b.targetCompId);
    }
    case 'POST flight/goto': {
      const b = z.strictObject({ auth, latDeg: z.number(), lonDeg: z.number(), altM: z.number() }).parse(await readBody());
      return g.flightControl.gotoLocation(k,b.latDeg,b.lonDeg,b.altM,b.auth);
    }
    case 'POST flight/roi': {
      const b = z.strictObject({ auth, latDeg: z.number(), lonDeg: z.number(), altM: z.number() }).parse(await readBody());
      return g.flightControl.setRoiLocation(k,b.latDeg,b.lonDeg,b.altM,b.auth);
    }
    case 'POST flight/roi/clear': {
      const b = z.strictObject({ auth }).parse(await readBody());
      return g.flightControl.clearRoi(k,b.auth);
    }
    case 'POST flight/speed': {
      const b = z.strictObject({ auth, speedMs: z.number() }).parse(await readBody());
      return g.flightControl.changeSpeed(k,b.speedMs,b.auth);
    }
    case 'POST flight/heading': {
      const b = z.strictObject({
        auth,
        angleDeg: z.number(),
        speedDps: z.number(),
        direction: z.union([z.literal(1), z.literal(-1)]),
        relative: z.boolean(),
      }).parse(await readBody());
      return g.flightControl.setHeading(k, b.angleDeg, b.speedDps, b.direction, b.relative, b.auth);
    }
    case 'POST flight/set-home': {
      const b = z.strictObject({
        auth,
        useCurrent: z.boolean(),
        latDeg: z.number().optional(),
        lonDeg: z.number().optional(),
        altM: z.number().optional(),
      }).parse(await readBody());
      return g.flightControl.setHome(k, b.useCurrent, b.latDeg, b.lonDeg, b.altM, b.auth);
    }
    case 'POST flight/fence': {
      const b = z.strictObject({
        auth,
        enabled: z.boolean(),
        blockMandatory: z.boolean().default(false),
      }).parse(await readBody());
      return g.flightControl.setFenceEnabled(k, b.enabled, b.blockMandatory, b.auth);
    }
    case 'POST flight/gimbal': {
      const b = z.strictObject({
        auth,
        pitchDeg: z.number(),
        rollDeg: z.number(),
        yawDeg: z.number(),
      }).parse(await readBody());
      return g.flightControl.setGimbal(k, b.pitchDeg, b.rollDeg, b.yawDeg, b.auth);
    }
    case 'POST flight/vtol': {
      const b = z.strictObject({
        auth,
        state: z.enum(['mc', 'fw']),
      }).parse(await readBody());
      return g.flightControl.setVtolTransition(k, b.state, b.auth);
    }
    case 'POST flight/follow-target': {
      const b = z.strictObject({ auth, latDeg: z.number(), lonDeg: z.number(), altM: z.number(), timestampMs: z.number() }).parse(await readBody());
      return g.flightControl.followTarget(k,b.latDeg,b.lonDeg,b.altM,b.timestampMs,b.auth);
    }
    case 'POST flight/pause':
    case 'POST flight/resume': {
      const b = z.strictObject({ auth }).parse(await readBody());
      return g.flightControl.pauseOrContinue(k,route === 'flight/resume',b.auth);
    }
    case 'POST flight/mission/current': {
      const b = z.strictObject({ auth, seq }).parse(await readBody());
      await g.flightControl.setCurrentMissionItem(k,b.seq,b.auth);
      return { sent: true, confirmed: true, wireSequence: b.seq };
    }
    case 'POST flight/mission/select': {
      const b = z.strictObject({ auth, action: seq, firstSeen: z.number(), items: z.array(z.unknown()).min(1), hardwareUid: z.string().min(1).optional() }).parse(await readBody());
      const plan = await g.missions.downloadMission(k);
      const vehicle = g.vehicles.getVehicle(k);
      const liveUid = g.vehicles.getHardwareIds(k).join(':') || null;
      if (b.hardwareUid && liveUid !== b.hardwareUid)
        throw new GcsError('CONFLICT', 'Physical controller UID does not match the saved mission recovery snapshot.');
      if (vehicle.firstSeenAtMs !== b.firstSeen || !plan.items[b.action] ||
          JSON.stringify(plan.items) !== JSON.stringify(b.items))
        throw new GcsError('CONFLICT', 'Mission or controller changed. Refresh the action list.');
      const wireSequence = b.action + (vehicle.identity.firmwareFamily === 'ardupilot' ? 1 : 0);
      await g.flightControl.setCurrentMissionItem(k, wireSequence, b.auth);
      return { confirmed: true, action: b.action, wireSequence };
    }
    case 'POST flight/mission/start': {
      const b = z.strictObject({ auth, first: seq.default(0), last: seq.default(0) }).parse(await readBody());
      if (b.last && b.first > b.last) throw new GcsError('VALIDATION_ERROR','Invalid mission range');
      return g.flightControl.startMission(k,b.auth,b.first,b.last);
    }
    default: return undefined;
  }
}
