// DroneCAN v0 services over classic SLCAN, extended frames at 1 Mbit/s.
// CRC initializers are the public DSDL signatures folded into CRC-16/CCITT.
const seeds = new Map([
  [1, 0xd9a7],
  [11, 0xfb10], // uavcan.protocol.param.GetSet (signature 0xa7b622f939d1a4d5)
  [40, 0x729e],
  [45, 0x14b9],
  [48, 0x2f12],
]);
function checksum(service: number, data: Buffer) {
  let crc = seeds.get(service)!;
  for (const b of data) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 65535;
  }
  return crc;
}
export function canFrames(
  service: number,
  request: boolean,
  source: number,
  dest: number,
  tid: number,
  data: Buffer,
) {
  if (!seeds.has(service) || source < 1 || source > 127 || dest < 1 || dest > 127 || source === dest)
    throw Error('Check CAN node addresses');
  const id = (16 << 24) | (service << 16) | (Number(request) << 15) | (dest << 8) | 128 | source;
  const multi = data.length > 7;
  const prefix = Buffer.alloc(2);
  prefix.writeUInt16LE(checksum(service, data));
  const payload = multi ? Buffer.concat([prefix, data]) : data;
  const lines = [];
  for (let i = 0; i < Math.max(payload.length, 1); i += 7) {
    const chunk = payload.subarray(i, i + 7);
    const tail = (i === 0 ? 128 : 0) | (i + 7 >= payload.length ? 64 : 0) | ((i / 7) % 2 << 5) | (tid & 31);
    lines.push(
      'T' +
        id.toString(16).padStart(8, '0').toUpperCase() +
        (chunk.length + 1) +
        Buffer.concat([chunk, Buffer.from([tail])])
          .toString('hex')
          .toUpperCase() +
        '\r',
    );
  }
  return lines;
}
export class CanDecoder {
  private partial = new Map<number, { tid: number; toggle: number; data: Buffer; started: number }>();
  constructor(
    readonly self: number,
    readonly target: number,
  ) {}
  accept(line: string) {
    if (!/^T[0-9a-f]{8}[1-8][0-9a-f]{2,16}$/i.test(line) || line.length !== 10 + 2 * Number(line[9])) return;
    const id = parseInt(line.slice(1, 9), 16),
      src = id & 127;
    if (src === this.self) throw Error('Local CAN node ID is in use');
    if (src !== this.target || !(id & 128) || ((id >> 8) & 127) !== this.self) return;
    const service = (id >> 16) & 255,
      request = !!(id & 0x8000);
    if (!seeds.has(service)) return;
    const chunk = Buffer.from(line.slice(10), 'hex'),
      tail = chunk.at(-1)!,
      tid = tail & 31,
      toggle = tail & 32;
    const data = chunk.subarray(0, -1);
    if (tail & 128) {
      this.partial.delete(id);
      if (toggle) return;
      if (tail & 64) return { service, request, tid, data };
      if (data.length === 7) this.partial.set(id, { tid, toggle: 32, data, started: Date.now() });
      return;
    }
    const prev = this.partial.get(id);
    if (
      !prev ||
      tid !== prev.tid ||
      prev.toggle !== toggle ||
      Date.now() - prev.started > 1500 ||
      prev.data.length > 512
    )
      return;
    prev.data = Buffer.concat([prev.data, data]);
    prev.toggle ^= 32;
    if (!(tail & 64)) return;
    this.partial.delete(id);
    const body = prev.data.subarray(2);
    if (checksum(service, body) === prev.data.readUInt16LE()) return { service, request, tid, data: body };
    return undefined;
  }
}
export function nodeInfo(data: Buffer) {
  if (data.length < 42 || data.length <= 41 + data[40]!) throw Error('Incomplete DroneCAN identification');
  const uid = data.subarray(24, 40);
  if (!uid.some(Boolean)) throw Error('Missing DroneCAN hardware UID');
  return {
    name: data.subarray(41 + data[40]!).toString('utf8'),
    uid: uid.toString('hex'),
    boardId: data.readUInt16BE(22),
    version: data[7] + '.' + data[8],
    commit: data[9]! & 1 ? data.readUInt32LE(10) : null,
  };
}
export function validatePeripheralImage(image: Buffer, id: number) {
  const offset = image.indexOf(Buffer.from('40a2e4f164689106', 'hex'));
  if (
    offset < 0 ||
    offset + 32 > image.length ||
    image.readUInt32LE(offset + 16) !== image.length ||
    image.readUInt16LE(offset + 26) !== id
  )
    throw Error('AP_Periph descriptor does not match the selected node');
  return image.readUInt32LE(offset + 20);
}

// Serve only the reviewed in-memory image, only to the selected node.
export function fileReply(service: number, request: Buffer, path: Buffer, image: Buffer) {
  if (service === 45 && request.equals(path)) {
    const info = Buffer.alloc(8);
    info.writeUIntLE(image.length, 0, 5);
    info[7] = 9;
    return { data: info, end: 0 };
  }
  if (service !== 48 || request.length < 5 || !request.subarray(5).equals(path)) return;
  const offset = request.readUIntLE(0, 5);
  if (offset > image.length) return;
  const chunk = image.subarray(offset, offset + 256);
  return { data: Buffer.concat([Buffer.alloc(2), chunk]), end: offset + chunk.length };
}
