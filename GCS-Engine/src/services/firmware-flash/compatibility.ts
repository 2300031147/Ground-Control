import { GcsError } from '../../models/index.js';
import type { SerialDeviceInfo } from '../../transport/index.js';

// RadioLink CrossFlight (HC32F4A0) and ArduPilot mini-pix (STM32F405)
// both report APJ board ID 3. Neither the ID nor a successful CRC identifies the CPU.
// https://www.radiolink.com/crossflight_firmware
export function usbFirmwareModel(device: SerialDeviceInfo) {
  const label = [device.manufacturer, device.friendlyName, device.pnpId].join(' ');
  const usb = [device.vendorId, device.productId].map(v => v?.replace(/^0x/i, '')).join(':');
  if (usb === '8836:1717' || /cross[ _-]*flight|VID_8836&PID_1717/i.test(label)) return 'CrossFlight';
  if (/(?:^|[^a-z0-9])mini[ _-]*pix(?:$|[^a-z0-9])/i.test(label)) return 'mini-pix';
  return undefined;
}

export function assertUsbFirmwareTarget(device: SerialDeviceInfo | undefined, boardId?: number) {
  const model = device && usbFirmwareModel(device);
  if (model === 'CrossFlight')
    throw new GcsError('UNSUPPORTED', 'CrossFlight requires RadioLink firmware and its supported updater. Never select Mini Pix.');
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
