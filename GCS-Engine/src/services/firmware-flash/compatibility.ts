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

export function assertImageTarget(
  image: { boardId: number; format: string; model?: string; flashSize?: number; description?: string },
  flashSize: number,
) {
  if (image.boardId !== 3) return;
  if (image.format !== 'apj' || !/^mini-pix(?:-heli)?$/i.test(image.model ?? '') ||
      !/STM32F405/i.test(image.description ?? '') || image.flashSize !== 1032192 || flashSize !== image.flashSize)
    throw new GcsError('CONFLICT', 'Board ID 3 requires a matching Mini Pix model, processor and flash capacity. CrossFlight requires RadioLink recovery.');
}
