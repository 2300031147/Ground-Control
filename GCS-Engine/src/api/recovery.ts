import type { UsbDiscovery } from './usb.js';
import { classifyUsb } from './usbIdentity.js';
import {
  assertUsbFirmwareTarget,
  describeOfflinePackageConflict,
  firmwareTargetMatchLevel,
  independentTargetEvidence,
  isAmbiguousSharedBoardId,
  offlinePackageIdentityKey,
  radioLinkIdentity,
  usbFirmwareModel,
} from '../services/firmware-flash/compatibility.js';
import { UsbIdentityTransitionService, type UsbDeviceObservation } from '../services/firmware-flash/usb-identity-transition.js';
import { exactFirmwareVersion } from '../services/firmware-flash/install-sessions.js';
import {
  assertRadioLinkSelection, radioLinkModels, type RadioLinkProbe, type RadioLinkSelection,
} from '../services/firmware-flash/radiolink.js';
import { inspectDfu } from '../services/firmware-flash/dfu.js';
import { recoveryImage, recoverySelection } from '../services/firmware-flash/dfu-recovery.js';
import {
  bootloaderRecoveryApprovalSchema,
  fetchOfficialPx4Bootloader,
  inspectBootloaderImage,
  listBootloaderRecoveryTargets,
  rebootBootloaderSchema,
  rebootVehicleToBootloader,
  updateBootloaderSchema,
  updateVehicleBootloader,
  validateBootloaderRecoveryApproval,
  verifyRadioLinkHc32BootloaderFile,
} from '../services/firmware-flash/bootloader-recovery.js';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { GcsBackendApi } from './index.js';
import { GcsError, type VehicleKey } from '../models/index.js';
import { parseFirmwareImage, type FlashProgress } from '../services/firmware-flash/index.js';
import { selectFirmwareAdapter } from '../firmware/index.js';

const port = z.string().min(1).max(256);
const fpvDfuRecovery = recoverySelection.extend({
  serial: z.string().regex(/^(?!0+$)[a-f0-9]{8,32}$/i),
  backupHash: z.string().regex(/^[a-f0-9]{64}$/),
  state: z.enum(['blank', 'unidentified']),
  confirmModel: z.literal(true),
  confirmRevision: z.literal(true).optional(),
  revision: z.string().min(1).max(128).optional(),
  confirmBootloader: z.literal(true).optional(),
}).refine(v => (v.stack === 'ardupilot') === !!v.confirmBootloader,
  'Only an explicit ArduPilot recovery may install a bootloader.');
