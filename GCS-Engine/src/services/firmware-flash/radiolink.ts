import { createHash } from 'node:crypto';
import { GcsError } from '../../models/index.js';
import type { ParsedFirmwareImage } from './index.js';
import releases from './radiolink-releases.json' with { type: 'json' };
import { getHardwareBoardByTarget } from './hardware-db.js';

// Reviewed APJs from https://www.radiolink.com/crossflight_firmware and
// https://www.radiolink.com/crossflightce_firmware. The SHA-256 pins are ours.
// CrossRace packages come from /crossrace_firmware and /crossracepro_firmware.
// Never use the upstream ArduPilot manifest to resolve these shared board IDs.
export const radioLinkModels = ['CrossFlight', 'CrossFlight-CE', 'CrossRace', 'CrossRace-Pro'] as const;
export type RadioLinkModel = (typeof radioLinkModels)[number];
export interface RadioLinkSelection {
  model: RadioLinkModel;
  releaseId: string;
  confirmModelAndBootloader: true;
  confirmLegacy?: true;
}
export interface RadioLinkProbe {
  model?: RadioLinkModel;
  installed?: { family: string; version: string };
  installedCrc: number;
  usbModel: RadioLinkModel;
  blRev: number;
}

export function radioLinkReleases(model: RadioLinkModel) {
  return releases.filter(r => r.model === model).map(({ family, size, version, sha256, legacy }) =>
    ({ id: sha256, family, version, size, model, channel: 'RadioLink', legacy: legacy === true }));
}

export function radioLinkRelease(model: RadioLinkModel, id: string) {
  const release = releases.find(r => r.model === model && r.sha256 === id);
  if (!release) throw new GcsError('CONFLICT', 'No matching RadioLink release for this model.');
  return release;
}

function hardware(model: RadioLinkModel) {
  const target = getHardwareBoardByTarget('radiolink', model)?.targets.radiolink;
  if (!target) throw new GcsError('UNSUPPORTED', 'RadioLink model is not in the reviewed hardware compatibility database.');
  return { capacity: target.appMaxBytes, processor: target.mcu };
}

export function assertRadioLinkBoard(boardId: number, boardRev: number, flashSize: number, blRev: number, model: RadioLinkModel) {
  if (boardId !== 3 || boardRev !== 0 || flashSize !== hardware(model).capacity || ![3, 4, 5].includes(blRev))
    throw new GcsError('UNSUPPORTED', 'Unexpected board, revision, capacity or bootloader. Use RadioLink recovery.', { details: { recoveryRequired: 'radiolink' } });
}

// A plain CrossFlight USB label and 8836:1717 are family hints. An installed
// checksum can identify a known build, never the physical board on its own.
export function radioLinkProbe(usbModel: RadioLinkModel, installedCrc: number, blRev: number, capacity?: number): RadioLinkProbe {
  const installed = releases.find(r => r.crc32 === installedCrc);
  const shared = usbModel === 'CrossFlight' && (installed?.model === 'CrossFlight-CE' ||
    (installed?.model === 'CrossRace-Pro' && capacity === hardware('CrossRace-Pro').capacity));
  if (installed && installed.model !== usbModel && !shared)
    throw new GcsError('CONFLICT', 'Installed firmware conflicts with the USB model. Use RadioLink recovery.', { details: { recoveryRequired: 'radiolink' } });
  const model = radioLinkModels.find(m => m === installed?.model) ?? (usbModel === 'CrossFlight' ? undefined : usbModel);
  return { usbModel, model, installedCrc, blRev,
    installed: installed && { family: installed.family, version: installed.version } };
}

export function assertRadioLinkSelection(probe: RadioLinkProbe, selection: RadioLinkSelection) {
  const allowed = probe.model ? probe.model === selection.model :
    probe.usbModel === 'CrossFlight' && (selection.model === 'CrossFlight' || selection.model === 'CrossFlight-CE');
  if (selection.confirmModelAndBootloader !== true || !allowed)
    throw new GcsError('CONFLICT', 'Confirm the printed model and compatible RadioLink bootloader.');
  const release = radioLinkRelease(selection.model, selection.releaseId);
  if ((release.legacy === true) !== (selection.confirmLegacy === true))
    throw new GcsError('CONFLICT', 'Confirm the selected RadioLink release and its rollback status.');
  return release;
}

export function checkRadioLinkBytes(model: RadioLinkModel, id: string, bytes: Uint8Array) {
  const release = radioLinkRelease(model, id);
  if (bytes.byteLength !== release.bytes || createHash('sha256').update(bytes).digest('hex') !== release.sha256)
    throw new GcsError('VALIDATION_ERROR', 'RadioLink package changed or is for another model. Installation blocked.');
  return release;
}

export function checkRadioLinkImage(model: RadioLinkModel, id: string, fw: ParsedFirmwareImage) {
  const release = radioLinkRelease(model, id);
  const { processor, capacity } = hardware(model);
  if (fw.format !== 'apj' || fw.boardId !== 3 || fw.boardRevision !== 0 ||
      fw.model?.toLowerCase() !== model.toLowerCase() || fw.description !== 'Firmware for a ' + processor + ' board' ||
      fw.flashSize !== capacity || fw.imageSize !== release.size || fw.imageSize % 4 || fw.externalBytes ||
      fw.crc32 !== release.crc32)
    throw new GcsError('CONFLICT', 'RadioLink APJ does not match the selected model, processor or flash layout.');
}
