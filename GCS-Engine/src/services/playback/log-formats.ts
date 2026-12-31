export interface DataFlashFormatDef {
  typeId: number;
  length: number;
  name: string;
  format: string;
  columns: string[];
}

export interface DataFlashRecord {
  name: string;
  typeId: number;
  fields: Record<string, number | string>;
}

export interface DataFlashSummary {
  formatCount: number;
  messageCount: number;
  formats: DataFlashFormatDef[];
  records?: DataFlashRecord[];
  units?: Record<string, Record<string, string>>;
}

export interface ULogFormatDef {
  name: string;
  fields: Array<{ type: string; name: string }>;
}

export interface ULogDataSample {
  msgId: number;
  messageName: string;
  fields: Record<string, number | string>;
}

export interface ULogSummary {
  version: number;
  timestampUs: bigint;
  flags: number[];
  infoKeys: Record<string, string | number>;
  parameters?: Record<string, number | string>;
  formats: Record<string, ULogFormatDef>;
  messageCount: number;
  samples?: ULogDataSample[];
}

const textDecoder = new TextDecoder('utf-8');

function decodeDfField(dv: DataView, buf: Uint8Array, offset: number, fmtChar: string): { value: number | string; size: number } {
  switch (fmtChar) {
    case 'b':
      return { value: dv.getInt8(offset), size: 1 };
    case 'B':
    case 'M':
      return { value: dv.getUint8(offset), size: 1 };
    case 'h':
      return { value: dv.getInt16(offset, true), size: 2 };
    case 'H':
      return { value: dv.getUint16(offset, true), size: 2 };
    case 'c':
      return { value: dv.getInt16(offset, true) * 0.01, size: 2 };
    case 'C':
      return { value: dv.getUint16(offset, true) * 0.01, size: 2 };
    case 'i':
      return { value: dv.getInt32(offset, true), size: 4 };
    case 'I':
      return { value: dv.getUint32(offset, true), size: 4 };
    case 'e':
      return { value: dv.getInt32(offset, true) * 0.01, size: 4 };
    case 'E':
      return { value: dv.getUint32(offset, true) * 0.01, size: 4 };
    case 'L':
      return { value: dv.getInt32(offset, true) * 1e-7, size: 4 };
    case 'f':
      return { value: dv.getFloat32(offset, true), size: 4 };
    case 'd':
      return { value: dv.getFloat64(offset, true), size: 8 };
    case 'q':
      return { value: Number(dv.getBigInt64(offset, true)), size: 8 };
    case 'Q':
      return { value: Number(dv.getBigUint64(offset, true)), size: 8 };
    case 'n':
      return { value: textDecoder.decode(buf.subarray(offset, offset + 4)).replace(/\0+$/, ''), size: 4 };
    case 'N':
      return { value: textDecoder.decode(buf.subarray(offset, offset + 16)).replace(/\0+$/, ''), size: 16 };
    case 'Z':
      return { value: textDecoder.decode(buf.subarray(offset, offset + 64)).replace(/\0+$/, ''), size: 64 };
    default:
      return { value: 0, size: 0 };
  }
}

/**
 * Original clean-room ArduPilot DataFlash (.bin) parser supporting FMT definitions and typed body record decoding.
 */
