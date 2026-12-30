import { GcsError } from '../../models/index.js';
import type { SerialDeviceInfo } from '../../transport/index.js';
import type { RadioLinkModel } from './radiolink.js';

// RadioLink CrossFlight/CrossFlight-CE/CrossRace (HC32F4A0), CrossRace-Pro (STM32H743),
// and ArduPilot mini-pix (STM32F405) all report APJ board ID 3. Neither the ID nor a
// successful CRC identifies the CPU. RadioLink's HC32F4A0 Crossflight_bl.bin also reports
// USB string "minipix-v2-BL" on 1209:5741 — never treat minipix-v2 as upstream mini-pix!
// https://www.radiolink.com/crossflight_firmware
export function usbFirmwareModel(device: SerialDeviceInfo) {
  const label = [device.manufacturer, device.friendlyName, device.pnpId].join(' ');
  const usb = [device.vendorId, device.productId].map(v => v?.replace(/^0x/i, '')).join(':');
  const minipixV2 = /(?:^|[^a-z0-9])mini[ _-]*pix[ _-]*v2(?:$|[^a-z0-9])/i.test(label);
  const mini = !minipixV2 && /(?:^|[^a-z0-9])mini[ _-]*pix(?:$|[^a-z0-9])/i.test(label);
  const race = usb === '8836:1718' || /VID_8836[&+]PID_1718/i.test(label);
  if (race || /cross[ _-]*race/i.test(label)) {
    const pro = /cross[ _-]*race[ _-]*pro(?:$|[^a-z0-9])/i.test(label);
    if (mini || minipixV2 || /cross[ _-]*flight/i.test(label) || (pro && race) || (!pro && usb === '8836:1717'))
      return 'conflict';
    return pro ? 'CrossRace-Pro' : 'CrossRace';
  }
  if (usb === '8836:1717' || minipixV2 || /cross[ _-]*flight|VID_8836[&+]PID_1717/i.test(label)) {
    if (mini) return 'conflict';
    return /cross[ _-]*flight[ _-]*ce(?:$|[^a-z0-9])/i.test(label) ? 'CrossFlight-CE' : 'CrossFlight';
  }
  if (mini) return 'mini-pix';
  return undefined;
}

export function radioLinkIdentity(device: SerialDeviceInfo, initial?: ReturnType<typeof usbFirmwareModel>) {
  const models = [initial, usbFirmwareModel(device)];
  const specific = models.filter(m => m === 'CrossRace' || m === 'CrossRace-Pro' || m === 'CrossFlight-CE');
  const family = specific[0] ?? (models.includes('CrossFlight') ? 'CrossFlight' : undefined);
  if (models.includes('conflict') || (family && models.includes('mini-pix')) || new Set(specific).size > 1 ||
      (family === 'CrossRace' && models.includes('CrossFlight')) ||
      (family === 'CrossRace-Pro' && /cross[ _-]*flight/i.test([device.friendlyName, device.manufacturer].join(' '))))
    throw new GcsError('CONFLICT', 'Conflicting USB model labels. Identify the controller again.');
  return family;
}

export function assertUsbFirmwareTarget(device: SerialDeviceInfo | undefined, boardId?: number, vendor?: RadioLinkModel) {
  const model = device && usbFirmwareModel(device);
  if (vendor) {
    if (!device?.serialNumber || !device.vendorId || boardId !== 3 || radioLinkIdentity(device, vendor) !== vendor)
      throw new GcsError('CONFLICT', 'RadioLink USB identity changed. Identify the controller again.');
    return;
  }
  if (model && model !== 'mini-pix')
    throw new GcsError('UNSUPPORTED', model + ' requires RadioLink firmware. Use the guided USB update.');
  if (boardId === 3 && model !== 'mini-pix')
    throw new GcsError('UNSUPPORTED', 'Board ID 3 is shared by CrossFlight and Mini Pix. USB model unconfirmed. Use the manufacturer’s updater.');
  if (model === 'mini-pix' && boardId !== undefined && boardId !== 3)
    throw new GcsError('CONFLICT', 'Mini Pix USB identity conflicts with the firmware board ID.');
}

/**
 * Reviewed cross-name target aliases (normalized): the same hardware known
 * by its marketing name in one source and its PX4/Autopilot target name in
 * another. Substring similarity is NEVER an alias — 'Pixhawk4' must not
 * match 'Pixhawk4Mini'.
 */
const REVIEWED_TARGET_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = [
  ['pixhawk4', 'px4fmuv5'],
  ['pixhawk6c', 'px4fmuv6c'],
  ['pixhawk6x', 'px4fmuv6x'],
  ['cubeorangeplus', 'cubeorange+'],
  ['pixhawk5x', 'px4fmuv5x'],
];

function normalizeTargetName(value?: string): string {
  return value?.trim().toLowerCase().replace(/[^a-z0-9+]+/g, '') ?? '';
}

export type FirmwareTargetMatchLevel = 'match' | 'mismatch' | 'unknown';

