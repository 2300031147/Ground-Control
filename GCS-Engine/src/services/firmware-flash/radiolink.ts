import { createHash } from 'node:crypto';
import { GcsError } from '../../models/index.js';
import type { ParsedFirmwareImage } from './index.js';
import releases from './radiolink-releases.json' with { type: 'json' };

// Reviewed APJs from https://www.radiolink.com/crossflight_firmware and
// https://www.radiolink.com/crossflightce_firmware. The SHA-256 pins are ours.
// Never use the upstream ArduPilot manifest to resolve either model.
export const radioLinkModels = ['CrossFlight', 'CrossFlight-CE'] as const;
export type RadioLinkModel = (typeof radioLinkModels)[number];
export interface RadioLinkSelection {
  model: RadioLinkModel;
  releaseId: string;
  confirmModelAndBootloader: true;
}
export interface RadioLinkProbe {
  model?: RadioLinkModel;
  installed?: { family: string; version: string };
  installedCrc: number;
  usbModel: RadioLinkModel;
  blRev: number;
}

export function radioLinkReleases(model: RadioLinkModel) {
  return releases.filter(r => r.model === model).map(({ family, size, version, sha256 }) =>
    ({ id: sha256, family, version, size, model, channel: 'RadioLink' }));
}

export function radioLinkRelease(model: RadioLinkModel, id: string) {
  const release = releases.find(r => r.model === model && r.sha256 === id);
  if (!release) throw new GcsError('CONFLICT', 'No matching RadioLink release for this CrossFlight model.');
  return release;
}

export function assertRadioLinkBoard(boardId: number, boardRev: number, flashSize: number, blRev: number) {
  if (boardId !== 3 || boardRev !== 0 || flashSize !== 1908736 || ![3, 4, 5].includes(blRev))
    throw new GcsError('UNSUPPORTED', 'Unexpected CrossFlight board, revision, capacity or bootloader. Use RadioLink recovery.');
}

// A plain CrossFlight USB label and 8836:1717 are family hints. An installed
// checksum can identify a known build, never the physical board on its own.
export function radioLinkProbe(usbModel: RadioLinkModel, installedCrc: number, blRev: number): RadioLinkProbe {
  const installed = releases.find(r => r.crc32 === installedCrc);
  if (usbModel === 'CrossFlight-CE' && installed && installed.model !== usbModel)
    throw new GcsError('CONFLICT', 'Installed firmware conflicts with the CrossFlight-CE label. Use RadioLink recovery.');
  const model = radioLinkModels.find(m => m === installed?.model) ??
    (usbModel === 'CrossFlight-CE' ? usbModel : undefined);
  return { usbModel, model, installedCrc, blRev,
    installed: installed && { family: installed.family, version: installed.version } };
}

export function assertRadioLinkSelection(probe: RadioLinkProbe, selection: RadioLinkSelection) {
  if (selection.confirmModelAndBootloader !== true || (probe.model && probe.model !== selection.model) ||
      (probe.usbModel === 'CrossFlight-CE' && selection.model !== probe.usbModel))
    throw new GcsError('CONFLICT', 'Confirm the printed CrossFlight model and compatible RadioLink bootloader.');
  return radioLinkRelease(selection.model, selection.releaseId);
}

export function checkRadioLinkBytes(model: RadioLinkModel, id: string, bytes: Uint8Array) {
  const release = radioLinkRelease(model, id);
  if (bytes.byteLength !== release.bytes || createHash('sha256').update(bytes).digest('hex') !== release.sha256)
    throw new GcsError('VALIDATION_ERROR', 'RadioLink package changed or is for another model. Installation blocked.');
  return release;
}

export function checkRadioLinkImage(model: RadioLinkModel, id: string, fw: ParsedFirmwareImage) {
  const release = radioLinkRelease(model, id);
  if (fw.format !== 'apj' || fw.boardId !== 3 || fw.boardRevision !== 0 ||
      fw.model?.toLowerCase() !== model.toLowerCase() || fw.description !== 'Firmware for a HC32F4A0xx board' ||
      fw.flashSize !== 1908736 || fw.imageSize !== release.size || fw.imageSize % 4 || fw.externalBytes ||
      fw.crc32 !== release.crc32)
    throw new GcsError('CONFLICT', 'RadioLink APJ does not match the selected model, processor or flash layout.');
}
