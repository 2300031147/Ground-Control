/**
 * MAVLink X.25 CRC-16 (ITU-T V.41 / MCRF4XX) per official MAVLink serialization spec.
 * Polynomial 0x1021 reflected, initial value 0xFFFF.
 */
const CRC_INIT = 0xffff;

export function crcAccumulate(byte: number, crc: number): number {
  let tmp = (byte ^ (crc & 0xff)) & 0xff;
  tmp = (tmp ^ ((tmp << 4) & 0xff)) & 0xff;
  return (((crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 0xffff);
}

export function crcCalculate(data: Uint8Array, start = 0, end = data.length, initial = CRC_INIT): number {
  let crc = initial;
  for (let i = start; i < end; i++) {
    crc = crcAccumulate(data[i]!, crc);
  }
  return crc;
}

export function computeCrcExtra(messageName: string, sortedFields: Array<{ type: string; name: string; arrayLength: number }>): number {
  let crc = CRC_INIT;
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(`${messageName} `);
  crc = crcCalculate(nameBytes, 0, nameBytes.length, crc);

  for (const field of sortedFields) {
    // Normalize uint8_t_mavlink_version -> uint8_t for CRC_EXTRA
    const baseType = field.type === 'uint8_t_mavlink_version' ? 'uint8_t' : field.type;
    const line = encoder.encode(`${baseType} ${field.name} `);
    crc = crcCalculate(line, 0, line.length, crc);
    if (field.arrayLength > 0) {
      crc = crcAccumulate(field.arrayLength & 0xff, crc);
    }
  }

  return ((crc & 0xff) ^ (crc >> 8)) & 0xff;
}