export function parseDataFlashSummary(data: Uint8Array, options?: { includeRecords?: boolean; maxRecords?: number }): DataFlashSummary {
  const formatMap = new Map<number, DataFlashFormatDef>();
  const unitLabels = new Map<number, string>();
  const unitsByMsg: Record<string, Record<string, string>> = {};
  const records: DataFlashRecord[] = [];
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const includeRecords = options?.includeRecords ?? false;
  const maxRecords = options?.maxRecords ?? 50000;
  let messageCount = 0;
  let pos = 0;

  while (pos + 3 <= data.length) {
    if (data[pos] !== 0xa3 || data[pos + 1] !== 0x95) {
      pos++;
      continue;
    }
    const msgType = data[pos + 2]!;
    if (msgType === 0x80 && pos + 89 <= data.length) {
      const typeId = data[pos + 3]!;
      const length = data[pos + 4]!;
      const name = textDecoder.decode(data.subarray(pos + 5, pos + 9)).replace(/\0+$/, '');
      const format = textDecoder.decode(data.subarray(pos + 9, pos + 25)).replace(/\0+$/, '');
      const colsRaw = textDecoder.decode(data.subarray(pos + 25, pos + 89)).replace(/\0+$/, '');
      formatMap.set(typeId, {
        typeId,
        length,
        name,
        format,
        columns: colsRaw ? colsRaw.split(',') : [],
      });
      messageCount++;
      pos += 89;
      continue;
    }

    const def = formatMap.get(msgType);
    if (def && def.length >= 3 && pos + def.length <= data.length) {
      messageCount++;
      const needsDecode = (includeRecords && records.length < maxRecords) || def.name === 'UNIT' || def.name === 'FMTU';
      if (needsDecode) {
        const fields: Record<string, number | string> = {};
        let fOffset = pos + 3;
        for (let i = 0; i < def.format.length && fOffset < pos + def.length; i++) {
          const colName = def.columns[i] ?? `f${i}`;
          const { value, size } = decodeDfField(dv, data, fOffset, def.format[i]!);
          if (size === 0) break;
          fields[colName] = value;
          fOffset += size;
        }
        if (def.name === 'UNIT' && typeof fields.Id === 'number' && typeof fields.Label === 'string') {
          unitLabels.set(fields.Id, fields.Label);
        } else if (def.name === 'FMTU' && typeof fields.FmtType === 'number' && typeof fields.UnitIds === 'string') {
          const targetDef = formatMap.get(fields.FmtType);
          if (targetDef) {
            const perField: Record<string, string> = {};
            for (let i = 0; i < fields.UnitIds.length && i < targetDef.columns.length; i++) {
              const code = fields.UnitIds.charCodeAt(i);
              const label = unitLabels.get(code);
              if (label && label !== '-') perField[targetDef.columns[i]!] = label;
            }
            if (Object.keys(perField).length > 0) unitsByMsg[targetDef.name] = perField;
          }
        }
        if (includeRecords && records.length < maxRecords) {
          records.push({ name: def.name, typeId: def.typeId, fields });
        }
      }
      pos += def.length;
    } else {
      pos += 3;
    }
  }

  return {
    formatCount: formatMap.size,
    messageCount,
    formats: [...formatMap.values()],
    records: includeRecords ? records : undefined,
    ...(Object.keys(unitsByMsg).length > 0 ? { units: unitsByMsg } : {}),
  };
}

function readULogScalar(dv: DataView, buf: Uint8Array, offset: number, typeStr: string): { value: number | string; size: number } {
  const arrMatch = /^([a-z0-9_]+)\[(\d+)\]$/.exec(typeStr);
  if (arrMatch) {
    const base = arrMatch[1]!;
    const len = Number(arrMatch[2]);
    if (base === 'char') {
      return { value: textDecoder.decode(buf.subarray(offset, offset + len)).replace(/\0+$/, ''), size: len };
    }
    const { size: elSize } = readULogScalar(dv, buf, offset, base);
    return { value: `[${base}[${len}]]`, size: elSize * len };
  }
  switch (typeStr) {
    case 'int8_t':
      return { value: dv.getInt8(offset), size: 1 };
    case 'uint8_t':
    case 'bool':
      return { value: dv.getUint8(offset), size: 1 };
    case 'int16_t':
      return { value: dv.getInt16(offset, true), size: 2 };
    case 'uint16_t':
      return { value: dv.getUint16(offset, true), size: 2 };
    case 'int32_t':
      return { value: dv.getInt32(offset, true), size: 4 };
    case 'uint32_t':
      return { value: dv.getUint32(offset, true), size: 4 };
    case 'float':
      return { value: dv.getFloat32(offset, true), size: 4 };
    case 'int64_t':
      return { value: Number(dv.getBigInt64(offset, true)), size: 8 };
    case 'uint64_t':
      return { value: Number(dv.getBigUint64(offset, true)), size: 8 };
    case 'double':
      return { value: dv.getFloat64(offset, true), size: 8 };
    default:
      return { value: 0, size: 0 };
  }
}

/**
 * Original clean-room PX4 ULog (.ulg) reader supporting Header, Flags ('B'), Info ('I'), Formats ('F'), Subscriptions ('A'), and Data ('D') samples.
 */