/**
 * Exact hardware-target comparison for offline-library package binding:
 * normalized equality, the record manufacturer's name optionally wrapping
 * the model ('Holybro Pixhawk4' vs image 'Pixhawk4'), or a reviewed alias
 * group above. Similar-but-different model names never match
 * ('Pixhawk4' ≠ 'Pixhawk4Mini').
 *
 * A missing name on either side is 'unknown', never a vacuous match:
 * callers must then require independent hardware evidence
 * (independentTargetEvidence) before the comparison may authorize
 * anything destructive.
 */
export function firmwareTargetMatchLevel(a?: string, b?: string, manufacturer?: string): FirmwareTargetMatchLevel {
  const na = normalizeTargetName(a);
  const nb = normalizeTargetName(b);
  if (!na || !nb) return 'unknown';
  if (na === nb) return 'match';
  const mfr = normalizeTargetName(manufacturer);
  const stripManufacturer = (v: string) =>
    mfr && v.startsWith(mfr) ? v.slice(mfr.length) : mfr && v.endsWith(mfr) ? v.slice(0, -mfr.length) : v;
  if (stripManufacturer(na) === stripManufacturer(nb)) return 'match';
  const canonical = (v: string) => {
    const stripped = stripManufacturer(v);
    return REVIEWED_TARGET_ALIAS_GROUPS.find((group) => group.includes(stripped) || group.includes(v))?.[0] ?? v;
  };
  return canonical(na) === canonical(nb) ? 'match' : 'mismatch';
}

/** Strict boolean form: true only on a confirmed match ('unknown' is false). */
export function firmwareTargetMatches(a?: string, b?: string, manufacturer?: string): boolean {
  return firmwareTargetMatchLevel(a, b, manufacturer) === 'match';
}

/**
 * APJ board IDs shared by more than one hardware model. Board 3 covers
 * ArduPilot mini-pix and the whole RadioLink CrossFlight/CrossRace family
 * (see usbFirmwareModel above), so board-ID equality alone can never
 * distinguish those controllers — it is not independent evidence there.
 */
export const AMBIGUOUS_SHARED_BOARD_IDS: ReadonlySet<number> = new Set([3]);

export function isAmbiguousSharedBoardId(boardId: number): boolean {
  return AMBIGUOUS_SHARED_BOARD_IDS.has(boardId);
}

/**
 * Independent hardware evidence that may authorize a library-record/image
 * binding when the target-name comparison is 'unknown' (a name is missing
 * on one side): either the image itself names its hardware (the parsed
 * container summary — primary evidence from the exact bytes being
 * flashed), or the record's declared board ID agrees with the image
 * header board ID and that ID is not shared between models. A
 * self-claimed record name with neither image evidence nor a matching
 * non-shared board ID proves nothing.
 */
export function independentTargetEvidence(
  imageModel: string | undefined,
  candidateBoardId: number | undefined,
  imageBoardId: number,
): boolean {
  if (imageModel?.trim()) return true;
  return candidateBoardId !== undefined && candidateBoardId === imageBoardId &&
    !isAmbiguousSharedBoardId(imageBoardId);
}

/**
 * Startup-verification consistency between the RadioLink model validated
 * at install time (persisted on the session) and the model evidenced by
 * the reconnected controller's USB identity. Mirrors radioLinkProbe's
 * shared-family rule: a plain CrossFlight USB label cannot distinguish
 * CrossFlight-CE firmware (identified there by installed CRC), so a
 * recorded CrossFlight-CE is consistent with a plain CrossFlight label —
 * but an explicitly CE-labelled device never matches a recorded plain
 * CrossFlight, and CrossRace/CrossRace-Pro never match CrossFlight
 * labels. 'conflict'/'mini-pix' live labels contradict a RadioLink
 * record; no label at all is 'unknown' (evidence missing, fail-closed
 * at the caller, never a match).
 */
export function radioLinkModelConsistent(
  recorded: string,
  liveUsbModel: string | undefined,
): 'match' | 'mismatch' | 'unknown' {
  if (!liveUsbModel) return 'unknown';
  if (liveUsbModel === 'conflict' || liveUsbModel === 'mini-pix') return 'mismatch';
  if (liveUsbModel === recorded) return 'match';
  if (recorded === 'CrossFlight-CE' && liveUsbModel === 'CrossFlight') return 'match';
  return 'mismatch';
}

export function assertImageTarget(
  image: { boardId: number; format: string; model?: string; flashSize?: number; description?: string },
  flashSize: number,
) {
  if (image.boardId !== 3) return;
  if (image.format !== 'apj' || !/^mini-pix(?:-heli)?$/i.test(image.model ?? '') ||
      !/STM32F405/i.test(image.description ?? '') || image.flashSize !== 1032192 || flashSize !== image.flashSize)
    throw new GcsError('CONFLICT', 'Board ID 3 requires a matching Mini Pix model, processor and flash capacity. CrossFlight requires RadioLink recovery.');
}
