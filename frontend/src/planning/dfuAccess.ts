export interface WebUsbProbeResult {
  available: boolean;
  authorizedCount: number;
  accessible: boolean;
  reason: string;
  errorName?: string;
}

interface UsbAlternateLike {
  alternateSetting: number;
  interfaceClass: number;
  interfaceSubclass: number;
  interfaceProtocol: number;
}

interface UsbInterfaceLike {
  interfaceNumber: number;
  alternates: UsbAlternateLike[];
}

export interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  configuration?: { interfaces: UsbInterfaceLike[] };
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(index: number): Promise<void>;
}

export interface UsbApiLike {
  getDevices(): Promise<UsbDeviceLike[]>;
}

const DFU_VID = 0x0483;
const DFU_PID = 0xdf11;

export async function inspectAuthorizedDfuDevices(usb: UsbApiLike | undefined): Promise<{
  available: boolean;
  devices: UsbDeviceLike[];
}> {
  if (!usb || typeof usb.getDevices !== 'function') {
    return { available: false, devices: [] };
  }
  const all = await usb.getDevices().catch(() => []);
  const devices = all.filter((d) => d.vendorId === DFU_VID && d.productId === DFU_PID);
  return { available: true, devices };
}

export function describeWebUsbError(error: unknown, platform?: string): { reason: string; errorName?: string } {
  const err = error as { name?: string; message?: string } | null;
  const name = err?.name || 'Error';
  if (name === 'SecurityError') {
    return {
      errorName: name,
      reason:
        platform === 'win32'
          ? 'WebUSB access denied (SecurityError). Windows is likely missing WinUSB or bound to an incompatible driver (such as STTub30 or libusb0).'
          : 'WebUSB access denied (SecurityError). Grant read/write permission via temporary ACL or install the udev rule.',
    };
  }
  if (name === 'NetworkError') {
    return {
      errorName: name,
      reason:
        'USB DFU device is busy or claimed by another program (NetworkError). Close Betaflight Configurator, STM32CubeProgrammer, or Zadig and retry.',
    };
  }
  if (name === 'NotFoundError') {
    return {
      errorName: name,
      reason: 'USB DFU device disconnected before WebUSB could open it (NotFoundError). Reconnect in DFU mode and rescan.',
    };
  }
  return {
    errorName: name,
    reason: `WebUSB could not open the device (${name}): ${err?.message || 'unknown error'}.`,
  };
}

export async function probeWebUsbDevice(
  device: UsbDeviceLike,
  platform?: string,
): Promise<WebUsbProbeResult> {
  try {
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    const dfuIfaces =
      device.configuration?.interfaces.filter((iface) =>
        iface.alternates.some(
          (a) =>
            a.alternateSetting === 0 &&
            a.interfaceClass === 254 &&
            a.interfaceSubclass === 1 &&
            a.interfaceProtocol === 2,
        ),
      ) ?? [];
    if (dfuIfaces.length !== 1) {
      return {
        available: true,
        authorizedCount: 1,
        accessible: false,
        reason: 'Connected device does not expose a single STM32 DFU interface (class 254/1/2). Confirm the controller is in DFU mode.',
      };
    }
    await device.claimInterface(dfuIfaces[0]!.interfaceNumber);
    return {
      available: true,
      authorizedCount: 1,
      accessible: true,
      reason: 'WebUSB opened and claimed the STM32 DFU interface successfully.',
    };
  } catch (error) {
    const info = describeWebUsbError(error, platform);
    return {
      available: true,
      authorizedCount: 1,
      accessible: false,
      reason: info.reason,
      errorName: info.errorName,
    };
  } finally {
    await device.close().catch(() => {});
  }
}