export function parseULogSummary(data: Uint8Array, options?: { includeSamples?: boolean; maxSamples?: number }): ULogSummary | null {
  if (data.length < 16) return null;
  const magic = [0x55, 0x4c, 0x6f, 0x67, 0x01, 0x12, 0x35];
  for (let i = 0; i < magic.length; i++) {
    if (data[i] !== magic[i]) return null;
  }
  const version = data[7]!;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const timestampUs = dv.getBigUint64(8, true);

  let pos = 16;
  const flags: number[] = [];
  const infoKeys: Record<string, string | number> = {};
  const parameters: Record<string, number | string> = {};
  const formats: Record<string, ULogFormatDef> = {};
  const subscriptions = new Map<number, string>();
  const samples: ULogDataSample[] = [];
  const includeSamples = options?.includeSamples ?? false;
  const maxSamples = options?.maxSamples ?? 50000;
  let messageCount = 0;

  while (pos + 3 <= data.length) {
    const msgSize = dv.getUint16(pos, true);
    const msgType = data[pos + 2]!;
    pos += 3;
    if (pos + msgSize > data.length) break;
    messageCount++;

    if (msgType === 0x42 && msgSize >= 8) {
      // 'B' Flag bits
      flags.push(data[pos]!);
    } else if (msgType === 0x49 && msgSize >= 2) {
      // 'I' Info
      const keyLen = data[pos]!;
      if (1 + keyLen <= msgSize) {
        const keyStr = textDecoder.decode(data.subarray(pos + 1, pos + 1 + keyLen));
        const spaceIdx = keyStr.indexOf(' ');
        if (spaceIdx > 0) {
          const typeStr = keyStr.slice(0, spaceIdx);
          const keyName = keyStr.slice(spaceIdx + 1);
          const { value } = readULogScalar(dv, data, pos + 1 + keyLen, typeStr);
          infoKeys[keyName] = value;
        }
      }
    } else if ((msgType === 0x50 || msgType === 0x51) && msgSize >= 2) {
      // 'P' Parameter / 'Q' Parameter default: key_len(1) + key("type name") + value
      const keyLen = data[pos]!;
      if (1 + keyLen <= msgSize) {
        const keyStr = textDecoder.decode(data.subarray(pos + 1, pos + 1 + keyLen));
        const spaceIdx = keyStr.indexOf(' ');
        if (spaceIdx > 0) {
          const typeStr = keyStr.slice(0, spaceIdx);
          const paramName = keyStr.slice(spaceIdx + 1);
          const { value } = readULogScalar(dv, data, pos + 1 + keyLen, typeStr);
          if (msgType === 0x50 || !(paramName in parameters)) {
            parameters[paramName] = value;
          }
        }
      }
    } else if (msgType === 0x46) {
      // 'F' Format: "name:type1 field1;type2 field2;"
      const fmtStr = textDecoder.decode(data.subarray(pos, pos + msgSize));
      const colonIdx = fmtStr.indexOf(':');
      if (colonIdx > 0) {
        const name = fmtStr.slice(0, colonIdx);
        const body = fmtStr.slice(colonIdx + 1);
        const fields = body
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((entry) => {
            const parts = entry.split(/\s+/);
            return { type: parts[0] ?? 'uint8_t', name: parts[1] ?? 'unknown' };
          });
        formats[name] = { name, fields };
      }
    } else if (msgType === 0x41 && msgSize >= 4) {
      // 'A' Add logged message: multi_id(1) + msg_id(2) + message_name
      const msgId = dv.getUint16(pos + 1, true);
      const msgName = textDecoder.decode(data.subarray(pos + 3, pos + msgSize)).replace(/\0+$/, '');
      subscriptions.set(msgId, msgName);
    } else if (msgType === 0x44 && msgSize >= 2 && includeSamples && samples.length < maxSamples) {
      // 'D' Data: msg_id(2) + payload
      const msgId = dv.getUint16(pos, true);
      const msgName = subscriptions.get(msgId);
      const fmt = msgName ? formats[msgName] : undefined;
      if (msgName && fmt) {
        const fields: Record<string, number | string> = {};
        let fOff = pos + 2;
        for (const f of fmt.fields) {
          if (fOff >= pos + msgSize) break;
          const { value, size } = readULogScalar(dv, data, fOff, f.type);
          if (size === 0) break;
          fields[f.name] = value;
          fOff += size;
        }
        samples.push({ msgId, messageName: msgName, fields });
      }
    }
    pos += msgSize;
  }

  return {
    version,
    timestampUs,
    flags,
    infoKeys,
    ...(Object.keys(parameters).length > 0 ? { parameters } : {}),
    formats,
    messageCount,
    samples: includeSamples ? samples : undefined,
  };
}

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

/**
 * Detect the actual format of a downloaded onboard log from its bytes.
 * Unknown bytes are reported as 'unknown' (never claimed as a known
 * format) and fall back to the '.bin' extension.
 */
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