const blDfuRecovery = bootloaderRecoveryApprovalSchema;
const dfuRecovery = z.union([fpvDfuRecovery, blDfuRecovery]);
const target = z.strictObject({
  port,
  serial: z.string().min(1),
  confirmBench: z.literal(true),
  autoReboot: z.boolean().optional(),
  radioLinkModelHint: z.enum(radioLinkModels).optional(),
  // Operator explicitly confirmed THIS physical port (path + topology) after reviewing
  // duplicate-serial candidates. Without it, duplicate serials are rejected outright.
  confirmIdentity: z.boolean().optional(),
  pnpId: z.string().max(512).optional(),
  locationId: z.string().max(128).optional(),
  auth: z.strictObject({ actor: z.string().trim().min(1), authorized: z.literal(true) }).optional(),
});
export interface AutoRebootInfo {
  supported: boolean;
  attempted: boolean;
  sent: boolean;
  acknowledged: boolean;
  fallbackRequired: boolean;
  firmwareFamily: 'ardupilot' | 'px4' | 'radiolink' | 'generic' | 'unknown';
  methodLabel?: string;
  reason?: string;
  expectedTimeoutMs: number;
  initialPort: string;
  initialVidPid: string;
  baselineSerials: string[];
}
const review = z.strictObject({
  session: z.uuid().optional(),
  skipMatching: z.boolean().optional(),
  offerReinstall: z.literal(true).optional(),
  verifyInstalled: z.boolean().optional(),
  radioLink: z.strictObject({
    model: z.enum(radioLinkModels),
    releaseId: z.string().regex(/^[0-9a-f]{64}$/),
    confirmModelAndBootloader: z.literal(true),
    confirmLegacy: z.literal(true).optional(),
  }).optional(),
  port,
  boardId: z.int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  base64: z.base64(),
  confirmBench: z.literal(true),
  // Reviewed package identity, recorded on the persistent install session.
  version: z.string().trim().max(32).optional(),
  family: z.string().trim().min(1).max(64).optional(),
  stack: z.enum(['ardupilot', 'px4', 'radiolink']).optional(),
  manufacturer: z.string().trim().min(1).max(64).optional(),
  hardwareRevision: z.string().trim().min(1).max(64).optional(),
  // Offline-library selection identity, validated against the stored
  // package record for these bytes before any erase.
  libraryPackageId: z.string().trim().min(1).max(128).optional(),
  target: z.string().trim().min(1).max(128).optional(),
  // USB serial of the controller in application mode, captured BEFORE it
  // enters bootloader mode (its bootloader-mode serial often differs).
  applicationSerial: z.string().trim().min(1).max(128).optional(),
});
const execute = z.strictObject({
  ticket: z.uuid(),
  confirmErase: z.literal(true),
  confirmBackup: z.literal(true),
  confirmReinstall: z.literal(true).optional(),
  auth: z.strictObject({ actor: z.string().trim().min(1), authorized: z.literal(true) }),
});
export class Recovery {
  private readonly usbTransitions: UsbIdentityTransitionService;
  private fpv?: { id: string; timer: NodeJS.Timeout; writing: boolean; recovery?: z.infer<typeof dfuRecovery>; approved: boolean };
  private session?: {
    id: string;
    serial: string;
    initialPort: string;
    initialVidPid: string;
    /** USB topology of the operator-confirmed initial device, when reported. */
    initialTopology?: { pnpId?: string; locationId?: string };
    identityConfirmed?: boolean;
    reportedBoardId?: number;
    autoRebooted: boolean;
    baselineSerials: Set<string>;
    timer: NodeJS.Timeout;
    initialModel?: ReturnType<typeof usbFirmwareModel>;
    probe?: {
      radioLink?: RadioLinkProbe;
      port: string;
      boardId: number;
      boardRev: number;
      blRev: number;
      flashSize: number;
      vendorId: string;
      productId?: string;
      pnpId?: string;
      locationId?: string;
    };
  };
  constructor(
    private readonly usb?: Pick<UsbDiscovery, 'suspend' | 'resume' | 'releaseForFirmware' | 'status'> &
      Partial<Pick<UsbDiscovery, 'expectRestart'>>,
    usbTransitions?: UsbIdentityTransitionService,
  ) {
    this.usbTransitions = usbTransitions ?? new UsbIdentityTransitionService();
  }
  get exclusive() {
    return this.busy || !!this.session || !!this.fpv;
  }
  private cancelWhenIdle = false;
  endSession() {
    if (this.fpv) {
      clearTimeout(this.fpv.timer);
      this.fpv = undefined;
      this.usb?.resume();
    }
    if (!this.session) return;
    clearTimeout(this.session.timer);
    this.usbTransitions.removeSession(this.session.id);
    this.cancelWhenIdle = false;
    this.session = undefined;
    this.pending = undefined;
    this.usb?.resume();
  }
  private async begin(g: GcsBackendApi, body: unknown) {
    const { serial, port, autoReboot, radioLinkModelHint, confirmIdentity, pnpId, locationId, auth } = target.parse(body);
    if (!this.usb || this.session) throw new GcsError('CONFLICT', 'Finish the current USB session first.');
    await this.usb.suspend();
    try {
      const devices = await g.connections.listSerialDevices();
      const device = devices.find((d) => d.path === port && d.serialNumber === serial);
      // Identical controllers may share a USB serial (clones/blank serials). Never guess:
      // duplicates require the operator to have confirmed this exact physical port.
      if (devices.filter((d) => d.serialNumber === serial && classifyUsb(d).recoveryEligible).length > 1 && confirmIdentity !== true)
        throw new GcsError('CONFLICT', 'Multiple boards have this USB serial number. Select the exact port and confirm its identity, or disconnect the other controllers.');
      if (device && confirmIdentity === true) {
        if ((locationId && device.locationId && locationId !== device.locationId) ||
            (pnpId && device.pnpId && pnpId !== device.pnpId))
          throw new GcsError('CONFLICT', 'The selected USB port identity changed since it was confirmed. Select and confirm the controller again.');
      }
      if (!device || !classifyUsb(device).recoveryEligible)
        throw new GcsError('PRECONDITION_FAILED', 'Select the direct USB controller again.');
      const link = this.usb.status().ports.find((d) => d.path === port && !d.radio);
      const live = g.vehicles.listVehicles().find(v => v.connectionStatus === 'connected' &&
        v.identity.linkId === link?.linkId && v.identity.componentId === 1);
      const hardware = live?.identity.hardware;
      const reported = hardware?.vendorId !== 0x8836 ? undefined :
        hardware.productId === 0x1718 ? 'CrossRace' : hardware.productId === 0x1717 ? 'CrossFlight' : undefined;
      const initialModel = radioLinkIdentity(device, radioLinkModelHint ?? reported) ?? usbFirmwareModel(device);
      if (initialModel && hardware?.apjBoardId && hardware.apjBoardId !== 3)
        throw new GcsError('CONFLICT', 'Connected controller and USB label report different boards.');
      if (
        g.vehicles
          .listVehicles()
          .some(
            (v) =>
              v.connectionStatus !== 'disconnected' &&
              (v.connectionStatus !== 'connected' ||
                !link ||
                v.identity.linkId !== link.linkId ||
                v.armed !== false),
          )
      )
        throw new GcsError('PRECONDITION_FAILED', 'Disarm and disconnect other vehicles before updating.');

      const initialVidPid = [device.vendorId, device.productId]
        .map((v) => v?.toLowerCase().replace(/^0x/, '') ?? '')
        .join(':');
      const baselineSerials = new Set(
        devices
          .filter((d) => d.serialNumber && d.serialNumber !== serial && classifyUsb(d).recoveryEligible)
          .map((d) => d.serialNumber!),
      );
      const family: AutoRebootInfo['firmwareFamily'] = initialModel
        ? 'radiolink'
        : live
          ? selectFirmwareAdapter(live.identity.autopilotCode).family
          : 'unknown';

      const autoRebootStatus: AutoRebootInfo = {
        supported: false,
        attempted: false,
        sent: false,
        acknowledged: false,
        fallbackRequired: true,
        firmwareFamily: family,
        expectedTimeoutMs: 12000,
        initialPort: port,
        initialVidPid,
        baselineSerials: [...baselineSerials],
      };

      if (autoReboot && live) {
        if (live.armed !== false) {
          throw new GcsError('PRECONDITION_FAILED', 'Vehicle must be confirmed disarmed before rebooting into bootloader mode.');
        }
        const spec = selectFirmwareAdapter(live.identity.autopilotCode).getBootloaderRebootSpec();
        autoRebootStatus.supported = spec.supported;
        autoRebootStatus.methodLabel = spec.methodLabel;
        autoRebootStatus.expectedTimeoutMs = spec.expectedTimeoutMs;

        if (!spec.supported) {
          autoRebootStatus.reason = spec.note;
        } else if (!live.identity.trusted) {
          autoRebootStatus.reason = 'Controller identity is not trusted yet. Trust it for automatic reboot, or unplug and reconnect manually.';
        } else if (!auth) {
          autoRebootStatus.reason = 'Operator authorization missing for automatic reboot. Unplug and reconnect manually.';
        } else {
          autoRebootStatus.attempted = true;
          this.state = 'rebooting';
          try {
            const reboot = await rebootVehicleToBootloader(g, live.identity.vehicleKey, auth);
            autoRebootStatus.sent = reboot.sent;
            autoRebootStatus.acknowledged = reboot.acknowledged;
            autoRebootStatus.fallbackRequired = reboot.fallbackRequired;
            autoRebootStatus.reason = reboot.reason ?? (initialModel
              ? 'Reboot command sent. Older RadioLink bootloaders without marker d5a4c778 may require manual unplug/replug.'
              : spec.note);
          } catch (e) {
            // Do not abort the session on unexpected reboot rejections; let user fall back manually.
            // Re-throw only if the vehicle became armed or violated safety preconditions.
            if (e instanceof GcsError && e.code === 'PRECONDITION_FAILED' && /disarmed/i.test(e.message)) {
              throw e;
            }
            autoRebootStatus.fallbackRequired = true;
            autoRebootStatus.reason = (e instanceof Error ? e.message : String(e)) + ' Unplug and reconnect manually.';
          }
        }
      } else if (autoReboot && !live) {
        autoRebootStatus.reason = 'No running MAVLink telemetry session on this port. Controller may already be in bootloader mode or needs manual reconnect.';
      }

      // Always release the active telemetry link before polling for bootloader enumeration.
      await this.usb.releaseForFirmware(port);
      if (g.connections.serialInUse(port)) throw new GcsError('CONFLICT', 'Close the manual USB link first.');
      this.pending = undefined;
      this.progress = undefined;
      this.state = autoRebootStatus.sent && !autoRebootStatus.fallbackRequired ? 'rebooting' : 'waiting';
      const id = randomUUID();
      const timer = setTimeout(() => {
        if (this.busy) {
          timer.refresh();
          return;
        }
        this.state = 'session expired';
        this.endSession();
      }, 300000);
      timer.unref();
      this.session = {
        id,
        serial,
        initialPort: port,
        initialVidPid,
        initialTopology: {
          ...(device.pnpId ? { pnpId: device.pnpId } : {}),
          ...(device.locationId ? { locationId: device.locationId } : {}),
        },
        identityConfirmed: confirmIdentity === true,
        reportedBoardId: hardware?.apjBoardId,
        autoRebooted: autoRebootStatus.sent && !autoRebootStatus.fallbackRequired,
        baselineSerials,
        timer,
        initialModel,
      };
      this.usbTransitions.beginSession(id, {
        serialNumber: serial,
        vendorId: device.vendorId,
        productId: device.productId,
        path: device.path,
        mode: 'application',
        ...(hardware?.apjBoardId !== undefined ? { boardId: hardware.apjBoardId } : {}),
        ...(hardware?.px4BoardId !== undefined ? { px4ProductId: hardware.px4BoardId } : {}),
        observedAtMs: Date.now(),
      });
      return { session: id, autoReboot: autoRebootStatus };
    } catch (e) {
      this.usb.resume();
      throw e;
    }
  }
  private async probe(g: GcsBackendApi, body: unknown) {
    const params = target.extend({
      session: z.uuid(),
      allowReidentify: z.boolean().optional(),
    }).parse(body);
    const confirmIdentity = params.confirmIdentity === true;
    const session = this.session;
    if (!session || session.id !== params.session)
      throw new GcsError('UNAUTHORIZED', 'Start a new session for this USB device.');
    const sameSerial = params.serial === session.serial;
    if (!sameSerial && !(params.allowReidentify && session.autoRebooted && session.reportedBoardId))
      throw new GcsError('UNAUTHORIZED', 'Start a new session for this USB device.');
    session.probe = undefined;
    this.pending = undefined;
    if (g.vehicles.listVehicles().some((v) => v.connectionStatus === 'connected'))
      throw new GcsError('PRECONDITION_FAILED', 'Waiting for vehicle links to close.');
    const devices = await g.connections.listSerialDevices();
    const eligible = devices.filter((d) => classifyUsb(d).recoveryEligible);
    let device = eligible.find((d) => d.path === params.port && d.serialNumber === session.serial);
    let reidentifiedBy: 'board-id-after-reboot' | undefined;

    if (!device && params.allowReidentify && session.autoRebooted && session.reportedBoardId) {
      // Only consider re-identification if the original serial disappeared AND exactly one new bootloader appeared.
      const originalStillPresent = eligible.some((d) => d.serialNumber === session.serial);
      const newlyAppeared = eligible.filter((d) => d.serialNumber && !session.baselineSerials.has(d.serialNumber));
      if (!originalStillPresent && newlyAppeared.length === 1 && newlyAppeared[0]!.path === params.port &&
          newlyAppeared[0]!.serialNumber === params.serial) {
        device = newlyAppeared[0]!;
        reidentifiedBy = 'board-id-after-reboot';
      }
    }

    if (!device?.vendorId || !classifyUsb(device).recoveryEligible || g.connections.serialInUse(device.path))
      throw new GcsError('PRECONDITION_FAILED', 'Reconnect the selected USB controller in bootloader mode.');
    // Backend identity enforcement (never trust the frontend alone): a
    // changed serial is accepted only with verified same-port topology or
    // explicit operator confirmation of this exact port. Matching board ID
    // after probing is necessary but never sufficient by itself.
    if (reidentifiedBy) {
      const initial = session.initialTopology;
      const topologyKey = (d: { locationId?: string; pnpId?: string }) => d.locationId || d.pnpId;
      const topologyMatches = !!initial && !!topologyKey(initial) &&
        topologyKey(initial) === topologyKey(device);
      if (!topologyMatches && !confirmIdentity) {
        throw new GcsError(
          'CONFLICT',
          'The controller serial changed after reboot and same-port topology could not be verified. Confirm this exact physical controller with the operator before re-identification.',
        );
      }
    }
    // Duplicate serials: only the operator-confirmed exact port may proceed, and its
    // USB topology (locationId) must still match the confirmed initial device when known.
    // Begin-time confirmation covered the pre-reboot device selection; a post-reboot
    // duplicate must be confirmed again for the exact probed port.
    const identityConfirmed = confirmIdentity;
    if (!reidentifiedBy && eligible.filter(d => d.serialNumber === session.serial).length !== 1 && !identityConfirmed)
      throw new GcsError('CONFLICT', 'Multiple boards share the selected serial number. Confirm the exact controller port, or disconnect the others.');
    if (identityConfirmed && !reidentifiedBy && session.initialTopology?.locationId && device.locationId &&
        session.initialTopology.locationId !== device.locationId)
      throw new GcsError('CONFLICT', 'The confirmed controller is no longer on its USB port (topology changed). Confirm the controller again.');
    const vendor = radioLinkIdentity(device, session.initialModel);
    session.timer.refresh();
    const info = vendor ? await g.firmwareFlash.identify(device.path, vendor) : await g.firmwareFlash.identify(device.path);
    if (vendor && (!('radioLink' in info) || !info.radioLink))
      throw new GcsError('UNSUPPORTED', 'Could not verify the bootloader. Use RadioLink recovery.', { details: { recoveryRequired: 'radiolink' } });
    if (reidentifiedBy) {
      if (info.boardId !== session.reportedBoardId) {
        throw new GcsError(
          'CONFLICT',
          `Newly detected bootloader board ID ${info.boardId} does not match previous controller board ID ${session.reportedBoardId}.`,
        );
      }
      // Task 024: enforce replacement-serial qualification through the shared
      // UsbIdentityTransitionService (unique candidate + matching board
      // evidence + same-port topology or explicit operator confirmation).
      const initial = session.initialTopology;
      const topologyKey = (d: { locationId?: string; pnpId?: string }) => d.locationId || d.pnpId;
      const topologyMatches = !!initial && !!topologyKey(initial) &&
        topologyKey(initial) === topologyKey(device);
      const nowMs = Date.now();
      const candidateObs: UsbDeviceObservation = {
        serialNumber: device.serialNumber!,
        vendorId: device.vendorId,
        productId: device.productId,
        path: device.path,
        mode: 'serial-bootloader',
        boardId: info.boardId,
        observedAtMs: nowMs,
      };
      const allCandidateObs: UsbDeviceObservation[] = eligible
        .filter((d) => !!d.serialNumber && !session.baselineSerials.has(d.serialNumber))
        .map((d) => ({
          serialNumber: d.serialNumber!,
          vendorId: d.vendorId,
          productId: d.productId,
          path: d.path,
          mode: 'serial-bootloader' as const,
          ...(d.path === device.path ? { boardId: info.boardId } : {}),
          observedAtMs: nowMs,
        }));
      const transition = this.usbTransitions.qualify(
        session.id,
        candidateObs,
        allCandidateObs,
        { operatorConfirmedReplacement: confirmIdentity || topologyMatches },
      );
      if (transition.outcome !== 'same-device') {
        throw new GcsError(
          'CONFLICT',
          `Replacement USB serial '${device.serialNumber}' could not be qualified as the same controller (${transition.reason}). Confirm this exact controller and disconnect other devices.`,
          { details: { reason: transition.reason } },
        );
      }
      // Lock the session onto the verified re-enumerated USB serial so review/flash still require exact match.
      session.serial = device.serialNumber!;
    } else if (device.serialNumber) {
      this.usbTransitions.record(session.id, {
        serialNumber: device.serialNumber,
        vendorId: device.vendorId,
        productId: device.productId,
        path: device.path,
        mode: 'serial-bootloader',
        boardId: info.boardId,
        observedAtMs: Date.now(),
      });
    }
    session.probe = {
      ...info, port: device.path, vendorId: device.vendorId, productId: device.productId,
      ...(device.pnpId ? { pnpId: device.pnpId } : {}),
      ...(device.locationId ? { locationId: device.locationId } : {}),
    };
    if (confirmIdentity) session.identityConfirmed = true;
    this.state = 'identified';
    return {
      ...info,
      serial: session.serial,
      port: device.path,
      previousPort: session.initialPort,
      portChanged: device.path !== session.initialPort,
      ...(reidentifiedBy ? { reidentifiedBy } : {}),
    };
  }

