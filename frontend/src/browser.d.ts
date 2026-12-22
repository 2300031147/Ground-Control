interface Window {
  showDirectoryPicker?(options?: { mode?: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>;
}
interface Uint8ArrayConstructor {
  fromBase64(source: string): Uint8Array<ArrayBuffer>;
}
interface Navigator {
  readonly usb: import('./contracts.ts').Fields;
}
