interface DfuDeviceStatus {
  vidPid: string;
  instanceId?: string;
  path?: string;
  name?: string;
  product?: string;
  serialNumber?: string;
  service?: string;
  driverProvider?: string;
  driverVersion?: string;
  driverInf?: string;
  isSigned?: boolean;
  errorCode?: number;
  readable?: boolean;
  writable?: boolean;
  permissionState?: 'granted' | 'denied';
  driverState?: 'ready' | 'missing' | 'incompatible' | 'problem' | 'reboot-required';
  needsSetup: boolean;
  isDfu?: boolean;
  webUsbAccessible?: boolean;
  webUsbReason?: string;
  actionableHint?: string;
}

interface DfuDriverStatus {
  platform?: 'win32' | 'linux';
  checkedAt?: number;
  devices: DfuDeviceStatus[];
  rulePath?: string;
  ruleState?: 'installed' | 'outdated' | 'missing';
  ruleInstalled?: boolean;
  hardwareState?: 'missing' | 'permission-denied' | 'ready';
  dfuNeedsSetup?: boolean;
  needsSetup?: boolean;
  summary?: string;
  error?: string;
}

interface DfuAccessTarget {
  path?: string;
  vidPid?: string;
  instanceId?: string;
}

interface Window {
  readonly desktopVersion?: string;
  requestSerialAccess?: (path: string) => Promise<string>;
  dfuDriverStatus?: () => Promise<DfuDriverStatus>;
  rescanDfuDevices?: () => Promise<DfuDriverStatus>;
  requestDfuAccess?: (target?: string | DfuAccessTarget) => Promise<string>;
  onDfuStatusChange?: (handler: (status: DfuDriverStatus) => void) => () => void;
  showDirectoryPicker?(options?: { mode?: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>;
}
interface Uint8ArrayConstructor {
  fromBase64(source: string): Uint8Array<ArrayBuffer>;
}
interface Navigator {
  readonly usb: import('./contracts.ts').Fields;
}