  private pending?: {
    ticket: string;
    expires: number;
    port: string;
    serial: string;
    vendorId: string;
    productId: string | undefined;
    geometry: { boardRev: number; blRev: number; flashSize: number; externalCapacity?: number };
    guidedAction?: 'update' | 'reinstall';
    radioLink?: RadioLinkSelection;
    /** Normalized reviewed-package version (x.y.z) recorded at inspect time. */
    firmwareVersion?: string;
    /** Reviewed vehicle type/family (e.g. Copter), when the package declares one. */
    vehicleType?: string;
    /** Reviewed package provenance from the offline library, when declared. */
    manufacturer?: string;
    hardwareRevision?: string;
    /** Offline library package ID selected for this install, when staged from the library. */
    libraryPackageId?: string;
    /** Declared hardware target of the selected package, when known. */
    target?: string;
    /** Application-mode USB serial captured before bootloader entry. */
    applicationSerial?: string;
    /** Reviewed firmware family hint (ardupilot/px4/radiolink), when declared. */
    stackHint?: 'ardupilot' | 'px4' | 'radiolink';
    bytes: Buffer;
    boardId: number;
  };
  private progress?: FlashProgress;
  private busy = false;
  get installing() { return this.fpv?.writing === true || (this.busy && this.state === 'flashing'); }
  get active() { return this.exclusive || (!!this.pending && Date.now() < this.pending.expires); }
  private state = 'idle';
  async handle(g: GcsBackendApi, route: string, body: unknown) {
    if (route === 'GET status') {
      if (this.pending && Date.now() >= this.pending.expires) {
        this.pending = undefined;
        this.state = 'expired';
      }
      return { state: this.state, progress: this.progress, busy: this.busy || !!this.fpv };
    }
    if (route === 'POST bootloaders') {
      return { targets: listBootloaderRecoveryTargets(body) };
    }
    if (route === 'POST bootloader-inspect') {
      return inspectBootloaderImage(body);
    }
    if (route === 'POST bootloader-fetch') {
      return await fetchOfficialPx4Bootloader(body);
    }
    if (route === 'POST radiolink-hc32-verify') {
      return verifyRadioLinkHc32BootloaderFile(body);
    }
    if (route === 'POST reboot-bootloader') {
      const parsed = rebootBootloaderSchema.parse(body);
      return await rebootVehicleToBootloader(g, parsed.vehicleKey as VehicleKey, parsed.auth);
    }
    if (route === 'POST update-bootloader') {
      const parsed = updateBootloaderSchema.parse(body);
      return await updateVehicleBootloader(g, parsed.vehicleKey as VehicleKey, parsed.auth);
    }
    if (route === 'GET devices')
      return {
        devices: (await g.connections.listSerialDevices()).map((d) => {
          const info = classifyUsb(d);
          return { ...d, radioAdapter: info.adapter, recoveryEligible: info.recoveryEligible,
            firmwareModel: usbFirmwareModel(d) };
        }),
      };
    // WebUSB owns DFU transfers in the local UI. Hold off serial discovery and competing sessions.
    if (route === 'POST fpv-begin') {
      const { writing, recovery } = z.strictObject({
        writing: z.boolean(), confirmBench: z.literal(true), recovery: dfuRecovery.optional(),
      }).parse(body);
      if (recovery) {
        if (!writing) throw new GcsError('VALIDATION_ERROR', 'Recovery requires an explicit write review.');
        if ('mode' in recovery) {
          validateBootloaderRecoveryApproval(recovery);
        } else {
          const img = recoveryImage(recovery);
          if (img.requiresRevisionConfirm && recovery.confirmRevision !== true) {
            throw new GcsError('PRECONDITION_FAILED', `Explicit hardware revision confirmation is required for ${img.model}.`);
          }
        }
      }
      if (!this.usb || this.active) throw new GcsError('CONFLICT', 'Finish USB maintenance first.');
      this.busy = true;
      try {
        await this.usb.suspend();
        this.requireIsolation(g);
        const id = randomUUID();
        const timer = setTimeout(() => {
          this.state = 'session expired';
          this.endSession();
        }, 600000);
        timer.unref();
        this.fpv = { id, timer, writing, recovery, approved: false };
        this.progress = undefined;
        this.state = writing ? 'DFU install' : 'DFU backup';
        return { session: id };
      } catch (error) {
        this.usb.resume();
        throw error;
      } finally {
        this.busy = false;
      }
    }
    if (route === 'POST fpv-check' || route === 'POST fpv-end') {
      const { session, recovery, verifiedSerial } = z.strictObject({
        session: z.uuid(), recovery: dfuRecovery.optional(), verifiedSerial: z.string().max(32).optional(),
      }).parse(body);
      if (this.fpv?.id !== session) throw new GcsError('CONFLICT', 'FPV maintenance session expired.');
      if (route === 'POST fpv-end') {
        if (verifiedSerial && this.fpv.approved && this.fpv.recovery &&
            ('mode' in this.fpv.recovery || this.fpv.recovery.stack === 'ardupilot') &&
            this.fpv.recovery.serial === verifiedSerial)
          this.usb?.expectRestart?.(verifiedSerial);
        this.endSession();
        this.state = 'idle';
      } else {
        if (!this.fpv.writing || this.fpv.approved || !isDeepStrictEqual(recovery, this.fpv.recovery))
          throw new GcsError('CONFLICT', 'USB write review changed or already used. Start over.');
        if (recovery) {
          if ('mode' in recovery) {
            validateBootloaderRecoveryApproval(recovery);
          } else {
            const img = recoveryImage(recovery);
            if (img.requiresRevisionConfirm && recovery.confirmRevision !== true) {
              throw new GcsError('PRECONDITION_FAILED', `Explicit hardware revision confirmation is required for ${img.model}.`);
            }
          }
        }
        this.requireIsolation(g);
        this.fpv.approved = true;
        this.fpv.timer.refresh();
      }
      return { ok: true };
    }
    if (this.fpv) throw new GcsError('CONFLICT', 'Finish FPV firmware maintenance first.');
    if (
      this.busy &&
      route === 'POST cancel' &&
      this.session &&
      this.state !== 'flashing' &&
      z.strictObject({ session: z.uuid() }).parse(body).session === this.session.id
    ) {
      this.cancelWhenIdle = true;
      return { cancelled: true };
    }
    if (this.busy) throw new GcsError('CONFLICT', 'Recovery already running');
    if (route === 'POST begin' || route === 'POST probe') {
      this.busy = true;
      try {
        return await (route === 'POST begin' ? this.begin(g, body) : this.probe(g, body));
      } finally {
        this.busy = false;
        if (this.cancelWhenIdle) this.endSession();
      }
    }
    if (route === 'POST cancel') {
      if (this.session && z.strictObject({ session: z.uuid() }).parse(body).session !== this.session.id)
        throw new GcsError('UNAUTHORIZED', 'Session changed');
      if (this.session && this.pending?.guidedAction === 'reinstall')
        this.usb?.expectRestart?.(this.session.serial);
      this.endSession();
      this.pending = undefined;
      this.state = 'cancelled';
      return { cancelled: true };
    }
    if (route !== 'POST inspect' && route !== 'POST execute') return undefined;
    this.busy = true;
    try {
      const inspect = route === 'POST inspect';
      const b = inspect ? review.parse(body) : undefined;
      if (b?.offerReinstall && (!b.skipMatching || b.verifyInstalled))
        throw new GcsError('VALIDATION_ERROR', 'Reinstall requires a guided comparison with the installed firmware.');
      if (
        b &&
        (this.session || b.session || b.skipMatching) &&
        (!this.session?.probe || this.session.id !== b.session)
      )
        throw new GcsError('PRECONDITION_FAILED', 'Identify this USB controller again.');
      this.session?.timer.refresh();
      const previous = this.pending;
      this.pending = undefined;
      this.progress = undefined;
      if (!inspect) {
        const approval = execute.parse(body);
        if (!previous || approval.ticket !== previous.ticket || Date.now() >= previous.expires)
          throw new GcsError('UNAUTHORIZED', 'Inspect again before erasing');
        if ((previous.guidedAction === 'reinstall') !== (approval.confirmReinstall === true))
          throw new GcsError('UNAUTHORIZED', 'Erase confirmation does not match the reviewed firmware action.');
      }
      const path = b?.port ?? previous!.port;
      const devices = await g.connections.listSerialDevices();
      const device = devices.find((d) => d.path === path);
      const probe = this.session?.probe;
      const serial = this.session?.serial;
      if (probe && this.session?.identityConfirmed) {
        // Operator-confirmed exact port: lock to the probed device (path + serial +
        // VID/PID + topology) instead of requiring a globally unique serial, so an
        // identical twin on another port cannot be flashed by mistake.
        const confirmed = devices.find((d) => d.path === probe.port && d.serialNumber === serial &&
          d.vendorId?.toLowerCase().replace(/^0x/, '') === probe.vendorId?.toLowerCase().replace(/^0x/, '') &&
          (probe.productId === undefined || d.productId?.toLowerCase().replace(/^0x/, '') === probe.productId.toLowerCase().replace(/^0x/, '')) &&
          (probe.locationId === undefined || d.locationId === undefined || d.locationId === probe.locationId));
        if (!confirmed)
          throw new GcsError('CONFLICT', 'The confirmed controller port changed since identification. Identify the controller again.');
      } else if (probe && devices.filter(d => d.serialNumber === serial && classifyUsb(d).recoveryEligible).length !== 1) {
        throw new GcsError('CONFLICT', 'The selected USB serial number is missing or duplicated. Identify the controller again.');
      }
      const selection = b ? b.radioLink : previous?.radioLink;
      const vendor = probe?.radioLink;
      assertUsbFirmwareTarget(device, b?.boardId ?? previous?.boardId, vendor?.usbModel);
      if (vendor || selection) {
        if (!vendor || !selection || !device || (b && (!b.skipMatching || b.verifyInstalled)) ||
            (b && b.sha256 !== selection.releaseId) ||
            radioLinkIdentity(device, this.session?.initialModel) !== vendor.usbModel)
          throw new GcsError('CONFLICT', 'Identify one controller and confirm its official RadioLink package.');
        assertRadioLinkSelection(vendor, selection);
      }
      const classification = device && classifyUsb(device);
      if (classification?.adapter)
        throw new GcsError(
          'PRECONDITION_FAILED',
          'Radio and generic USB-UART adapters cannot be used for direct USB recovery',
        );
      if (
        !device?.serialNumber ||
        !device.vendorId ||
        !classification?.recoveryEligible ||
        (!inspect &&
          (device.serialNumber !== previous!.serial ||
            device.vendorId !== previous!.vendorId ||
            device.productId !== previous!.productId))
      )
        throw new GcsError(
          'PRECONDITION_FAILED',
          'Select a directly connected USB bootloader with a stable serial number',
        );
      if (g.vehicles.listVehicles().some((v) => v.connectionStatus === 'connected'))
        throw new GcsError('PRECONDITION_FAILED', 'Disconnect vehicle links before recovery');
      if (g.connections.serialInUse(path)) throw new GcsError('CONFLICT', 'Close the USB telemetry link first.');
      if (
        probe &&
        (probe.port !== path ||
          this.session?.serial !== device.serialNumber ||
          probe.vendorId !== device.vendorId ||
          probe.productId !== device.productId ||
          probe.boardId !== (b?.boardId ?? previous?.boardId))
      )
        throw new GcsError('CONFLICT', 'Controller changed since identification.');
      const bytes = b ? Buffer.from(b.base64, 'base64') : previous!.bytes;
      const digest = createHash('sha256').update(bytes).digest('hex');
      if (b && digest !== b.sha256) throw new GcsError('VALIDATION_ERROR', 'Firmware digest mismatch');
      const image = parseFirmwareImage(bytes);
      // Offline-library package identity enforcement (backend): when these
      // exact bytes match a stored library package by SHA-256, that record
      // is the authority for board/model/revision. Its board ID must agree
      // with the parsed image header, and any client-declared provenance
      // (manufacturer / hardware revision / vehicle type from the picker)
      // must agree with the record — a frontend claim alone is never
      // trusted to bind a different model or revision than reviewed.
      const libraryPackages = (await g.firmwareLibrary.list()).packages;
      const hashMatches = libraryPackages.filter((p) => p.sha256.toLowerCase() === digest);
      let libraryRecord = hashMatches[0];
      const declaredPackageId = inspect ? b?.libraryPackageId : previous?.libraryPackageId;
      const declaredTarget = inspect ? b?.target : previous?.target;
      // Resolve the selected package BY ID first, then check its stored
      // checksum against these exact bytes — a stale or fabricated package
      // ID, or a record for different bytes, never passes.
      if (declaredPackageId) {
        const byId = libraryPackages.find((p) => p.packageId === declaredPackageId);
        if (!byId) {
          if (!libraryRecord) {
            throw new GcsError('CONFLICT', `Selected offline library package '${declaredPackageId}' does not match any stored package for this firmware digest. Refusing to use it.`);
          }
          throw new GcsError('CONFLICT', `Selected offline library package '${declaredPackageId}' does not match the stored package '${libraryRecord.packageId}' for this firmware digest. Refusing to use it.`);
        }
        if (byId.sha256.toLowerCase() !== digest) {
          throw new GcsError('CONFLICT', `Selected offline library package '${declaredPackageId}' has stored checksum ${byId.sha256}, which does not match this firmware digest ${digest}. Refusing to use it.`);
        }
        libraryRecord = byId;
      }
      if (libraryRecord) {
        const norm = (v?: string) => v?.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
        const declaredManufacturer = inspect ? b?.manufacturer : previous?.manufacturer;
        const declaredRevision = inspect ? b?.hardwareRevision : previous?.hardwareRevision;
        const declaredVehicle = inspect ? b?.family : previous?.vehicleType;
        const declaredVersion = inspect ? exactFirmwareVersion(b?.version) : previous?.firmwareVersion;
        // Per-candidate mismatch reason, or null when the record agrees
        // with the parsed image and every declared provenance field.
        // Exact hardware target: normalized equality, the record
        // manufacturer's name wrapping the model, or a reviewed alias —
        // never substring similarity ('Pixhawk4' ≠ 'Pixhawk4Mini').
        const mismatchOf = (candidate: (typeof hashMatches)[number]): string | null => {
          // Tri-state target outcome: a confirmed mismatch refuses; an
          // 'unknown' comparison (a missing name on either side) may bind
          // only with independent hardware evidence — never on the
          // record's self-claimed name alone, and never on a shared board
          // ID (board 3 covers mini-pix and the RadioLink family).
          const recordVsImage = firmwareTargetMatchLevel(candidate.target, image.model, candidate.manufacturer);
          if (recordVsImage === 'mismatch') {
            return `Offline library package target '${candidate.target}' does not match the image hardware target '${image.model ?? 'unknown'}'. Refusing to use it.`;
          }
          if (recordVsImage === 'unknown' &&
              !independentTargetEvidence(image.model, candidate.boardId, image.boardId)) {
            return `Hardware target cannot be verified for offline library package '${candidate.packageId}': the ${candidate.target ? 'image hardware target is unknown' : 'library record target is unknown'} and there is no independent evidence (the image names no hardware${candidate.boardId === undefined ? ' and the record declares no board ID' : isAmbiguousSharedBoardId(image.boardId) ? ' and board ID ' + image.boardId + ' is shared by multiple models' : ' and the record board ID does not agree with the image board ID ' + image.boardId}). Re-save the package with its hardware target and board ID, or select a package that records them. Refusing to use it.`;
          }
          if (declaredTarget) {
            const declaredVsRecord = firmwareTargetMatchLevel(declaredTarget, candidate.target, candidate.manufacturer);
            if (declaredVsRecord === 'mismatch') {
              return `Selected package target '${declaredTarget}' does not match the offline library record target '${candidate.target}'. Refusing to use it.`;
            }
            if (declaredVsRecord === 'unknown' &&
                firmwareTargetMatchLevel(declaredTarget, image.model, candidate.manufacturer) !== 'match') {
              return `Selected package target '${declaredTarget}' cannot be verified against the offline library record (which records no hardware target) or the image hardware target '${image.model ?? 'unknown'}'. Refusing to use it.`;
            }
          }
          if (candidate.boardId !== undefined && candidate.boardId !== image.boardId) {
            return `Offline library package ${candidate.target} ${candidate.version} records board ID ${candidate.boardId}, but the image header reports board ID ${image.boardId}. Refusing to use it.`;
          }
          if (declaredManufacturer && candidate.manufacturer && norm(declaredManufacturer) !== norm(candidate.manufacturer)) {
            return `Selected package manufacturer '${declaredManufacturer}' does not match the offline library record manufacturer '${candidate.manufacturer}' for this firmware digest. Refusing to use it.`;
          }
          if (declaredRevision && !candidate.hardwareRevision) {
            return `Selected package hardware revision '${declaredRevision}' cannot be verified because offline library record '${candidate.packageId}' records no hardware revision. Refusing to use it.`;
          }
          if (declaredRevision && candidate.hardwareRevision && norm(declaredRevision) !== norm(candidate.hardwareRevision)) {
            return `Selected package hardware revision '${declaredRevision}' does not match the offline library record revision '${candidate.hardwareRevision}' for this firmware digest. Refusing to use it.`;
          }
          if (declaredVehicle && candidate.vehicleType && norm(declaredVehicle) !== norm(candidate.vehicleType)) {
            return `Selected package vehicle type '${declaredVehicle}' does not match the offline library record vehicle type '${candidate.vehicleType}' for this firmware digest. Refusing to use it.`;
          }
          if (declaredVersion && candidate.version && exactFirmwareVersion(candidate.version) !== declaredVersion) {
            return `Selected package version '${declaredVersion}' does not match the offline library record version '${candidate.version}' for this firmware digest. Refusing to use it.`;
          }
          return null;
        };
        if (!declaredPackageId && hashMatches.length > 1) {
          // Identical bytes under several records (Task 010): never pick
          // arbitrarily or silently collapse conflicting records. Declared
          // provenance + image evidence must narrow the candidates to one
          // identity; conflicting survivors require explicit package-ID
          // selection and expose the exact conflicting fields.
          const survivors = hashMatches.filter((c) => !mismatchOf(c));
          if (survivors.length === 0) {
            const { conflictingFields, summary } = describeOfflinePackageConflict(hashMatches);
            throw new GcsError(
              'CONFLICT',
              `No stored offline library package for this firmware digest matches the image and selected metadata (${summary}). Refusing to use it.`,
              { details: { sha256: digest, reason: 'conflicting-offline-package-metadata', conflictingFields, candidates: hashMatches.map((p) => p.packageId) } },
            );
          }
          if (new Set(survivors.map(offlinePackageIdentityKey)).size > 1) {
            const { conflictingFields, summary } = describeOfflinePackageConflict(survivors);
            throw new GcsError(
              'CONFLICT',
              `Multiple offline library packages contain identical firmware bytes but record conflicting metadata (${summary}). Select the exact package by ID. Refusing to guess.`,
              { details: { sha256: digest, reason: 'conflicting-offline-package-metadata', conflictingFields, candidates: survivors.map((p) => p.packageId) } },
            );
          }
          libraryRecord = [...survivors].sort((a, b2) => a.packageId.localeCompare(b2.packageId))[0];
        } else {
          const mismatch = mismatchOf(libraryRecord);
          if (mismatch) throw new GcsError('CONFLICT', mismatch);
        }
      }
      // Stack identity must agree with the validated package contents
      // (Prompt 6): a client-declared stack — e.g. derived from the
      // controller's currently installed firmware — never overrides the
      // format parsed from these exact bytes. Conflicting or radiolink
      // claims outside the verified RadioLink vendor path are refused
      // before any erase can be armed.
      const declaredStack = inspect ? b?.stack : previous?.stackHint;
      if (!vendor && declaredStack) {
        const contentsStack = image.format === 'apj' ? 'ardupilot' : 'px4';
        if (declaredStack !== contentsStack) {
          throw new GcsError(
            'CONFLICT',
            `Selected package stack '${declaredStack}' does not match the firmware contents format '${image.format}' (stack '${contentsStack}'). Refusing to use it.`,
          );
        }
      }
      this.state = inspect ? 'inspecting' : 'flashing';
      // Persistent install session, recorded before erase so an interrupted serial
      // install is detected after an app restart (never auto-resumed).
      const installSession = inspect
        ? undefined
        : g.installSessions.begin({
            kind: 'serial',
            // Normalized firmware family (never the raw container format).
            stack: vendor
              ? 'radiolink'
              : (previous?.stackHint ?? (image.format === 'apj' ? 'ardupilot' : String(image.format))),
            target: image.description ?? undefined,
            boardId: String(b?.boardId ?? previous!.boardId),
            controllerSerial: device.serialNumber,
            // Application-mode identity captured before bootloader entry
            // (when the caller supplied it); backend verification fills it
            // in from observed evidence when absent.
            applicationSerial: previous?.applicationSerial,
            firmwareSha256: digest,
            firmwareVersion: previous?.firmwareVersion,
            vehicleType: previous?.vehicleType,
            // Validated RadioLink model (assertRadioLinkSelection +
            // checkRadioLinkBytes/Image above) persisted independently
            // of the generic image description in `target` (Prompt 12);
            // manufacturer-specific package restrictions stay bound to it.
            radioLinkModel: vendor && selection ? selection.model : undefined,
            manufacturer: vendor ? 'RadioLink' : previous?.manufacturer,
            hardwareRevision: previous?.hardwareRevision,
            // Bind the exact reviewed library package (validated above
            // against these bytes) to the persistent install session.
            libraryPackageId: libraryRecord?.packageId ?? previous?.libraryPackageId,
          });
      const result = await g.firmwareFlash.flashFirmware({
        portPath: path,
        usbDevice: device,
        radioLink: vendor && selection ? { probe: vendor, selection } : undefined,
        firmwareBytes: bytes,
        expectedBoardId: b?.boardId ?? previous!.boardId,
        inspectOnly: inspect,
        inspectedGeometry: inspect ? probe : previous!.geometry,
        guidedAction: inspect ? undefined : previous!.guidedAction,
        verifyInstalled: b?.verifyInstalled === true || b?.skipMatching === true,
        confirmErase: !inspect,
        ...(installSession
          ? { installSessionId: installSession.sessionId, installSessions: g.installSessions }
          : {}),
        onProgress: (p) => (this.progress = p),
      });
      const matched = b?.skipMatching === true && result.crcVerified;
      if (matched && !b?.offerReinstall) {
        // No erase was performed: clear the just-begun session record without
        // claiming a completed install.
        if (installSession) {
          try {
            g.installSessions.dismiss(installSession.sessionId, { controllerSerial: device.serialNumber }, 'Already-installed firmware matched readback; no erase performed.');
          } catch { /* best-effort; the flash result is authoritative */ }
        }
        this.state = 'matched';
        this.usb?.expectRestart?.(device.serialNumber);
        this.endSession();
        return { ...result, sha256: digest, alreadyInstalled: true };
      }
      if (b?.verifyInstalled) {
        if (installSession) {
          try {
            g.installSessions.dismiss(installSession.sessionId, { controllerSerial: device.serialNumber }, 'Installed-firmware comparison only; no erase performed.');
          } catch { /* best-effort; the flash result is authoritative */ }
        }
        this.state = result.crcVerified ? 'matched' : 'mismatch';
        return { ...result, sha256: digest };
      }
      if (!inspect) {
        this.state = 'verified';
        const verifiedAt = ('verifiedAt' in result && result.verifiedAt) ? result.verifiedAt : Date.now();
        this.usb?.expectRestart?.(device.serialNumber);
        this.endSession();
        // The install session stays in restart-requested (flash readback
        // verified) until startup verification confirms the running firmware.
        return { ...result, verifiedAt, ...(installSession ? { installSessionId: installSession.sessionId } : {}) };
      }
      const ticket = randomUUID(),
        expires = Date.now() + 60000;
      this.pending = {
        ticket,
        expires,
        port: path,
        serial: device.serialNumber,
        vendorId: device.vendorId,
        productId: device.productId,
        geometry: { boardRev: result.boardRev, blRev: result.blRev, flashSize: result.flashSize,
          externalCapacity: 'externalCapacity' in result ? result.externalCapacity : undefined },
        guidedAction: matched ? 'reinstall' : b?.skipMatching ? 'update' : undefined,
        bytes,
        radioLink: selection,
        boardId: image.boardId,
        // Preserve the exact reviewed version including prerelease
        // identifiers (4.7.3-beta1, 1.17.0-rc2), normalized through the
        // same parser session creation and startup verification use.
        firmwareVersion: exactFirmwareVersion(b?.version),
        vehicleType: b?.family,
        manufacturer: b?.manufacturer,
        hardwareRevision: b?.hardwareRevision,
        libraryPackageId: b?.libraryPackageId,
        target: b?.target,
        applicationSerial: b?.applicationSerial,
        stackHint: b?.stack,
      };
      this.state = matched ? 'matched' : 'review';
      return {
        ...result,
        ...(matched && { alreadyInstalled: true }),
        ticket,
        expires,
        sha256: digest,
        format: image.format,
        imageSize: image.imageSize,
        externalSize: image.externalBytes?.length ?? 0,
        description: image.description,
      };
    } catch (e) {
      this.state = 'failed';
      if (route === 'POST execute') this.endSession();
      throw e;
    } finally {
      this.busy = false;
      if (this.cancelWhenIdle) this.endSession();
    }
  }
  private requireIsolation(g: GcsBackendApi) {
    if (g.vehicles.listVehicles().some(v => v.connectionStatus !== 'disconnected') ||
        g.connections.listLinks().some(link => link.state !== 'disconnected'))
      throw new GcsError('PRECONDITION_FAILED', 'Disconnect all vehicle links before using USB DFU.');
  }
}

