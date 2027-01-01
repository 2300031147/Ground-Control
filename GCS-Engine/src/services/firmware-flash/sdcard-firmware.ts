import { createHash } from 'node:crypto';
import { GcsError } from '../../models/index.js';

/** The fixed file name the ArduPilot bootloader looks for at the SD-card root
 *  on boot, plus the working names it renames it through and the marker it
 *  leaves after a successful flash (ArduPilot Tools/AP_Bootloader/flash_from_sd.cpp). */
export const SDCARD_FIRMWARE_PATH = '/ardupilot.abin';
export const SDCARD_FIRMWARE_STAGING_NAMES = ['ardupilot.abin', 'ardupilot-verify.abin', 'ardupilot-flash.abin'] as const;
export const SDCARD_FIRMWARE_FLASHED_NAME = 'ardupilot-flashed.abin';
export const MAX_SD_CARD_IMAGE_BYTES = 12 * 1024 * 1024;

const HEADER_SCAN_BYTES = 4096;
const HEADER_TERMINATOR = '\n--\n';

export interface AbinImage {
  md5: string;
  gitVersion: string | null;
  bodyBytes: number;
  totalBytes: number;
}

/** Validates an ArduPilot `.abin`: a `name: value` header (for example
 *  `git version: <hash>` and `MD5: <digest>`) terminated by a `--` line,
 *  followed by the firmware body whose MD5 the header records. */
export function parseAbinImage(data: Uint8Array): AbinImage {
  if (data.length === 0) throw new GcsError('VALIDATION_ERROR', 'Firmware image is empty.');
  if (data.length > MAX_SD_CARD_IMAGE_BYTES) {
    throw new GcsError('VALIDATION_ERROR', 'Firmware image exceeds the 12 MiB SD-card install limit.');
  }
  const header = Buffer.from(data.subarray(0, Math.min(data.length, HEADER_SCAN_BYTES))).toString('latin1');
  const terminator = header.indexOf(HEADER_TERMINATOR);
  if (terminator < 0) throw new GcsError('VALIDATION_ERROR', 'Firmware image has no `.abin` header terminator (`--` line).');
  const fields = new Map<string, string>();
  for (const line of header.slice(0, terminator).split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    fields.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  const md5 = (fields.get('md5') ?? '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(md5)) throw new GcsError('VALIDATION_ERROR', 'Firmware image header has no valid MD5 digest.');
  const body = data.subarray(terminator + HEADER_TERMINATOR.length);
  if (body.length === 0) throw new GcsError('VALIDATION_ERROR', 'Firmware image has no firmware body after its header.');
  const actual = createHash('md5').update(body).digest('hex');
  if (actual !== md5) throw new GcsError('VALIDATION_ERROR', 'Firmware image MD5 does not match its header; the file is corrupt or incomplete.');
  const gitVersion = fields.get('git version');
  return { md5, gitVersion: gitVersion ? gitVersion : null, bodyBytes: body.length, totalBytes: data.length };
}
