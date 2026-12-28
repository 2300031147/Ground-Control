import { expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import {
  canFrames,
  CanDecoder,
  fileReply,
  nodeInfo,
  validatePeripheralImage,
} from '../../src/services/firmware-flash/dronecan.js';
import { RadioLoader, radioBlocks, sikModel } from '../../src/services/firmware-flash/sik.js';
import { externalTransfer, externalImage } from '../../src/services/firmware-flash/external.js';

it('refuses unknown SiK models, bad checksums and protected bootloader addresses', () => {
  expect(sikModel(78)).toBe('hm_trp');
  expect(() => sikModel(0)).toThrow();
  expect(() => radioBlocks(':06040000020479021A4F0D')).toThrow(/checksum/);
  expect(() => radioBlocks(':0100000000FF')).toThrow(/address/);
  expect(() => radioBlocks(':00000001FF')).toThrow(/signature/);
});
it('reads back SiK bytes before allowing the application signature and reboot', async () => {
  const blocks = radioBlocks(':06040000020479021A4F0C\n:02F7FE003DC20A\n:00000001FF');
  const memory = Buffer.alloc(65536, 255);
  let address = 0,
    corrupt = true,
    booted = false;
  const loader = new RadioLoader(async (bytes, count) => {
    let payload = Buffer.alloc(0);
    switch (bytes[0]) {
      case 0x22:
        payload = Buffer.from([78, 145]);
        break;
      case 0x23:
        memory.fill(255);
        break;
      case 0x24:
        address = bytes.readUInt16LE(1);
        break;
      case 0x27:
        memory.set(bytes.subarray(2, -1), address);
        break;
      case 0x28:
        payload = Buffer.from(memory.subarray(address, address + bytes[1]!));
        if (corrupt) payload[0] = 0;
        break;
      case 0x30:
        booted = true;
        return payload;
    }
    const res = Buffer.concat([payload, Buffer.from([18, 16])]);
    expect(res.length).toBe(count);
    return res;
  });
  expect((await loader.identify()).model).toBe('hm_trp');
  await expect(loader.install(blocks, () => {})).rejects.toThrow(/readback/);
  expect(memory[0xf7fe]).toBe(255);
  expect(booted).toBe(false);
  corrupt = false;
  await loader.install(blocks, () => {});
  expect(memory[0xf7fe]).toBe(61);
  expect(booted).toBe(true);
});
it('validates DroneCAN hardware identity, frame order, target, file bounds and CRC', () => {
  const bus = new CanDecoder(125, 42);
  const node = Buffer.alloc(45);
  node[23] = 81;
  node[24] = 1;
  node.write('test', 41);
  const frames = canFrames(1, false, 42, 125, 13, node);
  function run(lines: string[]) {
    return lines.flatMap((l) => bus.accept(l.trim()) ?? []);
  }
  expect(run(frames.slice(1))).toHaveLength(0);
  expect(run(canFrames(1, false, 41, 125, 13, node))).toHaveLength(0);
  const damaged = [...frames];
  damaged[0] = damaged[0]!.slice(0, 10) + '1234' + damaged[0]!.slice(14);
  expect(run(damaged)).toHaveLength(0);
  expect(nodeInfo(run(frames)[0]!.data)).toMatchObject({ boardId: 81, name: 'test' });
  const image = Buffer.alloc(700, 42),
    path = Buffer.from('ap.bin');
  expect(() => validatePeripheralImage(image, 81)).toThrow();
  expect(fileReply(48, Buffer.alloc(5), path, image)).toBeUndefined();
  const query = Buffer.concat([Buffer.alloc(5), path]);
  query.writeUInt32LE(512);
  expect(fileReply(48, query, path, image)?.data.length).toBe(190);
  query.writeUInt32LE(900);
  expect(fileReply(48, query, path, image)).toBeUndefined();
});
it('external flash requires correct size, complete erase and matching readback', async () => {
  const bytes = Buffer.alloc(260, 85),
    doc = { magic: 'APJFWv1', extf_image_size: 260, extf_image: deflateSync(bytes).toString('base64') };
  expect(externalImage(doc)).toEqual(bytes);
  expect(() => externalImage({ ...doc, extf_image_size: 256 })).toThrow();
  const ops: number[] = [];
  let crc = 0;
  const transfer = externalTransfer(bytes, 1234, {
    async write(b) {
      ops.push(b[0]!);
      if (b[0] === 53) expect(b.length).toBeLessThanOrEqual(131);
    },
    async read(n) {
      const x = Buffer.alloc(n);
      if (n === 1) x[0] = 100;
      else x.writeUInt32LE(crc);
      return x;
    },
    async sync() {},
  });
  await expect(transfer.program()).rejects.toThrow(/CRC/);
  expect(ops).toEqual([52, 53, 53, 53, 55]);
  crc = 1234;
  await transfer.program();
  expect(await transfer.verify()).toBe(true);
});