// This route has no transport access and cannot issue a flash ticket.
export function inspectPackage(body: unknown) {
  const { base64, boardId, sha256 } = z
    .strictObject({
      base64: z.base64(),
      boardId: z.int().positive().optional(),
      sha256: z
        .string()
        .regex(/^[0-9a-f]{64}$/i)
        .optional(),
    })
    .parse(body);
  const bytes = Buffer.from(base64, 'base64');
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (sha256 && digest !== sha256.toLowerCase()) throw new GcsError('VALIDATION_ERROR', 'Package digest mismatch');
  if (bytes.subarray(-8, -5).toString('ascii') === 'UFD' || bytes.subarray(0, 5).toString('ascii') === 'DfuSe') {
    if (boardId)
      throw new GcsError(
        'VALIDATION_ERROR',
        'DFU uses USB identifiers. Clear the serial board ID for inspection.',
      );
    return {
      ...inspectDfu(bytes),
      sha256: digest,
      digestChecked: !!sha256,
      boardChecked: false,
      hardwareInspected: false,
    };
  }
  const image = parseFirmwareImage(bytes);
  if (boardId && image.boardId !== boardId)
    throw new GcsError('VALIDATION_ERROR', 'Package board ID differs from the requested board');
  const { imageBytes, ...manifest } = image;
  return {
    ...manifest,
    sha256: digest,
    digestChecked: !!sha256,
    boardChecked: !!boardId,
    hardwareInspected: false,
  };
}
