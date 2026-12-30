import { checkRecovery, combinedPlan, inspectDamage, type FlashInspection, type RecoveryProfile } from './fpvRecovery.ts';
// Only self-contained, internal-flash applications. Keep the full device dump in the renderer.
export const flashBase = 0x08000000;
export const maxHexBytes = 6 * 1024 * 1024;
export interface FpvIdentity {
  stack: 'betaflight' | 'inav';
  version: string;
  target: string;
  mcu?: string;
  manufacturer?: string;
  /** INAV MSP_BOARD_INFO board identifier (TARGET_BOARD_IDENTIFIER), from the reviewed catalog/recovery profile. */
  boardIdentifier?: string;
}
export interface FpvRelease {
  version: string;
  target: string;
  file: string;
  mcu?: string;
  sha256: string;
  boardIdentifier?: string;
  manufacturer?: string;
}
export interface Sector { address: number; bytes: number }
export interface Layout { size: number; sectors: Sector[]; address: number }
export interface LayoutDiagnostic {
  layout: Layout;
  familyHint: 'STM32F4' | 'STM32F7' | 'STM32H7' | 'unknown';
  dualBank: boolean;
  protectedFlags: string[];
}

function requireValue<T>(value: T, message: string): asserts value is NonNullable<T> {
  if (!value) throw Error(message);
}

const DFU_PERM_LABELS: Record<string, string> = {
  a: 'read-only (not erasable or writable)',
  b: 'erase-only (not readable or writable)',
  c: 'write-only (not readable or erasable)',
  d: 'read+erase only (not writable)',
  e: 'read+write only (not erasable)',
  f: 'erase+write only (not readable — possible Readout Protection)',
};

export function parseInternalFlashDescriptor(descriptor: string): LayoutDiagnostic {
  const match = /^@Internal Flash\s*\/0x08000000\/([^/]+)$/i.exec(descriptor?.trim());
  requireValue(match, 'Select a supported controller with readable internal flash.');
  const sectors: Sector[] = [];
  const protectedFlags: string[] = [];
  let size = 0;
  for (const group of match[1]!.split(',')) {
    const part = /^\s*(\d{1,3})\*(\d{1,3})(K|M)([a-g])\s*$/i.exec(group);
    requireValue(part, 'Unsupported or malformed internal flash descriptor: ' + group.trim());
    const count = Number(part[1]);
    const scale = part[3]!.toUpperCase() === 'M' ? 1024 * 1024 : 1024;
    const bytes = Number(part[2]) * scale;
    const perm = part[4]!.toLowerCase();
    if (perm !== 'g') {
      protectedFlags.push(`${count}*${part[2]}${part[3]}${perm} (${DFU_PERM_LABELS[perm] ?? 'protected'})`);
    }
    requireValue(count > 0 && count <= 32 && bytes > 0, 'Invalid sector layout.');
    for (let i = 0; i < count; i++) {
      sectors.push({ address: flashBase + size, bytes });
      size += bytes;
    }
  }
  if (protectedFlags.length) {
    throw Error(
      'Internal flash reports read/write protection (' +
        protectedFlags.join('; ') +
        '). Check STM32 Readout Protection (RDP) or use the manufacturer recovery tool.',
    );
  }
  const unit = sectors[0]?.bytes;
  // Standard single-bank F4 (16K base), F7 (32K base)
  const isF4Single =
    unit === 16384 &&
    [8, 12].includes(sectors.length) &&
    sectors.every((s, i) => s.bytes === unit * (i < 4 ? 1 : i === 4 ? 4 : 8));
  const isF4Dual2M =
    unit === 16384 &&
    sectors.length === 24 &&
    size === 2 * 1024 * 1024 &&
    sectors.every((s, i) => {
      const bi = i % 12;
      return s.bytes === unit * (bi < 4 ? 1 : bi === 4 ? 4 : 8);
    });
  const isF7Single =
    unit === 32768 &&
    [8, 12].includes(sectors.length) &&
    sectors.every((s, i) => s.bytes === unit * (i < 4 ? 1 : i === 4 ? 4 : 8));
  const isF7Dual2M =
    unit === 32768 &&
    sectors.length === 16 &&
    size === 2 * 1024 * 1024 &&
    sectors.every((s, i) => {
      const bi = i % 8;
      return s.bytes === unit * (bi < 4 ? 1 : bi === 4 ? 4 : 8);
    });
  const isH7 =
    unit === 131072 &&
    [8, 16].includes(sectors.length) &&
    sectors.every((s) => s.bytes === 131072);

  if (!isF4Single && !isF4Dual2M && !isF7Single && !isF7Dual2M && !isH7) {
    throw Error('This flash layout (' + size / 1024 + ' KiB, ' + sectors.length + ' sectors) is unsupported. Use the board manufacturer’s updater.');
  }
  const familyHint: LayoutDiagnostic['familyHint'] = isH7
    ? 'STM32H7'
    : isF7Single || isF7Dual2M
      ? 'STM32F7'
      : isF4Single || isF4Dual2M
        ? 'STM32F4'
        : 'unknown';
  const dualBank = isF4Dual2M || isF7Dual2M || (isH7 && match[1]!.includes(','));
  return { layout: { address: flashBase, size, sectors }, familyHint, dualBank, protectedFlags };
}

