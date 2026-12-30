interface Window {
  readonly desktopVersion?: string;
  requestSerialAccess?: (path: string) => Promise<string>;
  dfuDriverStatus?: () => Promise<{
    devices: Array<{ vidPid: string; path?: string; product?: string; needsSetup: boolean }>;
    ruleInstalled?: boolean;
  }>;
  requestDfuAccess?: (path?: string) => Promise<string>;
  showDirectoryPicker?(options?: { mode?: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>;
}
interface Uint8ArrayConstructor {
  fromBase64(source: string): Uint8Array<ArrayBuffer>;
}
interface Navigator {
  readonly usb: import('./contracts.ts').Fields;
}
