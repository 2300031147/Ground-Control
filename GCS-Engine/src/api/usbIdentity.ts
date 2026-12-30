import flightIds from './flightUsbIds.json' with { type: 'json' };
import type { SerialDeviceInfo } from '../transport/index.js';

const controllers = new Set([...flightIds, '2dae:1017']);
const bridges = new Set(['0403:6001', '10c4:ea60', '1a86:7523', '1a86:55d4', '067b:2303']);
const secondary = /&MI_(?!00)[0-9a-f]{2}|[-_]if(?!00(?:$|[^0-9a-f]))[0-9a-f]{2}/i;
const peripheral =
  /diagnostic|debug|gimbal|GPS|GNSS|periph|bluetooth|modem|printer|zigbee|jtag|console|mavlink.router/i;
const loader = /boot[ _-]?loader|[-_ ]BL(?=$|[^a-z0-9])|DFU/i;
const radioName = /\bsik|[_-]sik|rfd[ _-]?(900|868|433)|telemetry|3dr[_ -]?radio|holybro[_ -]?radio/i;
const controllerName =
  /CubeOrange|CubePilot|pixhawk|ardupilot|crossflight|durandal|kakute|cuav[_ -]?(v5|v6|nora|x7|x25)|matek(h743|f405|f765)|speedybee[_ -]?(f4|f7)|px4[_ -]?(fmu|flight)|flight[_ -]?controller/i;

function usbKey(device: SerialDeviceInfo) {
  const win = device.pnpId?.match(/VID_([0-9a-f]{4})[&+]PID_([0-9a-f]{4})/i);
  return [device.vendorId ?? win?.[1], device.productId ?? win?.[2]]
    .map((value) => value?.toLowerCase().replace(/^0x/, ''))
    .join(':');
}

export function classifyUsb(device: SerialDeviceInfo) {
  const name = [device.manufacturer, device.pnpId, device.friendlyName].join(' ');
  const key = usbKey(device);
  // "RadioLink" is also the controller manufacturer. Keep actual radio names excluded.
  const cross = key === '8836:1717' || key === '8836:1718' || /cross[ _-]*(?:flight|race)/i.test(name);
  const roleName = cross || loader.test(name) ? name.replace(/radio[ _-]*link/gi, '') : name;
  // A bridge stays ineligible for recovery even if a label also mentions a bootloader.
  const adapter = bridges.has(key) || radioName.test(name);
  const ignored = /^\/dev\/ttyS\d+$/.test(device.path) || secondary.test(name) || peripheral.test(name) || device.path.startsWith('/dev/tty.');
  const recoveryEligible = !!(
    device.serialNumber &&
    device.vendorId &&
    !adapter &&
    !ignored &&
    !/radio|DFU/i.test(roleName)
  );
  const role =
    ignored || loader.test(name)
      ? 'ignored'
      : adapter
        ? 'radio'
        : !/radio|sik/i.test(roleName) && (controllers.has(key) || controllerName.test(name) ||
            (cross && (!!device.serialNumber || /cross[ _-]*(?:flight|race)/i.test(name))))
          ? 'controller'
          : 'unknown';
  return { role, adapter, recoveryEligible };
}
export const flightUsb = (device: SerialDeviceInfo) => classifyUsb(device).role === 'controller';
export const radioUsb = (device: SerialDeviceInfo) => classifyUsb(device).role === 'radio';