export function internalLayout(descriptor: string): Layout {
  return parseInternalFlashDescriptor(descriptor).layout;
}

function resetOffset(bytes: Uint8Array) {
  if (bytes.length < 131072) throw Error('Incomplete application.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const stack = view.getUint32(0, true);
  const entry = view.getUint32(4, true);
  const offset = entry - 1 - flashBase;
  if ((stack & 7) || !((stack > 0x20000000 && stack <= 0x20100000) ||
      (stack > 0x10000000 && stack <= 0x10010000) ||
      (stack > 0x24000000 && stack <= 0x24100000) ||
      (stack > 0x30000000 && stack <= 0x30048000)) || !(entry & 1) ||
      offset < 0x20000 || offset + 4 > bytes.length || view.getUint32(offset, true) === 0xffffffff)
    throw Error('Unrecognized application start. Expected a complete, standalone firmware image.');
  return offset;
}

// Insist on a single recognizable embedded build and board name. A USB ID or filename is insufficient.
function identities(text: string) {
  const targets: FpvIdentity[] = [];
  if (text.includes('Betaflight\0')) {
    const boards = [...text.matchAll(/DeviceUID\x00{1,4}([A-Z0-9][A-Z0-9_-]{2,63})\x00{1,4}([A-Z0-9]{4})\x00{1,4}Board information\x00/g)];
    const versions = [...text.matchAll(/Firmware type\x00{1,4}(\d{1,4}\.\d{1,2}\.\d{1,3})\x00.{0,52}?Firmware revision\x00{1,4}(STM32[FH][47]\d\d)\x00/gs)];
    if (boards.length === 1 && versions.length === 1) {
      targets.push({ stack: 'betaflight', target: boards[0]![1]!, manufacturer: boards[0]![2]!,
        version: versions[0]![1]!, mcu: versions[0]![2]! });
    }
  }
  if (text.includes('INAV\0') && text.includes('INAV %s')) {
    for (const m of text.matchAll(/\x00(\d{1,2}\.\d{1,2}\.\d{1,3})\x00{1,4}([A-Za-z0-9][A-Za-z0-9_-]{2,63})\x00/g)) {
      if (text.slice(m.index - 110, m.index + 112).includes('%s/%s %s %s / %s (%s)'))
        targets.push({ stack: 'inav', version: m[1]!, target: m[2]!.toUpperCase() });
    }
  }
  return targets;
}

export function identifyFpv(bytes: Uint8Array): FpvIdentity {
  resetOffset(bytes);
  const targets = identities(new TextDecoder('latin1').decode(bytes));
  if (targets.length !== 1) throw Error('Could not identify one Betaflight or INAV target. No erase permitted.');
  return targets[0]!;
}

export function inspectFpv(bytes: Uint8Array): FlashInspection {
  const text = new TextDecoder('latin1').decode(bytes);
  const hints = identities(text);
  if (hints.length === 1) {
    try {
      resetOffset(bytes);
      return { state: 'identified', identity: hints[0]! };
    } catch {
      // An interrupted transfer may leave the build metadata but no valid reset vector.
    }
  }
  return inspectDamage(bytes, text, hints);
}

function parseHex(file: Uint8Array, size: number, combined: boolean) {
  if (!file.length || file.length > maxHexBytes || file.some(b => b > 127)) throw Error('Expected an ASCII Intel HEX file up to 6 MB.');
  const data = new Uint8Array(size).fill(255), used = new Uint8Array(size);
  let base = 0, end = 0, done = false, entry: number | undefined;
  for (const line of new TextDecoder().decode(file).trimEnd().split(/\r?\n/)) {
    if (done || !/^:(?:[\da-f]{2}){5,260}$/i.test(line)) throw Error('Invalid Intel HEX record.');
    const record = new Uint8Array((line.length - 1) / 2);
    let sum = 0;
    for (let i = 0; i < record.length; i++) {
      const pos = 1 + 2 * i;
      record[i] = Number.parseInt(line.slice(pos, pos + 2), 16);
      sum += record[i]!;
    }
    const n = record[0]!, type = record[3]!, view = new DataView(record.buffer);
    const address = view.getUint16(1);
    if (n + 5 !== record.length || sum % 256 || (type !== 0 && address))
      throw Error('Invalid Intel HEX checksum, length or address.');
    if (type === 4 && n === 2) base = view.getUint16(4) * 65536;
    else if (type === 5 && n === 4 && entry === undefined) entry = view.getUint32(4);
    else if (type === 1 && !n) done = true;
    else if (type === 0 && n && address + n <= 65536) {
      const start = base + address - flashBase;
      if (start < 0 || start + n > size || used.subarray(start, start + n).some(Boolean))
        throw Error('Firmware has overlapping records or targets memory outside this controller.');
      data.set(record.subarray(4, 4 + n), start);
      used.fill(1, start, start + n);
      end = Math.max(end, start + n);
    } else throw Error('Unsupported Intel HEX operation.');
  }
  if (!done || used.subarray(0, 256).includes(0)) throw Error('Missing application vectors or end of firmware.');
  if (combined) {
    if (entry !== undefined) throw Error('Unsupported combined image entry point.');
    return { data, used, end };
  }
  const reset = resetOffset(data.subarray(0, end));
  if (used.subarray(reset, reset + 4).includes(0) ||
      (entry !== undefined && ![flashBase, flashBase + reset, flashBase + reset + 1].includes(entry)))
    throw Error('Application start does not match the supplied firmware.');
  // Only permit an initial settings gap (16K/32K/64K/128K sector boundary) and small alignment holes.
  for (let start = used.indexOf(0); start >= 0 && start < end;) {
    const next = used.indexOf(1, start);
    const validSettingsGap =
      (start < 16384 && [32768, 65536].includes(next)) ||
      (start < 32768 && [65536, 131072].includes(next)) ||
      (start < 131072 && next === 131072);
    if (next < 0 || (next - start > 32 && !validSettingsGap))
      throw Error('Incomplete or unsupported firmware layout.');
    start = used.indexOf(0, next);
  }
  return { data, used, end };
}

export function prepareFpv(file: Uint8Array, original: Uint8Array, layout: Layout, release?: FpvRelease,
  recovery?: RecoveryProfile) {
  if (original.length !== layout.size) throw Error('Board backup size changed.');
  const parsed = parseHex(file, layout.size, recovery?.stack === 'ardupilot');
  if (recovery?.stack === 'ardupilot')
    return combinedPlan(recovery, inspectFpv(original), layout, original, file.length, parsed);
  const { data, used, end } = parsed;
  const image = identifyFpv(data.subarray(0, end));
  if (recovery) {
    checkRecovery(recovery, inspectFpv(original), layout, original, image, data, file.length);
  } else {
    const current = identifyFpv(original);
    if (current.stack !== image.stack || current.target !== image.target ||
        current.manufacturer !== image.manufacturer || current.mcu !== image.mcu ||
        (release && (release.target !== image.target || release.version !== image.version || release.mcu !== image.mcu)))
      throw Error('Firmware family, target, processor or release mismatch. No erase permitted.');
  }
  const expected = Uint8Array.from(original);
  const sectors = layout.sectors.filter(({ address, bytes }) => {
    const offset = address - flashBase;
    // Clear the settings gap during recovery. Preserve unrelated sectors beyond the image.
    if (recovery ? offset >= end : !used.subarray(offset, offset + bytes).some(Boolean)) return false;
    expected.set(data.subarray(offset, offset + bytes), offset);
    return true;
  });
  const matching = expected.every((b, i) => b === original[i]);
  // Unused sectors may contain a previous build. Never erase them to resolve ambiguous metadata.
  const result = identifyFpv(expected);
  if (result.stack !== image.stack || result.target !== image.target || result.version !== image.version)
    throw Error('The resulting board identity is unclear. Use the manufacturer’s updater.');
  // Thread the reviewed catalog/recovery identity (board identifier + manufacturer)
  // onto the image so post-reboot MSP verification compares against selection data.
  const boardIdentifier = release?.boardIdentifier ?? recovery?.boardIdentifier;
  const manufacturer = image.manufacturer ?? release?.manufacturer ?? recovery?.manufacturer;
  const enriched = {
    ...image,
    ...(boardIdentifier ? { boardIdentifier } : {}),
    ...(manufacturer ? { manufacturer } : {}),
  };
  return { image: enriched, sectors, expected, matching };
}
