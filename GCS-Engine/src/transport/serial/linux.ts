import { readFile, readdir, realpath } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import type { SerialDeviceInfo } from '../interfaces/index.js';

// Linux containers and minimal distributions may lack udevadm. Use only
// tty nodes actually exposed to this process and retain interface numbers.
export async function linuxUsbPorts(dev = '/dev', sys = '/sys/class/tty'): Promise<SerialDeviceInfo[]> {
  const names = (await readdir(dev)).filter((n) => /^tty(?:USB|ACM)\d+$/.test(n));
  const ports: SerialDeviceInfo[] = [];
  for (const name of names) {
    let dir = await realpath(join(sys, name, 'device')).catch(() => null);
    let iface: string | undefined;
    for (let depth = 0; dir && depth < 6; depth++) {
      const read = async (field: string): Promise<string | undefined> =>
        readFile(join(dir!, field), 'utf8')
          .then((v) => v.trim())
          .catch(() => undefined);
      iface ??= await read('bInterfaceNumber');
      const vendorId = await read('idVendor');
      if (vendorId) {
        const [productId, manufacturer, serialNumber, product] = await Promise.all(
          ['idProduct', 'manufacturer', 'serial', 'product'].map(read),
        );
        ports.push({
          path: join(dev, name),
          vendorId,
          productId,
          manufacturer,
          friendlyName: product,
          serialNumber,
          pnpId: [product, iface && 'if' + iface].filter(Boolean).join('-'),
          // USB device dir basename is the hub/port topology (e.g. '1-1.2'), stable
          // for the same physical port across firmware/bootloader mode changes.
          locationId: basename(dir),
        });
        break;
      }
      dir = dirname(dir);
    }
  }
  return ports;
}
