import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { linuxUsbPorts } from '../../src/transport/serial/linux.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('linuxUsbPorts USB topology', () => {
  it('derives locationId (hub/port) from the sysfs USB device directory', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-linux-usb-'));
    roots.push(root);
    const dev = path.join(root, 'dev');
    const sys = path.join(root, 'sys', 'class', 'tty');
    const ifaceDir = path.join(root, 'sys', 'devices', 'pci', 'usb1', '1-1', '1-1.2', '1-1.2:1.0');
    const usbDir = path.join(root, 'sys', 'devices', 'pci', 'usb1', '1-1', '1-1.2');
    fs.mkdirSync(dev, { recursive: true });
    fs.mkdirSync(path.join(sys, 'ttyACM0'), { recursive: true });
    fs.mkdirSync(ifaceDir, { recursive: true });
    fs.writeFileSync(path.join(dev, 'ttyACM0'), '');
    fs.writeFileSync(path.join(ifaceDir, 'bInterfaceNumber'), '00\n');
    fs.writeFileSync(path.join(usbDir, 'idVendor'), '0483\n');
    fs.writeFileSync(path.join(usbDir, 'idProduct'), '5740\n');
    fs.writeFileSync(path.join(usbDir, 'manufacturer'), 'Test FC\n');
    fs.writeFileSync(path.join(usbDir, 'serial'), 'ABC123\n');
    fs.writeFileSync(path.join(usbDir, 'product'), 'Test Controller\n');
    fs.symlinkSync(ifaceDir, path.join(sys, 'ttyACM0', 'device'), 'dir');

    const ports = await linuxUsbPorts(dev, sys);
    expect(ports).toHaveLength(1);
    expect(ports[0]).toMatchObject({
      path: path.join(dev, 'ttyACM0'),
      vendorId: '0483',
      productId: '5740',
      serialNumber: 'ABC123',
      locationId: '1-1.2',
    });
  });
});
