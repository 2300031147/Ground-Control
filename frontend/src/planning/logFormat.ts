// Detect the actual format of an onboard log from its bytes so downloaded
// files get an honest extension. Unknown bytes are reported as 'unknown'
// (never claimed as a known format) and fall back to '.bin'.

export type DetectedLogFormat = 'ulog' | 'tlog' | 'dataflash' | 'unknown';

export interface DetectedLogFormatInfo {
  format: DetectedLogFormat;
  extension: '.ulg' | '.tlog' | '.bin';
}

const ULOG_MAGIC = [0x55, 0x4c, 0x6f, 0x67]; // 'ULog'
const DATAFLASH_NAME = [0x46, 0x4d, 0x54, 0x00]; // 'FMT\0'
const DATAFLASH_FMTU_NAME = [0x46, 0x4d, 0x54, 0x55]; // 'FMTU'

function hasPrefixAt(bytes: Uint8Array, offset: number, signature: number[]): boolean {
  if (offset + signature.length > bytes.length) return false;
  return signature.every((b, i) => bytes[offset + i] === b);
}

export function detectLogFormat(bytes: Uint8Array): DetectedLogFormatInfo {
  // PX4 ULog: magic 'ULog' at the start of the file.
  if (hasPrefixAt(bytes, 0, ULOG_MAGIC)) return { format: 'ulog', extension: '.ulg' };

  // MAVLink .tlog: concatenated MAVLink frames. v1 sync 0xFE with a
  // 6-byte header, v2 sync 0xFD with a 10-byte header.
  if (bytes[0] === 0xfe && bytes.length >= 6) return { format: 'tlog', extension: '.tlog' };
  if (bytes[0] === 0xfd && bytes.length >= 10) return { format: 'tlog', extension: '.tlog' };

  // ArduPilot DataFlash (.bin): plain 'FMT\0' / 'FMTU' name at offset 0, or
  // a framed FMT record (A3 95 80 ...) whose name field starts at offset 5.
  if (hasPrefixAt(bytes, 0, DATAFLASH_NAME) || hasPrefixAt(bytes, 0, DATAFLASH_FMTU_NAME))
    return { format: 'dataflash', extension: '.bin' };
  if (
    bytes[0] === 0xa3 &&
    bytes[1] === 0x95 &&
    bytes[2] === 0x80 &&
    (hasPrefixAt(bytes, 5, DATAFLASH_NAME) || hasPrefixAt(bytes, 5, DATAFLASH_FMTU_NAME))
  )
    return { format: 'dataflash', extension: '.bin' };

  return { format: 'unknown', extension: '.bin' };
}

export function normalizeLogExtension(extension?: string | null): '.ulg' | '.tlog' | '.bin' | null {
  if (!extension) return null;
  const normalized = extension.trim().toLowerCase().replace(/^\.+/, '');
  if (normalized === 'ulg') return '.ulg';
  if (normalized === 'tlog') return '.tlog';
  if (normalized === 'bin') return '.bin';
  return null;
}

export function extensionForFormat(
  format?: string | null,
  extension?: string | null,
): '.ulg' | '.tlog' | '.bin' {
  const fromExtension = normalizeLogExtension(extension);
  if (fromExtension) return fromExtension;
  switch ((format ?? '').trim().toLowerCase()) {
    case 'ulog':
      return '.ulg';
    case 'tlog':
      return '.tlog';
    case 'dataflash':
      return '.bin';
    default:
      return '.bin';
  }
}

// Prefer sniffing the downloaded bytes; fall back to the backend's reported
// format/extension only when the bytes themselves are unrecognised.
export function resolveLogExtension(
  bytes: Uint8Array,
  backend?: { format?: string | null; extension?: string | null },
): '.ulg' | '.tlog' | '.bin' {
  const detected = detectLogFormat(bytes);
  if (detected.format !== 'unknown') return detected.extension;
  return extensionForFormat(backend?.format, backend?.extension);
}
