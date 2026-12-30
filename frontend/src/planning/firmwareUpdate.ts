import { crossFlightUsb, vehicleFamily } from './firmwareTargets.ts';
import type { Vehicle } from '../contracts.ts';
import { isLive } from '../api/controllers.ts';
import type { Restart } from './dfuse.ts';
export type Stack = 'ardupilot' | 'px4';
export type RadioLinkModel = 'CrossFlight' | 'CrossFlight-CE' | 'CrossRace' | 'CrossRace-Pro';
// 8836:1717 is a family hint. Only a more specific USB label distinguishes CE and Pro.
export function radioLinkMatches(hint: RadioLinkModel | null | undefined, model?: string) {
  if (!hint) return true;
  if (hint === 'CrossFlight') return model !== 'CrossRace';
  return hint === model;
}
export interface RadioLinkProbe {
  usbModel: RadioLinkModel;
  model?: RadioLinkModel;
  installed?: { family: string; version: string };
}
export interface Release {
  legacy?: boolean;
  id: string;
  model: string;
  family: string;
  version: string;
  channel: 'Stable' | 'Beta' | 'Previous' | 'Development' | 'RadioLink';
  size?: number;
}
export interface Device {
  path: string;
  firmwareModel?: RadioLinkModel | 'mini-pix' | 'conflict';
  serialNumber: string;
  vendorId: string;
  productId?: string;
  friendlyName?: string;
  manufacturer?: string;
  /** Windows PnP instance path (USB topology identity). */
  pnpId?: string;
  /** Linux USB hub/port topology (e.g. '1-1.2'); stable across mode changes on the same port. */
  locationId?: string;
}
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
export interface Probe {
  radioLink?: RadioLinkProbe;
  port: string;
  previousPort?: string;
  portChanged?: boolean;
  reidentifiedBy?: 'board-id-after-reboot';
  serial: string;
  boardId: number;
  blRev: number;
  flashSize: number;
  boardRev: number;
}
export interface Package {
  legacy?: boolean;
  base64: string;
  sha256: string;
  integrity: string;
  imageSize: number;
  stack: Stack;
  version: string;
  family: string;
  channel: string;
  model: string;
  boardId: number;
  manufacturer?: string;
  hardwareRevision?: string;
}
export interface Review {
  externalSize?: number;
  crcVerified: boolean;
  ticket: string;
  expires: number;
  imageSize: number;
  sha256: string;
  alreadyInstalled?: boolean;
}
export interface Installed {
  serial: string;
  /** Additional recorded USB identities for the same physical controller
   *  (e.g. application-mode serial captured before bootloader entry). */
  serialAliases?: string[];
  started: number;
  image: Omit<Package, 'base64'>;
  restart?: Partial<Restart>;
  /** Persistent install session to complete only after confirmed startup. */
  installSessionId?: string;
}
/** True only for rebootStatus's fully-confirmed outcome (exact version+board on the same serial). */
export function isStartupConfirmedStatus(message: string | null | undefined): boolean {
  return !!message && message.startsWith('Running version confirmed');
}
export function restartNotice(result?: Partial<Restart>) {
  if (result?.bootAcknowledged) return 'Automatic restart accepted. Keep USB connected.';
  if (result?.bootRequested) return 'Restart requested. The controller did not acknowledge before disconnect or timeout. Keep USB connected and check startup.';
  if (result?.bootRequested === false) return 'Automatic restart could not be sent. Check the controller before retrying. Do not repeat the flash.';
  return 'Keep USB connected and check startup.';
}
export function optionsFor(releases: Release[], channel: string, family: string, model: string) {
  const track = releases.filter((r) => r.channel === channel);
  const families = [...new Set(track.map((r) => r.family))];
  const vehicle = families.includes(family) ? family : !family && families.length === 1 ? families[0] : '';
  const builds = track.filter((r) => r.family === vehicle);
  const models = [...new Set(builds.map((r) => r.model))].sort();
  const variant = models.includes(model) ? model : !model && models.length === 1 ? models[0] : '';
  const versions = builds
    .filter((r) => r.model === variant)
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
  return { families, vehicle, models, variant, versions };
}
export function rebootStatus(
  installed: Installed,
  devices: Device[],
  ports: { radio: boolean; path: string; linkId: string }[],
  vehicles: Vehicle[],
) {
  const recordedSerials = [installed.serial, ...(installed.serialAliases ?? [])].filter(Boolean);
  const matches = (devices ?? []).filter((d) => recordedSerials.includes(d.serialNumber));
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    // Identical controllers sharing a serial: never silently pick one after restart.
    return 'Multiple controllers report a recorded USB serial number (' + matches.map((m) => m.serialNumber).join(', ') + '). Disconnect the extra controllers and confirm this controller by its exact USB port.';
  }
  const link = (ports ?? []).find((p) => !p.radio && p.path === matches[0]?.path);
  if (!link) return null;
  const candidates = (vehicles ?? []).filter(
    (v) =>
      v.identity.componentId === 1 &&
      isLive(v) &&
      v.identity.linkId === link.linkId &&
      v.firstSeenAtMs >= installed.started,
  );
  if (candidates.length > 1) return 'More than one controller responded. Check the USB connection.';
  const vehicle = candidates[0];
  if (!vehicle) return null;
  const { firmwareFamily, firmwareVersion: version, hardware } = vehicle.identity;
  const image = installed.image;
  if (image.channel === 'RadioLink' && (matches[0]?.firmwareModel === 'mini-pix' ||
      matches[0]?.firmwareModel === 'conflict' ||
      !radioLinkMatches(crossFlightUsb(matches[0]), image.model)))
    return 'RadioLink model differs after restart. Check the USB device.';
  // Unspecified expectations (boardId 0 / family '') skip that comparison
  // instead of mismatching every controller; they simply cannot confirm.
  if (firmwareFamily !== image.stack ||
      (image.boardId && hardware?.apjBoardId && hardware.apjBoardId !== image.boardId))
    return 'Controller identity differs after restart. Check the USB device.';
  if (image.channel === 'DFU' && !hardware?.apjBoardId)
    return 'Telemetry received. Board ID unavailable, so recovery remains unconfirmed.';
  if (image.stack === 'ardupilot' && image.family && image.family !== 'Custom') {
    const reported = vehicleFamily(vehicle.identity.mavType);
    if (!reported) return 'Reconnected. Vehicle type unavailable. Check the installed firmware.';
    if (reported !== image.family)
      return 'Vehicle mismatch. Expected ' + image.family + ', but the controller reports ' + reported + '.';
  }
  if (!version) return null;
  const target = /^v?(\d+\.\d+\.\d+)(?:\.\d+)?(?:-(beta|rc|dev|alpha))?/i.exec(image.version);
  if (!target) return 'Reconnected · ' + version.formatted + '. This package has no release number to compare.';
  const semver = [version.major, version.minor, version.patch].join('.');
  const kind = target[2]?.toLowerCase() || 'official';
  if (semver !== target[1] || version.releaseType !== kind)
    return 'Version mismatch. Controller reports ' + version.formatted + ' instead of ' + image.version + '.';
  if (target[0] !== image.version || image.legacy)
    return 'Release series matches · ' + version.formatted + '. Exact build unconfirmed.';
  return 'Running version confirmed · ' + version.formatted +
    (hardware?.apjBoardId ? '' : '. Board ID unavailable after restart.');
}
